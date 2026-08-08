import { normalizePaperId } from "./pdf.js";

const GLM_ENDPOINT = "https://open.bigmodel.cn/api/paas/v4/chat/completions";
const GLM_MODEL = "glm-4.7-flash";
const MARKDOWN_LIMIT = 12000;
const HISTORY_LIMIT = 8;
const MAX_REQUEST_BYTES = 64 * 1024;
const MAX_MESSAGE_CHARS = 2000;
const MAX_HISTORY_MESSAGE_CHARS = 4000;
const GLM_TIMEOUT_MS = 20_000;
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60_000;
const RATE_BUCKET_LIMIT = 5000;

class RequestBodyTooLargeError extends Error {}
class GlmTimeoutError extends Error {}

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}

async function readObjectText(object) {
  if (typeof object.text === "function") return object.text();
  if (!object.body) return "";
  return new Response(object.body).text();
}

function cleanText(value, limit = 4000) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, limit);
}

function normalizedText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

async function readBoundedRequestText(request, limit = MAX_REQUEST_BYTES) {
  const contentLength = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(contentLength) && contentLength > limit) {
    throw new RequestBodyTooLargeError();
  }
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
      size += chunk.byteLength;
      if (size > limit) {
        await reader.cancel("request body too large").catch(() => {});
        throw new RequestBodyTooLargeError();
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function retainedHistory(history) {
  return (Array.isArray(history) ? history : [])
    .filter((item) => item && (item.role === "user" || item.role === "assistant"))
    .slice(-HISTORY_LIMIT);
}

function firstForwardedAddress(request) {
  const forwarded = request.headers.get("X-Forwarded-For");
  if (!forwarded) return "";
  return (forwarded.split(",").map((value) => value.trim()).find(Boolean) || "").slice(0, 128);
}

function clientIdentifier(request, trustedReverseProxyIps = "") {
  const cloudflareAddress = cleanText(request.headers.get("CF-Connecting-IP"), 128);
  const trusted = new Set(String(trustedReverseProxyIps || "").split(",").map((value) => value.trim()).filter(Boolean));
  if (cloudflareAddress && trusted.has(cloudflareAddress)) {
    return firstForwardedAddress(request) || cloudflareAddress;
  }
  if (cloudflareAddress) return cloudflareAddress;
  return firstForwardedAddress(request);
}

function createInMemoryRateLimiter({
  limit = RATE_LIMIT,
  windowMs = RATE_WINDOW_MS,
  maxBuckets = RATE_BUCKET_LIMIT,
  now = () => Date.now(),
} = {}) {
  const buckets = new Map();

  function removeExpired(timestamp) {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= timestamp) buckets.delete(key);
    }
  }

  return {
    consume(key) {
      const timestamp = now();
      let bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= timestamp) {
        if (buckets.size >= maxBuckets) removeExpired(timestamp);
        if (buckets.size >= maxBuckets) buckets.delete(buckets.keys().next().value);
        bucket = { count: 0, resetAt: timestamp + windowMs };
        buckets.set(key, bucket);
      }

      if (bucket.count >= limit) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - timestamp) / 1000)),
        };
      }
      bucket.count += 1;
      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}

const defaultRateLimiter = createInMemoryRateLimiter();

function cleanHistory(history) {
  return retainedHistory(history)
    .filter((item) => cleanText(item.content, 1))
    .map((item) => ({ role: item.role, content: cleanText(item.content) }));
}

export function buildGlmMessages({ paperId, paper = {}, markdown, history = [], message }) {
  const excerpt = String(markdown || "").slice(0, MARKDOWN_LIMIT);
  const metadata = [
    `论文编号：${paperId}`,
    `标题：${paper.title || "未记录"}`,
    `年份：${paper.year || "未记录"}`,
    `作者：${paper.authors || "未记录"}`,
    `期刊：${paper.journal || "未记录"}`,
    `DOI：${paper.doi || "未记录"}`,
  ].join("\n");

  return [
    {
      role: "system",
      content: "你是一个严谨的学术论文助手。回答必须基于用户当前选择的论文元数据、MinerU Markdown 原文摘录和当前对话上下文。不能编造原文没有支持的结论；证据不足时直接说明。默认使用简体中文，结构清晰，重点回答用户问题。",
    },
    {
      role: "user",
      content: `${metadata}\n\nMarkdown 原文摘录：\n${excerpt}`,
    },
    ...cleanHistory(history),
    { role: "user", content: cleanText(message) },
  ];
}

export async function createPaperChatResponse({
  request,
  env,
  paperId,
  fetcher = fetch,
  timeoutMs,
  rateLimiter = defaultRateLimiter,
}) {
  const contentType = String(request.headers.get("Content-Type") || "")
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (contentType !== "application/json") {
    return jsonResponse({ error: "Content-Type must be application/json" }, 415);
  }
  if (!env?.ZHIPU_API_KEY) return jsonResponse({ error: "GLM API key is not configured" }, 503);
  if (!env?.PAPERS_BUCKET) return jsonResponse({ error: "Markdown storage is not configured" }, 503);

  const id = normalizePaperId(paperId);
  if (!id) return jsonResponse({ error: "Invalid paper id" }, 400);

  let body;
  try {
    body = JSON.parse(await readBoundedRequestText(request));
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return jsonResponse({ error: "Request body is too large" }, 413);
    }
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  const message = normalizedText(body?.message);
  if (!message) return jsonResponse({ error: "Message is required" }, 400);
  if (message.length > MAX_MESSAGE_CHARS) return jsonResponse({ error: "Message is too long" }, 413);

  const history = retainedHistory(body?.history);
  if (history.some((item) => normalizedText(item.content).length > MAX_HISTORY_MESSAGE_CHARS)) {
    return jsonResponse({ error: "History message is too long" }, 413);
  }

  const clientId = clientIdentifier(request, env.TRUSTED_REVERSE_PROXY_IPS);
  if (clientId && rateLimiter?.consume) {
    const quota = rateLimiter.consume(clientId);
    if (!quota.allowed) {
      return jsonResponse({ error: "Too many requests" }, 429, {
        "Retry-After": String(quota.retryAfterSeconds || 1),
      });
    }
  }

  let object;
  let markdown;
  try {
    object = await env.PAPERS_BUCKET.get(`markdown/${id}.md`);
    if (!object?.body && typeof object?.text !== "function") return jsonResponse({ error: "Markdown not found" }, 404);
    markdown = await readObjectText(object);
  } catch {
    return jsonResponse({ error: "Markdown storage request failed" }, 503);
  }

  const requestedTimeout = Number(timeoutMs ?? env.GLM_TIMEOUT_MS);
  const effectiveTimeout = Number.isFinite(requestedTimeout) && requestedTimeout > 0
    ? Math.min(requestedTimeout, 60_000)
    : GLM_TIMEOUT_MS;
  const controller = new AbortController();
  let timeoutHandle;
  const timeout = new Promise((_, reject) => {
    timeoutHandle = setTimeout(() => {
      controller.abort(new GlmTimeoutError());
      reject(new GlmTimeoutError());
    }, effectiveTimeout);
  });

  let glmResponse;
  let payload;
  try {
    const upstream = (async () => {
      const response = await fetcher(GLM_ENDPOINT, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.ZHIPU_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: GLM_MODEL,
          messages: buildGlmMessages({
            paperId: id,
            paper: body.paper || {},
            markdown,
            history,
            message,
          }),
          temperature: 0.3,
          max_tokens: 2048,
        }),
        signal: controller.signal,
      });
      return { response, payload: await response.json().catch(() => ({})) };
    })();
    ({ response: glmResponse, payload } = await Promise.race([upstream, timeout]));
  } catch (error) {
    if (error instanceof GlmTimeoutError || controller.signal.aborted) {
      return jsonResponse({ error: "GLM request timed out" }, 504);
    }
    return jsonResponse({ error: "GLM request failed" }, 502);
  } finally {
    clearTimeout(timeoutHandle);
  }

  if (!glmResponse.ok) {
    return jsonResponse({ error: payload?.error?.message || "GLM request failed" }, 502);
  }

  const reply = String(payload?.choices?.[0]?.message?.content || "").trim();
  if (!reply) return jsonResponse({ error: "GLM response is empty" }, 502);
  const boundedReply = reply.length > MAX_HISTORY_MESSAGE_CHARS
    ? `${reply.slice(0, MAX_HISTORY_MESSAGE_CHARS - 1)}…`
    : reply;
  return jsonResponse({ reply: boundedReply, model: GLM_MODEL });
}

import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../functions/api/papers/[id]/chat.js";
import { buildGlmMessages, createPaperChatResponse } from "../functions/_lib/glm-chat.js";

function createBucket(content = "# A31\n\nMarkdown full text about preconditioned splitting.") {
  const bytes = new TextEncoder().encode(content);
  return {
    async get(key) {
      if (key !== "markdown/A31.md") return null;
      return { size: bytes.length, body: new Blob([bytes]).stream(), async text() { return content; } };
    },
  };
}

function createRequest(body, method = "POST") {
  return new Request("https://example.test/api/papers/A31/chat", {
    method,
    headers: { "Content-Type": "application/json" },
    body: body == null ? undefined : JSON.stringify(body),
  });
}

test("buildGlmMessages includes paper metadata, markdown and bounded chat history", () => {
  const messages = buildGlmMessages({
    paperId: "A31",
    paper: { title: "Preconditioned Three-Operator Splitting", year: 2022, authors: "Yuchao Tang", journal: "JOTA", doi: "10.1007/test" },
    markdown: "# A31\n\nfull text",
    history: [
      { role: "user", content: "先总结" },
      { role: "assistant", content: "这是总结" },
      { role: "system", content: "bad" },
    ],
    message: "创新点是什么？",
  });
  assert.equal(messages[0].role, "system");
  assert.match(messages[1].content, /论文编号：A31/);
  assert.match(messages[1].content, /标题：Preconditioned Three-Operator Splitting/);
  assert.match(messages[1].content, /Markdown 原文摘录/);
  assert.deepEqual(messages.slice(-3).map((item) => item.role), ["user", "assistant", "user"]);
  assert.equal(messages.at(-1).content, "创新点是什么？");
});

test("createPaperChatResponse calls glm-4.7-flash and returns assistant content", async () => {
  const calls = [];
  const response = await createPaperChatResponse({
    request: createRequest({
      message: "这篇文章的核心创新是什么？",
      history: [{ role: "user", content: "前面的问题" }],
      paper: { title: "Test Paper", year: 2022 },
    }),
    env: { PAPERS_BUCKET: createBucket(), ZHIPU_API_KEY: "test-key" },
    paperId: "A31",
    fetcher: async (url, options) => {
      calls.push({ url, options });
      return new Response(JSON.stringify({ choices: [{ message: { content: "这是 GLM 回复。" } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { reply: "这是 GLM 回复。", model: "glm-4.7-flash" });
  assert.equal(calls[0].url, "https://open.bigmodel.cn/api/paas/v4/chat/completions");
  assert.equal(calls[0].options.headers.Authorization, "Bearer test-key");
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.model, "glm-4.7-flash");
  assert.match(body.messages[1].content, /Markdown full text/);
});

test("createPaperChatResponse bounds an upstream reply so it remains valid chat history", async () => {
  const response = await createPaperChatResponse({
    request: createRequest({ message: "请详细解释" }),
    env: { PAPERS_BUCKET: createBucket(), ZHIPU_API_KEY: "test-key" },
    paperId: "A31",
    fetcher: async () => new Response(JSON.stringify({
      choices: [{ message: { content: "长".repeat(5001) } }],
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  });

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.reply.length, 4000);
  assert.equal(payload.reply.endsWith("…"), true);

  const followUp = await createPaperChatResponse({
    request: createRequest({
      message: "继续",
      history: [{ role: "assistant", content: payload.reply }],
    }),
    env: { PAPERS_BUCKET: createBucket(), ZHIPU_API_KEY: "test-key" },
    paperId: "A31",
    fetcher: async () => new Response(JSON.stringify({
      choices: [{ message: { content: "可以继续。" } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }),
  });

  assert.equal(followUp.status, 200);
});

test("createPaperChatResponse rejects missing key, empty message and missing markdown", async () => {
  const missingKey = await createPaperChatResponse({
    request: createRequest({ message: "hello" }),
    env: { PAPERS_BUCKET: createBucket() },
    paperId: "A31",
  });
  assert.equal(missingKey.status, 503);

  const emptyMessage = await createPaperChatResponse({
    request: createRequest({ message: "   " }),
    env: { PAPERS_BUCKET: createBucket(), ZHIPU_API_KEY: "test-key" },
    paperId: "A31",
  });
  assert.equal(emptyMessage.status, 400);

  const missingMarkdown = await createPaperChatResponse({
    request: createRequest({ message: "hello" }),
    env: { PAPERS_BUCKET: createBucket(), ZHIPU_API_KEY: "test-key" },
    paperId: "A99",
  });
  assert.equal(missingMarkdown.status, 404);
});

test("createPaperChatResponse rejects a request body larger than the byte limit", async () => {
  let upstreamCalls = 0;
  const response = await createPaperChatResponse({
    request: createRequest({ message: "x".repeat(64 * 1024) }),
    env: { PAPERS_BUCKET: createBucket(), ZHIPU_API_KEY: "test-key" },
    paperId: "A31",
    fetcher: async () => {
      upstreamCalls += 1;
      throw new Error("upstream must not be called");
    },
  });

  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: "Request body is too large" });
  assert.equal(upstreamCalls, 0);
});

test("Pages rejects requests declaring more than 64 KiB before reading storage or using quota", async () => {
  const request = createRequest({ message: "请总结" });
  request.headers.set("Content-Length", String(64 * 1024 + 1));
  let quotaCalls = 0;
  let bucketReads = 0;
  request.headers.set("CF-Connecting-IP", "192.0.2.18");
  const response = await createPaperChatResponse({
    request,
    env: {
      ZHIPU_API_KEY: "test-key",
      PAPERS_BUCKET: { async get() { bucketReads += 1; return null; } },
    },
    paperId: "A31",
    rateLimiter: {
      consume() {
        quotaCalls += 1;
        return { allowed: true };
      },
    },
  });

  assert.equal(response.status, 413);
  assert.equal(request.bodyUsed, false);
  assert.equal(quotaCalls, 0);
  assert.equal(bucketReads, 0);
});

test("createPaperChatResponse rejects browser-simple content types before storage or GLM work", async () => {
  let bucketReads = 0;
  let upstreamCalls = 0;
  const response = await createPaperChatResponse({
    request: new Request("https://example.test/api/papers/A31/chat", {
      method: "POST",
      headers: {
        "Content-Type": "text/plain",
        "Origin": "https://attacker.example",
        "Sec-Fetch-Site": "cross-site",
      },
      body: JSON.stringify({ message: "消耗一次模型调用" }),
    }),
    env: {
      ZHIPU_API_KEY: "test-key",
      PAPERS_BUCKET: {
        async get() {
          bucketReads += 1;
          return createBucket().get("markdown/A31.md");
        },
      },
    },
    paperId: "A31",
    fetcher: async () => {
      upstreamCalls += 1;
      throw new Error("upstream must not be called");
    },
  });

  assert.equal(response.status, 415);
  assert.deepEqual(await response.json(), { error: "Content-Type must be application/json" });
  assert.equal(bucketReads, 0);
  assert.equal(upstreamCalls, 0);
});

test("createPaperChatResponse rejects an overlong current message instead of truncating it", async () => {
  const response = await createPaperChatResponse({
    request: createRequest({ message: "x".repeat(2001) }),
    env: { PAPERS_BUCKET: createBucket(), ZHIPU_API_KEY: "test-key" },
    paperId: "A31",
    fetcher: async () => {
      throw new Error("upstream must not be called");
    },
  });

  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: "Message is too long" });
});

test("createPaperChatResponse rejects overlong retained history messages", async () => {
  const response = await createPaperChatResponse({
    request: createRequest({
      message: "继续",
      history: [{ role: "assistant", content: "x".repeat(4001) }],
    }),
    env: { PAPERS_BUCKET: createBucket(), ZHIPU_API_KEY: "test-key" },
    paperId: "A31",
    fetcher: async () => {
      throw new Error("upstream must not be called");
    },
  });

  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: "History message is too long" });
});

test("createPaperChatResponse aborts a slow GLM request and returns 504", async () => {
  const response = await createPaperChatResponse({
    request: createRequest({ message: "请总结" }),
    env: { PAPERS_BUCKET: createBucket(), ZHIPU_API_KEY: "test-key" },
    paperId: "A31",
    timeoutMs: 5,
    fetcher: async (_url, options) => new Promise((resolve, reject) => {
      const fallback = setTimeout(() => reject(new Error("fetch was not aborted")), 100);
      options.signal?.addEventListener("abort", () => {
        clearTimeout(fallback);
        reject(options.signal.reason || new DOMException("Aborted", "AbortError"));
      }, { once: true });
    }),
  });

  assert.equal(response.status, 504);
  assert.deepEqual(await response.json(), { error: "GLM request timed out" });
});

test("createPaperChatResponse converts upstream network failures into a bounded 502 response", async () => {
  const response = await createPaperChatResponse({
    request: createRequest({ message: "请总结" }),
    env: { PAPERS_BUCKET: createBucket(), ZHIPU_API_KEY: "test-key" },
    paperId: "A31",
    fetcher: async () => {
      throw new Error("socket failed");
    },
  });

  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "GLM request failed" });
});

test("createPaperChatResponse converts markdown storage failures into a bounded 503 response", async () => {
  let upstreamCalls = 0;
  const response = await createPaperChatResponse({
    request: createRequest({ message: "请总结" }),
    env: {
      ZHIPU_API_KEY: "test-key",
      PAPERS_BUCKET: {
        async get() {
          throw new Error("r2 timeout with internal details");
        },
      },
    },
    paperId: "A31",
    fetcher: async () => {
      upstreamCalls += 1;
      throw new Error("upstream must not be called");
    },
  });

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "Markdown storage request failed" });
  assert.equal(upstreamCalls, 0);
});

test("createPaperChatResponse converts markdown body read failures into a bounded 503 response", async () => {
  let upstreamCalls = 0;
  const response = await createPaperChatResponse({
    request: createRequest({ message: "请总结" }),
    env: {
      ZHIPU_API_KEY: "test-key",
      PAPERS_BUCKET: {
        async get() {
          return {
            size: 16,
            body: new ReadableStream(),
            async text() {
              throw new Error("object body became unavailable");
            },
          };
        },
      },
    },
    paperId: "A31",
    fetcher: async () => {
      upstreamCalls += 1;
      throw new Error("upstream must not be called");
    },
  });

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "Markdown storage request failed" });
  assert.equal(upstreamCalls, 0);
});

test("createPaperChatResponse applies the default per-client minute quota", async () => {
  let upstreamCalls = 0;
  let finalResponse;
  for (let index = 0; index < 31; index += 1) {
    finalResponse = await createPaperChatResponse({
      request: new Request("https://example.test/api/papers/A31/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": "203.0.113.88",
        },
        body: JSON.stringify({ message: "请总结" }),
      }),
      env: { PAPERS_BUCKET: createBucket(), ZHIPU_API_KEY: "test-key" },
      paperId: "A31",
      fetcher: async () => {
        upstreamCalls += 1;
        return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    });
  }

  assert.equal(finalResponse.status, 429);
  assert.equal(upstreamCalls, 30);
});

test("createPaperChatResponse returns 429 before storage or upstream work when rate limited", async () => {
  let bucketReads = 0;
  const bucket = createBucket();
  const response = await createPaperChatResponse({
    request: new Request("https://example.test/api/papers/A31/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": "192.0.2.44",
        "X-Forwarded-For": "198.51.100.1, 203.0.113.9",
      },
      body: JSON.stringify({ message: "请总结" }),
    }),
    env: {
      ZHIPU_API_KEY: "test-key",
      PAPERS_BUCKET: {
        async get(key) {
          bucketReads += 1;
          return bucket.get(key);
        },
      },
    },
    paperId: "A31",
    rateLimiter: {
      consume(clientId) {
        assert.equal(clientId, "192.0.2.44");
        return { allowed: false, retryAfterSeconds: 17 };
      },
    },
    fetcher: async () => {
      throw new Error("upstream must not be called");
    },
  });

  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "17");
  assert.deepEqual(await response.json(), { error: "Too many requests" });
  assert.equal(bucketReads, 0);
});

test("invalid requests do not consume the per-client GLM quota", async () => {
  let quotaCalls = 0;
  const response = await createPaperChatResponse({
    request: new Request("https://example.test/api/papers/A31/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": "192.0.2.45",
      },
      body: "not-json",
    }),
    env: { PAPERS_BUCKET: createBucket(), ZHIPU_API_KEY: "test-key" },
    paperId: "A31",
    rateLimiter: {
      consume() {
        quotaCalls += 1;
        return { allowed: true, retryAfterSeconds: 0 };
      },
    },
  });

  assert.equal(response.status, 400);
  assert.equal(quotaCalls, 0);
});

test("client-provided forwarding headers cannot set a quota key when the Pages address is absent", async () => {
  const keys = [];
  const response = await createPaperChatResponse({
    request: new Request("https://example.test/api/papers/A31/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.77",
      },
      body: JSON.stringify({ message: "请总结" }),
    }),
    env: { PAPERS_BUCKET: createBucket(), ZHIPU_API_KEY: "test-key" },
    paperId: "A31",
    fetcher: async () => Response.json({ choices: [{ message: { content: "ok" } }] }),
    rateLimiter: {
      consume(clientId) {
        keys.push(clientId);
        return { allowed: true, retryAfterSeconds: 0 };
      },
    },
  });

  assert.equal(response.status, 200);
  assert.deepEqual(keys, []);
});

test("Pages chat route only accepts POST", async () => {
  const rejected = await onRequest({
    request: createRequest(null, "GET"),
    env: { PAPERS_BUCKET: createBucket(), ZHIPU_API_KEY: "test-key" },
    params: { id: "A31" },
  });
  assert.equal(rejected.status, 405);
});

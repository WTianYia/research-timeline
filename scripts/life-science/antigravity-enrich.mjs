import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCSV } from "../../js/timeline-core.js";
import { extractStructuredResult } from "../generate-grok-insights.mjs";
import { abstractFromCompatibleMetadata, buildCitationEdges } from "./lib.mjs";

export const ANTIGRAVITY_MODEL = "gemini-3.1-pro-high";
export const ANTIGRAVITY_MODEL_LABEL = "Gemini 3.1 Pro (High)";

export function antigravityInputFingerprint(prompt) {
  return createHash("sha256").update(String(prompt), "utf8").digest("hex");
}

export function cachedAntigravityInsightMatches(cached, fingerprint) {
  return cached?.generated_by === ANTIGRAVITY_MODEL && cached?.input_fingerprint === fingerprint;
}

const innovationClasses = new Set(["核心创新", "显著扩展", "增量改进", "应用迁移", "证据不足"]);
const sourceModes = new Set(["fulltext", "abstract", "metadata-only"]);

export function compactPaperEvidence(markdown, maxChars = 14_000) {
  const text = String(markdown || "").replace(/\0/g, "").replace(/\r\n/g, "\n").trim();
  if (text.length <= maxChars) return text;
  const marker = "\n\n[... EVIDENCE OMITTED TO FIT ANTIGRAVITY CLI LIMIT ...]\n\n";
  const headLength = Math.max(1, Math.floor((maxChars - marker.length) * 0.62));
  const tailLength = Math.max(1, maxChars - marker.length - headLength);
  return `${text.slice(0, headLength)}${marker}${text.slice(-tailLength)}`;
}

function requireString(value, field) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`Missing ${field}`);
}

function requireArray(value, field) {
  if (!Array.isArray(value)) throw new Error(`Missing ${field}`);
}

export function validateAntigravityInsight(result, expectedId) {
  if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("Insight must be an object");
  if (result.id !== expectedId) throw new Error(`Insight ID ${result.id || "<missing>"}; expected ${expectedId}`);
  requireString(result.title_zh, "title_zh");
  if (!sourceModes.has(result.source_mode)) throw new Error(`Invalid source_mode for ${expectedId}`);
  requireString(result.overview?.one_sentence_contribution, "overview.one_sentence_contribution");
  requireString(result.overview?.research_problem, "overview.research_problem");
  requireString(result.overview?.core_method, "overview.core_method");
  requireArray(result.overview?.main_findings, "overview.main_findings");
  requireString(result.overview?.theoretical_guarantee, "overview.theoretical_guarantee");
  requireString(result.overview?.experiments_or_examples, "overview.experiments_or_examples");
  requireString(result.overview?.limitations, "overview.limitations");
  if (!innovationClasses.has(result.innovation?.classification)) throw new Error(`Invalid innovation.classification for ${expectedId}`);
  if (!Number.isInteger(result.innovation?.score) || result.innovation.score < 1 || result.innovation.score > 5) {
    throw new Error(`Invalid innovation.score for ${expectedId}`);
  }
  requireString(result.innovation?.verdict, "innovation.verdict");
  for (const field of ["inherited_foundations", "incremental_advances", "core_innovations", "implementation_or_experimental_changes", "comparison_basis"]) {
    requireArray(result.innovation?.[field], `innovation.${field}`);
  }
  requireString(result.innovation?.evidence_boundary, "innovation.evidence_boundary");
  if (typeof result.innovation?.confidence !== "number" || result.innovation.confidence < 0 || result.innovation.confidence > 1) {
    throw new Error(`Invalid innovation.confidence for ${expectedId}`);
  }
  requireString(result.lineage_position, "lineage_position");
  requireArray(result.keywords, "keywords");
  requireArray(result.relations, "relations");
  return result;
}

export function sanitizeAntigravityInsight(result, { sourceMode, candidateIds }) {
  const candidateSet = new Set(candidateIds || []);
  result.source_mode = sourceMode;
  result.relations = sourceMode === "metadata-only"
    ? []
    : (result.relations || []).filter((relation) => candidateSet.has(relation?.source_id));
  return result;
}

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const workDir = path.join(repoRoot, ".life-science-work");
const promptDir = path.join(workDir, "antigravity-prompts");
const resultDir = path.join(workDir, "antigravity-results");

function comparisonIdsFor(paper, papers, incomingByTarget) {
  const cited = incomingByTarget.get(paper.id) || [];
  const sameLane = papers
    .filter((candidate) => candidate.direction === paper.direction && Number(candidate.year) <= Number(paper.year) && candidate.id !== paper.id)
    .sort((a, b) => Number(b.year) - Number(a.year) || Number(b.importance) - Number(a.importance))
    .map((candidate) => candidate.id);
  return [...new Set([...cited, ...sameLane])].slice(0, 10);
}

export function comparisonMetadataText(id, paperById, metadataIndex, crossrefIndex, semanticIndex, directionById) {
  const paper = paperById.get(id);
  const meta = metadataIndex.papers[id]?.metadata || {};
  const abstract = abstractFromCompatibleMetadata(paper, metadataIndex.papers[id])
    || abstractFromCompatibleMetadata(paper, crossrefIndex.papers[id])
    || abstractFromCompatibleMetadata(paper, semanticIndex.papers[id])
    || "无可用摘要";
  return [
    `[${id}] ${paper?.year || ""} ${paper?.title || meta.title || ""}`,
    `作者：${paper?.authors || "未知"}`,
    `方向：${directionById.get(paper?.direction)?.label || paper?.direction || "未知"}`,
    `摘要：${String(abstract).slice(0, 700)}`,
  ].join("\n");
}

export async function sourceTextForPaper(paper, sourceById, metadataIndex, crossrefIndex, semanticIndex) {
  const source = sourceById[paper.id];
  if (source?.markdown) return { mode: "fulltext", text: await readFile(source.markdown, "utf8") };
  if (source?.text) return { mode: "fulltext", text: await readFile(source.text, "utf8") };
  const abstract = abstractFromCompatibleMetadata(paper, metadataIndex.papers[paper.id])
    || abstractFromCompatibleMetadata(paper, crossrefIndex.papers[paper.id])
    || abstractFromCompatibleMetadata(paper, semanticIndex.papers[paper.id])
    || "";
  if (abstract) return { mode: "abstract", text: abstract };
  return {
    mode: "metadata-only",
    text: `标题：${paper.title}\n作者：${paper.authors}\n期刊：${paper.journal}`,
  };
}

function buildPrompt({ paper, source, comparisonIds, comparisons, evidencePackets, directionLabel }) {
  let compactSource = compactPaperEvidence(source.text, 14_000);
  let prompt = `你是严谨的跨学科论文评审员。只依据下面证据，对一篇论文做中文结构化精读。不要联网，不要调用工具，不要读取其他文件，不得补写原文没有的实验、定理或结论。

必须返回一个 JSON 对象。允许外层遵守环境要求增加模型标识行和签名行，但 JSON 对象内部必须完整且可直接解析，不要使用 Markdown 代码块。

JSON 字段必须严格为：
{
  "id": "${paper.id}",
  "title_zh": "自然准确的中文标题",
  "source_mode": "${source.mode}",
  "overview": {
    "one_sentence_contribution": "一句话贡献",
    "research_problem": "研究问题",
    "core_method": "核心方法",
    "main_findings": ["主要发现"],
    "theoretical_guarantee": "理论保证；原文未提供则明确说明",
    "experiments_or_examples": "实验或案例；原文未提供则明确说明",
    "limitations": "局限与证据边界"
  },
  "innovation": {
    "classification": "核心创新|显著扩展|增量改进|应用迁移|证据不足 五选一",
    "score": 1到5的整数,
    "verdict": "相对前序工作的创新判断",
    "inherited_foundations": ["继承了什么"],
    "incremental_advances": ["增量新增了什么"],
    "core_innovations": ["核心创新点"],
    "implementation_or_experimental_changes": ["实现或实验变化"],
    "comparison_basis": ["比较依据，优先写候选 ID"],
    "evidence_boundary": "哪些是原文明确陈述，哪些仅可推断，哪些资料缺失",
    "confidence": 0到1的小数
  },
  "lineage_position": "该论文在研究谱系中的位置",
  "keywords": ["4到10个中文关键词"],
  "relations": [{"source_id":"候选前序ID","type":"method-inheritance|method-extension|model-extension|application-transfer|empirical-comparison|thematic-series 六选一","evidence":"目标论文中的明确依据","confidence":0到1的小数}]
}

硬性规则：
1. id 固定为 ${paper.id}，source_mode 固定为 ${source.mode}。
2. 创新性必须回答它是增量研究、显著扩展、核心创新还是应用迁移；写清相对什么工作、具体新增什么。
3. relations 只保留正文/摘要明确支持的方法继承、扩展、迁移、比较或同主题延续；普通参考文献引用不能单独成为关系。
4. source_id 只能从候选前序 ID 中选择，方向固定为前序 source_id → 当前 ${paper.id}。
5. source_mode 为 abstract 或 metadata-only 时必须降低结论强度；metadata-only 通常应判为证据不足。
6. 资料没有说明的内容统一写“现有证据未说明”，不得猜测。

目标论文元数据：
ID：${paper.id}
年份：${paper.year}
英文标题：${paper.title}
作者：${paper.authors}
期刊：${paper.journal}
研究方向：${directionLabel}
相关性：${paper.relevance}

候选前序文献：
${comparisons || "无"}

关系证据上下文：
${evidencePackets || "未定位到明确引用上下文；不得据此虚构谱系。"}

目标论文证据（${source.mode}）：
---BEGIN SOURCE---
${compactSource}
---END SOURCE---`;
  prompt = prompt.replace(/\0/g, "");
  if (prompt.length > 27_000) {
    compactSource = compactPaperEvidence(source.text, Math.max(2_000, 14_000 - (prompt.length - 26_000)));
    prompt = prompt.replace(/---BEGIN SOURCE---[\s\S]*---END SOURCE---$/, `---BEGIN SOURCE---\n${compactSource}\n---END SOURCE---`);
  }
  if (prompt.length > 28_000) throw new Error(`Prompt too long for Windows CLI: ${prompt.length}`);
  return prompt;
}

function runAntigravity(prompt, executable, timeout = "5m") {
  return new Promise((resolve, reject) => {
    const args = ["--model", ANTIGRAVITY_MODEL, "--print-timeout", timeout, "--print", prompt];
    const child = spawn(executable, args, { cwd: repoRoot, windowsHide: true });
    const stdoutChunks = [];
    const stderrChunks = [];
    child.stdout.on("data", (chunk) => { stdoutChunks.push(Buffer.from(chunk)); });
    child.stderr.on("data", (chunk) => { stderrChunks.push(Buffer.from(chunk)); });
    child.on("error", reject);
    child.on("close", (code) => {
      const stdout = Buffer.concat(stdoutChunks).toString("utf8");
      const stderr = Buffer.concat(stderrChunks).toString("utf8");
      if (code === 0 && stdout.trim()) resolve(stdout);
      else reject(new Error(`Antigravity exited ${code}; stdout=${stdout.slice(-500)} stderr=${stderr.slice(-1000)}`));
    });
  });
}

async function main() {
  const executable = process.env.ANTIGRAVITY_BIN || "C:/Users/33084/AppData/Local/agy/bin/agy.exe";
  const sourceIndex = JSON.parse(await readFile(path.join(workDir, "source-index.local.json"), "utf8"));
  const metadataIndex = JSON.parse(await readFile(path.join(repoRoot, "data/life-science/source-metadata.json"), "utf8"));
  let crossrefIndex = { papers: {} };
  try { crossrefIndex = JSON.parse(await readFile(path.join(repoRoot, "data/life-science/source-metadata-crossref.json"), "utf8")); } catch { /* optional */ }
  let semanticIndex = { papers: {} };
  try { semanticIndex = JSON.parse(await readFile(path.join(repoRoot, "data/life-science/source-metadata-semantic-scholar.json"), "utf8")); } catch { /* optional */ }
  let relationEvidence = { evidence: {} };
  try { relationEvidence = JSON.parse(await readFile(path.join(workDir, "relation-evidence.local.json"), "utf8")); } catch { /* optional */ }
  const papers = parseCSV(await readFile(path.join(repoRoot, "data/life-science/papers.csv"), "utf8"));
  const directions = JSON.parse(await readFile(path.join(repoRoot, "data/life-science/directions.json"), "utf8"));
  const paperById = new Map(papers.map((paper) => [paper.id, paper]));
  const directionById = new Map(directions.map((direction) => [direction.id, direction]));
  const citationEdges = buildCitationEdges(metadataIndex.papers, papers);
  const incomingByTarget = new Map();
  for (const edge of citationEdges) {
    if (!incomingByTarget.has(edge.target)) incomingByTarget.set(edge.target, []);
    incomingByTarget.get(edge.target).push(edge.source);
  }
  const requestedIds = process.argv.find((arg) => arg.startsWith("--ids="))?.slice(6).split(",").filter(Boolean);
  const limit = Number(process.argv.find((arg) => arg.startsWith("--limit="))?.slice(8) || 0);
  const concurrency = Math.max(1, Number(process.argv.find((arg) => arg.startsWith("--concurrency="))?.slice(14) || 2));
  const force = process.argv.includes("--force");
  let selected = requestedIds?.length ? papers.filter((paper) => requestedIds.includes(paper.id)) : papers;
  if (limit > 0) selected = selected.slice(0, limit);
  if (process.argv.includes("--reverse")) selected = [...selected].reverse();
  await mkdir(promptDir, { recursive: true });
  await mkdir(resultDir, { recursive: true });

  let nextIndex = 0;
  let completed = 0;
  const failures = [];

  async function processPaper(paper, index) {
    const resultPath = path.join(resultDir, `${paper.id}.json`);
    const source = await sourceTextForPaper(paper, sourceIndex.matches || {}, metadataIndex, crossrefIndex, semanticIndex);
    const comparisonIds = comparisonIdsFor(paper, papers, incomingByTarget);
    const comparisons = comparisonIds
      .map((id) => comparisonMetadataText(id, paperById, metadataIndex, crossrefIndex, semanticIndex, directionById))
      .join("\n\n");
    const evidencePackets = (relationEvidence.evidence?.[paper.id] || [])
      .filter((item) => comparisonIds.includes(item.source) && item.context)
      .map((item) => `[${item.source}] ${item.evidenceKind}\n${String(item.context).slice(0, 700)}`)
      .join("\n\n");
    const prompt = buildPrompt({
      paper,
      source,
      comparisonIds,
      comparisons,
      evidencePackets,
      directionLabel: directionById.get(paper.direction)?.label || paper.direction,
    });
    const inputFingerprint = antigravityInputFingerprint(prompt);
    if (!force) {
      try {
        const cached = validateAntigravityInsight(JSON.parse(await readFile(resultPath, "utf8")), paper.id);
        if (!cachedAntigravityInsightMatches(cached, inputFingerprint)) throw new Error("stale Antigravity cache");
        sanitizeAntigravityInsight(cached, { sourceMode: source.mode, candidateIds: comparisonIds });
        await writeFile(resultPath, `${JSON.stringify(cached, null, 2)}\n`, "utf8");
        completed += 1;
        console.log(`Antigravity ${completed}/${selected.length} ${paper.id} cached`);
        return;
      } catch { /* generate */ }
    }
    await writeFile(path.join(promptDir, `${paper.id}.md`), prompt, "utf8");
    const output = await runAntigravity(prompt, executable);
    const result = sanitizeAntigravityInsight(
      validateAntigravityInsight(extractStructuredResult(output), paper.id),
      { sourceMode: source.mode, candidateIds: comparisonIds },
    );
    result.generated_by = ANTIGRAVITY_MODEL;
    result.input_fingerprint = inputFingerprint;
    result.generated_at = new Date().toISOString();
    await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
    completed += 1;
    console.log(`Antigravity ${completed}/${selected.length} ${paper.id} ${source.mode} prompt=${prompt.length}`);
  }

  async function worker() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= selected.length) return;
      const paper = selected[index];
      try {
        await processPaper(paper, index);
      } catch (error) {
        failures.push({ id: paper.id, error: error.message });
        console.error(`Antigravity FAILED ${paper.id}: ${error.message}`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, selected.length) }, () => worker()));
  if (failures.length) {
    await writeFile(path.join(workDir, "antigravity-failures.json"), `${JSON.stringify({ model: ANTIGRAVITY_MODEL, failures }, null, 2)}\n`, "utf8");
    throw new Error(`Antigravity failures: ${failures.length}/${selected.length}; ${failures.slice(0, 10).map((item) => item.id).join(", ")}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}

import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCSV } from "../../js/timeline-core.js";
import { extractStructuredResult } from "../generate-grok-insights.mjs";
import { abstractFromCompatibleMetadata, buildCitationEdges } from "./lib.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const workDir = path.join(repoRoot, ".life-science-work");
const promptDir = path.join(workDir, "grok-prompts");
const resultDir = path.join(workDir, "grok-results");
const sourceIndex = JSON.parse(await readFile(path.join(workDir, "source-index.local.json"), "utf8"));
const metadataIndex = JSON.parse(await readFile(path.join(repoRoot, "data/life-science/source-metadata.json"), "utf8"));
let crossrefIndex = { papers: {} };
try { crossrefIndex = JSON.parse(await readFile(path.join(repoRoot, "data/life-science/source-metadata-crossref.json"), "utf8")); } catch { /* optional */ }
let semanticIndex = { papers: {} };
try { semanticIndex = JSON.parse(await readFile(path.join(repoRoot, "data/life-science/source-metadata-semantic-scholar.json"), "utf8")); } catch { /* optional */ }
const papers = parseCSV(await readFile(path.join(repoRoot, "data/life-science/papers.csv"), "utf8"));
const directions = JSON.parse(await readFile(path.join(repoRoot, "data/life-science/directions.json"), "utf8"));
const paperById = new Map(papers.map((paper) => [paper.id, paper]));
const sourceById = sourceIndex.matches || {};
let relationEvidence = { evidence: {} };
try { relationEvidence = JSON.parse(await readFile(path.join(workDir, "relation-evidence.local.json"), "utf8")); } catch { /* optional */ }
const directionById = new Map(directions.map((direction) => [direction.id, direction]));
const citationEdges = buildCitationEdges(metadataIndex.papers, papers);
const incomingByTarget = new Map();
for (const edge of citationEdges) {
  if (!incomingByTarget.has(edge.target)) incomingByTarget.set(edge.target, []);
  incomingByTarget.get(edge.target).push(edge.source);
}

const grokPath = process.env.GROK_BIN || "C:/Users/33084/.grok/bin/grok.exe";
const requestedIds = process.argv.find((arg) => arg.startsWith("--ids="))?.slice(6).split(",").filter(Boolean);
const limit = Number(process.argv.find((arg) => arg.startsWith("--limit="))?.slice(8) || 0);
const force = process.argv.includes("--force");

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "title_zh", "source_mode", "overview", "innovation", "lineage_position", "keywords", "relations"],
  properties: {
    id: { type: "string" },
    title_zh: { type: "string" },
    source_mode: { enum: ["fulltext", "abstract", "metadata-only"] },
    overview: {
      type: "object",
      additionalProperties: false,
      required: ["one_sentence_contribution", "research_problem", "core_method", "main_findings", "theoretical_guarantee", "experiments_or_examples", "limitations"],
      properties: {
        one_sentence_contribution: { type: "string" },
        research_problem: { type: "string" },
        core_method: { type: "string" },
        main_findings: { type: "array", items: { type: "string" } },
        theoretical_guarantee: { type: "string" },
        experiments_or_examples: { type: "string" },
        limitations: { type: "string" },
      },
    },
    innovation: {
      type: "object",
      additionalProperties: false,
      required: ["classification", "score", "verdict", "inherited_foundations", "incremental_advances", "core_innovations", "implementation_or_experimental_changes", "comparison_basis", "evidence_boundary", "confidence"],
      properties: {
        classification: { enum: ["核心创新", "显著扩展", "增量改进", "应用迁移", "证据不足"] },
        score: { type: "integer", minimum: 1, maximum: 5 },
        verdict: { type: "string" },
        inherited_foundations: { type: "array", items: { type: "string" } },
        incremental_advances: { type: "array", items: { type: "string" } },
        core_innovations: { type: "array", items: { type: "string" } },
        implementation_or_experimental_changes: { type: "array", items: { type: "string" } },
        comparison_basis: { type: "array", items: { type: "string" } },
        evidence_boundary: { type: "string" },
        confidence: { type: "number", minimum: 0, maximum: 1 },
      },
    },
    lineage_position: { type: "string" },
    keywords: { type: "array", items: { type: "string" } },
    relations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["source_id", "type", "evidence", "confidence"],
        properties: {
          source_id: { type: "string" },
          type: { enum: ["method-inheritance", "method-extension", "model-extension", "application-transfer", "empirical-comparison", "thematic-series"] },
          evidence: { type: "string" },
          confidence: { type: "number", minimum: 0, maximum: 1 },
        },
      },
    },
  },
};

function comparisonIdsFor(paper) {
  const cited = incomingByTarget.get(paper.id) || [];
  const sameLane = papers
    .filter((candidate) => candidate.direction === paper.direction && Number(candidate.year) <= Number(paper.year) && candidate.id !== paper.id)
    .sort((a, b) => Number(b.year) - Number(a.year) || Number(b.importance) - Number(a.importance))
    .map((candidate) => candidate.id);
  return [...new Set([...cited, ...sameLane])].slice(0, 12);
}

function metadataText(id) {
  const paper = paperById.get(id);
  const meta = metadataIndex.papers[id]?.metadata || {};
  const abstract = abstractFromCompatibleMetadata(paper, metadataIndex.papers[id])
    || abstractFromCompatibleMetadata(paper, crossrefIndex.papers[id])
    || abstractFromCompatibleMetadata(paper, semanticIndex.papers[id])
    || paper?.summary
    || "无可用摘要";
  return [
    `[${id}] ${paper?.year || ""} ${paper?.title || meta.title || ""}`,
    `作者：${paper?.authors || "未知"}`,
    `方向：${directionById.get(paper?.direction)?.label || paper?.direction || "未知"}`,
    `摘要：${abstract}`,
  ].join("\n");
}

async function sourceTextFor(paper) {
  const source = sourceById[paper.id];
  if (source?.markdown) return { mode: "fulltext", text: await readFile(source.markdown, "utf8") };
  if (source?.text) return { mode: "fulltext", text: await readFile(source.text, "utf8") };
  const abstract = abstractFromCompatibleMetadata(paper, metadataIndex.papers[paper.id])
    || abstractFromCompatibleMetadata(paper, crossrefIndex.papers[paper.id])
    || abstractFromCompatibleMetadata(paper, semanticIndex.papers[paper.id])
    || "";
  if (abstract) return { mode: "abstract", text: abstract };
  return { mode: "metadata-only", text: `标题：${paper.title}\n作者：${paper.authors}\n期刊：${paper.journal}\n关键词：${paper.keywords}` };
}

function buildPrompt(paper, source, comparisonIds) {
  const comparisons = comparisonIds.map(metadataText).join("\n\n");
  const evidencePackets = (relationEvidence.evidence?.[paper.id] || [])
    .filter((item) => comparisonIds.includes(item.source) && item.context)
    .map((item) => `[${item.source}] ${item.evidenceKind}\n${item.context}`)
    .join("\n\n");
  return `你是严谨的跨学科论文评审员。请只依据下方提供的目标论文证据和候选前序文献，输出符合 JSON Schema 的中文结构化精读结果。\n\n硬性规则：\n1. id 必须是 ${paper.id}，source_mode 必须是 ${source.mode}。\n2. title_zh 是准确、自然的中文标题。\n3. 必须区分论文明确陈述、可由方法推断的信息和资料缺失；不得补写原文没有的实验、定理或结论。\n4. 创新性需回答：是增量研究、显著扩展、核心创新还是应用迁移；说明相对什么前序工作，具体新增了什么。\n5. 只有目标论文正文/摘要明确体现方法继承、扩展、迁移、比较或同主题延续时，才能输出 relations；source_id 只能从候选前序 ID 中选择，evidence 必须指出原文依据或明确的方法对应。普通参考文献引用不进入 relations。\n6. relation evidence 标记为 reference-only 只证明参考文献表中出现，不能单独证明继承或扩展；必须结合目标正文的方法描述。\n7. source_mode 为 abstract 或 metadata-only 时，证据边界必须降低结论强度；metadata-only 通常分类为证据不足，除非标题和元数据足以确认应用迁移。\n8. 关系方向固定为 source_id（前序）→${paper.id}（当前论文）。\n\n目标论文元数据：\nID：${paper.id}\n年份：${paper.year}\n英文标题：${paper.title}\n作者：${paper.authors}\n期刊：${paper.journal}\n研究方向：${directionById.get(paper.direction)?.label || paper.direction}\n相关性：${paper.relevance}\n\n候选前序文献：\n${comparisons || "无"}\n\n关系证据上下文：\n${evidencePackets || "未定位到明确引用上下文；不得据此虚构谱系。"}\n\n目标论文证据（${source.mode}）：\n---BEGIN SOURCE---\n${source.text}\n---END SOURCE---`;
}

function runGrok(promptPath) {
  return new Promise((resolve, reject) => {
    const args = [
      "--prompt-file", promptPath,
      "--model", "grok-4.5",
      "--json-schema", JSON.stringify(schema),
      "--output-format", "json",
      "--disable-web-search",
      "--no-subagents",
      "--max-turns", "1",
      "--always-approve",
    ];
    const child = spawn(grokPath, args, { cwd: repoRoot, windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve(stdout) : reject(new Error(`Grok exited ${code}: ${stderr || stdout}`)));
  });
}

function parseGrokOutput(output) {
  return extractStructuredResult(output);
}

await mkdir(promptDir, { recursive: true });
await mkdir(resultDir, { recursive: true });
let selected = requestedIds?.length ? papers.filter((paper) => requestedIds.includes(paper.id)) : papers;
if (limit > 0) selected = selected.slice(0, limit);

for (let index = 0; index < selected.length; index += 1) {
  const paper = selected[index];
  const resultPath = path.join(resultDir, `${paper.id}.json`);
  if (!force) {
    try {
      JSON.parse(await readFile(resultPath, "utf8"));
      console.log(`Grok ${index + 1}/${selected.length} ${paper.id} cached`);
      continue;
    } catch { /* generate */ }
  }
  const source = await sourceTextFor(paper);
  const prompt = buildPrompt(paper, source, comparisonIdsFor(paper));
  const promptPath = path.join(promptDir, `${paper.id}.md`);
  await writeFile(promptPath, prompt, "utf8");
  const output = await runGrok(promptPath);
  const result = parseGrokOutput(output);
  result.generated_by = "grok-4.5";
  result.generated_at = new Date().toISOString();
  await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  console.log(`Grok ${index + 1}/${selected.length} ${paper.id} ${source.mode}`);
}

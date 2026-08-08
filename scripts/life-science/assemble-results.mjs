import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCSV } from "../../js/timeline-core.js";
import { classifyAntigravityResult, collectTypedRelations, serializeCSVRows } from "./lib.mjs";
import { ANTIGRAVITY_MODEL } from "./antigravity-enrich.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const dataDir = path.join(repoRoot, "data", "life-science");
const resultDir = path.join(repoRoot, ".life-science-work", "antigravity-results");
const allowPartial = process.argv.includes("--allow-partial");
const usePublishedInsights = process.argv.includes("--published-insights");
const papersPath = path.join(dataDir, "papers.csv");
const papers = parseCSV(await readFile(papersPath, "utf8"));
const relationCuration = JSON.parse(await readFile(path.join(dataDir, "relation-curation.json"), "utf8"));
const paperIds = new Set(papers.map((paper) => paper.id));
const insights = usePublishedInsights
  ? JSON.parse(await readFile(path.join(dataDir, "paper-insights.json"), "utf8"))
  : {};
const ignoredOrphanResults = [];
if (!usePublishedInsights) {
  for (const entry of await readdir(resultDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const result = JSON.parse(await readFile(path.join(resultDir, entry.name), "utf8"));
    const cacheState = classifyAntigravityResult(result, { paperIds, model: ANTIGRAVITY_MODEL });
    if (cacheState === "orphan") {
      ignoredOrphanResults.push(result.id || entry.name);
      continue;
    }
    if (cacheState === "stale") throw new Error(`Stale insight result: ${result.id}`);
    if (!result.overview?.one_sentence_contribution || !result.innovation?.classification || !result.title_zh) {
      throw new Error(`Incomplete insight: ${result.id}`);
    }
    insights[result.id] = result;
  }
}
const missing = papers.map((paper) => paper.id).filter((id) => !insights[id]);
if (missing.length && !allowPartial) {
  throw new Error(`Antigravity results incomplete: ${Object.keys(insights).length}/${papers.length}; missing ${missing.slice(0, 20).join(", ")}${missing.length > 20 ? "…" : ""}`);
}

const { relations, rejected } = collectTypedRelations(insights, papers, relationCuration);
const parentsByTarget = new Map();
for (const relation of relations) {
  if (!parentsByTarget.has(relation.target)) parentsByTarget.set(relation.target, []);
  parentsByTarget.get(relation.target).push(relation.source);
}
const enrichedPapers = papers.map((paper) => {
  const insight = insights[paper.id];
  if (!insight) return { ...paper, parent_id: "" };
  return {
    ...paper,
    summary: insight.overview.one_sentence_contribution,
    keywords: insight.keywords?.length ? insight.keywords.join(",") : paper.keywords,
    parent_id: (parentsByTarget.get(paper.id) || []).join("|"),
  };
});
const titles = Object.fromEntries(Object.entries(insights).map(([id, insight]) => [id, insight.title_zh]));
const headers = Object.keys(papers[0]);

await writeFile(path.join(dataDir, "paper-insights.json"), `${JSON.stringify(insights, null, 2)}\n`, "utf8");
await writeFile(path.join(dataDir, "paper-titles-zh.json"), `${JSON.stringify({
  model: ANTIGRAVITY_MODEL,
  generatedAt: new Date().toISOString(),
  titles,
}, null, 2)}\n`, "utf8");
await writeFile(path.join(dataDir, "relations.json"), `${JSON.stringify({
  schemaVersion: 1,
  generatedBy: `${ANTIGRAVITY_MODEL}+rule-audit`,
  generatedAt: new Date().toISOString(),
  relations,
}, null, 2)}\n`, "utf8");
await writeFile(path.join(dataDir, "relation-audit.json"), `${JSON.stringify({
  schemaVersion: 1,
  accepted: relations.length,
  rejected: rejected.length,
  rejectedRelations: rejected,
}, null, 2)}\n`, "utf8");
await writeFile(papersPath, serializeCSVRows(enrichedPapers, headers), "utf8");
console.log(JSON.stringify({
  papers: papers.length,
  insights: Object.keys(insights).length,
  missing,
  ignoredOrphanResults,
  relations: relations.length,
  rejectedRelations: rejected.length,
}, null, 2));

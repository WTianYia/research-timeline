import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCSV } from "../../js/timeline-core.js";
import { buildCitationEdges } from "./lib.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const dataDir = path.join(repoRoot, "data", "life-science");
const metadata = JSON.parse(await readFile(path.join(dataDir, "source-metadata.json"), "utf8"));
const papers = parseCSV(await readFile(path.join(dataDir, "papers.csv"), "utf8"));
const paperById = new Map(papers.map((paper) => [paper.id, paper]));
const edges = buildCitationEdges(metadata.papers, papers);
const grouped = {};
for (const { source, target } of edges) {
  if (!grouped[target]) grouped[target] = [];
  grouped[target].push(source);
}
const anomalies = edges.filter(({ source, target }) => (
  Number(paperById.get(source)?.year) > Number(paperById.get(target)?.year)
)).map(({ source, target }) => ({
  source,
  sourceYear: Number(paperById.get(source)?.year),
  target,
  targetYear: Number(paperById.get(target)?.year),
  note: "可能由在线优先发表、预印本版本或元数据年份差异造成；仅保留为原始引用，不作为谱系线。",
}));

await writeFile(path.join(dataDir, "citations.json"), `${JSON.stringify(grouped, null, 2)}\n`, "utf8");
await writeFile(path.join(dataDir, "citation-audit.json"), `${JSON.stringify({
  schemaVersion: 1,
  provider: "OpenAlex",
  generatedAt: new Date().toISOString(),
  totals: { edges: edges.length, citingPapers: Object.keys(grouped).length, chronologicalAnomalies: anomalies.length },
  anomalies,
}, null, 2)}\n`, "utf8");
console.log(JSON.stringify({ edges: edges.length, citingPapers: Object.keys(grouped).length, anomalies: anomalies.length }, null, 2));

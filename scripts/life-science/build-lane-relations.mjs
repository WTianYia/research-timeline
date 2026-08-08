import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCSV } from "../../js/timeline-core.js";
import { buildLaneRelationGraph } from "./lib.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const dataDir = path.join(repoRoot, "data", "life-science");
const directions = JSON.parse(await readFile(path.join(dataDir, "directions.json"), "utf8"));
const papers = parseCSV(await readFile(path.join(dataDir, "papers.csv"), "utf8"));
const citations = JSON.parse(await readFile(path.join(dataDir, "citations.json"), "utf8"));
const typed = JSON.parse(await readFile(path.join(dataDir, "relations.json"), "utf8"));
const graph = buildLaneRelationGraph({ directions, papers, citations, relations: typed.relations || [] });
const output = {
  generated: new Date().toISOString(),
  note: "边粗细为 OpenAlex 语料库内跨泳道引用；coauthored 为 bridge_lanes 标注的跨方向成果数；methodFlow 仅来自通过证据审计的论文级谱系，不由方向标签推断。",
  ...graph,
};
await writeFile(path.join(dataDir, "lane-relations.json"), `${JSON.stringify(output, null, 2)}\n`, "utf8");
console.log(JSON.stringify({ nodes: graph.nodes.length, edges: graph.edges.length, citations: graph.edges.reduce((sum, edge) => sum + edge.citations, 0), coauthored: graph.edges.reduce((sum, edge) => sum + edge.coauthored, 0), methodFlows: graph.edges.filter((edge) => edge.methodFlow).length }, null, 2));

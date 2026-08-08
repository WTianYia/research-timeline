import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCSV } from "../../js/timeline-core.js";
import { buildCitationEdges, extractMentionContext } from "./lib.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const dataDir = path.join(repoRoot, "data", "life-science");
const workDir = path.join(repoRoot, ".life-science-work");
const sourceIndex = JSON.parse(await readFile(path.join(workDir, "source-index.local.json"), "utf8"));
const metadata = JSON.parse(await readFile(path.join(dataDir, "source-metadata.json"), "utf8"));
const papers = parseCSV(await readFile(path.join(dataDir, "papers.csv"), "utf8"));
const paperById = new Map(papers.map((paper) => [paper.id, paper]));
const edges = buildCitationEdges(metadata.papers, papers);
const edgesByTarget = new Map();
for (const edge of edges) {
  if (!edgesByTarget.has(edge.target)) edgesByTarget.set(edge.target, []);
  edgesByTarget.get(edge.target).push(edge);
}

const evidence = {};
let fulltextTargets = 0;
let narrativeMentions = 0;
let referenceOnlyMentions = 0;
let noMention = 0;
for (const [target, targetEdges] of edgesByTarget) {
  const source = sourceIndex.matches?.[target];
  const textPath = source?.markdown || source?.text;
  if (!textPath) continue;
  const text = await readFile(textPath, "utf8");
  fulltextTargets += 1;
  evidence[target] = targetEdges.map((edge) => {
    const sourcePaper = paperById.get(edge.source);
    const context = extractMentionContext(text, { title: sourcePaper?.title, doi: sourcePaper?.doi });
    const narrative = context && /\b(extend|build on|based on|unlike|different from|improve|generalize|adopt|apply|compare|inspired by)\b/iu.test(context);
    const evidenceKind = narrative ? "narrative" : (context ? "reference-only" : "not-located");
    if (evidenceKind === "narrative") narrativeMentions += 1;
    else if (evidenceKind === "reference-only") referenceOnlyMentions += 1;
    else noMention += 1;
    return {
      source: edge.source,
      target,
      sourceYear: Number(sourcePaper?.year),
      sourceTitle: sourcePaper?.title || "",
      evidenceKind,
      context,
    };
  });
}

const generatedAt = new Date().toISOString();
await writeFile(path.join(workDir, "relation-evidence.local.json"), `${JSON.stringify({ schemaVersion: 1, generatedAt, evidence }, null, 2)}\n`, "utf8");
await writeFile(path.join(dataDir, "relation-evidence-audit.json"), `${JSON.stringify({
  schemaVersion: 1,
  generatedAt,
  totals: {
    citationEdges: edges.length,
    fulltextTargets,
    narrativeMentions,
    referenceOnlyMentions,
    noMention,
  },
  note: "上下文仅用于模型判型；普通参考文献条目不会自动转为研究谱系。",
}, null, 2)}\n`, "utf8");
console.log(JSON.stringify({ citationEdges: edges.length, fulltextTargets, narrativeMentions, referenceOnlyMentions, noMention }, null, 2));

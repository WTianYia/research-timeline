import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCSV } from "../../js/timeline-core.js";
import { deriveCenterMembers, mergeBibliographicMetadata, normalizeTitle, serializeCSVRows } from "./lib.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const dataDir = path.join(repoRoot, "data", "life-science");
const papersPath = path.join(dataDir, "papers.csv");
const papers = parseCSV(await readFile(papersPath, "utf8"));
const metadata = JSON.parse(await readFile(path.join(dataDir, "source-metadata.json"), "utf8"));
const coverage = JSON.parse(await readFile(path.join(dataDir, "source-coverage.json"), "utf8"));
const corpusOverrides = JSON.parse(await readFile(path.join(dataDir, "corpus-audit-overrides.json"), "utf8"));
const headers = [...Object.keys(papers[0])];
if (!headers.includes("center_members")) headers.push("center_members");
const titleMismatches = [];
const yearMismatches = [];
const missingAuthors = [];
let expandedAuthors = 0;
let multiMemberPapers = 0;

const enriched = papers.map((paper) => {
  const record = metadata.papers[paper.id];
  const openAlex = record?.metadata || {};
  if (["matched", "curated"].includes(record?.status)) {
    if (openAlex.title && normalizeTitle(openAlex.title) !== normalizeTitle(paper.title)) {
      titleMismatches.push({ id: paper.id, timeline: paper.title, openAlex: openAlex.title, matchMode: record.matchMode });
    }
    if (openAlex.year && Number(openAlex.year) !== Number(paper.year)) {
      yearMismatches.push({ id: paper.id, timeline: Number(paper.year), openAlex: Number(openAlex.year), matchMode: record.matchMode });
    }
  }
  const result = mergeBibliographicMetadata(paper, record, corpusOverrides.fieldOverrides?.[paper.id]);
  if (result.authors !== paper.authors) expandedAuthors += 1;
  if (!openAlex.authors?.length) missingAuthors.push(paper.id);
  const centerMembers = deriveCenterMembers(result.authors, paper.center_members || coverage.sources?.[paper.id]?.member || "");
  if (centerMembers.length > 1) multiMemberPapers += 1;
  return { ...result, center_members: centerMembers.join("|") };
});

await writeFile(papersPath, serializeCSVRows(enriched, headers), "utf8");
await writeFile(path.join(dataDir, "bibliography-audit.json"), `${JSON.stringify({
  schemaVersion: 1,
  provider: "OpenAlex",
  generatedAt: new Date().toISOString(),
  totals: {
    papers: papers.length,
    expandedAuthors,
    missingAuthors: missingAuthors.length,
    titleMismatches: titleMismatches.length,
    yearMismatches: yearMismatches.length,
    multiMemberPapers,
  },
  titleMismatches,
  yearMismatches,
  missingAuthors,
  note: "作者列表只在精确题名一致的 OpenAlex 结果或权威来源人工校订记录中补全；题名和年份差异仅审计，不自动覆盖主时间轴。",
}, null, 2)}\n`, "utf8");
console.log(JSON.stringify({ papers: papers.length, expandedAuthors, missingAuthors: missingAuthors.length, titleMismatches: titleMismatches.length, yearMismatches: yearMismatches.length, multiMemberPapers }, null, 2));

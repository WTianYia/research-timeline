import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCSV } from "../../js/timeline-core.js";
import { abstractFromCompatibleMetadata, applySourceIntegrityOverrides, matchLocalSources, titleFromSourcePdf } from "./lib.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");

function readArgument(name, fallback) {
  const prefix = `--${name}=`;
  const argument = process.argv.find((value) => value.startsWith(prefix));
  return argument ? argument.slice(prefix.length) : fallback;
}

const corpusRoot = path.resolve(readArgument(
  "corpus-root",
  "C:/Users/33084/Desktop/生命科学与智能",
));
const statusPath = path.join(corpusRoot, "文献MD", "_MinerU解析状态.json");
const papersPath = path.join(repoRoot, "data", "life-science", "papers.csv");
const publicPath = path.join(repoRoot, "data", "life-science", "source-coverage.json");
const privateDir = path.join(repoRoot, ".life-science-work");
const privatePath = path.join(privateDir, "source-index.local.json");
const openAccessPath = path.join(privateDir, "open-access", "index.json");
const openAlexPath = path.join(repoRoot, "data", "life-science", "source-metadata.json");
const crossrefPath = path.join(repoRoot, "data", "life-science", "source-metadata-crossref.json");
const semanticPath = path.join(repoRoot, "data", "life-science", "source-metadata-semantic-scholar.json");
const integrityOverridesPath = path.join(repoRoot, "data", "life-science", "source-integrity-overrides.json");

async function readOptionalJson(filePath, fallback) {
  try { return JSON.parse(await readFile(filePath, "utf8")); } catch { return fallback; }
}

const papers = parseCSV(await readFile(papersPath, "utf8"));
const status = JSON.parse(await readFile(statusPath, "utf8"));
const records = Object.values(status.papers || {}).filter((record) => (
  record.state === "downloaded" && record.source_pdf && record.markdown
));
const integrityOverrides = await readOptionalJson(integrityOverridesPath, { exclusions: {} });
const { matches, unmatchedPaperIds, unusedRecordTitles, excludedPaperIds, reassignedPaperIds } = applySourceIntegrityOverrides(
  matchLocalSources(papers, records),
  integrityOverrides,
  records,
);
const paperById = new Map(papers.map((paper) => [paper.id, paper]));
const openAccess = await readOptionalJson(openAccessPath, { records: {} });
const openAlex = await readOptionalJson(openAlexPath, { papers: {} });
const crossref = await readOptionalJson(crossrefPath, { papers: {} });
const semantic = await readOptionalJson(semanticPath, { papers: {} });
const openAccessMatches = Object.fromEntries(Object.entries(openAccess.records || {}).filter(([id, record]) => (
  record.status === "ready" && unmatchedPaperIds.includes(id)
)));

const sources = Object.fromEntries(Object.entries(matches).map(([id, source]) => [id, {
  member: paperById.get(id)?.center_members || source.member,
  relevance: source.relevance,
  evidenceMode: "fulltext",
  hasPdf: true,
  hasMarkdown: true,
  sourceTitle: paperById.get(id)?.title || "",
}]));
for (const id of unmatchedPaperIds) {
  const paper = paperById.get(id);
  const oa = openAccessMatches[id];
  const hasAbstract = Boolean(
    abstractFromCompatibleMetadata(paper, openAlex.papers?.[id])
    || abstractFromCompatibleMetadata(paper, crossref.papers?.[id])
    || abstractFromCompatibleMetadata(paper, semantic.papers?.[id])
  );
  sources[id] = {
    member: paper?.center_members || String(paper?.authors || "").split("（")[0].trim(),
    relevance: paper?.relevance || "",
    evidenceMode: oa ? "open-access-fulltext" : (hasAbstract ? "abstract" : (paper?.doi ? "doi-metadata" : "bibliographic-metadata")),
    hasPdf: Boolean(oa),
    hasMarkdown: false,
    sourceTitle: paper?.title || "",
  };
}

const publicIndex = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  totals: {
    papers: papers.length,
    fulltext: Object.keys(matches).length + Object.keys(openAccessMatches).length,
    localFulltext: Object.keys(matches).length,
    openAccessFulltext: Object.keys(openAccessMatches).length,
    metadataOnly: unmatchedPaperIds.length - Object.keys(openAccessMatches).length,
    unusedLocalRecords: unusedRecordTitles.length,
    excludedMislabeledLocalSources: excludedPaperIds.length,
    reassignedVerifiedVersions: reassignedPaperIds.length,
  },
  sources,
};
const privateIndex = {
  schemaVersion: 1,
  corpusRoot,
  generatedAt: publicIndex.generatedAt,
  matches: {
    ...matches,
    ...Object.fromEntries(Object.entries(openAccessMatches).map(([id, record]) => [id, {
      member: sources[id].member,
      relevance: sources[id].relevance,
      pdf: record.pdf,
      text: record.text,
      openAccessUrl: record.url,
    }])),
  },
  unmatchedPaperIds: unmatchedPaperIds.filter((id) => !openAccessMatches[id]),
  excludedPaperIds,
  reassignedPaperIds,
  unusedRecords: records
    .filter((record) => unusedRecordTitles.includes(titleFromSourcePdf(record.source_pdf)))
    .map((record) => ({
      title: titleFromSourcePdf(record.source_pdf),
      member: record.member,
      relevance: record.level,
      pdf: record.source_pdf,
      markdown: record.markdown,
    })),
};

await mkdir(privateDir, { recursive: true });
await writeFile(publicPath, `${JSON.stringify(publicIndex, null, 2)}\n`, "utf8");
await writeFile(privatePath, `${JSON.stringify(privateIndex, null, 2)}\n`, "utf8");

console.log(JSON.stringify({
  publicPath,
  privatePath,
  ...publicIndex.totals,
  unmatchedPaperIds: privateIndex.unmatchedPaperIds,
  unusedRecordTitles,
}, null, 2));

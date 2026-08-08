import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCSV } from "../../js/timeline-core.js";
import { abstractFromCompatibleMetadata, metadataProviderLabel, selectBestAbstract } from "./lib.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const dataDir = path.join(repoRoot, "data", "life-science");
const privateIndexPath = path.join(repoRoot, ".life-science-work", "source-index.local.json");
const outputPath = path.join(dataDir, "source-abstracts.json");

async function readJson(filePath, fallback) {
  try {
    return JSON.parse(await readFile(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

async function readSourceText(source) {
  const filePath = source?.markdown || source?.text;
  if (!filePath) return "";
  try {
    return await readFile(filePath, "utf8");
  } catch {
    return "";
  }
}

const [papers, privateIndex, coverage, openAlex, crossref, semantic] = await Promise.all([
  readFile(path.join(dataDir, "papers.csv"), "utf8").then(parseCSV),
  readJson(privateIndexPath, { matches: {} }),
  readJson(path.join(dataDir, "source-coverage.json"), { sources: {} }),
  readJson(path.join(dataDir, "source-metadata.json"), { papers: {} }),
  readJson(path.join(dataDir, "source-metadata-crossref.json"), { papers: {} }),
  readJson(path.join(dataDir, "source-metadata-semantic-scholar.json"), { papers: {} }),
]);

const abstracts = {};
for (const paper of papers) {
  const source = privateIndex.matches?.[paper.id];
  const sourceMode = coverage.sources?.[paper.id]?.evidenceMode || "fulltext";
  const selected = selectBestAbstract({
    sourceText: await readSourceText(source),
    sourceMode,
    openAlexAbstract: abstractFromCompatibleMetadata(paper, openAlex.papers?.[paper.id]),
    openAlexProvider: metadataProviderLabel(openAlex.papers?.[paper.id]),
    crossrefAbstract: abstractFromCompatibleMetadata(paper, crossref.papers?.[paper.id]),
    semanticAbstract: abstractFromCompatibleMetadata(paper, semantic.papers?.[paper.id]),
  });
  abstracts[paper.id] = {
    text: selected.text,
    sourceMode: selected.sourceMode,
    provider: selected.provider,
  };
}

const entries = Object.values(abstracts);
const totals = {
  papers: papers.length,
  withText: entries.filter((entry) => entry.text).length,
  fromLocalFulltext: entries.filter((entry) => entry.text && entry.sourceMode === "fulltext").length,
  fromOpenAccessFulltext: entries.filter((entry) => entry.text && entry.sourceMode === "open-access-fulltext").length,
  fromOpenAlex: entries.filter((entry) => entry.provider === "OpenAlex").length,
  fromCuratedMetadata: entries.filter((entry) => entry.provider.endsWith("校订")).length,
  fromCrossref: entries.filter((entry) => entry.provider === "Crossref").length,
  fromSemanticScholar: entries.filter((entry) => entry.provider === "Semantic Scholar").length,
  missing: entries.filter((entry) => !entry.text).length,
};

const output = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  totals,
  abstracts,
};
await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
console.log(JSON.stringify({ outputPath, ...totals }, null, 2));

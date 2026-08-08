import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCSV } from "../../js/timeline-core.js";
import {
  abstractFromCompatibleMetadata,
  metadataTitleMatches,
  normalizeDoi,
  stripJatsMarkup,
} from "./lib.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const dataDir = path.join(repoRoot, "data", "life-science");
const cacheDir = path.join(repoRoot, ".life-science-work", "crossref");
const outputPath = path.join(dataDir, "source-metadata-crossref.json");
const papers = parseCSV(await readFile(path.join(dataDir, "papers.csv"), "utf8"));
const openAlex = JSON.parse(await readFile(path.join(dataDir, "source-metadata.json"), "utf8"));
const targets = papers.filter((paper) => !abstractFromCompatibleMetadata(paper, openAlex.papers[paper.id]) && normalizeDoi(paper.doi));
await mkdir(cacheDir, { recursive: true });

async function fetchRecord(paper) {
  const cachePath = path.join(cacheDir, `${paper.id}.json`);
  try {
    const cached = JSON.parse(await readFile(cachePath, "utf8"));
    if (cached?.status !== "matched" || metadataTitleMatches(paper.title, cached.metadata?.title)) return cached;
  } catch { /* fetch */ }
  const doi = normalizeDoi(paper.doi);
  let record;
  try {
    const response = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
      headers: { "User-Agent": "research-timeline/1.0 (mailto:wtianyi@outlook.com)" },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const message = (await response.json()).message;
    const candidate = {
      status: "matched",
      metadata: {
        doi,
        title: message.title?.[0] || "",
        abstract: stripJatsMarkup(message.abstract || ""),
        publisher: message.publisher || "",
        references: (message.reference || []).map((reference) => normalizeDoi(reference.DOI)).filter(Boolean),
      },
    };
    record = metadataTitleMatches(paper.title, candidate.metadata.title)
      ? candidate
      : { ...candidate, status: "title-mismatch" };
  } catch (error) {
    record = { status: "error", error: String(error?.message || error) };
  }
  await writeFile(cachePath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  return record;
}

const queue = [...targets];
const records = {};
let completed = 0;
await Promise.all(Array.from({ length: 5 }, async () => {
  while (queue.length) {
    const paper = queue.shift();
    records[paper.id] = await fetchRecord(paper);
    completed += 1;
    if (completed % 20 === 0 || completed === targets.length) console.log(`Crossref ${completed}/${targets.length}`);
  }
}));
const ordered = Object.fromEntries(targets.map((paper) => [paper.id, records[paper.id]]));
const output = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  provider: "Crossref",
  totals: {
    queried: targets.length,
    matched: Object.values(ordered).filter((record) => record.status === "matched").length,
    withAbstract: Object.values(ordered).filter((record) => record.metadata?.abstract).length,
  },
  papers: ordered,
};
await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
console.log(JSON.stringify({ outputPath, ...output.totals }, null, 2));

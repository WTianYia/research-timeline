import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCSV } from "../../js/timeline-core.js";
import { abstractFromCompatibleMetadata, metadataTitleMatches, normalizeDoi } from "./lib.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const dataDir = path.join(repoRoot, "data", "life-science");
const cacheDir = path.join(repoRoot, ".life-science-work", "semantic-scholar");
const outputPath = path.join(dataDir, "source-metadata-semantic-scholar.json");
const cacheOnly = process.argv.includes("--cache-only");
const papers = parseCSV(await readFile(path.join(dataDir, "papers.csv"), "utf8"));
const openAlex = JSON.parse(await readFile(path.join(dataDir, "source-metadata.json"), "utf8"));
const crossref = JSON.parse(await readFile(path.join(dataDir, "source-metadata-crossref.json"), "utf8"));
const coverage = JSON.parse(await readFile(path.join(dataDir, "source-coverage.json"), "utf8"));
const targets = papers.filter((paper) => (
  !["fulltext", "open-access-fulltext"].includes(coverage.sources?.[paper.id]?.evidenceMode)
  && !(abstractFromCompatibleMetadata(paper, openAlex.papers[paper.id])
    || abstractFromCompatibleMetadata(paper, crossref.papers[paper.id]))
));
await mkdir(cacheDir, { recursive: true });

const fields = "title,abstract,year,authors,externalIds,openAccessPdf,url";
async function fetchJson(url) {
  let lastError;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      return await new Promise((resolve, reject) => {
        const child = spawn("curl.exe", [
          "-sS", "-L", "--fail-with-body", "--max-time", "30",
          "-A", "Mozilla/5.0 research-timeline/1.0",
          url,
        ], { windowsHide: true });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (chunk) => { stdout += chunk; });
        child.stderr.on("data", (chunk) => { stderr += chunk; });
        child.on("error", reject);
        child.on("close", (code) => {
          if (code === 0) {
            try { resolve(JSON.parse(stdout)); } catch (error) { reject(error); }
          } else if (/404/u.test(stderr)) resolve(null);
          else reject(new Error(stderr || stdout || `curl exit ${code}`));
        });
      });
    } catch (error) {
      lastError = error;
      const delay = /429|rate limit/iu.test(String(error?.message || error)) ? attempt * 15000 : attempt * 2500;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError || new Error("rate limited");
}

async function findPaper(paper) {
  const doi = normalizeDoi(paper.doi);
  if (doi) {
    const result = await fetchJson(`https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(doi)}?fields=${fields}`);
    if (result && metadataTitleMatches(paper.title, result.title)) return { matchMode: "doi", result };
  }
  const query = new URLSearchParams({ query: paper.title, limit: "5", fields });
  const search = await fetchJson(`https://api.semanticscholar.org/graph/v1/paper/search?${query}`);
  const result = (search?.data || []).find((candidate) => (
    metadataTitleMatches(paper.title, candidate.title)
    && Math.abs(Number(candidate.year || paper.year) - Number(paper.year)) <= 1
  ));
  return result ? { matchMode: "title-year", result } : null;
}

const records = {};
let completed = 0;
for (const paper of targets) {
  const cachePath = path.join(cacheDir, `${paper.id}.json`);
  let record;
  try { record = JSON.parse(await readFile(cachePath, "utf8")); } catch { /* fetch */ }
  if (record?.status === "matched" && !metadataTitleMatches(paper.title, record.metadata?.title)) {
    record = cacheOnly ? { ...record, status: "title-mismatch" } : null;
  }
  if (!cacheOnly && record?.status === "error") record = null;
  if (!record && cacheOnly) record = { status: "not-queried" };
  if (!record) {
    try {
      const found = await findPaper(paper);
      record = found ? {
        status: "matched",
        matchMode: found.matchMode,
        metadata: {
          paperId: found.result.paperId || "",
          title: found.result.title || "",
          year: found.result.year || null,
          abstract: found.result.abstract || "",
          url: found.result.url || "",
          pdfUrl: found.result.openAccessPdf?.url || "",
        },
      } : { status: "not-found" };
    } catch (error) {
      record = { status: "error", error: String(error?.message || error) };
    }
    await writeFile(cachePath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  }
  records[paper.id] = record;
  completed += 1;
  console.log(`Semantic Scholar ${completed}/${targets.length} ${paper.id} ${record.status}`);
  if (!cacheOnly) await new Promise((resolve) => setTimeout(resolve, 5000));
}

const output = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  provider: "Semantic Scholar",
  totals: {
    queried: targets.length,
    matched: Object.values(records).filter((record) => record.status === "matched").length,
    withAbstract: Object.values(records).filter((record) => record.metadata?.abstract).length,
    withOpenAccessPdf: Object.values(records).filter((record) => record.metadata?.pdfUrl).length,
  },
  papers: Object.fromEntries(targets.map((paper) => [paper.id, records[paper.id]])),
};
await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
console.log(JSON.stringify({ outputPath, ...output.totals }, null, 2));

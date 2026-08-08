import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCSV } from "../../js/timeline-core.js";
import { metadataCacheNeedsRefresh, metadataFromOpenAlex, metadataTitleMatches, normalizeDoi } from "./lib.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const papersPath = path.join(repoRoot, "data", "life-science", "papers.csv");
const outputPath = path.join(repoRoot, "data", "life-science", "source-metadata.json");
const overridesPath = path.join(repoRoot, "data", "life-science", "source-metadata-overrides.json");
const cacheDir = path.join(repoRoot, ".life-science-work", "openalex");
const papers = parseCSV(await readFile(papersPath, "utf8"));
let metadataOverrides = { papers: {} };
try { metadataOverrides = JSON.parse(await readFile(overridesPath, "utf8")); } catch { /* optional */ }

await mkdir(cacheDir, { recursive: true });

async function readCache(id) {
  try {
    return JSON.parse(await readFile(path.join(cacheDir, `${id}.json`), "utf8"));
  } catch {
    return null;
  }
}

async function fetchJson(url, attempts = 4) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "research-timeline/1.0 (mailto:wtianyi@outlook.com)" },
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 750));
    }
  }
  throw lastError;
}

async function findWork(paper) {
  const doi = normalizeDoi(paper.doi);
  if (doi) {
    const url = `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}`;
    const work = await fetchJson(url);
    if (work && metadataTitleMatches(paper.title, work.display_name)) return { matchMode: "doi", work };
  }

  const params = new URLSearchParams({ search: paper.title, "per-page": "5" });
  const result = await fetchJson(`https://api.openalex.org/works?${params}`);
  const match = (result?.results || []).find((candidate) => (
    metadataTitleMatches(paper.title, candidate.display_name)
    && Math.abs((candidate.publication_year || paper.year) - Number(paper.year)) <= 1
  ));
  return match ? { matchMode: "title-year", work: match } : null;
}

let completed = 0;
const metadata = {};
const failures = [];

async function processPaper(paper) {
  let cached = metadataOverrides.papers?.[paper.id] || await readCache(paper.id);
  if (metadataCacheNeedsRefresh(cached, paper)) cached = null;
  if (cached?.status === "matched" && (
    !("openAccessUrl" in cached.metadata)
    || !("authors" in cached.metadata)
    || !metadataTitleMatches(paper.title, cached.metadata?.title)
  )) cached = null;
  if (!cached) {
    try {
      const found = await findWork(paper);
      cached = found ? {
        status: "matched",
        matchMode: found.matchMode,
        queryDoi: normalizeDoi(paper.doi),
        metadata: metadataFromOpenAlex(found.work),
      } : { status: "not-found", queryDoi: normalizeDoi(paper.doi) };
    } catch (error) {
      cached = { status: "error", error: String(error?.message || error) };
    }
    await writeFile(path.join(cacheDir, `${paper.id}.json`), `${JSON.stringify(cached, null, 2)}\n`, "utf8");
  }
  if (cached?.metadata) {
    cached = {
      ...cached,
      metadata: { ...cached.metadata, doi: normalizeDoi(cached.metadata.doi) },
    };
  }
  metadata[paper.id] = cached;
  if (!["matched", "curated"].includes(cached.status)) failures.push({ id: paper.id, ...cached });
  completed += 1;
  if (completed % 25 === 0 || completed === papers.length) {
    console.log(`OpenAlex ${completed}/${papers.length}`);
  }
}

const queue = [...papers];
const workers = Array.from({ length: 6 }, async () => {
  while (queue.length) await processPaper(queue.shift());
});
await Promise.all(workers);

const orderedMetadata = Object.fromEntries(papers.map((paper) => [paper.id, metadata[paper.id]]));
const usable = Object.values(orderedMetadata).filter((item) => ["matched", "curated"].includes(item.status));
const curated = usable.filter((item) => item.status === "curated");
const output = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  provider: "OpenAlex + curated authoritative overrides",
  totals: {
    papers: papers.length,
    matched: usable.length,
    automatedMatched: usable.length - curated.length,
    curated: curated.length,
    withAbstract: usable.filter((item) => item.metadata.abstract).length,
    unresolved: failures.length,
  },
  papers: orderedMetadata,
  failures,
};
await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
console.log(JSON.stringify({ outputPath, ...output.totals }, null, 2));

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCSV } from "../../js/timeline-core.js";
import { serializeCSVRows } from "./lib.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const dataDir = path.join(repoRoot, "data", "life-science");
const papersPath = path.join(dataDir, "papers.csv");
const overridesPath = path.join(dataDir, "corpus-audit-overrides.json");
const outputAuditPath = path.join(dataDir, "corpus-audit.json");

const papers = parseCSV(await readFile(papersPath, "utf8"));
const overrides = JSON.parse(await readFile(overridesPath, "utf8"));
const directions = JSON.parse(await readFile(path.join(dataDir, "directions.json"), "utf8"));
const directionOrder = new Map(directions.map((direction, index) => [direction.id, index]));
const canonicalMerges = overrides.canonicalMerges || {};
const excludedNonResearch = overrides.excludedNonResearch || {};
const excludedOutOfScope = overrides.excludedOutOfScope || {};
const removedIds = new Set([
  ...Object.keys(canonicalMerges),
  ...Object.keys(excludedNonResearch),
  ...Object.keys(excludedOutOfScope),
]);
const headers = Object.keys(papers[0]);

const canonicalParentId = (id) => canonicalMerges[id] || id;
const normalized = papers
  .filter((paper) => !removedIds.has(paper.id))
  .map((paper) => {
    const result = {
      ...paper,
      direction: overrides.directionOverrides?.[paper.id] || paper.direction,
      ...(overrides.fieldOverrides?.[paper.id] || {}),
    };
    result.parent_id = [...new Set(String(result.parent_id || "")
      .split("|")
      .map((id) => canonicalParentId(id.trim()))
      .filter((id) => id && id !== result.id && !removedIds.has(id)))]
      .join("|");
    const bridgeLanes = [...new Set(String(result.bridge_lanes || "")
      .split("|")
      .map((lane) => lane.trim())
      .filter((lane) => directionOrder.has(lane)))];
    if (bridgeLanes.length && !bridgeLanes.includes(result.direction)) bridgeLanes.push(result.direction);
    result.bridge_lanes = bridgeLanes
      .sort((left, right) => directionOrder.get(left) - directionOrder.get(right))
      .join("|");
    return result;
  });

const paperIds = new Set(normalized.map((paper) => paper.id));
for (const paper of normalized) {
  for (const parentId of String(paper.parent_id || "").split("|").filter(Boolean)) {
    if (!paperIds.has(parentId)) throw new Error(`${paper.id} references missing canonical parent ${parentId}`);
  }
}

const directionCounts = Object.fromEntries(directions.map((direction) => [
  direction.id,
  normalized.filter((paper) => paper.direction === direction.id).length,
]));
const generatedAt = new Date().toISOString();
await writeFile(papersPath, serializeCSVRows(normalized, headers), "utf8");
await writeFile(outputAuditPath, `${JSON.stringify({
  schemaVersion: 1,
  generatedAt,
  originalRecordCount: overrides.originalRecordCount,
  inputPapersBeforeThisRun: papers.length,
  canonicalPapers: normalized.length,
  removedFromOriginal: overrides.originalRecordCount - normalized.length,
  mergedDuplicateVersions: Object.keys(canonicalMerges).length,
  excludedNonResearchCount: Object.keys(excludedNonResearch).length,
  excludedOutOfScopeCount: Object.keys(excludedOutOfScope).length,
  reclassified: Object.keys(overrides.directionOverrides || {}).length,
  directionCounts,
  canonicalMerges,
  excludedNonResearch,
  excludedOutOfScope,
}, null, 2)}\n`, "utf8");

console.log(JSON.stringify({
  papersPath,
  outputAuditPath,
  inputPapersBeforeThisRun: papers.length,
  canonicalPapers: normalized.length,
  removedFromOriginal: overrides.originalRecordCount - normalized.length,
  mergedDuplicateVersions: Object.keys(canonicalMerges).length,
  excludedNonResearchCount: Object.keys(excludedNonResearch).length,
  excludedOutOfScopeCount: Object.keys(excludedOutOfScope).length,
  reclassified: Object.keys(overrides.directionOverrides || {}).length,
  directionCounts,
}, null, 2));

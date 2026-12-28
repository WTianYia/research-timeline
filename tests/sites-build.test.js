import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { parseCSV } from "../js/timeline-core.js";

const expectedFiles = [
  "dist/server/index.js",
  "dist/client/index.html",
  "dist/client/timeline.html",
  "dist/client/data/feeds/latest.json",
  "dist/client/data/feeds/archive.json",
  "dist/client/css/style.css",
  "dist/client/js/timeline.js",
  "dist/client/data/directions.json",
  "dist/client/data/papers.csv",
  "dist/client/data/paper-insights.json",
  "dist/client/data/pdf-manifest.json",
  "dist/client/data/markdown-manifest.json",
  "dist/client/data/paper-titles-zh.json",
  "dist/client/data/profiles.json",
  "dist/client/data/life-science/directions.json",
  "dist/client/data/life-science/papers.csv",
  "dist/client/data/life-science/paper-insights.json",
  "dist/client/data/life-science/paper-titles-zh.json",
  "dist/client/data/life-science/source-coverage.json",
  "dist/client/data/life-science/source-abstracts.json",
  "dist/client/data/life-science/relations.json",
  "dist/client/data/life-science/citations.json",
  "dist/client/data/life-science/lane-relations.json",
];

const expectedPublishedData = expectedFiles
  .filter((path) => path.startsWith("dist/client/data/"))
  .map((path) => path.slice("dist/client/data/".length))
  .sort();

const optionalPublishedData = [
  "life-science/pdf-manifest.json",
  "life-science/markdown-manifest.json",
];

async function listFilesRecursively(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...await listFilesRecursively(`${directory}/${entry.name}`, relativePath));
    } else {
      files.push(relativePath);
    }
  }

  return files.sort();
}

test("Cloudflare Pages publishes only dist/client", async () => {
  const [wrangler, deployment] = await Promise.all([
    readFile("wrangler.toml", "utf8"),
    readFile("DEPLOYMENT.md", "utf8"),
  ]);

  assert.match(wrangler, /pages_build_output_dir\s*=\s*"dist\/client"/);
  assert.doesNotMatch(wrangler, /pages_build_output_dir\s*=\s*"\."/);
  assert.match(deployment, /Build command[^\n]*`npm run build`/);
  assert.match(deployment, /Build output directory[^\n]*`dist\/client`/);
  assert.match(deployment, /npx wrangler pages deploy dist\/client/);
  assert.doesNotMatch(deployment, /npx wrangler pages deploy \./);
  assert.doesNotMatch(deployment, /pages_build_output_dir\s*=\s*"\."/);
});

test("build creates the Sites worker and static asset layout", async () => {
  const result = spawnSync("npm run build", {
    cwd: process.cwd(),
    encoding: "utf8",
    shell: true,
  });

  assert.equal(
    result.status,
    0,
    `build failed\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );

  await Promise.all(expectedFiles.map((path) => access(path)));
  assert.deepEqual(
    (await readdir("dist/client")).sort(),
    ["2a6cad9c334da345c9b65dfe3a050556.txt", "css", "data", "index.html", "js", "timeline.html"],
    "only the public Pages entry points, assets, data and domain verification file may ship",
  );

  const existingOptionalData = [];
  for (const path of optionalPublishedData) {
    try {
      await access(`data/${path}`);
      existingOptionalData.push(path);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }

  assert.deepEqual(
    await listFilesRecursively("dist/client/data"),
    [...expectedPublishedData, ...existingOptionalData].sort(),
    "dist/client/data must contain only the public runtime endpoints",
  );

  const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
  const [profiles, directions, paperCsv, insights, titles, coverage, abstracts, relations, citations, lanes] = await Promise.all([
    readJson("dist/client/data/profiles.json"),
    readJson("dist/client/data/life-science/directions.json"),
    readFile("dist/client/data/life-science/papers.csv", "utf8"),
    readJson("dist/client/data/life-science/paper-insights.json"),
    readJson("dist/client/data/life-science/paper-titles-zh.json"),
    readJson("dist/client/data/life-science/source-coverage.json"),
    readJson("dist/client/data/life-science/source-abstracts.json"),
    readJson("dist/client/data/life-science/relations.json"),
    readJson("dist/client/data/life-science/citations.json"),
    readJson("dist/client/data/life-science/lane-relations.json"),
  ]);

  const lifeProfile = profiles.find((profile) => profile.id === "life-science");
  assert.equal(lifeProfile?.dataDir, "data/life-science");

  const papers = parseCSV(paperCsv);
  assert.ok(papers.length > 0, "life-science corpus must not be empty");
  const paperIds = new Set(papers.map((paper) => paper.id));
  assert.equal(paperIds.size, papers.length, "life-science paper IDs must be unique");

  const directionIds = new Set(directions.map((direction) => direction.id));
  assert.ok(directionIds.size > 0, "life-science directions must not be empty");
  for (const paper of papers) {
    assert.ok(directionIds.has(paper.direction), `${paper.id} must reference a known direction`);
    assert.ok(insights[paper.id], `${paper.id} must have an insight record`);
    assert.ok(titles.titles?.[paper.id], `${paper.id} must have a Chinese title`);
    assert.ok(coverage.sources?.[paper.id], `${paper.id} must have source coverage`);
    assert.ok(abstracts.abstracts?.[paper.id], `${paper.id} must have an abstract provenance record`);
  }

  for (const relation of relations.relations || []) {
    assert.ok(paperIds.has(relation.source), `relation source ${relation.source} must exist`);
    assert.ok(paperIds.has(relation.target), `relation target ${relation.target} must exist`);
  }
  for (const [target, sources] of Object.entries(citations)) {
    assert.ok(paperIds.has(target), `citation target ${target} must exist`);
    for (const source of sources) assert.ok(paperIds.has(source), `citation source ${source} must exist`);
  }
  for (const node of lanes.nodes || []) assert.ok(directionIds.has(node.id), `lane ${node.id} must exist`);
});

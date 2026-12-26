import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const root = process.cwd();
const dist = resolve(root, "dist");
const client = resolve(dist, "client");
const server = resolve(dist, "server");

await rm(dist, { recursive: true, force: true });
await mkdir(client, { recursive: true });
await mkdir(server, { recursive: true });

await cp(resolve(root, "sites", "worker.js"), resolve(server, "index.js"));
// 新首页（三个文献空间公开同步版）+ 旧时间轴（学者视图）
await cp(resolve(root, "index.html"), resolve(client, "index.html"));
await cp(resolve(root, "timeline.html"), resolve(client, "timeline.html"));

// 站点归属校验文件（微信、搜索引擎等），必须保留在根目录
for (const file of ["2a6cad9c334da345c9b65dfe3a050556.txt"]) {
  await cp(resolve(root, file), resolve(client, file));
}

for (const directory of ["css", "js"]) {
  await cp(resolve(root, directory), resolve(client, directory), { recursive: true });
}

const publicDataFiles = [
  "feeds/latest.json",
  "feeds/archive.json",
  "profiles.json",
  "directions.json",
  "papers.csv",
  "paper-insights.json",
  "pdf-manifest.json",
  "markdown-manifest.json",
  "paper-titles-zh.json",
  "life-science/directions.json",
  "life-science/papers.csv",
  "life-science/paper-insights.json",
  "life-science/paper-titles-zh.json",
  "life-science/lane-relations.json",
  "life-science/source-coverage.json",
  "life-science/source-abstracts.json",
  "life-science/relations.json",
  "life-science/citations.json",
];

const optionalPublicDataFiles = [
  "life-science/pdf-manifest.json",
  "life-science/markdown-manifest.json",
];

async function copyPublicDataFile(relativePath, { optional = false } = {}) {
  const source = resolve(root, "data", relativePath);
  const destination = resolve(client, "data", relativePath);
  await mkdir(dirname(destination), { recursive: true });

  try {
    await cp(source, destination);
  } catch (error) {
    if (optional && error.code === "ENOENT") return;
    throw error;
  }
}

for (const file of publicDataFiles) {
  await copyPublicDataFile(file);
}

for (const file of optionalPublicDataFiles) {
  await copyPublicDataFile(file, { optional: true });
}

console.log("Sites build created dist/server and dist/client");

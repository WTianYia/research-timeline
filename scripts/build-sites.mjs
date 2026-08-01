import { cp, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";

const root = process.cwd();
const dist = resolve(root, "dist");
const client = resolve(dist, "client");
const server = resolve(dist, "server");

await rm(dist, { recursive: true, force: true });
await mkdir(client, { recursive: true });
await mkdir(server, { recursive: true });

await cp(resolve(root, "sites", "worker.js"), resolve(server, "index.js"));
await cp(resolve(root, "index.html"), resolve(client, "index.html"));

// 站点归属校验文件（微信、搜索引擎等），必须保留在根目录
for (const file of ["2a6cad9c334da345c9b65dfe3a050556.txt"]) {
  await cp(resolve(root, file), resolve(client, file));
}

for (const directory of ["css", "js", "data"]) {
  await cp(resolve(root, directory), resolve(client, directory), {
    recursive: true,
  });
}

console.log("Sites build created dist/server and dist/client");

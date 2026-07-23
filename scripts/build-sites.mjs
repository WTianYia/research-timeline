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

for (const directory of ["css", "js", "data"]) {
  await cp(resolve(root, directory), resolve(client, directory), {
    recursive: true,
  });
}

console.log("Sites build created dist/server and dist/client");

import test from "node:test";
import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { spawnSync } from "node:child_process";

const expectedFiles = [
  "dist/server/index.js",
  "dist/client/index.html",
  "dist/client/css/style.css",
  "dist/client/js/timeline.js",
  "dist/client/data/papers.csv",
];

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
});

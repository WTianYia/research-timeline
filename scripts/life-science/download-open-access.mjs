import { spawn } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isPdfPayload } from "./lib.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const dataDir = path.join(repoRoot, "data", "life-science");
const outputDir = path.join(repoRoot, ".life-science-work", "open-access");
const metadata = JSON.parse(await readFile(path.join(dataDir, "source-metadata.json"), "utf8"));
const coverage = JSON.parse(await readFile(path.join(dataDir, "source-coverage.json"), "utf8"));
const overrides = JSON.parse(await readFile(path.join(dataDir, "open-access-overrides.json"), "utf8"));
let semantic = { papers: {} };
try { semantic = JSON.parse(await readFile(path.join(dataDir, "source-metadata-semantic-scholar.json"), "utf8")); } catch { /* optional */ }
const pdftotext = process.env.PDFTOTEXT_BIN || "C:/texlive/2024/bin/windows/pdftotext.exe";
const targets = Object.entries(coverage.sources)
  .filter(([, source]) => source.evidenceMode !== "fulltext")
  .map(([id]) => ({ id, url: overrides[id] || metadata.papers[id]?.metadata?.pdfUrl || semantic.papers[id]?.metadata?.pdfUrl || "" }))
  .filter((target) => target.url);
await mkdir(outputDir, { recursive: true });

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(stderr || `exit ${code}`)));
  });
}

const records = {};
for (const [index, target] of targets.entries()) {
  const pdfPath = path.join(outputDir, `${target.id}.pdf`);
  const textPath = path.join(outputDir, `${target.id}.txt`);
  try {
    let bytes;
    try {
      const existing = await readFile(pdfPath);
      if (isPdfPayload(existing)) bytes = existing;
    } catch { /* download */ }
    if (!bytes) {
      const response = await fetch(target.url, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 research-timeline/1.0" } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      bytes = Buffer.from(await response.arrayBuffer());
      if (!isPdfPayload(bytes)) throw new Error("response is not a PDF");
      await writeFile(pdfPath, bytes);
    }
    await run(pdftotext, ["-enc", "UTF-8", "-layout", pdfPath, textPath]);
    const textBytes = (await stat(textPath)).size;
    records[target.id] = { status: "ready", url: target.url, pdf: pdfPath, text: textPath, pdfBytes: bytes.length, textBytes };
  } catch (error) {
    records[target.id] = { status: "error", url: target.url, error: String(error?.message || error) };
  }
  console.log(`OA ${index + 1}/${targets.length} ${target.id} ${records[target.id].status}`);
}
const indexPath = path.join(outputDir, "index.json");
await writeFile(indexPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), records }, null, 2)}\n`, "utf8");
console.log(JSON.stringify({
  indexPath,
  targets: targets.length,
  ready: Object.values(records).filter((record) => record.status === "ready").length,
  errors: Object.values(records).filter((record) => record.status === "error").length,
}, null, 2));

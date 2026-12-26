import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);

function sectionBetween(content, startMarker, endMarker) {
  const start = content.indexOf(startMarker);
  const end = content.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing section start: ${startMarker}`);
  assert.ok(end > start, `missing section end: ${endMarker}`);
  return content.slice(start, end).replace(/\r\n/g, "\n");
}

function assertTokensInOrder(content, tokens) {
  let cursor = 0;
  for (const token of tokens) {
    const index = content.indexOf(token, cursor);
    assert.ok(index >= cursor, `missing or out-of-order token: ${token}`);
    cursor = index + token.length;
  }
}

test("profile registry and profile data share one cache version", async () => {
  const [html, script] = await Promise.all([
    readFile(new URL("timeline.html", root), "utf8"),
    readFile(new URL("js/timeline.js", root), "utf8"),
  ]);
  const version = script.match(/const DATA_CACHE_VERSION = "([^"]+)";/u)?.[1];
  const scriptVersion = html.match(/src="js\/timeline\.js\?v=([^"]+)"/u)?.[1];
  const styleVersion = html.match(/href="css\/style\.css\?v=([^"]+)"/u)?.[1];
  const coreVersion = script.match(/from "\.\/timeline-core\.js\?v=([^"]+)";/u)?.[1];

  assert.ok(version, "timeline.js must declare one DATA_CACHE_VERSION");
  assert.equal(scriptVersion, version, "index.html must load the current timeline.js release");
  assert.equal(styleVersion, version, "index.html must load the matching CSS release");
  assert.equal(coreVersion, version, "timeline.js must load the matching core module release");
  assert.match(script, /fetch\(`data\/profiles\.json\?v=\$\{DATA_CACHE_VERSION\}`\)/u);
  assert.match(script, /const bust = `\?v=\$\{DATA_CACHE_VERSION\}`;/u);
  assert.doesNotMatch(script, /profiles\.json\?v=\d/u);
});

test("lane relation copy describes OpenAlex citations consistently", async () => {
  const [html, script] = await Promise.all([
    readFile(new URL("timeline.html", root), "utf8"),
    readFile(new URL("js/timeline.js", root), "utf8"),
  ]);

  assert.match(html, /连线粗细＝跨泳道引用次数 · 箭头＝方法供给方向/u);
  assert.doesNotMatch(html, /连线粗细＝跨泳道合著数/u);
  assert.match(script, /引用来自 OpenAlex 语料库内引用匹配/u);
  assert.doesNotMatch(script, /引用来自 MD 参考文献匹配/u);
});

test("footer follows the active research profile", async () => {
  const [html, script] = await Promise.all([
    readFile(new URL("timeline.html", root), "utf8"),
    readFile(new URL("js/timeline.js", root), "utf8"),
  ]);

  assert.match(html, /id="footer-note"/u);
  assert.match(script, /elements\.footerNote\.textContent = `\$\{profile\.brandTitle/u);
});

test("stale profile loads cannot overwrite the active profile", async () => {
  const script = await readFile(new URL("js/timeline.js", root), "utf8");

  assert.match(script, /const profileLoadGeneration = createLoadGeneration\(\);/u);
  assert.match(script, /const loadGeneration = profileLoadGeneration\.begin\(\);/u);
  assert.match(script, /if \(!profileLoadGeneration\.isCurrent\(loadGeneration\)\) return;/u);
});

test("citation details disclose and render every item beyond the preview", async () => {
  const [script, css] = await Promise.all([
    readFile(new URL("js/timeline.js", root), "utf8"),
    readFile(new URL("css/style.css", root), "utf8"),
  ]);

  assert.match(script, /splitVisibleItems\(items, 20\)/u);
  assert.match(script, /展开剩余 \$\{remaining\.length\} 条/u);
  assert.match(script, /remaining\.map/u);
  assert.match(css, /\.citation-overflow\s*\{[^}]*display:\s*grid;[^}]*gap:\s*7px;/su);
});

test("mobile timeline reserves horizontal gestures while preserving vertical scrolling", async () => {
  const css = await readFile(new URL("css/style.css", root), "utf8");

  assert.match(css, /\.timeline-scroll\s*\{[^}]*touch-action:\s*pan-y;/su);
  assert.doesNotMatch(css, /\.timeline-scroll\s*\{[^}]*touch-action:\s*none;/su);
});

test("mobile paper details expose dialog semantics and restore node focus", async () => {
  const [html, script] = await Promise.all([
    readFile(new URL("timeline.html", root), "utf8"),
    readFile(new URL("js/timeline.js", root), "utf8"),
  ]);

  assert.doesNotMatch(html, /id="detail-panel"[^>]*role="dialog"/u, "desktop markup must stay non-modal");
  assert.match(script, /elements\.detailPanel\.setAttribute\("role", "dialog"\)/u);
  assert.match(script, /elements\.detailPanel\.setAttribute\("aria-modal", "true"\)/u);
  assert.match(script, /elements\.detailClose\.focus\(\{ preventScroll: true \}\)/u);
  assert.match(script, /const returnFocusId = state\.detailReturnFocusId;/u);
  assert.match(script, /focusPaperNode\(returnFocusId\)/u);
  assert.match(script, /elements\.detailPanel\.removeAttribute\("aria-modal"\)/u);
  assert.match(script, /setMobileModalBackground\(true\)/u);
  assert.match(script, /setMobileModalBackground\(false\)/u);
  assert.match(script, /if \(event\.key === "Tab" && trapDetailFocus\(event\)\) return;/u);
  assert.match(script, /background\.inert = hidden/u);
});

test("density navigator is keyboard-operable when mobile year sliders are hidden", async () => {
  const [html, script] = await Promise.all([
    readFile(new URL("timeline.html", root), "utf8"),
    readFile(new URL("js/timeline.js", root), "utf8"),
  ]);

  assert.match(html, /id="density-strip"[^>]*role="slider"[^>]*tabindex="0"/u);
  assert.match(script, /elements\.densityStrip\.addEventListener\("keydown", onDensityKeydown\)/u);
  assert.match(script, /event\.key === "Home"/u);
  assert.match(script, /event\.key === "End"/u);
  assert.match(script, /ArrowLeft/u);
  assert.match(script, /ArrowRight/u);
});

test("Tencent Nginx returns rate-limit semantics and bounds chat request bodies", async () => {
  const nginx = await readFile(new URL("deploy/nginx.conf", root), "utf8");

  assert.match(nginx, /limit_req_status\s+429;/u);
  assert.match(nginx, /location\s+~\s+\^\/api\/papers\/\[A-Za-z0-9_-\]\+\/chat\$\s*\{/u);
  assert.match(nginx, /client_max_body_size\s+64k;/u);
});

test("deployment inventory labels fixed SHAs as history and gives live queries", async () => {
  const deployment = await readFile(new URL("DEPLOYMENT.md", root), "utf8");
  const inventory = sectionBetween(deployment, "## 2. 当前配置清单", "## 3. 哪些文件部署到哪里");

  assert.match(inventory, /历史基线/u);
  assert.match(inventory, /git ls-remote origin refs\/heads\/main/u);
  assert.match(inventory, /npx wrangler pages deployment list --project-name research-timeline/u);
  assert.doesNotMatch(inventory, /GitHub `main`：`c48dedd90a3f07d33779bab3c2126fe71332732e`/u);
});

test("production PowerShell recipe fails fast after critical native commands", async () => {
  const deployment = await readFile(new URL("DEPLOYMENT.md", root), "utf8");
  const recipe = sectionBetween(
    deployment,
    "### 8.1 推荐的一键 PowerShell 发布脚本",
    "### 8.2 当前 Nginx 配置",
  );

  assert.match(recipe, /\$PSNativeCommandUseErrorActionPreference\s*=\s*\$true/u);
  assert.match(recipe, /function Assert-NativeSuccess/u);
  for (const [command, label] of [
    ["npm test", "npm test"],
    ["npm run check", "npm run check"],
    ["npm run build", "npm run build"],
    ["git push origin main", "git push origin main"],
    ["--commit-hash $Commit", "Cloudflare Pages deployment"],
    ["tar -czf $Archive -C dist/client .", "archive dist/client"],
    ["scp -o BatchMode=yes $Archive \"${Server}:$RemoteArchive\"", "upload server archive"],
    ["$RemoteScript | ssh -o BatchMode=yes $Server \"bash -s -- '$ShortCommit' '$Stamp'\"", "activate server release"],
  ]) {
    const commandIndex = recipe.indexOf(command);
    assert.ok(commandIndex >= 0, `missing native command: ${command}`);
    const tail = recipe.slice(commandIndex + command.length);
    assert.match(tail, new RegExp(`^\\s*Assert-NativeSuccess '${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}'`, "u"));
  }
});

test("embedded production Nginx configuration stays byte-equivalent to its template", async () => {
  const [deployment, nginx] = await Promise.all([
    readFile(new URL("DEPLOYMENT.md", root), "utf8"),
    readFile(new URL("deploy/nginx.conf", root), "utf8"),
  ]);
  const section = sectionBetween(deployment, "### 8.2 当前 Nginx 配置", "### 8.3 新腾讯云服务器的首次初始化");
  const embedded = section.match(/```nginx\n([\s\S]*?)\n```/u)?.[1];

  assert.ok(embedded, "DEPLOYMENT.md must embed the production Nginx template");
  assert.equal(embedded.trim(), nginx.replace(/\r\n/g, "\n").trim());
});

test("life-science rebuild documentation is ordered, private, recoverable and audited", async () => {
  const [deployment, readme] = await Promise.all([
    readFile(new URL("DEPLOYMENT.md", root), "utf8"),
    readFile(new URL("README.md", root), "utf8"),
  ]);
  const rebuild = sectionBetween(
    deployment,
    "### 5.1 生命科学语料从零重建",
    "### 5.2 发布前测试与本地预览",
  );

  assert.match(deployment, /\| 从零重建全部服务 \| 第 4、5\.1、6\.4、7、8\.3、9\.1、10、13 节 \|/u);
  assertTokensInOrder(rebuild, [
    "npm run life:corpus",
    'npm run life:index -- --corpus-root="$CorpusRoot"',
    "npm run life:metadata",
    "npm run life:crossref",
    "npm run life:semantic",
    "npm run life:oa",
    'npm run life:index -- --corpus-root="$CorpusRoot"',
    "npm run life:bibliography",
    "npm run life:evidence",
    "npm run life:antigravity -- --concurrency=2",
    "npm run life:assemble",
    "npm run life:citations",
    "npm run life:evidence",
    "npm run life:abstracts",
    "npm run life:lanes",
  ]);
  assert.match(rebuild, /_MinerU解析状态\.json/u);
  assert.match(rebuild, /ANTIGRAVITY_BIN/u);
  assert.match(rebuild, /\.life-science-work\//u);
  assert.match(rebuild, /不得提交或部署/u);
  assert.match(rebuild, /antigravity-failures\.json/u);
  assert.match(rebuild, /--ids=\$FailedIds/u);
  assert.match(rebuild, /生产发布禁止使用 `npm run life:assemble -- --allow-partial`/u);
  assert.match(rebuild, /node --test tests\/life-science-enrichment\.test\.js/u);
  assert.match(rebuild, /npm test/u);
  assert.match(rebuild, /npm run check/u);
  assert.match(rebuild, /npm run build/u);
  assert.match(rebuild, /git diff --check/u);
  assert.match(readme, /\[DEPLOYMENT\.md 第 5\.1 节\]\(DEPLOYMENT\.md#51-生命科学语料从零重建\)/u);
});

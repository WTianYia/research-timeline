import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);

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

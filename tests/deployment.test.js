import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);

test("Pages binds the paper bucket for both preview and production", async () => {
  const config = await readFile(new URL("wrangler.toml", root), "utf8");
  assert.match(config, /^name = "research-timeline"$/mu);
  const sections = config.split(/^\[\[(?:env\.production\.)?r2_buckets\]\]$/mu);
  assert.match(config, /^\[\[r2_buckets\]\]$/mu);
  assert.match(config, /^\[\[env\.production\.r2_buckets\]\]$/mu);
  assert.equal(sections.length, 3);
  for (const bucket of sections.slice(1)) {
    assert.match(bucket, /^binding = "PAPERS_BUCKET"$/mu);
    assert.match(bucket, /^bucket_name = "tang-research-papers"$/mu);
  }
  assert.doesNotMatch(config, /^ZHIPU_API_KEY\s*=/mu);
});

test("deployment instructions verify the production version and both published feeds", async () => {
  const guide = await readFile(new URL("DEPLOYMENT.md", root), "utf8");
  assert.ok(guide.includes("git ls-remote origin refs/heads/main"));
  assert.ok(guide.includes("wrangler pages deployment list --project-name research-timeline --environment production"));
  assert.ok(guide.includes("data/feeds/latest.json"));
  assert.ok(guide.includes("data/feeds/archive.json"));
  assert.ok(guide.includes("application/json"));
  assert.ok(guide.includes("Rollback"));
});

test("manual Pages deployment checks branch, workspace, commit and build before publishing", async () => {
  const guide = await readFile(new URL("DEPLOYMENT.md", root), "utf8");
  const recipes = [...guide.matchAll(/```powershell\r?\n([\s\S]*?)```/gu)]
    .map((match) => match[1])
    .filter((recipe) => recipe.includes("wrangler pages deploy "));
  assert.equal(recipes.length, 1);
  assertTokensInOrder(recipes[0], [
    "$ErrorActionPreference = 'Stop'",
    "$PSNativeCommandUseErrorActionPreference = $true",
    "(git branch --show-current) -ne 'main'",
    "git status --porcelain",
    "$Commit = git rev-parse HEAD",
    "git ls-remote --exit-code origin refs/heads/main",
    "-ne $Commit",
    "npm test",
    "npm run check",
    "npm run build",
    "npx wrangler pages deploy dist/client --project-name research-timeline --branch main --commit-hash $Commit",
  ]);
});

function assertTokensInOrder(content, tokens) {
  let cursor = 0;
  for (const token of tokens) {
    const index = content.indexOf(token, cursor);
    assert.ok(index >= cursor, `missing or out-of-order token: ${token}`);
    cursor = index + token.length;
  }
}

test("life-science rebuild documentation is ordered, private, recoverable and audited", async () => {
  const [deployment, readme, rebuild] = await Promise.all([
    readFile(new URL("DEPLOYMENT.md", root), "utf8"),
    readFile(new URL("README.md", root), "utf8"),
    readFile(new URL("docs/life-science-rebuild.md", root), "utf8"),
  ]);
  for (const entry of [deployment, readme]) {
    assert.ok(entry.includes("(docs/life-science-rebuild.md)"));
  }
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
});

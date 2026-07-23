# Add Research Timeline to Sites Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bind the existing Research Timeline source to Codex Sites and publish a Sites-managed copy without changing `https://www.wtianyia.site/`.

**Architecture:** Preserve the current framework-free frontend and copy only its runtime assets into `dist/client`. Add a small Cloudflare-compatible worker in `dist/server/index.js` that serves those assets through the Sites asset binding and proxies `/api/` requests to the existing production origin, preserving the current R2 and GLM-backed behavior.

**Tech Stack:** Static HTML/CSS/JavaScript, Node.js build script, Cloudflare Worker runtime, Codex Sites.

---

### Task 1: Define the Sites worker behavior

**Files:**
- Create: `tests/sites-worker.test.js`
- Create: `sites/worker.js`

- [ ] **Step 1: Write the failing test**

```js
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../sites/worker.js";

test("serves frontend requests from the Sites asset binding", async () => {
  const request = new Request("https://sites.example/data/papers.csv");
  const response = await worker.fetch(request, {
    ASSETS: { fetch: async (assetRequest) => new Response(new URL(assetRequest.url).pathname) },
  });
  assert.equal(await response.text(), "/data/papers.csv");
});

test("proxies API requests to the existing production origin", async () => {
  const request = new Request("https://sites.example/api/papers/A1/pdf");
  const response = await worker.fetch(request, {}, {}, async (upstreamRequest) => {
    return new Response(new URL(upstreamRequest.url).origin);
  });
  assert.equal(await response.text(), "https://www.wtianyia.site");
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test tests/sites-worker.test.js`

Expected: FAIL because `sites/worker.js` does not exist.

- [ ] **Step 3: Write the minimal worker**

```js
const API_ORIGIN = "https://www.wtianyia.site";

const worker = {
  async fetch(request, env, _ctx, fetchImpl = fetch) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      const upstreamUrl = new URL(url.pathname + url.search, API_ORIGIN);
      return fetchImpl(new Request(upstreamUrl, request));
    }
    return env.ASSETS.fetch(request);
  },
};

export default worker;
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test tests/sites-worker.test.js`

Expected: 2 tests pass.

### Task 2: Build the Sites deployment layout

**Files:**
- Create: `scripts/build-sites.mjs`
- Modify: `package.json`
- Modify: `.gitignore`
- Create: `.openai/hosting.json`
- Test: `tests/sites-build.test.js`

- [ ] **Step 1: Write the failing build-layout test**

The test runs `npm run build` and asserts that `dist/server/index.js`, `dist/client/index.html`, `dist/client/css/style.css`, `dist/client/js/timeline.js`, and `dist/client/data/papers.csv` exist.

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test tests/sites-build.test.js`

Expected: FAIL because no Sites build command exists.

- [ ] **Step 3: Implement the build script**

The script removes only the project-local `dist` folder, copies the worker to `dist/server/index.js`, and copies `index.html`, `css`, `js`, and `data` to `dist/client`.

- [ ] **Step 4: Add the build command and ignore generated output**

Add `"build": "node scripts/build-sites.mjs"` to `package.json`, add `dist/` to `.gitignore`, and initialize `.openai/hosting.json` with no project identifier until Sites creates the project.

- [ ] **Step 5: Run the test and full test suite**

Run: `node --test tests/sites-build.test.js && npm test && npm run check`

Expected: all tests pass and the JavaScript syntax check exits successfully.

### Task 3: Bind, package, and publish with Sites

**Files:**
- Modify: `.openai/hosting.json`

- [ ] **Step 1: Create one Sites project**

Create the Sites project with title `唐玉超教授研究工作时间轴` and a stable unique slug, then save the returned opaque project identifier in `.openai/hosting.json`.

- [ ] **Step 2: Rebuild and verify the exact source state**

Run: `npm run build && npm test && npm run check`

Expected: all commands exit successfully.

- [ ] **Step 3: Save the validated source as a Sites version**

Push the exact source commit to the Sites source repository, package the build with the Sites helper, and save one version referencing that commit.

- [ ] **Step 4: Deploy privately and verify production status**

Deploy the saved version through the owner-only path, poll until deployment succeeds, and open the resulting Sites URL in Codex.


import test from "node:test";
import assert from "node:assert/strict";
import worker from "../sites/worker.js";

test("serves frontend requests from the Sites asset binding", async () => {
  const request = new Request("https://sites.example/data/papers.csv");
  const response = await worker.fetch(request, {
    ASSETS: {
      fetch: async (assetRequest) =>
        new Response(new URL(assetRequest.url).pathname),
    },
  });

  assert.equal(await response.text(), "/data/papers.csv");
});

test("proxies API requests to the existing production origin", async () => {
  const request = new Request(
    "https://sites.example/api/papers/A1/pdf?download=1",
  );
  const response = await worker.fetch(request, {}, {}, async (upstreamRequest) => {
    const url = new URL(upstreamRequest.url);
    return new Response(`${url.origin}${url.pathname}${url.search}`);
  });

  assert.equal(
    await response.text(),
    "https://www.wtianyia.site/api/papers/A1/pdf?download=1",
  );
});

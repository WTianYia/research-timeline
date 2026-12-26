import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { mergeItems, validateFeed, validateItem } from "../scripts/export-feed.mjs";

const readFeed = async (name) =>
  JSON.parse(await readFile(new URL(`../data/feeds/${name}`, import.meta.url), "utf8"));

test("latest and archive feeds satisfy the schema with unique ids", async () => {
  for (const name of ["latest.json", "archive.json"]) {
    const feed = await readFeed(name);
    assert.deepEqual(validateFeed(feed, name), [], `${name} must validate`);
    assert.ok(feed.items.length > 0, `${name} must not be empty`);
  }
});

test("archive backfill covers all three spaces and labels the scholar subset", async () => {
  const archive = await readFeed("archive.json");
  const bySource = {};
  for (const item of archive.items) bySource[item.source] = (bySource[item.source] || 0) + 1;
  assert.ok(bySource.daily >= 40, `daily backfill too small: ${bySource.daily}`);
  assert.ok(bySource.journal >= 11, `journal backfill too small: ${bySource.journal}`);
  assert.equal(bySource.scholar, 86, "scholar archive is the 86-paper timeline subset");
  for (const item of archive.items.filter((i) => i.source === "scholar")) {
    assert.match(item.note || "", /子集.*117/, `${item.id} must disclose the 117-record full list`);
  }
});

test("merging latest over archive dedupes by id with latest winning", async () => {
  const [latest, archive] = await Promise.all([readFeed("latest.json"), readFeed("archive.json")]);
  const byId = new Map();
  for (const item of [...archive.items, ...latest.items]) byId.set(item.id, item);
  const merged = [...byId.values()];
  assert.equal(new Set(merged.map((i) => i.id)).size, merged.length, "merged ids must be unique");
  for (const item of latest.items) {
    assert.equal(byId.get(item.id), item, `latest ${item.id} must win over archive`);
  }
});

test("validator rejects bad enums, missing fields and duplicate ids", () => {
  assert.ok(validateItem({ source: "blog", id: "x", title: "t", authors: "a" }).length);
  assert.ok(validateItem({ source: "daily", id: "", title: "t", authors: "a" }).length);
  assert.ok(validateItem({ source: "daily", id: "x", title: "t", authors: "a", class: "C" }).length);
  assert.ok(validateItem({ source: "daily", id: "x", title: "t", authors: "a", verified: "skimmed" }).length);
  assert.ok(validateItem({ source: "daily", id: "x", title: "t", authors: "a", directions: [5] }).length);
  const dup = { items: [
    { source: "daily", id: "1", title: "t", authors: "a" },
    { source: "journal", id: "1", title: "t", authors: "a" },
  ] };
  assert.ok(validateFeed(dup).some((e) => e.includes("duplicate id")));
});

test("mergeItems is idempotent and replaces on id conflict", () => {
  const feed = { items: [{ source: "daily", id: "1", title: "old", authors: "a", date: "2026-12-25" }] };
  const incoming = [{ source: "daily", id: "1", title: "new", authors: "a", date: "2026-12-25" },
                    { source: "journal", id: "2", title: "t", authors: "b", date: "2026-12-24" }];
  const once = mergeItems(feed, incoming);
  const twice = mergeItems(once, incoming);
  assert.deepEqual(twice, once, "re-merging the same items must not change the feed");
  assert.equal(once.items.length, 2);
  assert.equal(once.items.find((i) => i.id === "1").title, "new");
});

test("homepage loads both feeds and links the scholar timeline", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /data\/feeds\/latest\.json/);
  assert.match(html, /data\/feeds\/archive\.json/);
  assert.match(html, /href="timeline\.html"/);
  assert.doesNotMatch(html, /生命科学与智能/, "life-science atlas is not promoted on the homepage");
});

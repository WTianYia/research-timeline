#!/usr/bin/env node
/**
 * Feed 校验与合并工具（三个文献空间 → 网站公开版的数据同步入口）。
 *
 * 用法：
 *   # 校验一个或多个 feed 文件（schema + id 唯一），失败时退出码为 1
 *   node scripts/export-feed.mjs validate data/feeds/latest.json data/feeds/archive.json
 *
 *   # 把一个新条目（单个 JSON 对象，或 {items:[...]}）合并进 latest.json
 *   # 以 id 去重：同 id 条目会被新条目替换，重复执行结果不变（幂等）
 *   node scripts/export-feed.mjs merge new-item.json [data/feeds/latest.json]
 *
 * 定时任务同步流程：更新空间的同时生成条目 JSON → merge 进 latest.json →
 * validate → 提交。历史条目定期从 latest 移入 archive.json（同为 {items:[...]} 结构）。
 *
 * 条目 schema（见 docs/spaces-sync-design.md）：
 *   必填：source（daily|journal|scholar）、id（arXiv 号 / DOI / 清单编号）、
 *         title、authors
 *   可选：venue、date（YYYY 或 YYYY-MM-DD）、class（A|B）、tier（t*|t1|t2|t3）、
 *         directions（1–4 的数组）、verified（fulltext|preprint|abstract）、url、note
 *   未知字段保留但不校验；解析不了的字段应省略，不要猜测填充。
 */
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

export const SOURCES = ["daily", "journal", "scholar"];
export const CLASSES = ["A", "B"];
export const TIERS = ["t*", "t1", "t2", "t3"];
export const VERIFIED = ["fulltext", "preprint", "abstract"];

export function validateItem(item, where = "item") {
  const errors = [];
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    return [`${where}: must be an object`];
  }
  if (!SOURCES.includes(item.source)) {
    errors.push(`${where}: source must be one of ${SOURCES.join("|")}, got ${JSON.stringify(item.source)}`);
  }
  for (const field of ["id", "title", "authors"]) {
    if (typeof item[field] !== "string" || !item[field].trim()) {
      errors.push(`${where}: ${field} is required (non-empty string)`);
    }
  }
  if (item.class !== undefined && !CLASSES.includes(item.class)) {
    errors.push(`${where}: class must be A|B, got ${JSON.stringify(item.class)}`);
  }
  if (item.tier !== undefined && !TIERS.includes(item.tier)) {
    errors.push(`${where}: tier must be ${TIERS.join("|")}, got ${JSON.stringify(item.tier)}`);
  }
  if (item.verified !== undefined && !VERIFIED.includes(item.verified)) {
    errors.push(`${where}: verified must be ${VERIFIED.join("|")}, got ${JSON.stringify(item.verified)}`);
  }
  if (item.directions !== undefined) {
    if (!Array.isArray(item.directions) || item.directions.some((d) => ![1, 2, 3, 4].includes(d))) {
      errors.push(`${where}: directions must be an array of 1-4`);
    }
  }
  if (item.date !== undefined && !/^\d{4}(-\d{2}-\d{2})?$/.test(item.date)) {
    errors.push(`${where}: date must be YYYY or YYYY-MM-DD, got ${JSON.stringify(item.date)}`);
  }
  for (const field of ["venue", "url", "note"]) {
    if (item[field] !== undefined && typeof item[field] !== "string") {
      errors.push(`${where}: ${field} must be a string`);
    }
  }
  return errors;
}

export function validateFeed(feed, where = "feed") {
  if (!feed || typeof feed !== "object" || !Array.isArray(feed.items)) {
    return [`${where}: must be an object with an items array`];
  }
  const errors = [];
  const seen = new Set();
  feed.items.forEach((item, index) => {
    errors.push(...validateItem(item, `${where}.items[${index}] (${item?.id ?? "?"})`));
    if (item?.id) {
      if (seen.has(item.id)) errors.push(`${where}: duplicate id ${item.id}`);
      seen.add(item.id);
    }
  });
  return errors;
}

/** Merge items into a feed by id (replace on conflict). Pure and idempotent. */
export function mergeItems(feed, newItems) {
  const byId = new Map(feed.items.map((item) => [item.id, item]));
  for (const item of newItems) byId.set(item.id, item);
  const items = [...byId.values()].sort((a, b) =>
    String(b.date ?? "").localeCompare(String(a.date ?? "")) || a.id.localeCompare(b.id));
  return { ...feed, items };
}

async function main(argv) {
  const [command, ...args] = argv;
  if (command === "validate") {
    if (!args.length) throw new Error("validate needs at least one feed file");
    let failed = false;
    for (const path of args) {
      const feed = JSON.parse(await readFile(path, "utf8"));
      const errors = validateFeed(feed, path);
      if (errors.length) {
        failed = true;
        console.error(errors.join("\n"));
      } else {
        console.log(`${path}: ok (${feed.items.length} items)`);
      }
    }
    if (failed) process.exitCode = 1;
    return;
  }
  if (command === "merge") {
    const [itemPath, feedPath = "data/feeds/latest.json"] = args;
    if (!itemPath) throw new Error("merge needs a new-item JSON file");
    const incoming = JSON.parse(await readFile(itemPath, "utf8"));
    const newItems = Array.isArray(incoming.items) ? incoming.items : [incoming];
    const itemErrors = newItems.flatMap((item, i) => validateItem(item, `${itemPath}[${i}]`));
    if (itemErrors.length) throw new Error(itemErrors.join("\n"));
    const feed = JSON.parse(await readFile(feedPath, "utf8"));
    const merged = mergeItems(feed, newItems);
    const errors = validateFeed(merged, feedPath);
    if (errors.length) throw new Error(errors.join("\n"));
    await writeFile(feedPath, `${JSON.stringify(merged, null, 1)}\n`, "utf8");
    console.log(`${feedPath}: ${feed.items.length} -> ${merged.items.length} items`);
    return;
  }
  console.error("usage: export-feed.mjs validate <feed.json...> | merge <item.json> [feed.json]");
  process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

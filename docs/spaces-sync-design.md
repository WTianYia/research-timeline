# 三个文献空间的数据同步

数学日报、期刊论文追踪和学者追踪使用相同的数据结构。2026 年 12 月 26 日确定公开范围。网站只读取已导出的公开 JSON，不能直接读取私有空间。

## 更新流程

1. 每个任务生成一批结构化条目，分别用于空间更新和网站导出。`source` 使用 `daily`、`journal` 或 `scholar`。
2. 只导出允许公开的字段。合并工具会保留未知字段，合并前需要检查输入。未经核实的可选字段留空或省略。
3. 用 `merge` 更新 [latest.json](../data/feeds/latest.json)。同一 `id` 的新记录覆盖旧记录，重复导出结果一致。历史条目保存在 [archive.json](../data/feeds/archive.json)。
4. 校验两个文件并审阅差异。获得发布授权后，按[部署手册](../DEPLOYMENT.md)将改动通过 GitHub `main` 发布至 Cloudflare Pages。导出工具本身不执行提交或发布。

```powershell
node scripts/export-feed.mjs merge item.json
node scripts/export-feed.mjs validate data/feeds/latest.json data/feeds/archive.json
git diff -- data/feeds
```

`item.json` 代表本次导出的公开条目，支持单条记录或 `{"items": [...]}`。校验按文件检查格式和 ID 唯一性。首页合并两个文件时以 `latest.json` 为准。

## Feed schema（v1）

必填字段为 `source`、`id`、`title`、`authors`。

| 字段 | 说明 |
|---|---|
| `source` | `daily` / `journal` / `scholar` |
| `id` | arXiv 号、DOI 或清单编号，全站唯一 |
| `title` / `authors` | 题名与作者（原文） |
| `venue` | 期刊名或 `arXiv` |
| `date` | 公告或上线日期 `YYYY`、`YYYY-MM-DD` |
| `class` | `A` / `B`（学者条目可空） |
| `directions` | 研究方向编号数组 1–4 |
| `tier` | 期刊层级 `t*`/`t1`/`t2`/`t3`（仅期刊） |
| `verified` | `fulltext` / `preprint` / `abstract` |
| `url` | arXiv / DOI 链接 |
| `note` | 可选的公开点评，未公开时省略 |

## 收录范围

学者图谱包含唐玉超教授 86 篇论文，生命科学与智能图谱包含 385 篇规范论文。学者条目中的 86 篇属于 117 条完整清单的子集。生命科学图谱保留在时间轴的切换菜单中。

历史回填自 2026 年 12 月 14 日起。更早的日报和完整学者清单需要从来源空间继续核实并导出。

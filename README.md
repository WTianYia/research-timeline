# 优化研究文献站

[本地预览](#本地预览) · [数据同步](docs/spaces-sync-design.md) · [部署与回滚](DEPLOYMENT.md) · [图谱数据重建](docs/life-science-rebuild.md)

首页展示数学日报、期刊论文追踪和学者追踪。可按来源、A/B 类和研究方向筛选，或检索题名与作者。学者时间轴保留唐玉超教授的优化算法图谱和生命科学与智能图谱。

## 项目结构

| 路径 | 用途 |
| --- | --- |
| `index.html`、`data/feeds/` | 三个文献空间的公开首页、最新条目和历史条目 |
| `timeline.html`、`css/`、`js/` | 学者时间轴、样式和交互 |
| `data/`、`data/life-science/` | 两套图谱的公开数据和全文清单 |
| `functions/`、`wrangler.toml` | Cloudflare Pages 接口、静态输出设置和 R2 绑定 |
| `scripts/`、`tests/` | 构建、数据处理和自动化测试 |
| `docs/`、`prototype/` | 数据规范、研究记录与设计原型 |
| `sites/` | 独立的 Sites 适配代码，不参与 Pages 接口路由 |

## 本地预览

在仓库根目录用 Node.js 22 运行构建。预览仅开放本机的静态产物，论文接口需要 Pages Functions 环境。

```powershell
npm run build
python -m http.server 4173 --bind 127.0.0.1 --directory dist/client
```

打开[文献首页](http://127.0.0.1:4173/)、[学者时间轴](http://127.0.0.1:4173/timeline.html)或[生命科学图谱](http://127.0.0.1:4173/timeline.html?profile=life-science)。

## 更新与发布

首页读取 `latest.json` 和 `archive.json`，同一 `id` 优先使用最新条目。按[同步说明](docs/spaces-sync-design.md)校验公开数据。将获准发布的版本合入 GitHub `main` 后，Cloudflare Pages 自动构建。按[部署手册](DEPLOYMENT.md)核对生产版本和实际响应。

## 学者时间轴

时间轴从 `data/papers.csv` 读取论文，以研究方向为泳道，展示论文节点、方法继承关系和阶段总结。

### 数据字段

`papers.csv` 包含 `id, year, title, journal, authors, keywords, summary, direction, type, importance, representative, parent_id, doi`。

优化算法子图的 `data/paper-insights.json` 保存 Grok 4.5 对 86 篇文献生成的结构化精读与创新性判断。重新生成命令为 `node scripts/generate-grok-insights.mjs`。

生命科学与智能子图包含 385 篇规范论文，其 Gemini 3.1 Pro / Antigravity 洞察位于 `data/life-science/paper-insights.json`。流水线优先使用已核验全文，无全文或全文被完整性审计排除时自动降级为摘要或元数据证据。完整的数据处理顺序、失败续跑和审计方法见[生命科学语料重建说明](docs/life-science-rebuild.md)。日常发布沿用已审定的数据。

- `direction` 必须对应 `data/directions.json` 中的方向 ID。
- `type` 支持 `theory`、`extension`、`algorithm`、`application`。
- `importance` 建议取 1–5，控制节点大小。
- `representative` 为 `true` 时纳入“仅显示代表作”。
- `parent_id` 可填写一篇或多篇父论文 ID，多项使用 `|` 分隔。
- 泳道按论文主要贡献划分，不能因为包含图像实验就覆盖其算法或理论主线。
- `parent_id` 只表示明确的算法族、模型族或方法继承关系。共同作者或关键词相似不构成连线。
- 完整审计口径与修订记录见 `docs/literature-data-audit-2026-07-13.md`。

### 交互

- 主画布滚轮只进行纵向滚动。年份跨度与泳道高度仅通过右下角缩放按钮调整。
- 首次加载与适配视图会自动压缩到完整展示六条泳道，左侧图例固定在侧栏底部。
- 首次加载默认关闭文献详情，并将 2026 年竖线与右下角浮动工具栏左边缘对齐。
- 论文节点使用扩展的透明命中区，节点边缘仍优先点击。时间轴空白处移动超过 5px 后才进入万向拖拽，轻微抖动不会移动画布。
- 顶部支持关键词搜索和双端年份筛选，左侧支持研究方向、论文类型、创新性及代表作组合筛选。创新性分为“核心创新、显著扩展、增量改进、应用迁移、证据不足”。
- 节点悬停显示简要书目信息，点击后在右侧查看作者、期刊、DOI、摘要、关键词和直接关联论文。重复点击同一节点可关闭详情。
- 节点右上角的 `+N` 表示同一研究方向、同一年另有 N 篇论文。这些论文节点已经全部显示，并非折叠数量。
- 横向移动年份视图时，论文节点与相关关系线会在绘图区边缘同步渐隐，完全离开后同时隐藏。
- 浮动画布工具支持放大、缩小、适配、关系线开关和全屏，底部密度导航可快速定位年份。
- 可将当前筛选和视图导出为 SVG 或 PNG。

### 论文对话

Pages Functions 读取 R2 中的论文 Markdown，调用智谱 GLM 回答问题。密钥、请求限制和验收步骤见[部署手册](DEPLOYMENT.md)。

### 数据口径

数据由本地核验文献清单生成。方向、论文类型、重要性和继承关系属于研究脉络分析字段，便于可视化，不替代作者本人对研究成果的正式分类。

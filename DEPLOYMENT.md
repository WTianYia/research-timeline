# 网站部署 · Cloudflare Pages

网站使用 [GitHub 仓库](https://github.com/WTianYia/research-timeline) 的 `main` 分支触发 [Pages 自动构建](https://developers.cloudflare.com/pages/configuration/git-integration/)。部署成功后，Pages 提供静态页面，Pages Functions 处理同源 `/api/papers/*` 请求。全文保存在 R2，论文对话由 Functions 调用智谱 GLM。

[日常检查](#日常检查) · [发布](#发布) · [线上验收](#线上验收) · [配置与恢复](#配置与恢复) · [回滚](#回滚)

## 日常检查

从 `research-timeline` 仓库根目录运行，使用 Git、Node.js 22 和 PowerShell 7.3 或更高版本。命令失败时立即停止。先确认工作区和远端版本，保留尚未提交的工作。

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
git status -sb
git rev-parse HEAD
git ls-remote origin refs/heads/main
node scripts/export-feed.mjs validate data/feeds/latest.json data/feeds/archive.json
npm test
npm run check
npm run build
git diff --check
```

本地预览运行 `python -m http.server 4173 --bind 127.0.0.1 --directory dist/client`。检查首页 `/`、`/timeline.html` 和 `/timeline.html?profile=life-science`。静态预览不执行 Functions。需要调试接口时，使用隔离的测试资源和 `npx wrangler pages dev dist/client`。

- `npm run build` 执行 [构建脚本](scripts/build-sites.mjs)，会重新生成 `dist/`。静态发布目录仅为 `dist/client`，包含两份 HTML、样式、脚本、公开 JSON/CSV 和站点验证文件。
- `functions/` 和 [wrangler.toml](wrangler.toml) 留在仓库根目录。Pages 在部署时[单独打包 Functions](https://developers.cloudflare.com/pages/functions/get-started/)。`dist/server` 属于独立的 Sites 构建产物。
- 日常更新直接使用现有 `data/`。更新首页条目见[三空间数据同步](docs/spaces-sync-design.md)。只有重建图谱数据时才使用[生命科学语料重建说明](docs/life-science-rebuild.md)。
- 仅暂存经过检查的文件。凭证、私有缓存、原始 PDF/Markdown、`r2-objects/` 和 `private-research-cache/` 均不得进入 Git 或静态站点。

## 发布

### GitHub 自动部署

1. 通过本地检查后，逐项审阅 `git diff --cached --stat` 和 `git diff --cached --check`，再建立提交。仅在获得发布授权后合并到远端 `main`，或从已核实的本地 `main` 执行 `git push origin main`。
2. 在 GitHub 提交页面检查 **Cloudflare Pages** 的构建结果。进入 Cloudflare 的 **Workers & Pages → research-timeline → Deployments** 核对 Production 部署。分支预览和构建中的记录不能作为生产验收依据。
3. 对比远端 `main` 与 Production Source，确认构建成功且版本一致，再进行线上验收。若构建失败，查看该次构建日志中的首个错误，确认生产入口实际提供的内容。

```powershell
git ls-remote origin refs/heads/main
npx wrangler pages deployment list --project-name research-timeline --environment production
```

### 手动发布备用方案

仅在自动发布不可用、已查明原因并获准手动发布时使用。先完成日常检查，在同一会话里核对版本并重新构建。自动发布已成功时跳过此步骤。

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ((git branch --show-current) -ne 'main') { throw '请先核对生产分支' }
if (git status --porcelain) { throw '请先检查工作区改动' }
$Commit = git rev-parse HEAD
$Remote = git ls-remote --exit-code origin refs/heads/main
if (($Remote -split '\s+')[0] -ne $Commit) { throw '本地提交与 GitHub main 不一致' }
npm test
npm run check
npm run build
npx wrangler pages deploy dist/client --project-name research-timeline --branch main --commit-hash $Commit
```

[Wrangler 直接部署](https://developers.cloudflare.com/workers/wrangler/commands/pages/)会创建生产部署，不会替你同步 GitHub。

## 线上验收

对 [Pages 默认域名](https://research-timeline.pages.dev/)、[www](https://www.wtianyia.site/) 和[根域名](https://wtianyia.site/) 分别检查。记录实际的跳转、证书和最终页面，按本次发布内容判断版本。

| 验收对象 | 通过条件 |
| --- | --- |
| 首页和学者时间轴 | 首页显示三个栏目，时间轴可加载两套图谱 |
| `data/feeds/latest.json`、`data/feeds/archive.json` | 响应是 JSON，`items` 为数组，内容与本次构建一致 |
| `data/profiles.json` 和两套 `papers.csv` | 返回对应格式，能解析且无首页 HTML 回退 |
| `/api/papers/A1/pdf`、`/api/papers/A1/md` | 已有样本返回 PDF 和 Markdown，检查实际类型 |
| 论文对话 | 检查域名限流和 Functions 配置。获准使用模型额度后再发起真实提问 |

以下只读示例检查两个公开数据文件。即使返回 HTTP 200，也要拒绝 HTML 回退或内容不符的结果。

```powershell
$ErrorActionPreference = 'Stop'
foreach ($site in 'research-timeline.pages.dev', 'www.wtianyia.site', 'wtianyia.site') {
  foreach ($file in 'latest.json', 'archive.json') {
    $url = "https://$site/data/feeds/$file"
    $response = Invoke-WebRequest -Uri $url -TimeoutSec 20
    if ($response.Headers['Content-Type'][0] -notmatch '^application/json\b') { throw "响应类型异常 $url" }
    $actual = $response.Content | ConvertFrom-Json
    $expected = Get-Content -Raw -LiteralPath "dist/client/data/feeds/$file" | ConvertFrom-Json
    if ($actual.items -isnot [array] -or
        (ConvertTo-Json $actual -Depth 32 -Compress) -cne (ConvertTo-Json $expected -Depth 32 -Compress)) {
      throw "数据与本次构建不一致 $url"
    }
    "OK $url"
  }
}
```

交付时记录时间、提交 SHA、Production 部署、域名与接口结果、未测项目及上一个可用部署。不得把本地构建成功写成线上发布成功。

## 配置与恢复

首次创建或恢复项目时，在 Cloudflare 连接 GitHub 仓库，按下表核对。已有项目先检查现状。域名、存储和密钥变更需要单独确认影响范围。

| Pages 设置 | 项目值 |
| --- | --- |
| Project name | `research-timeline` |
| Git repository | `WTianYia/research-timeline` |
| Production branch | `main` |
| Framework preset / Root directory | `None` / 仓库根目录 |
| Build command | `npm run build` |
| Build output directory | `dist/client` |
| R2 binding | `PAPERS_BUCKET` → `tang-research-papers` |
| Production Secret | `ZHIPU_API_KEY`，仅服务端使用 |

**自定义域名**　检查 [Custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/)、权威 DNS 和 HTTPS。根域名需要同一账号下的 Cloudflare 区域。为 `www` 关联 Pages 项目并核验解析目标。保留其他业务的 DNS 记录。日常代码更新无需变更解析。

**全文存储**　检查 [R2 绑定](https://developers.cloudflare.com/pages/functions/bindings/)、`data/pdf-manifest.json` 与 `data/markdown-manifest.json`。按论文 ID 匹配 `papers/A1.pdf`、`markdown/A1.md` 等对象。已有对象先核验，避免覆盖。清单中原本缺失的全文无需补造。交接包的恢复与校验步骤见包根目录说明。

**对话接口**　使用 `npx wrangler pages secret put ZHIPU_API_KEY --project-name research-timeline` 交互设置 [Secret](https://developers.cloudflare.com/pages/functions/bindings/#secrets)，修改后重新部署。不要把密钥写进文档、命令参数或仓库。对外开放前，核查各入口的访问策略和 [WAF 限流规则](https://developers.cloudflare.com/waf/rate-limiting-rules/)，覆盖 `/api/papers/*/chat`。单独评估默认域名和预览域名的访问范围。

Functions 使用 [CF-Connecting-IP](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip) 识别客户端，每个实例内每分钟最多 30 次。实例之间不共享配额。请求仅接受 JSON，最大 64 KiB，问题最多 2000 字符，最近 8 条历史消息每条最多 4000 字符。模型超时默认 20 秒，`GLM_TIMEOUT_MS` 上限为 60000 毫秒。超限返回 429 并带 `Retry-After`，请求过大返回 413，格式不支持返回 415。

## 回滚

先记录故障部署和上一个已验证版本。获准回滚后，在 Pages 的 **Deployments** 中选择[已成功的生产部署](https://developers.cloudflare.com/pages/configuration/rollbacks/)并执行 Rollback。重新验收两个域名、数据和接口。

代码修复或 `git revert` 通过正常审查后再合入 `main`，防止下一次自动构建重新发布故障版本。R2 对象、密钥和域名配置需分别核对，不能依靠代码回滚恢复。

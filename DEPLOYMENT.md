# 研究图谱网站完整部署手册

> 最后现场核验：2026-08-08<br>
> 适用仓库：<https://github.com/WTianYia/research-timeline><br>
> 正式域名：<https://wtianyia.site/>、<https://www.wtianyia.site/><br>
> Cloudflare Pages：<https://research-timeline.pages.dev/>

本手册面向第一次接触项目的人或 AI。严格按顺序执行，即可完成 GitHub、Cloudflare Pages/R2 和腾讯云轻量应用服务器的部署、验证与回滚。

## 0. 执行入口：先选择本次任务

不要把“部署到 Cloudflare”和“更新正式域名”当成同一件事。先按目标选择路径：

| 目标 | 必须执行的章节 | 最终入口 |
|---|---|---|
| 更新当前正式网站 | 第 4、5、6、8、10、13 节 | 腾讯云 Nginx；API 由 Cloudflare 提供 |
| 从零重建全部服务 | 第 4、5.1、6.4、7、8.3、9.1、10、13 节 | 腾讯云 + Cloudflare 混合架构 |
| 改成纯 GitHub + Cloudflare | 第 4、5、6、7、9.2、10、13 节 | Cloudflare Pages |
| 只更新 PDF/Markdown | 第 7.2 或 7.3 节，然后执行第 10.3 节 | Cloudflare R2 + Pages Functions |
| 故障恢复 | 第 11、12 节 | 恢复到最后一个已验证版本 |

当前默认生产方案是“GitHub + Cloudflare + 腾讯云混合架构”。日常更新可直接使用第 8.1 节的一键 PowerShell 脚本；该脚本只接受已经提交且工作区干净的 `main`。

### 0.1 操作者必须具备的权限

| 系统 | 最低权限 | 验证方式 |
|---|---|---|
| GitHub | 仓库 `WTianYia/research-timeline` 写权限 | `gh auth status` |
| Cloudflare | Pages、R2、Secrets 的读写权限 | `npx wrangler whoami` |
| 腾讯云 | 轻量服务器控制台访问权；服务器 SSH 权限 | `ssh root@192.144.253.52` |
| DNSPod | `wtianyia.site` 解析记录修改权限 | 控制台查看 `@`、`www` 记录 |
| 域名注册商 | 仅在迁移权威 NS 时需要 | 可修改域名 Nameserver |

密码、Token、API Key 和 SSH 私钥不写入本文档，也不通过 Git 传递。接手者只需在自己的设备完成对应平台登录。

### 0.2 交给 AI 执行时的硬性规则

AI 必须遵守以下顺序，不得跳过核验直接覆盖生产环境：

1. 先执行只读检查：`git status -sb`、`git remote -v`、`git branch --show-current`、公共 DNS 查询、线上 HTTP 检查。
2. 明确列出准备提交的文件；禁止无审查地使用 `git add -A`。
3. 发现工作区存在无关改动时保留这些改动，不使用 `git reset --hard` 或 `git checkout --` 清理。
4. 只有本地测试全部通过且提交已推送后，才能更新腾讯云静态目录。
5. 覆盖服务器前创建备份；Nginx 配置必须先通过 `nginx -t`。
6. 涉及 DNS、删除 R2 对象、删除服务器备份或替换密钥时，必须把操作对象和影响范围写入执行记录。
7. 最终必须按第 15 节输出 SHA、Pages 部署、DNS、HTTP、API、证书和回滚点证据。

## 1. 先理解当前架构

本项目不是“只推送 GitHub 就一定更新正式域名”的单一托管架构，而是以下混合架构：

```mermaid
flowchart LR
    U[访问者] --> DNS[DNSPod 权威 DNS]
    DNS -->|A 记录| N[腾讯云 192.144.253.52\nNginx 静态站点]
    N -->|index.html / css / js / data| U
    N -->|/api/* 反向代理| P[Cloudflare Pages Functions]
    P --> R2[Cloudflare R2\nPDF 与 Markdown]
    P --> GLM[智谱 GLM API]
    G[GitHub main] -->|自动构建| PAGES[Cloudflare Pages 静态版本]
    PAGES --> P
```

当前正式访问链路是：

1. `wtianyia.site` 和 `www.wtianyia.site` 的权威 DNS 在 DNSPod。
2. 两个域名都解析到腾讯云服务器 `192.144.253.52`。
3. Nginx 从 `/var/www/research-timeline` 提供静态文件。
4. Nginx 将 `/api/` 转发到 `https://research-timeline.pages.dev`。
5. Cloudflare Pages Functions 从 R2 读取 PDF/Markdown，并用加密环境变量调用 GLM。
6. GitHub `main` 推送会自动更新 Pages，但不会自动复制静态文件到腾讯云服务器。

因此，当前生产模式下每次发布必须同时完成：

- 推送 GitHub `main`，让 Cloudflare Pages/Functions 更新；
- 把静态文件同步到腾讯云 `/var/www/research-timeline`。

## 2. 当前配置清单

| 项目 | 当前值 |
|---|---|
| 本地项目目录 | `C:\Users\33084\Desktop\唐玉超老师的文章\research-timeline` |
| GitHub 仓库 | `WTianYia/research-timeline` |
| 生产分支 | `main` |
| Pages 项目名 | `research-timeline` |
| Pages 默认域名 | `research-timeline.pages.dev` |
| R2 桶 | `tang-research-papers` |
| R2 绑定名 | `PAPERS_BUCKET` |
| GLM 密钥名 | `ZHIPU_API_KEY` |
| 可信 API 反向代理 | `TRUSTED_REVERSE_PROXY_IPS=192.144.253.52` |
| 腾讯云服务器 | `192.144.253.52` |
| SSH 用户 | `root` |
| 服务器系统 | OpenCloudOS 9.6 |
| Nginx | 1.26.3 |
| 服务器站点目录 | `/var/www/research-timeline` |
| 服务器备份目录 | `/var/backups` |
| Nginx 配置 | `/etc/nginx/nginx.conf` |
| TLS 证书 | `/etc/letsencrypt/live/www.wtianyia.site/fullchain.pem` |
| TLS 私钥 | `/etc/letsencrypt/live/www.wtianyia.site/privkey.pem` |
| 证书自动续期 | `certbot-renew.timer` |
| 权威 DNS | DNSPod：`azalea.dnspod.net`、`coast.dnspod.net` |
| 当前 DNS | `@ A 192.144.253.52`；`www A 192.144.253.52`；TTL 600 |

2026-08-08 的只读现场核验历史基线（发布前）：

- GitHub `main` 历史基线：`c48dedd90a3f07d33779bab3c2126fe71332732e`；
- Cloudflare Pages 同次历史基线 Production Source：`c48dedd`；
- R2 桶 `tang-research-papers` 存在，生产环境 Secret `ZHIPU_API_KEY` 存在且值已加密；
- 公共 DoH 查询的 `wtianyia.site` 和 `www.wtianyia.site` 均为 `192.144.253.52`；
- 腾讯云主机为 OpenCloudOS 9.6，Nginx 1.26.3 正常运行；
- Let's Encrypt 证书覆盖根域名和 `www`，当前到期时间为 2026-10-26；
- 首页、`data/profiles.json`、A1 PDF、A1 Markdown 和 Pages 默认域名均返回 200。

固定 SHA 只用于追溯当时的已知可用版本，不代表当前生产提交。任何接手者都必须先执行以下实时查询，再执行第 10 节；禁止把上述历史 SHA 当作本次部署目标：

```powershell
$LiveGitHubCommit = (git ls-remote origin refs/heads/main).Split("`t")[0]
"GitHub main now: $LiveGitHubCommit"
npx wrangler pages deployment list --project-name research-timeline
```

其余 IP、证书期限和服务状态同样是历史核验快照，不是永久常量。

## 3. 哪些文件部署到哪里

### 3.1 GitHub 和 Cloudflare Pages

Pages 静态输出目录固定为 `dist/client`，由 `npm run build` 生成，仅包含：

- `index.html`
- `css/`
- `js/`
- `data/`：前端运行必需的公开数据端点
- `2a6cad9c334da345c9b65dfe3a050556.txt`：站点归属验证文件

项目根目录下的 `functions/` 是 Pages Functions 源目录，必须留在项目根目录，不能复制进 `dist/client`。Cloudflare Pages CI 或 Wrangler 在部署 `dist/client` 静态输出时会从项目根目录发现并打包 `functions/`；`wrangler.toml` 同样保留在项目根目录，用于 Pages 和 R2 绑定配置。

### 3.2 腾讯云服务器

腾讯云只部署 `npm run build` 生成的 `dist/client` 静态产物：

- `index.html`
- `css/`
- `js/`
- `data/`
- `2a6cad9c334da345c9b65dfe3a050556.txt`

不要把以下内容复制到 Nginx 站点目录：

- `.git/`
- `node_modules/`
- `tests/`
- `functions/`
- `.env*`、`.dev.vars*`
- 本地 PDF/Markdown 原始文件

### 3.3 Cloudflare R2

PDF 和 Markdown 不进入 GitHub，也不放在腾讯云静态目录。R2 对象键必须保持：

```text
papers/A1.pdf
papers/A2.pdf
...
markdown/A1.md
markdown/A2.md
...
```

前端清单位于：

- `data/pdf-manifest.json`
- `data/markdown-manifest.json`

对象键、论文 ID 和清单必须一致，否则接口会返回 404。

## 4. 本地环境准备

推荐环境与当前已验证环境一致：

- Windows 11；PowerShell 7 或 Git Bash
- Git
- Node.js 22；npm 10
- GitHub CLI `gh`
- Wrangler 4
- OpenSSH 客户端

PowerShell 进入项目：

```powershell
Set-Location 'C:\Users\33084\Desktop\唐玉超老师的文章\research-timeline'
```

Git Bash 等价路径：

```bash
cd /c/Users/33084/Desktop/唐玉超老师的文章/research-timeline
```

其他电脑可以把仓库放在任意目录，但后续一键脚本中的 `$ProjectDir` 必须改成真实绝对路径。

若电脑上还没有仓库，先执行：

```powershell
Set-Location 'C:\Users\33084\Desktop\唐玉超老师的文章'
git clone https://github.com/WTianYia/research-timeline.git
Set-Location '.\research-timeline'
git switch main
```

检查工具：

```powershell
git --version
node --version
npm --version
gh --version
ssh -V
npx wrangler --version
```

若 `git`、`npm`、`npx` 或 `curl` 超时，先检查本机代理是否正在监听，再只对当前终端临时设置代理。当前电脑常用代理端口为 `127.0.0.1:7897`，但每次都应以实际监听端口为准：

```powershell
Test-NetConnection 127.0.0.1 -Port 7897
$env:HTTP_PROXY = 'http://127.0.0.1:7897'
$env:HTTPS_PROXY = 'http://127.0.0.1:7897'
git ls-remote https://github.com/WTianYia/research-timeline.git HEAD
```

Git Bash 等价设置：

```bash
export HTTP_PROXY=http://127.0.0.1:7897
export HTTPS_PROXY=http://127.0.0.1:7897
git ls-remote https://github.com/WTianYia/research-timeline.git HEAD
```

不要为了临时网络故障直接改写系统代理或全局 Git 配置；先确认监听端口和真实远端连通性。

登录 GitHub：

```powershell
gh auth login
gh auth status
```

登录 Cloudflare：

```powershell
npx wrangler login
npx wrangler whoami
```

检查 SSH：

```powershell
ssh -o BatchMode=yes -o ConnectTimeout=10 root@192.144.253.52 "printf 'SSH_OK\n'"
```

看到 `SSH_OK` 才继续。失败时检查腾讯云防火墙 TCP 22、服务器 IP、SSH 用户和本机公钥授权。

新管理电脑没有 SSH 密钥时，可在 PowerShell 创建专用密钥并把公钥写入服务器。第一次连接需要输入服务器密码：

```powershell
$KeyPath = "$env:USERPROFILE\.ssh\wtianyia_server_ed25519"
ssh-keygen -t ed25519 -f $KeyPath -C 'wtianyia-deploy'
Get-Content "$KeyPath.pub" | ssh root@192.144.253.52 `
  "umask 077; mkdir -p /root/.ssh; cat >> /root/.ssh/authorized_keys"
ssh -i $KeyPath root@192.144.253.52 "printf 'SSH_KEY_OK\n'"
```

腾讯云控制台已绑定密钥时直接使用控制台密钥，不要重复追加未知公钥。

## 5. 数据重建与每次发布前的强制检查

### 5.1 生命科学语料从零重建

本节只在论文清单、全文映射、元数据、Gemini 洞察或文献关系发生变化时执行；普通前端样式发布可直接进入第 5.2 节。“从零重建”是从仓库内已经审定的规范论文清单与覆盖规则重新生成全部派生数据，不是重新抓取最初未经审计的原始清单。

重建依赖两类私有输入：

- `$CorpusRoot\文献MD\_MinerU解析状态.json` 及其记录的本地 PDF、Markdown；
- Antigravity CLI，可执行文件通过 `ANTIGRAVITY_BIN` 指定，模型由脚本固定为 Gemini 3.1 Pro High。

原始论文、绝对路径、模型提示词、逐篇结果和网络缓存写在 `.life-science-work/`。该目录已被 `.gitignore` 排除，**不得提交或部署**到 GitHub、Cloudflare Pages、R2 或腾讯云。公开网站所需的聚合 JSON/CSV 才写入 `data/life-science/`；需要公开 PDF/Markdown 时按第 7.2、7.3 节单独核验并上传 R2。

先在 PowerShell 7 中验证私有输入，并把旧工作缓存移到临时备份。路径检查保证只移动项目根目录下精确名为 `.life-science-work` 的目录：

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$ProjectDir = 'C:\Users\33084\Desktop\唐玉超老师的文章\research-timeline'
$CorpusRoot = 'C:\Users\33084\Desktop\生命科学与智能'
$env:ANTIGRAVITY_BIN = 'C:\Users\33084\AppData\Local\agy\bin\agy.exe'

function Assert-NativeSuccess([string]$Step) {
  if ($LASTEXITCODE -ne 0) {
    throw "$Step 失败，退出码 $LASTEXITCODE"
  }
}

Set-Location $ProjectDir
$ProjectPath = (Resolve-Path -LiteralPath '.').Path
$StatusFile = Join-Path $CorpusRoot '文献MD\_MinerU解析状态.json'
if (-not (Test-Path -LiteralPath $StatusFile -PathType Leaf)) {
  throw "缺少 MinerU 解析状态文件：$StatusFile"
}
if (-not (Test-Path -LiteralPath $env:ANTIGRAVITY_BIN -PathType Leaf)) {
  throw "缺少 Antigravity CLI：$env:ANTIGRAVITY_BIN"
}

$WorkDir = Join-Path $ProjectPath '.life-science-work'
if (Test-Path -LiteralPath $WorkDir) {
  $ResolvedWorkDir = (Resolve-Path -LiteralPath $WorkDir).Path
  if ([IO.Path]::GetDirectoryName($ResolvedWorkDir) -ne $ProjectPath -or
      [IO.Path]::GetFileName($ResolvedWorkDir) -ne '.life-science-work') {
    throw "拒绝移动未通过边界检查的目录：$ResolvedWorkDir"
  }
  $WorkBackup = Join-Path $env:TEMP ("research-timeline-life-work-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
  Move-Item -LiteralPath $ResolvedWorkDir -Destination $WorkBackup
  "旧私有缓存备份：$WorkBackup"
}
```

然后严格按下列依赖顺序执行。每个原生命令后都显式检查退出码；任何一步失败都停止，不能继续组装或发布不完整结果：

```powershell
npm run life:corpus
Assert-NativeSuccess 'life:corpus'

# 第一遍索引先建立本地全文覆盖，供后续元数据与开放获取步骤使用。
npm run life:index -- --corpus-root="$CorpusRoot"
Assert-NativeSuccess 'life:index initial'

npm run life:metadata
Assert-NativeSuccess 'life:metadata'
npm run life:crossref
Assert-NativeSuccess 'life:crossref'
npm run life:semantic
Assert-NativeSuccess 'life:semantic'
npm run life:oa
Assert-NativeSuccess 'life:oa'

# 第二遍索引纳入 OpenAlex、Crossref、Semantic Scholar 与开放获取全文结果。
npm run life:index -- --corpus-root="$CorpusRoot"
Assert-NativeSuccess 'life:index final'
npm run life:bibliography
Assert-NativeSuccess 'life:bibliography'
npm run life:evidence
Assert-NativeSuccess 'life:evidence before Antigravity'

npm run life:antigravity -- --concurrency=2
Assert-NativeSuccess 'life:antigravity'

# 不允许带 --allow-partial；缺少任一规范论文结果时必须失败。
npm run life:assemble
Assert-NativeSuccess 'life:assemble'
npm run life:citations
Assert-NativeSuccess 'life:citations'
npm run life:evidence
Assert-NativeSuccess 'life:evidence final'
npm run life:abstracts
Assert-NativeSuccess 'life:abstracts'
npm run life:lanes
Assert-NativeSuccess 'life:lanes'
```

生产发布禁止使用 `npm run life:assemble -- --allow-partial`。元数据脚本和 Antigravity 会在 `.life-science-work/` 保存逐篇缓存；网络或模型调用中断时保留当前工作目录，修复网络、代理或 CLI 登录后重跑同一命令即可续跑。Antigravity 失败明细位于 `.life-science-work/antigravity-failures.json`，可先只重跑失败 ID，再执行一次全量命令验证所有输入指纹均命中有效缓存：

```powershell
$FailureFile = Join-Path $ProjectDir '.life-science-work\antigravity-failures.json'
if (Test-Path -LiteralPath $FailureFile) {
  $FailedIds = ((Get-Content -Raw -LiteralPath $FailureFile | ConvertFrom-Json).failures.id) -join ','
  if ($FailedIds) {
    npm run life:antigravity -- "--ids=$FailedIds" --concurrency=2
    Assert-NativeSuccess 'retry failed Antigravity IDs'
  }
  Remove-Item -LiteralPath $FailureFile -Force
}
npm run life:antigravity -- --concurrency=2
Assert-NativeSuccess 'verify complete Antigravity cache'
npm run life:assemble
Assert-NativeSuccess 'verify complete assembly'
```

组装完成后先做结构审计。该审计要求覆盖表、洞察、中文标题和摘要都逐篇覆盖规范论文，所有父子关系与类型化关系端点都存在：

```powershell
$AuditProgram = @'
import { readFile } from "node:fs/promises";
import { parseCSV } from "./js/timeline-core.js";

const readJson = async (name) => JSON.parse(await readFile(`data/life-science/${name}`, "utf8"));
const papers = parseCSV(await readFile("data/life-science/papers.csv", "utf8"));
const ids = new Set(papers.map((paper) => paper.id));
const coverage = await readJson("source-coverage.json");
const insights = await readJson("paper-insights.json");
const titles = await readJson("paper-titles-zh.json");
const relations = await readJson("relations.json");
const abstracts = await readJson("source-abstracts.json");

const requireAudit = (condition, message) => {
  if (!condition) throw new Error(message);
};
requireAudit(Object.keys(coverage.sources || {}).length === papers.length, "source coverage is incomplete");
requireAudit(Object.keys(insights).length === papers.length, "paper insights are incomplete");
requireAudit(Object.keys(titles.titles || {}).length === papers.length, "Chinese titles are incomplete");
requireAudit(Object.keys(abstracts.abstracts || {}).length === papers.length, "source abstracts are incomplete");
for (const paper of papers) {
  for (const parent of String(paper.parent_id || "").split("|").filter(Boolean)) {
    requireAudit(ids.has(parent) && parent !== paper.id, `${paper.id} has invalid parent ${parent}`);
  }
}
for (const relation of relations.relations || []) {
  requireAudit(ids.has(relation.source) && ids.has(relation.target), "relation has a missing endpoint");
  requireAudit(relation.source !== relation.target, "relation contains a self-loop");
}
console.log(`LIFE_DATA_AUDIT_OK papers=${papers.length} relations=${relations.relations?.length || 0}`);
'@
$AuditProgram | node --input-type=module -
Assert-NativeSuccess 'life-science structural audit'

node --test tests/life-science-enrichment.test.js
Assert-NativeSuccess 'life-science enrichment tests'
npm test
Assert-NativeSuccess 'full test suite'
npm run check
Assert-NativeSuccess 'syntax check'
npm run build
Assert-NativeSuccess 'production build'
git diff --check
Assert-NativeSuccess 'git diff whitespace audit'
git status --short
Assert-NativeSuccess 'git status'
```

看到 `LIFE_DATA_AUDIT_OK`、全部测试通过、构建成功，并人工审阅 `git status --short` 中所有公开派生文件后，才进入第 6 节。`.life-science-work/` 及原始语料不应出现在待提交清单中；若出现，立即停止并修复忽略规则。

### 5.2 发布前测试与本地预览

不要在不清楚本地改动范围时运行 `git add -A`，也不要使用 `git reset --hard`。

```powershell
Set-Location 'C:\Users\33084\Desktop\唐玉超老师的文章\research-timeline'

git status -sb
git fetch origin
git switch main
git pull --ff-only origin main

npm test
npm run check
npm run build
```

通过标准：

- `npm test` 没有失败项；
- `npm run check` 退出码为 0；
- `npm run build` 输出 `Sites build created dist/server and dist/client`；
- 没有不属于本次发布的临时文件或密钥。

本地预览：

```powershell
python -m http.server 8765 --directory dist/client
```

在浏览器打开 <http://127.0.0.1:8765/>。不要双击 `index.html`，否则浏览器可能阻止 CSV/JSON 请求。

## 6. GitHub + Cloudflare Pages 部署

### 6.1 提交并推送生产分支

明确列出本次需要提交的文件，以下仅为示例：

```powershell
git add -- .gitattributes .gitignore README.md DEPLOYMENT.md package.json wrangler.toml index.html css js data deploy functions scripts sites tests 2a6cad9c334da345c9b65dfe3a050556.txt
git diff --cached --check
git diff --cached --stat
git commit -m "Deploy updated research timeline"
git push origin main
```

确认本地与远端提交一致：

```powershell
$LocalCommit = git rev-parse HEAD
$RemoteCommit = (git ls-remote origin refs/heads/main).Split("`t")[0]
"local=$LocalCommit"
"remote=$RemoteCommit"
if ($LocalCommit -ne $RemoteCommit) { throw 'GitHub main 与本地 HEAD 不一致' }
```

### 6.2 自动部署

当前 Pages 项目已连接 GitHub，推送 `main` 会触发生产部署。检查：

```powershell
npx wrangler pages project list
npx wrangler pages deployment list --project-name research-timeline
```

最新 Production 部署的 `Branch` 应为 `main`，`Source` 应与 `git rev-parse --short HEAD` 一致。

当前使用的是 Cloudflare GitHub App 集成，不依赖仓库中的 GitHub Actions 工作流。初次授权时，应只给 Cloudflare 所需仓库访问权限，并在 Pages 的 **Settings → Builds → Branch control** 中确认 Production branch 为 `main`。

Cloudflare 官方说明：Git 集成会在分支推送时自动部署，并为非生产分支生成预览版本：

- <https://developers.cloudflare.com/pages/configuration/git-integration/>
- <https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/>

### 6.3 自动部署未触发时的手动部署

在测试通过且工作区内容明确后执行：

```powershell
$Commit = git rev-parse HEAD
npx wrangler pages deploy dist/client `
  --project-name research-timeline `
  --branch main `
  --commit-hash $Commit
```

该命令只把 `dist/client` 作为静态资源目录；项目根目录的 `functions/` 会由 Pages 单独发现并打包。官方 Wrangler 部署说明：

- <https://developers.cloudflare.com/pages/get-started/direct-upload/>
- <https://developers.cloudflare.com/workers/wrangler/commands/pages/>

该命令是故障兜底，会在部署历史中额外产生一次 Production 部署。正常情况下优先等待 Git 集成完成；只有最新 Source 长时间不是当前提交或 Git 集成故障时才手动执行。Cloudflare 项目创建方式具有约束：Git 集成项目不能原地改成 Direct Upload 项目，Direct Upload 项目也不能原地改成 Git 集成项目；需要改变类型时应新建 Pages 项目，不要删除当前可用项目后再试。

### 6.4 Pages 初次重建

仅在原 Pages 项目丢失时执行：

1. 登录 Cloudflare 控制台。
2. 进入 **Workers & Pages → Create → Pages → Connect to Git**。
3. 选择 GitHub 仓库 `WTianYia/research-timeline`。
4. 项目名设置为 `research-timeline`。
5. 生产分支设置为 `main`。
6. Framework preset 选择 `None`。
7. Root directory 设置为 `/`。
8. Build command 设置为 `npm run build`。
9. Build output directory 设置为 `dist/client`。
10. 首次部署完成后配置 R2 绑定和 GLM 密钥，再重新部署。

首次部署完成后，在 Cloudflare 控制台核对：

- **Settings → Builds**：Git 仓库正确，Production branch 为 `main`；
- **Settings → Bindings**：Production 环境存在 `PAPERS_BUCKET → tang-research-papers`；
- **Settings → Variables and Secrets**：Production 环境存在加密的 `ZHIPU_API_KEY`；
- **Custom domains**：只把实际使用的域名保持为 Active；
- **Deployments**：最新部署为 Production，Source 与 GitHub `main` 一致。

`wrangler.toml` 的核心配置应保持：

```toml
name = "research-timeline"
pages_build_output_dir = "dist/client"
compatibility_date = "2026-07-13"

[[r2_buckets]]
binding = "PAPERS_BUCKET"
bucket_name = "tang-research-papers"

[env.production]

[[env.production.r2_buckets]]
binding = "PAPERS_BUCKET"
bucket_name = "tang-research-papers"
```

## 7. Cloudflare R2、PDF、Markdown 与 GLM

### 7.1 检查或创建 R2 桶

```powershell
npx wrangler r2 bucket list
```

若列表中没有 `tang-research-papers`：

```powershell
npx wrangler r2 bucket create tang-research-papers
```

Pages Functions 通过 `PAPERS_BUCKET` 绑定访问该私有桶。Cloudflare 官方绑定说明：

- <https://developers.cloudflare.com/pages/functions/bindings/>
- <https://developers.cloudflare.com/r2/get-started/workers-api/>

### 7.2 上传 PDF

先只检查，不上传：

```powershell
node scripts/upload-pdfs-to-r2.mjs `
  --bucket tang-research-papers `
  --mineru-dir 'C:\Users\33084\Desktop\唐玉超老师的文章\02_唐玉超文献检索_2026-07-03\MinerU解析_2026-07-03' `
  --dry-run
```

确认论文 ID、文件数量和大小正确后上传：

```powershell
node scripts/upload-pdfs-to-r2.mjs `
  --bucket tang-research-papers `
  --mineru-dir 'C:\Users\33084\Desktop\唐玉超老师的文章\02_唐玉超文献检索_2026-07-03\MinerU解析_2026-07-03'
```

只选择指定论文上传：

```powershell
node scripts/upload-pdfs-to-r2.mjs --only A1,A2,A3
```

脚本会读取 `upload-progress.json`，已经标记完成的 ID 会被跳过。确实需要强制重传指定论文时，先保留进度备份，再清空进度并限制 `--only`：

```powershell
Copy-Item upload-progress.json "$env:TEMP\upload-progress.backup.json" -ErrorAction SilentlyContinue
Remove-Item upload-progress.json -ErrorAction SilentlyContinue
node scripts/upload-pdfs-to-r2.mjs --only A1,A2,A3
```

### 7.3 上传 Markdown

先检查并刷新清单：

```powershell
node scripts/upload-markdown-to-r2.mjs `
  --bucket tang-research-papers `
  --mineru-dir 'C:\Users\33084\Desktop\唐玉超老师的文章\02_唐玉超文献检索_2026-07-03\MinerU解析_2026-07-03' `
  --write-manifest `
  --dry-run
```

确认后上传：

```powershell
node scripts/upload-markdown-to-r2.mjs `
  --bucket tang-research-papers `
  --mineru-dir 'C:\Users\33084\Desktop\唐玉超老师的文章\02_唐玉超文献检索_2026-07-03\MinerU解析_2026-07-03' `
  --write-manifest
```

`--write-manifest` 修改 `data/markdown-manifest.json` 后，必须重新测试、执行 `npm run build`、提交、推送，并把新的 `dist/client` 同步到腾讯云。

强制重传指定 Markdown 时采用同样方式：

```powershell
Copy-Item upload-markdown-progress.json "$env:TEMP\upload-markdown-progress.backup.json" -ErrorAction SilentlyContinue
Remove-Item upload-markdown-progress.json -ErrorAction SilentlyContinue
node scripts/upload-markdown-to-r2.mjs --only A1,A2,A3
```

上传进度文件已被 `.gitignore` 排除。删除进度文件会让脚本重新检查并上传对象，但不会删除 R2 中的旧对象。

### 7.4 配置 GLM 密钥

绝对不要把真实 API Key 写入 Git、`wrangler.toml`、部署文档或聊天截图。

设置加密密钥：

```powershell
npx wrangler pages secret put ZHIPU_API_KEY --project-name research-timeline
```

按提示粘贴密钥。检查密钥名，不会显示密钥值：

```powershell
npx wrangler pages secret list --project-name research-timeline
```

设置或更换密钥后重新部署 Pages。Cloudflare 官方建议通过加密 Secrets 保存 API Key：

- <https://developers.cloudflare.com/pages/functions/bindings/#secrets>

### 7.5 GLM 对话接口的默认防护

`functions/_lib/glm-chat.js` 不依赖额外服务即可启用以下默认保护：

- 只接受 `Content-Type: application/json`；浏览器可直接发送的 `text/plain` 等简单请求会在读取存储或调用模型前返回 `415`；
- JSON 请求体最多 `64 KiB`，超过后返回 `413`；
- 当前问题最多 `2000` 字符，最近 8 条有效历史消息中每条最多 `4000` 字符，超过后返回 `413`；上游回复会截到 `4000` 字符后再返回，保证它能安全进入下一轮上下文；
- 调用 GLM 的完整上游阶段默认最多等待 `20` 秒，超时返回 `504`，普通网络故障返回不含内部异常的 `502`；
- 同一客户端地址在单个 Pages Functions 实例内每分钟最多调用 `30` 次，超过后返回 `429` 和 `Retry-After`；
- 直接访问 Pages 时优先采用 Cloudflare 写入的 `CF-Connecting-IP`；经已配置的腾讯云反向代理访问时，只有 `CF-Connecting-IP` 命中 `TRUSTED_REVERSE_PROXY_IPS` 才信任被 Nginx 覆盖写入的单值 `X-Forwarded-For`；
- JSON、问题长度和历史长度验证通过后才消耗限流配额，无效请求不会占用正常读者配额；
- 无法取得客户端地址时不套用共享的“匿名用户”桶，避免把所有访问者误判为同一用户。

可信腾讯云地址已作为普通变量 `TRUSTED_REVERSE_PROXY_IPS` 写入 `wrangler.toml`；更换服务器公网 IP 时必须同步更新。确实需要调整 GLM 超时时间时，可在 Pages 的 **Settings → Variables and Secrets** 中添加可选普通变量 `GLM_TIMEOUT_MS`；代码将有效正数限制在最多 `60000` 毫秒，变量缺失或无效时继续使用 20 秒默认值。

内存限流只在当前 Cloudflare 隔离实例生命周期内生效，属于第二道突发保护，不是跨实例的全局配额。正式开放 AI 对话前，必须满足以下二选一的全局入口保护，不能只依赖 Functions 内存桶：

- 腾讯云混合模式：按第 8.2 节启用 Nginx `limit_req`，以真实客户端 IP 对聊天路径限流；
- 纯 Cloudflare 模式：在域名 Zone 的 **Security → WAF → Rate limiting rules** 新建规则，匹配 URI Path `/api/papers/*/chat`，以 IP 为计数特征，先使用每分钟 `10` 次、超限阻断 `60` 秒作为保守起点，再依据实际流量调整。

Cloudflare Free 方案可用 URI Path 和 IP 计数；更高方案可再加入请求方法等字段。官方说明：<https://developers.cloudflare.com/waf/rate-limiting-rules/>。不要把 API Key 或用户标识写入客户端代码。

## 8. 腾讯云服务器日常部署

### 8.1 推荐的一键 PowerShell 发布脚本

以下脚本要求：当前分支为 `main`、工作区干净、改动已经提交。脚本会测试、推送 GitHub、手动保证 Pages 更新、备份服务器旧版本、原子替换静态目录并验证线上结果。

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$ProjectDir = 'C:\Users\33084\Desktop\唐玉超老师的文章\research-timeline'
$Server = 'root@192.144.253.52'
$ProjectName = 'research-timeline'

function Assert-NativeSuccess([string]$Step) {
  if ($LASTEXITCODE -ne 0) {
    throw "$Step 失败，退出码 $LASTEXITCODE"
  }
}

Set-Location $ProjectDir

$Branch = git branch --show-current
Assert-NativeSuccess 'read current branch'
if ($Branch -ne 'main') {
  throw '必须在 main 分支执行生产发布'
}
$WorkingTree = git status --porcelain
Assert-NativeSuccess 'read working tree status'
if ($WorkingTree) {
  throw '工作区不干净：请先检查、提交或移除无关改动'
}

npm test
Assert-NativeSuccess 'npm test'
npm run check
Assert-NativeSuccess 'npm run check'
npm run build
Assert-NativeSuccess 'npm run build'

git push origin main
Assert-NativeSuccess 'git push origin main'
$Commit = git rev-parse HEAD
Assert-NativeSuccess 'read local commit'
$ShortCommit = git rev-parse --short HEAD
Assert-NativeSuccess 'read short commit'
$RemoteLine = git ls-remote origin refs/heads/main
Assert-NativeSuccess 'read GitHub main'
if (-not $RemoteLine) {
  throw 'GitHub main 查询结果为空'
}
$RemoteCommit = $RemoteLine.Split("`t")[0]
if ($Commit -ne $RemoteCommit) {
  throw 'GitHub main 与本地 HEAD 不一致'
}

npx wrangler pages deploy dist/client `
  --project-name $ProjectName `
  --branch main `
  --commit-hash $Commit
Assert-NativeSuccess 'Cloudflare Pages deployment'

$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$Archive = Join-Path $env:TEMP "research-timeline-$ShortCommit.tar.gz"
$RemoteArchive = "/tmp/research-timeline-$ShortCommit.tar.gz"

tar -czf $Archive -C dist/client .
Assert-NativeSuccess 'archive dist/client'

scp -o BatchMode=yes $Archive "${Server}:$RemoteArchive"
Assert-NativeSuccess 'upload server archive'

$RemoteScript = @'
set -euo pipefail

release_id="$1"
stamp="$2"
site_root="/var/www/research-timeline"
stage_root="/var/www/research-timeline.next-${stamp}"
old_root="/var/www/research-timeline.previous-${stamp}"
archive="/tmp/research-timeline-${release_id}.tar.gz"
backup="/var/backups/research-timeline-${stamp}-${release_id}.tar.gz"

test -d "$site_root"
test -f "$archive"
test ! -e "$stage_root"
test ! -e "$old_root"
mkdir -p /var/backups "$stage_root"
tar -xzf "$archive" -C "$stage_root"
test -f "$stage_root/index.html"
test -f "$stage_root/js/timeline.js"
test -f "$stage_root/data/profiles.json"
chmod -R a+rX "$stage_root"

tar -czf "$backup" -C /var/www research-timeline
mv "$site_root" "$old_root"
mv "$stage_root" "$site_root"

if ! nginx -t; then
  mv "$site_root" "${site_root}.failed-${stamp}"
  mv "$old_root" "$site_root"
  exit 1
fi

systemctl reload nginx

if ! curl -fsS --resolve www.wtianyia.site:443:127.0.0.1 \
  https://www.wtianyia.site/data/profiles.json >/dev/null; then
  mv "$site_root" "${site_root}.failed-${stamp}"
  mv "$old_root" "$site_root"
  systemctl reload nginx
  exit 1
fi

rm -rf -- "$old_root"
rm -f -- "$archive"
printf 'SERVER_DEPLOY_OK release=%s backup=%s\n' "$release_id" "$backup"
'@

$RemoteScript | ssh -o BatchMode=yes $Server "bash -s -- '$ShortCommit' '$Stamp'"
Assert-NativeSuccess 'activate server release'

$Checks = @(
  'https://www.wtianyia.site/',
  'https://www.wtianyia.site/data/profiles.json',
  'https://www.wtianyia.site/2a6cad9c334da345c9b65dfe3a050556.txt',
  'https://research-timeline.pages.dev/'
)
foreach ($Url in $Checks) {
  $Response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 30
  "{0} {1} {2}" -f $Response.StatusCode, $Response.Headers['Content-Type'], $Url
}

Remove-Item -LiteralPath $Archive -Force
```

成功标志：

- Wrangler 输出 `Deployment complete`；
- SSH 输出 `SERVER_DEPLOY_OK`；
- 四个 URL 都返回 200；
- `data/profiles.json` 的类型是 `application/json`，不是 `text/html`。

### 8.2 当前 Nginx 配置

仓库中的 `deploy/nginx.conf` 是生产配置模板，下面内容应与它保持一致。更新配置时先把模板上传到 `/tmp`，通过独立语法检查，再备份并替换正式文件：

```powershell
scp deploy/nginx.conf root@192.144.253.52:/tmp/research-timeline-nginx.conf
ssh root@192.144.253.52 "nginx -t -c /tmp/research-timeline-nginx.conf && cp -a /etc/nginx/nginx.conf /etc/nginx/nginx.conf.`$(date +%Y%m%d-%H%M%S).bak && install -m 0644 /tmp/research-timeline-nginx.conf /etc/nginx/nginx.conf && nginx -t && systemctl reload nginx && rm -f /tmp/research-timeline-nginx.conf"
```

当前 `/etc/nginx/nginx.conf` 的站点核心配置如下：

```nginx
user nginx;
worker_processes auto;
error_log /var/log/nginx/error.log notice;
pid /run/nginx.pid;

events { worker_connections 1024; }

http {
    include /etc/nginx/mime.types;
    default_type application/octet-stream;
    log_format main '$remote_addr - $remote_user [$time_local] "$request" $status $body_bytes_sent "$http_referer" "$http_user_agent"';
    access_log /var/log/nginx/access.log main;
    sendfile on;
    keepalive_timeout 65;
    gzip on;
    gzip_types text/plain text/css application/javascript application/json image/svg+xml;

    # 只对 GLM 对话路径计数；每个真实客户端每分钟 10 次，允许 5 次短突发。
    limit_req_zone $binary_remote_addr zone=glm_chat:10m rate=10r/m;
    limit_req_status 429;

    server {
        listen 80 default_server;
        listen [::]:80 default_server;
        server_name wtianyia.site www.wtianyia.site;
        root /var/www/research-timeline;
        location /.well-known/acme-challenge/ { try_files $uri =404; }
        location / { return 301 https://www.wtianyia.site$request_uri; }
    }

    server {
        listen 443 ssl default_server;
        listen [::]:443 ssl default_server;
        http2 on;
        server_name wtianyia.site;
        ssl_certificate /etc/letsencrypt/live/www.wtianyia.site/fullchain.pem;
        ssl_certificate_key /etc/letsencrypt/live/www.wtianyia.site/privkey.pem;
        ssl_protocols TLSv1.2 TLSv1.3;
        return 301 https://www.wtianyia.site$request_uri;
    }

    server {
        listen 443 ssl;
        listen [::]:443 ssl;
        http2 on;
        server_name www.wtianyia.site;
        root /var/www/research-timeline;
        index index.html;
        ssl_certificate /etc/letsencrypt/live/www.wtianyia.site/fullchain.pem;
        ssl_certificate_key /etc/letsencrypt/live/www.wtianyia.site/privkey.pem;
        ssl_protocols TLSv1.2 TLSv1.3;
        ssl_session_cache shared:SSL:10m;
        ssl_session_timeout 1d;
        add_header Strict-Transport-Security "max-age=31536000" always;
        add_header X-Content-Type-Options nosniff always;

        location ~ ^/api/papers/[A-Za-z0-9_-]+/chat$ {
            limit_req zone=glm_chat burst=5 nodelay;
            client_max_body_size 64k;
            proxy_pass https://research-timeline.pages.dev;
            proxy_ssl_server_name on;
            proxy_ssl_name research-timeline.pages.dev;
            proxy_set_header Host research-timeline.pages.dev;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $remote_addr;
            proxy_set_header X-Forwarded-Proto https;
        }

        location /api/ {
            proxy_pass https://research-timeline.pages.dev;
            proxy_ssl_server_name on;
            proxy_ssl_name research-timeline.pages.dev;
            proxy_set_header Host research-timeline.pages.dev;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $remote_addr;
            proxy_set_header X-Forwarded-Proto https;
        }

        location / { try_files $uri $uri/ /index.html; }
    }
}
```

必须使用 `proxy_set_header X-Forwarded-For $remote_addr` 覆盖客户端自带的 XFF，不能使用 `$proxy_add_x_forwarded_for`；否则攻击者可伪造列表首地址并绕过按客户端计数。`wrangler.toml` 中的 `TRUSTED_REVERSE_PROXY_IPS` 必须与腾讯云公网 IP 保持一致，换服务器时两处同时更新。

修改 Nginx 前先备份并验证：

```bash
cp -a /etc/nginx/nginx.conf "/etc/nginx/nginx.conf.$(date +%Y%m%d-%H%M%S).bak"
nginx -t
systemctl reload nginx
```

### 8.3 新腾讯云服务器的首次初始化

1. 在腾讯云轻量应用服务器防火墙中开放：
   - TCP 22：尽量只允许管理者公网 IP；
   - TCP 80：`0.0.0.0/0`；
   - TCP 443：`0.0.0.0/0`。

腾讯云官方要求按最小授权配置轻量服务器防火墙；80、443 对公网开放，22 尽量只允许管理者固定公网 IP：

- <https://cloud.tencent.com/document/product/1207/44577/>
2. 把 DNSPod 的 `@` 和 `www` A 记录指向新服务器公网 IP。
3. SSH 登录后安装服务：

```bash
dnf install -y nginx certbot
mkdir -p /var/www/research-timeline /var/backups
systemctl enable --now nginx
```

4. 先备份 Nginx，并写入只含 HTTP 的临时配置。不要提前引用尚不存在的证书文件：

```bash
cp -a /etc/nginx/nginx.conf "/etc/nginx/nginx.conf.$(date +%Y%m%d-%H%M%S).bak"

cat >/etc/nginx/nginx.conf <<'NGINX_BOOTSTRAP'
user nginx;
worker_processes auto;
error_log /var/log/nginx/error.log notice;
pid /run/nginx.pid;

events { worker_connections 1024; }

http {
    include /etc/nginx/mime.types;
    default_type application/octet-stream;
    access_log /var/log/nginx/access.log;
    sendfile on;

    server {
        listen 80 default_server;
        listen [::]:80 default_server;
        server_name wtianyia.site www.wtianyia.site;
        root /var/www/research-timeline;
        index index.html;
        location /.well-known/acme-challenge/ { try_files $uri =404; }
        location / { try_files $uri $uri/ /index.html; }
    }
}
NGINX_BOOTSTRAP

nginx -t
systemctl reload nginx
```

5. 上传静态文件并确认 HTTP 可访问。
6. 申请证书：

```bash
certbot certonly --webroot \
  -w /var/www/research-timeline \
  -d wtianyia.site \
  -d www.wtianyia.site
```

7. 用本手册第 8.2 节的完整配置替换临时配置，再执行：

```bash
nginx -t
systemctl reload nginx
systemctl enable --now certbot-renew.timer
certbot renew --dry-run
```

8. 检查：

```bash
systemctl is-active nginx
systemctl is-enabled certbot-renew.timer
systemctl is-active certbot-renew.timer
certbot certificates
ss -lntp | grep -E ':(22|80|443) '
```

## 9. DNS 与两种生产模式切换

### 9.1 当前模式：腾讯云作为正式入口

在当前权威 DNSPod 中保持：

| 主机记录 | 类型 | 值 | TTL |
|---|---|---|---|
| `@` | A | `192.144.253.52` | 600 |
| `www` | A | `192.144.253.52` | 600 |

该模式下 GitHub/Pages 更新后仍必须同步腾讯云静态文件。

### 9.2 完整切换到 GitHub + Cloudflare Pages

推荐的完整切换方式是把域名权威 DNS 迁移到 Cloudflare，再绑定根域名和 `www`。Cloudflare 官方要求：Pages 使用根域名时，该根域名必须作为 Cloudflare Zone，并把域名服务器改为 Cloudflare 分配的 NS：

- <https://developers.cloudflare.com/pages/configuration/custom-domains/>

执行顺序：

1. 在 Cloudflare 添加站点 `wtianyia.site`。
2. 完整复制 DNSPod 中现有 A、CNAME、TXT、MX、CAA 等记录，尤其保留备案、站点验证和邮件记录。
3. 在域名注册商处把权威 NS 从 DNSPod 改为 Cloudflare 给出的两条 NS。
4. 等公共 DNS 查询确认 NS 已切换。
5. 进入 **Workers & Pages → research-timeline → Custom domains**。
6. 添加 `wtianyia.site` 和 `www.wtianyia.site`。
7. 让 Cloudflare 创建指向 `research-timeline.pages.dev` 的记录并签发证书。
8. 等两个 Custom domain 状态均为 `Active`。
9. 验证响应头 `Server: cloudflare`，再停止腾讯云对外站点服务。

若只切换外部 DNS 中的子域名 `www`，可以先在 Pages 控制台关联 `www.wtianyia.site`，再把 `www` 设置为：

```text
类型：CNAME
主机：www
目标：research-timeline.pages.dev
```

不要只添加 CNAME 而不先在 Pages 项目中关联自定义域名，否则可能出现 522。根域名不能按外部子域名的办法直接替代完整 Zone 配置。

### 9.3 切回腾讯云

1. 确认腾讯云站点文件、Nginx 和证书均正常。
2. 把权威 DNS 中 `@`、`www` 改为 A 记录 `192.144.253.52`。
3. 等公共 DNS 查询返回该 IP。
4. 验证根域名 301 到 `www`，`www` 返回 200，API 正常。

Cloudflare 官方提示：自定义域名解析离开 Pages 后可能变为 Inactive；以后切回 Pages 时必须等待它重新 Active，不能只依据 DNS 记录判断完成。

当前 Pages 项目历史上还关联过 `www.tianyi.ddns-ip.net`。它不是当前正式域名，不应被写入新页面、Nginx 配置或 DNS 记录；仅在确认旧域名不再承担访问或跳转职责后，才从 Pages Custom domains 中解除。

## 10. 部署后的完整验证

### 10.1 GitHub 与 Pages

```powershell
git status -sb
git rev-parse HEAD
git ls-remote origin refs/heads/main
npx wrangler pages deployment list --project-name research-timeline
npx wrangler pages secret list --project-name research-timeline
npx wrangler r2 bucket list
```

### 10.2 公共 DNS

不要只相信本机 DNS。代理/TUN 可能返回 `198.18.x.x` 假 IP，使用公共 DoH 查询：

```powershell
curl.exe -sS 'https://cloudflare-dns.com/dns-query?name=wtianyia.site&type=NS' -H 'accept: application/dns-json'
curl.exe -sS 'https://cloudflare-dns.com/dns-query?name=wtianyia.site&type=A' -H 'accept: application/dns-json'
curl.exe -sS 'https://cloudflare-dns.com/dns-query?name=www.wtianyia.site&type=A' -H 'accept: application/dns-json'
```

腾讯云模式应看到 `192.144.253.52`；Cloudflare 模式应看到 Cloudflare 的权威 NS/代理结果。

### 10.3 HTTP、静态资源与 API

```powershell
curl.exe -sS -I https://wtianyia.site/
curl.exe -sS -I https://www.wtianyia.site/
curl.exe -sS -I https://research-timeline.pages.dev/
curl.exe -fsSL https://www.wtianyia.site/data/profiles.json
curl.exe -fsSL https://www.wtianyia.site/2a6cad9c334da345c9b65dfe3a050556.txt
curl.exe -sS -I https://www.wtianyia.site/api/papers/A1/pdf
curl.exe -sS -I https://www.wtianyia.site/api/papers/A1/md
```

验证 AI 对话。该请求会真实调用一次 GLM：

```powershell
$Body = @{
  message = '请用一句话概括当前论文的主要创新。'
  history = @()
  paper = @{
    title = '测试论文'
    year = '2020'
    authors = '测试作者'
    journal = '测试期刊'
    doi = ''
  }
} | ConvertTo-Json -Depth 5

Invoke-RestMethod `
  -Method Post `
  -Uri 'https://www.wtianyia.site/api/papers/A1/chat' `
  -ContentType 'application/json; charset=utf-8' `
  -Body $Body
```

预期：

- `https://wtianyia.site/`：301 到 `https://www.wtianyia.site/`；
- `https://www.wtianyia.site/`：200；
- `data/profiles.json`：JSON，不是首页 HTML；
- 验证文件：返回固定 40 字符内容；
- PDF：`Content-Type: application/pdf`；
- Markdown：`Content-Type: text/markdown`；
- 腾讯云模式响应头通常是 `Server: nginx/1.26.3`；
- Pages 模式响应头通常是 `Server: cloudflare`。

### 10.4 服务器状态

```powershell
ssh root@192.144.253.52 @'
set -e
nginx -t
systemctl is-active nginx
systemctl is-enabled certbot-renew.timer
systemctl is-active certbot-renew.timer
certbot certificates
df -h /var/www/research-timeline
tail -n 50 /var/log/nginx/error.log
'@
```

## 11. 回滚

### 11.1 GitHub 回滚

不要强制重置共享的 `main`。使用反向提交：

```powershell
git log --oneline -10
$CommitToRevert = '把这里替换为需要撤销的完整提交SHA'
git revert $CommitToRevert
git push origin main
```

### 11.2 Cloudflare Pages 回滚

优先在 Cloudflare 控制台中进入：

**Workers & Pages → research-timeline → Deployments → 选择已验证版本 → Rollback**。

回滚后重新检查 Functions 的 R2 绑定和 `ZHIPU_API_KEY`，并验证 Pages 默认域名。

### 11.3 腾讯云回滚

列出备份：

```powershell
ssh root@192.144.253.52 "ls -lh /var/backups/research-timeline-*.tar.gz"
```

选定一个明确的备份文件后执行，下面的文件名必须替换成实际存在的完整名称：

```powershell
$Server = 'root@192.144.253.52'
$Backup = '/var/backups/research-timeline-20260806-120000-abcdef0.tar.gz'

$RollbackScript = @'
set -euo pipefail
backup="$1"
stamp="$(date +%Y%m%d-%H%M%S)"
site_root="/var/www/research-timeline"
failed_root="/var/www/research-timeline.failed-${stamp}"

test -f "$backup"
mv "$site_root" "$failed_root"
tar -xzf "$backup" -C /var/www
test -f "$site_root/index.html"
nginx -t
systemctl reload nginx
curl -fsS --resolve www.wtianyia.site:443:127.0.0.1 \
  https://www.wtianyia.site/ >/dev/null
printf 'ROLLBACK_OK source=%s previous=%s\n' "$backup" "$failed_root"
'@

$RollbackScript | ssh $Server "bash -s -- '$Backup'"
```

回滚后不要立即删除 `failed_root`，确认网站和 API 正常后再处理。

## 12. 常见故障定位

### 12.1 GitHub 已推送，但正式网站没有变化

先看正式域名响应头：

```powershell
curl.exe -sS -I https://www.wtianyia.site/
```

- `Server: nginx`：正式域名仍在腾讯云，必须同步服务器静态文件；
- `Server: cloudflare`：检查 Pages 最新 Production Source、浏览器缓存和 Cloudflare 缓存。

当前最常见根因正是“Pages 已更新，但 DNS 仍指向腾讯云”。

### 12.2 JSON/CSV 请求返回首页 HTML

表现：`data/profiles.json` 的 `Content-Type` 是 `text/html`。

根因通常是服务器没有新的构建产物，Nginx 的 SPA 回退把请求交给 `/index.html`。重新执行 `npm run build` 并上传完整 `dist/client`，不要直接上传源目录中的 `data/`。

### 12.3 `/api/` 返回 502

依次检查：

```bash
curl -I https://research-timeline.pages.dev/
curl -I https://research-timeline.pages.dev/api/papers/A1/pdf
nginx -t
tail -n 100 /var/log/nginx/error.log
```

确认 Nginx 中：

```nginx
proxy_ssl_server_name on;
proxy_ssl_name research-timeline.pages.dev;
proxy_set_header Host research-timeline.pages.dev;
```

若新服务器启用了 SELinux且拒绝 Nginx 出站连接，再执行：

```bash
setsebool -P httpd_can_network_connect 1
```

### 12.4 AI 对话异常

- `GLM API key is not configured`：重新设置 `ZHIPU_API_KEY` 并部署 Pages；
- `Markdown storage is not configured`：检查 `PAPERS_BUCKET` 绑定；
- `Markdown not found`：检查 `markdown/A编号.md` 和清单；
- `413`：请求体、当前问题或历史单条消息超过第 7.5 节的上限，缩短消息后重试；
- `415`：请求没有使用 `Content-Type: application/json`，按第 7.5 节修正请求头；
- `429`：同一客户端在当前实例内超过每分钟 30 次，读取 `Retry-After` 后再试；
- `502`：GLM 返回错误或网络调用失败，检查上游服务状态，不向浏览器暴露内部异常；
- `504`：GLM 超过默认 20 秒上游时限，可先检查上游状态，再按第 7.5 节谨慎调整可选 `GLM_TIMEOUT_MS`。

### 12.5 PDF/Markdown 返回 404

检查清单和 R2 对象：

```powershell
npx wrangler r2 object get tang-research-papers/papers/A1.pdf --remote --file "$env:TEMP\A1.pdf"
npx wrangler r2 object get tang-research-papers/markdown/A1.md --remote --file "$env:TEMP\A1.md"
```

### 12.6 HTTPS 证书问题

```bash
certbot certificates
systemctl status certbot-renew.timer --no-pager
certbot renew --dry-run
```

当前证书使用 `webroot` 验证。续期时域名必须仍能通过 80 端口访问本服务器的 `/.well-known/acme-challenge/`。若已把域名完整迁移到 Cloudflare Pages，正式证书由 Cloudflare 管理，腾讯云证书不再承担正式流量。

### 12.7 Cloudflare 自定义域名出现 522

常见原因：

- 只添加 DNS CNAME，没有先在 Pages 项目中关联自定义域名；
- Custom domain 尚未变为 Active；
- 权威 NS 仍是 DNSPod，却误在 Cloudflare DNS 页面修改记录；
- CAA 限制了 Cloudflare 签发证书。

### 12.8 页面仍显示旧资源

1. 先比较响应头，确认当前真实入口。
2. Chrome 执行 `Ctrl+F5`。
3. 若入口是 Cloudflare，进入 **Caching → Configuration → Purge Everything**。
4. 若入口是 Nginx，比较服务器文件时间和本地哈希，不要反复清 Cloudflare 缓存。

## 13. 发布完成标准

只有以下项目全部满足，才能宣布部署完成：

- [ ] 本地 `npm test`、`npm run check`、`npm run build` 全部成功；
- [ ] 本地 `HEAD` 与 GitHub `main` SHA 一致；
- [ ] Pages Production Source 与本次提交一致；
- [ ] R2 桶和 `PAPERS_BUCKET` 绑定存在；
- [ ] `ZHIPU_API_KEY` 以加密 Secret 存在；
- [ ] AI 对话入口已启用 Nginx `limit_req` 或 Cloudflare WAF 全局限流；
- [ ] 腾讯云模式下，静态文件已同步且 Nginx 配置检查通过；
- [ ] 公共 DoH 返回预期的权威 NS 和解析目标；
- [ ] 根域名 301、`www` 200；
- [ ] JSON/CSV 返回正确 MIME 类型而非首页 HTML；
- [ ] PDF、Markdown 和 AI 对话接口工作；
- [ ] 证书有效，自动续期计时器正常；
- [ ] 已生成可恢复的服务器备份；
- [ ] Chrome 强制刷新后可见新版本。

## 14. 安全底线

- 不把 API Key、Cloudflare Token、GitHub Token、SSH 私钥提交到 Git；
- 不在命令输出、截图或部署文档中粘贴真实密钥；
- 不对来源不明的工作区直接执行 `git add -A`；
- 不使用 `git reset --hard` 覆盖用户改动；
- 不在未核对绝对路径时执行递归删除；
- 腾讯云 SSH 22 端口尽量限制来源 IP；
- 每次覆盖服务器前必须创建 `/var/backups` 备份；
- 首次备案或新增网站审核期间，按主管部门及接入商要求保持网站关闭，审核通过后再恢复解析和访问。

腾讯云备案规则明确要求：中国大陆服务器上的首次备案或新增网站在取得备案号前不得上线访问。备案阶段应暂停 DNS 解析或关闭站点访问，不要用“临时上线测试”绕过该要求：

- <https://cloud.tencent.com/document/product/243/20220>

## 15. 部署交付记录模板

任何人或 AI 完成部署后，都必须保存以下记录。没有这些证据只能称为“执行过命令”，不能称为“部署完成”。

```text
部署时间：YYYY-MM-DD HH:mm:ss +08:00
执行者：
部署模式：腾讯云混合 / 纯 Cloudflare

Git：
- 本地分支：main
- 本地 HEAD：完整 40 位 SHA
- GitHub main：完整 40 位 SHA
- 工作区状态：clean

Cloudflare：
- Pages 项目：research-timeline
- Production Source：7 位短 SHA
- Production URL：
- R2 桶：tang-research-papers
- PAPERS_BUCKET：存在 / 不存在
- ZHIPU_API_KEY：存在且加密 / 不存在

腾讯云：
- 服务器：192.144.253.52
- Nginx：active
- nginx -t：successful
- 部署备份：/var/backups/实际文件名.tar.gz
- 证书到期日：

DNS：
- 权威 NS：
- wtianyia.site A/CNAME：
- www.wtianyia.site A/CNAME：

线上验证：
- 根域名：状态码、跳转目标
- www 首页：状态码、Content-Type
- data/profiles.json：状态码、Content-Type
- PDF：状态码、Content-Type
- Markdown：状态码、Content-Type
- AI 对话：成功 / 失败及错误信息
- Chrome 强制刷新：已看到当前版本 / 未看到

回滚点：
- Git 回滚提交或上一个 SHA：
- Pages 上一个可用 Deployment：
- 腾讯云备份文件：
```

最终交付结论只允许使用以下三种状态：

- `DEPLOYMENT_OK`：第 13 节全部通过；
- `DEPLOYMENT_ROLLED_BACK`：新版本失败，已按第 11 节恢复并验证旧版本；
- `DEPLOYMENT_BLOCKED`：未修改生产环境，并明确记录缺失权限、失败命令和原始错误。

# 重建生命科学与智能图谱数据

日常发布直接使用 `data/life-science/`，按[部署手册](../DEPLOYMENT.md)操作。只有论文清单、全文映射、元数据、模型洞察或文献关系变化时，才需要本流程。它从已审定的规范清单与覆盖规则生成派生数据。

## 准备私有输入

重建依赖两类私有输入。

- `$CorpusRoot\文献MD\_MinerU解析状态.json` 及其记录的本地 PDF、Markdown。
- Antigravity CLI，可执行文件通过 `ANTIGRAVITY_BIN` 指定，模型由脚本固定为 Gemini 3.1 Pro High。

原始论文、绝对路径、模型提示词、逐篇结果和网络缓存写在 `.life-science-work/`。该目录已被 Git 忽略，**不得提交或部署**。人工核查后，只将公开的聚合 JSON/CSV 写入 `data/life-science/`。如有需要公开的全文，单独核对清单和 R2 对象。

从仓库根目录打开 PowerShell 7。先设置 `CORPUS_ROOT` 和 `ANTIGRAVITY_BIN` 两个环境变量。首次完整重建可按下列步骤备份旧缓存。中断后续跑时保留现有缓存，跳过移动目录的部分。

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$ProjectDir = (Get-Location).Path
$CorpusRoot = $env:CORPUS_ROOT
if (!(Test-Path -LiteralPath './scripts/life-science/apply-corpus-audit.mjs')) { throw '请在仓库根目录运行' }
if (!$CorpusRoot -or !$env:ANTIGRAVITY_BIN) { throw '请配置 CORPUS_ROOT 和 ANTIGRAVITY_BIN' }

function Assert-NativeSuccess([string]$Step) {
  if ($LASTEXITCODE -ne 0) {
    throw "$Step 失败，退出码 $LASTEXITCODE"
  }
}

$ProjectPath = $ProjectDir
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

## 生成和续跑

在同一个 PowerShell 会话中按顺序执行。任何一步失败就停止，避免发布不完整结果。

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

# 不允许带 --allow-partial。缺少任一规范论文结果时必须失败。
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

### 处理模型调用中断

生产发布禁止使用 `npm run life:assemble -- --allow-partial`。元数据脚本和 Antigravity 会在 `.life-science-work/` 保存逐篇缓存。网络或模型调用中断时保留当前工作目录，修复网络、代理或 CLI 登录后重跑同一命令即可续跑。Antigravity 失败明细位于 `.life-science-work/antigravity-failures.json`，可先只重跑失败 ID，再执行一次全量命令验证所有输入指纹均命中有效缓存。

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

## 审计和验证

组装完成后先做结构审计。该审计要求覆盖表、洞察、中文标题和摘要都逐篇覆盖规范论文，所有父子关系与类型化关系端点都存在。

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

确认输出 `LIFE_DATA_AUDIT_OK`、测试通过且构建成功。检查 `git status --short` 中的公开派生文件，确保没有私有缓存或原始语料，再返回[部署手册](../DEPLOYMENT.md)。

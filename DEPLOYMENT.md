# 数学空间的部署与内容发布

## 两条更新路径

1. 网站代码托管在 [GitHub](https://github.com/WTianYia/research-timeline)。Cloudflare Pages 使用项目 `research-timeline` 的 Git 集成。开发分支构建预览，`main` 对应正式站点。命令为 `npm run build`，输出目录为 `dist/client`，函数由 Pages 单独打包。
2. 成果来自本机数学空间的已完成交付。发布端核对来源、导出字段、校验日稿，并使用 Windows 当前用户的非导出密钥签名。站点验证签名后把变化的文件存入 R2，完整性检查通过后才切换清单。访问者在前台每 45 秒检查版本，切回页面时也会检查。

正式入口为 [根域名](https://wtianyia.site/) 和 [www](https://www.wtianyia.site/)。Pages 项目标识保留以维持域名和 Git 集成。只读接口使用 `/api/space/index` 及其列出的五个 JSON 分片。日稿使用 `/drafts/YYYY-MM-DD.pdf`，下载在同一地址增加 `?download=1`。

## 本机验证

在本机数学空间项目中运行 `python -B -m mathspace.website preview`。这条命令只生成本机公开预览，不发送请求。随后回到网站仓库，使用 Node.js 22.13+ 和 PowerShell 7。

```powershell
git status -sb
npm ci
npm run check
npm test
npm run build
npm run dev
```

默认预览服务器只监听 [本机 4173 端口](http://127.0.0.1:4173/)。若项目未按相邻目录放置，向 `npm run dev --` 传入本机已导出的预览目录。预览服务只响应明确允许的文件。源文献库和交付目录不能作为静态网站目录。

## 正常上线

- 检查工作区和提交内容。确认代码仓库内没有稿件、密钥、私有材料、编译产物或机器路径。先推送开发分支，在 Pages 核对该提交的预览构建、函数路由与实际页面。
- 保留 `wrangler.toml` 里的 Pages 输出目录和 R2 绑定。函数只访问 `publication/mathspace/v1/` 前缀。现有预览与生产使用相同的桶，预览写入同样会影响这个公开前缀。已有正式数据时使用只读预览，不在预览环境写入测试材料。
- 验证通过后再以快进方式合入 `main` 并推送。构建完成后分别验证两个域名的 HTTPS、主页、数据、目录跳转和原稿散列。未知路径返回 404。历史时间轴链接重定向到首页，已撤下的数据、脚本、样式和接口由函数返回 410，以免 [Pages 存留的静态缓存](https://developers.cloudflare.com/pages/configuration/serving-pages/#asset-retention) 继续显示旧内容。
- 站点验证文件和备案链接随构建保留。不要在处理内容更新时解绑自定义域名、变更 DNS 或停用 TLS 验证。

## 发布与故障处理

- `GET /api/space/index` 返回当前清单，`files` 含 `front`、`library`、`atlas`、`reading`、`network`，以及按日期区分的日稿散列。JSON 分片以 gzip 存储，散列对应压缩字节。日稿散列对应原始交付文件。读取只按这两类资源的固定路由处理。
- 提交按主机、资源标识、时间戳、内容摘要和上一个版本验签。文件以内容摘要寻址，清单使用条件写入防止并发覆盖。缺失分片、旧时间或签名不符均不能切换版本。
- 网站仓库仅包含验签公钥。发布工具属于数学空间项目。要更换发布机，先在新机生成独立签名密钥，再通过受审查的代码部署更新公钥，验证后在新机启用。请勿复制旧机凭据。
- 同步失败时网站仍提供上一次成功发布的内容。在数学空间项目运行 `python -B -m mathspace.website status`，核实输出后可用 `python -B -m mathspace.website push` 重试。`disable` 可暂停本机后续发布，`enable` 可恢复。失败重试与数据核验不要求重新运行写作或采集。
- 站点代码出现问题时优先部署同一数据格式下已验证的代码版本。数据问题在成果源修正后重新发布，不能把私有目录或原始研究文件直接放入站点。

## 凸优化知识图谱

站内入口为 [凸优化知识图谱](https://wtianyia.site/#convex)。图谱使用独立的 `/api/space/convex` 清单。五个原有栏目分片、日稿、阅读进度和原清单的写入协议保持不变。每个页面只取相关分片。公开题录须有 DOI 或 arXiv 标识，待核题录单独标记。存疑的多组匹配交给读者选择，图中的共现连线与正式引用分开。

先将签名 gzip 内容按散列写入现有公开区，再对同一份已签名的图谱清单按每批 32 个对象校验。写入 `X-MS-Batch` 只登记完整性检查结果。全部通过后，才可以不带批号按原版本条件切换图谱清单。旧客户端继续使用此前的版本。预览阶段只读正式数据，本机预览从 `网站预览` 同级的 `凸优化网站分片` 中读取已筛选过的图谱。

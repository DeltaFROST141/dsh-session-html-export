# dsh-session-html-export

DeepSeek Harness 插件：把当前会话导出为**独立 HTML 文件**（pi-export 同款体验），可在任意浏览器离线打开，带会话树、过滤器、思考过程折叠、工具调用卡片、代码高亮和统计信息。

## 功能

- 输入 `/export-html`，或点击会话头部工具栏的 **HTML export** 按钮，浏览器即开始下载 `dsh-session-<id>.html`
- 导出的 HTML 完全自包含（markdown 渲染与代码高亮已内联，无需网络）
- 侧边栏会话树：搜索、Default / No-tools / User / Labeled / All 过滤器
- `T` 折叠思考过程、`O` 折叠工具输出；每条消息可复制链接、导出原始 JSONL
- 渲染 `bash` / `read` / `write` / `edit` / `ls` 工具卡片，其余工具回退为 JSON + 输出文本
- 会话头显示标题（来自会话标题事件）、工作目录、权限/沙箱/审批策略/Agent preset、模型与 token 统计
- 非 Web 部署（无 `webServer` 服务）下，`/export-html` 命令改为把 HTML 直接写入会话工作目录并返回文件路径

## 安装

**方式一（推荐）：一键脚本**

```bash
./scripts/install.sh           # 默认装进 web profile
./scripts/install.sh <name>    # 或指定其它 profile
dsh web                        # 重启生效
```

脚本内部是 `dsh plugin remove` + `dsh plugin add file:<本目录>`：先删再装，保证任何代码改动都会刷成最新快照（pnpm 对同版本号的本地目录不会自动刷新）。

**方式二：手动**

```bash
dsh plugin --profile web add file:/绝对路径/dsh-session-html-export
dsh web
```

**方式三（给其他人用 / 正式分发）：GitHub / npm 一条命令**

```bash
# GitHub（本仓库）
dsh plugin --profile web add github:DeltaFROST141/dsh-session-html-export

# 或 npm 发布后
dsh plugin --profile web add dsh-session-html-export
```

升级走版本号（`dsh plugin add` 重跑即取最新版），安装后同样重启 `dsh web`。

> 前置要求（所有方式）：PATH 里有 `pnpm`（没有则 `corepack enable pnpm`）。
> 装完后 `dsh.profile.bundles` 会自动加入 `dsh-session-html-export`，无需手动改配置。
> 若你本机的 `dsh` 是 shell 别名（映射到 `dsh web`），请用 `npx --yes @deepseek-ai/dsh plugin …` 绕过别名执行插件管理子命令。

## 使用

- 在输入框输入 `/export-html` 并回车，或点击会话头部 **HTML export** 按钮
- 下载完成后用浏览器打开 `dsh-session-<id>.html`

## 原理

- 宿主侧（`lib/index.js`）注册 cordis 命令 `/export-html` 与 HTTP 路由 `GET /export/session-html?sessionId=<id>`；路由经 `webServer` 服务挂载（`ctx.inject(["webServer"], …)`，Web 服务未就绪时延迟到其可用），与内置 `/api/session.export`（ZIP 导出）并存
- 会话数据取自 `sessionQuery.readSession(sessionId)`（完整的 raw 事件日志），图片经 `attachments.readImage` 还原为 base64 内联
- `lib/convert.js` 把 DSH 事件日志（`user/message`、`assistant/message`、`tool/result`、`command/run`、`compaction/summary`、`session/title` …）映射为导出模板的消息/工具/命令/压缩事件条目；压缩替换（`surfaceOp.replace`）由相邻的 `compaction/summary` 事件呈现，不重复显示
- 浏览器侧（`lib/client.js`）监听 `command/executed` 触发下载，并在会话头部注入按钮与对话框
- 模板（`lib/template/`）移植自 pi-export 的 HTML 导出模板，vendored `marked` 与 `highlight.js`（均保留上游许可证）

## 开发 / 测试

```bash
npm install       # 安装 devDependencies（cordis、jsdom，仅开发/CI 需要）
npm test          # 语法 + WCAG 对比度 + 真实会话转换 + jsdom 冒烟 + cordis 接线 + 客户端 bundle
```

没有真实会话日志时，转换/渲染相关断言自动跳过：`SAMPLE_SESSION=/path/to/session.jsonl npm test` 可开启。CI（GitHub Actions）在 push / PR 时跑 Node 20/22/24 全矩阵；打 `v*` tag 且配置了 `NPM_TOKEN` secret 时自动发布 npm。

已针对真实 harness 启动流程做过端到端验证：`dsh plugin add` 一键挂载、`/export/session-html` 路由 200（独立 HTML）、非法 Host/缺参/未知会话分别返回 403/400/404、客户端 bundle 正常进入 `__DSH_BOOT__` 引导图。

## 许可证

MIT。模板与 vendored 库（marked MIT、highlight.js BSD-3-Clause）版权归各自作者。

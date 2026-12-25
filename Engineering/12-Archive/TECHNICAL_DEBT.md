# 技术债务登记（TECHNICAL_DEBT）

- 更新日期：2026-12-25
- 状态枚举：OPEN / SCHEDULED / RESOLVED / ACCEPTED_RISK

| ID | 来源 | 描述 | 影响 | 建议处置 | 计划阶段 | 状态 |
|---|---|---|---|---|---|---|
| TD-001 | P1 | 撤销/重做采用整文档字节快照栈（上限 30 步，见 D-011）。每步保存完整 PDF，大文件（100MB+）在连续编辑下内存可达数 GB；另有 `bytes.slice()` 给 pdf.js、IPC 结构化克隆产生的瞬时副本 | 大文件编辑时内存飙升、卡顿甚至崩溃；与 P4 压测目标（100MB+、数百页）冲突 | 已实现按文档体积动态限制上限（`<5MB→30, 5–20MB→15, 20–50MB→8, ≥50MB→4`）；大文件落盘暂存留待 P4 压测评估 | P4 | SCHEDULED |
| TD-002 | P0 | 缺 `PROJECT_REQUIREMENTS.md`、`SYSTEM_ARCHITECTURE.md`、`TECHNOLOGY_STACK.md`（阶段规划 P0 任务 2） | 治理文档不完整，AI 缺少需求/架构/选型的权威依据；P0 已被标记 ACCEPTED 时带入 | 已于 2026-12-20 按当前已验收实现补齐精简权威版 | P4 前 | RESOLVED |
| TD-003 | P0 | `eslint` 未装入 `devDependencies` 且 `eslint.config.mjs` 缺少 TypeScript 解析器（`typescript-eslint`）；2026-12-25 实测 41 errors 全部为 `ruleId: null` 的 `.ts`/`.tsx` 语法解析错误，而非业务代码缺陷 | 本地无法直接 `npm run lint`，CI 尚未接入 Lint 门禁 | 经授权后将 `eslint` 与 `typescript-eslint` 纳入 `devDependencies`，更新 `eslint.config.mjs` 并接入 `.github/workflows/ci.yml` | 后续阶段 | OPEN |
| TD-004 | P0 | 未经 T3 独立审查 / T5 审查即标记 ACCEPTED（P0、P1 均如此） | 与 UES 门禁要求存在偏差，已由负责人授权接受 | 在 P2（L3）起严格执行独立审查；必要时回补 P0/P1 审查记录 | P2 | ACCEPTED_RISK |
| TD-005 | P1 | 原生对话框流程（打开/合并/拆分写盘/导图写盘/另存/覆盖确认）无自动化测试，仅人工点测 | 回归依赖人工 | 引入 Playwright/Electron 测试并以 mock 对话框驱动主进程 IPC | P4 | OPEN |
| TD-006 | P1 | 不支持加密 PDF；pdf-lib 对复杂 PDF（表单、签名、部分压缩流）的保真度未做样本集验证；重排/合并可能丢失书签等文档级结构 | 个别文件处理失败或丢信息 | P3 提供解密；建立样本集（07-Testing-and-QA）做回归 | P3 | OPEN |
| TD-007 | P1 | 渲染层所有页面均建 DOM 占位并以 IntersectionObserver 懒渲染，数百页文档下 DOM 节点多；缩略图同理 | 超长文档滚动/内存开销 | 引入虚拟列表 | P4 压测时评估 | OPEN |
| TD-008 | P2.1–P2.2 | Electron 主进程被系统强杀（如任务管理器结束进程、`SIGKILL`）时不会触发 `before-quit`，可能导致 `services/pdf-engine` 的 `python.exe` 子进程残留 | 端口/内存泄漏、孤儿进程残留 | 已实现 `--parent-pid` + `psutil` 守护线程看门狗，父进程消失后 2s 内自动退出 | P4 前 | RESOLVED |
| TD-009 | P2.3–P2.5 | 编辑层选区模型与操作（`distributeLines` / `nudgeSpans` / 擦除）按单页设计，不支持跨页连续框选与跨页批量编辑 | 多页连续选字/批量排布需逐页操作 | 已升级 `spanSel` 为 `byPage` 跨页累积模型（按住 Ctrl/Shift 跨页选择并高亮），支持跨页批量擦除（`Delete`）；跨页单次拖动连续框选仍可后续增强 | P3 | RESOLVED |
| TD-010 | P3 | 连续多次执行 `shiftContent`（移位/插行）会在页面内嵌套多层矢量 `show_pdf_page` Form XObject | 连点十几次单行移位后 PDF.js 渲染变慢 | 建议一次输入多行完成移位；后续可评估导出/保存时拍平或合并重复 Form XObject | P4 | OPEN |
| TD-011 | v0.3.4 | Windows 与 macOS 安装包均未配置商业代码签名 / Apple Developer 公证 | Windows SmartScreen 提示、macOS 首次启动需 `xattr -cr` 且无法使用 Squirrel.Mac 静默覆盖更新 | macOS 已改为引导打开 `.dmg`；后续视分发规模评估购买代码签名证书 | 后续阶段 | ACCEPTED_RISK |
| TD-012 | v0.3.4 | 真实 AutoFirma CLI 签名（PAdES / XAdES / CAdES）、内置 `pyHanko` PAdES 及 macOS `v0.3.4` 更新引导在当前 Windows 开发机无法实测 | 签名路径目前为 `UNVERIFIED` | 在安装 AutoFirma 与电子证书的 macOS 上实测，并在 Adobe Acrobat / `VALIDe` 验签后回填结果 | P5 | OPEN |

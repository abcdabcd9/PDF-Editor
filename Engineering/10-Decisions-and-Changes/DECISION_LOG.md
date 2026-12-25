# 决策日志（DECISION_LOG）

| ID | 日期 | 决策 | 理由 |
|---|---|---|---|
| D-001 | 2026-12-19 | 首发平台为 Windows，macOS 后续适配 | 聚焦单平台降低初期复杂度 |
| D-002 | 2026-12-19 | 架构：Electron + React/TypeScript（electron-vite）+ Python Sidecar | 渲染/主进程/引擎三层解耦，重计算不阻塞 UI |
| D-003 | 2026-12-19 | 独立压缩包工具不纳入本仓库 | 保持独立工程与独立发布链路 |
| D-004 | 2026-12-19 | 本地离线优先、零 API 成本（OCR 用 PaddleOCR/RapidOCR，转换用 LibreOffice 无头） | 非商业个人工作站 |
| D-005 | 2026-12-19 | 写盘默认另存/副本，覆盖原文件需二次确认 | 防止数据丢失 |
| D-006 | 2026-12-19 | P0 不实现 PyMuPDF/OCR/LibreOffice 业务逻辑，仅建占位 | 分阶段交付，控制风险 |
| D-007 | 2026-12-19 | 采纳 UES V0.1 总体架构草案为治理基线（ENGINEERING_STANDARD.md）；AI_PROTOCOL.md 的 T0–T7 名称、授权边界、禁止行为改为与其一致 | 此前 AI_PROTOCOL V0.1 的 T 阶段名为自拟，与规范不符，已更正 |
| D-008 | 2026-12-19 | 采纳用户给定的 P0–P4 阶段规划（见 06-Execution/PHASE_PLAN.md）：P0 G0–G1/L2，P1 G2–G3/L1-L2，P2 G4–G5/L3，P3 G5–G6/L2-L3，P4 G6–G7；逐阶段推进，不一次性交付 | 控制 AI 施工范围；L3 核心模块独立隔离并完整执行 T0–T7 |
| D-009 | 2026-12-19 | TypeScript 7 已移除 `baseUrl`，路径别名（@shared/*、@renderer/*）改为 tsconfig 中不带 baseUrl 的相对 `paths`（如 `./src/shared/*`），与 electron.vite.config.ts 的 alias 保持一致 | 安装的 typescript 版本为 7.x，沿用 baseUrl 会报 TS5102/TS5090 |
| D-010 | 2026-12-19 | P1 引入依赖 pdf-lib、pdfjs-dist、vitest（用户在 P1 任务中授权） | 页面操作与预览所需 |
| D-011 | 2026-12-19 | 撤销/重做采用整文档字节快照栈（上限 30 步），页面操作均在主进程以 pdf-lib 执行；覆盖原文件的二次确认由主进程原生对话框完成，写入采用临时文件+重命名 | 实现简单可靠；确认逻辑置于主进程避免被渲染层绕过。代价：大文件多步历史占内存，后续可改为差量/磁盘暂存 |
| D-012 | 2026-12-19 | webp 图片转 PDF 由渲染层经 canvas 转 PNG 后交 pdf-lib 嵌入；PDF 导出图片由 pdf.js 在渲染层绘制 | pdf-lib 不支持 webp；主进程无 canvas |
| D-013 | 2026-12-19 | 保留“另存为副本”与“覆盖原文件…（二次确认）”，同时按用户明确要求新增类似 Word 的直接保存按钮与 Ctrl+S 快捷键（原子写入 .tmp-write + rename，不退出软件；新文档未落盘时退回另存框） | 提升高频编辑效率，同时通过原子写入避免异常损坏原文件 |
| D-014 | 2026-12-25 | 静态检查采用 `oxlint`（`npm run lint`）替代 `eslint + typescript-eslint` | `typescript-eslint@8.77.0` 的 peer 依赖要求 `typescript <6.1.0`，与本项目 `typescript@7.1.2` 直接冲突（`ERESOLVE`）；`oxlint` 原生支持 TS 7 与 JSX/TSX、零 peer 冲突、实测仅新增 2 个包且基线为 `0 errors, 10 warnings` |
| D-015 | 2026-12-25 | macOS 自动更新由 `Squirrel.Mac` 静默安装改为引导打开 GitHub `.dmg` 下载页（Windows 静默自动更新保持不变） | 未配置 Apple Developer 公证的 `.app` 在 macOS 重启安装时会触发 `Code signature at URL` 失败 |
| D-016 | 2026-12-25 | 所有 UES V1.0-RC6 工程化改动统一在独立分支 `chore/ues-governance` 推进与验证，待负责人批准后再合并回 `main` | 保护 `main`（`v0.3.4` 正式版）稳定性 |

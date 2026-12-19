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

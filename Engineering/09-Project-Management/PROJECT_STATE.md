# 项目状态（PROJECT_STATE）

- 项目：UES-PDF-WIN
- 治理基线：UES V0.1（见 `00-Governance/ENGINEERING_STANDARD.md`，架构草案）
- 阶段详情：`06-Execution/PHASE_PLAN.md`
- 更新日期：2026-12-19

## 阶段总览（项目阶段 P0–P4，非规范优先级）

| 阶段 | 范围 | 风险 | 重点门禁 | 状态 |
|---|---|---|---|---|
| P0 | 治理文件 + Electron 骨架 + Sidecar 占位 + IPC 类型 | L2 | G0–G1 | ACCEPTED |
| P1 | MVP 骨架与页面级基础（PDF.js 预览、pdf-lib 页面操作、撤销/重做、无损导出） | L1/L2 | G2–G3 | ACCEPTED |
| P2 | 原位编辑与字体兜底（Python Sidecar + PyMuPDF，策略 A/B，元素级编辑） | L3 | G4–G5 | IN_PROGRESS（P2.1–P2.2: ACCEPTED） |
| P3 | OCR、Office 互转（LibreOffice）、加密/压缩/元数据 | L2/L3 | G5–G6 | NOT_STARTED |
| P4 | 压测、Windows 安装包、终版验收 | — | G6–G7 | NOT_STARTED |

## 说明

- P0 于 2026-12-19 经负责人授权标记为 `ACCEPTED`。证据：`npm run build` 通过；`npm run dev` 启动成功，Electron 窗口标题为 UES-PDF-WIN，启动日志无报错。五个 Tab 与 Sidecar 状态文字未做肉眼核对（无 GUI 截图）。
- **P0 遗留项（负责人批准带入后续阶段，未关闭）**：未创建 `PROJECT_REQUIREMENTS.md`、`SYSTEM_ARCHITECTURE.md`、`TECHNOLOGY_STACK.md`；未配置 lint；未做 T3 独立审查。
- “重点门禁”为阶段侧重；L3 任务仍须完整 G0–G7。
- 状态枚举：`NOT_STARTED` / `IN_PROGRESS` / `BLOCKED` / `READY_FOR_REVIEW` / `READY_FOR_ACCEPTANCE` / `ACCEPTED`。
- Git：P0 已 commit（`chore(p0): init UES governance and electron-vite skeleton`）；未 push。
- **P1（ACCEPTED）**：已于 2026-12-19 通过人工点测与两项体验修复复核（1.5× 适度超采样消除雾化与过锐；`提取…` 与 `导出为图片…` 支持对话框内直接输入页码范围）。证据：`npm run typecheck`、`npm test`（14 项单测）、`npm run build` 均通过，用户确认无问题。已按 `feat(p1)` 提交。
- **P2.1–P2.2（ACCEPTED，只读解析）**：于 2026-12-19 经负责人授权收口并提交 `feat(p2): add python sidecar lifecycle and vector text inspection`。已完成独立 `.venv`（`pymupdf 2.3`、`fastapi`、`uvicorn`、`pydantic`、`pillow`、`python-multipart`）、`SIDECAR_CONTRACT.md`、FastAPI 最小服务与 Electron 主进程托管（随机端口、Token 鉴权、心跳探活、最多 3 次自动重启、`before-quit` 优雅退出 + `taskkill /T /F`）、渲染层只读文字高亮叠加层与右侧属性面板。证据：`npm run typecheck`、`npm test`（14 项）、`npm run build` 及 Sidecar 端到端冒烟验证均通过；父进程强杀残留风险已登记为 `TD-008`。待用户实测高亮与重启无误后再授权进入 P2.3–P2.4。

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
| P2 | 原位编辑与字体兜底（Python Sidecar + PyMuPDF，策略 A/B，元素级编辑） | L3 | G4–G5 | ACCEPTED |
| P3 | OCR、Office 互转（LibreOffice）、加密/压缩/元数据 | L2/L3 | G5–G6 | NOT_STARTED |
| P4 | 压测、Windows 安装包、终版验收 | — | G6–G7 | NOT_STARTED |

## 说明

- P0 于 2026-12-19 经负责人授权标记为 `ACCEPTED`。证据：`npm run build` 通过；`npm run dev` 启动成功，Electron 窗口标题为 UES-PDF-WIN，启动日志无报错。五个 Tab 与 Sidecar 状态文字未做肉眼核对（无 GUI 截图）。
- **P0 遗留项（负责人批准带入后续阶段，未关闭）**：未创建 `PROJECT_REQUIREMENTS.md`、`SYSTEM_ARCHITECTURE.md`、`TECHNOLOGY_STACK.md`；未配置 lint；未做 T3 独立审查。
- “重点门禁”为阶段侧重；L3 任务仍须完整 G0–G7。
- 状态枚举：`NOT_STARTED` / `IN_PROGRESS` / `BLOCKED` / `READY_FOR_REVIEW` / `READY_FOR_ACCEPTANCE` / `ACCEPTED`。
- Git：P0 已 commit（`chore(p0): init UES governance and electron-vite skeleton`）；未 push。
- **P1（ACCEPTED）**：已于 2026-12-19 通过人工点测与两项体验修复复核（1.5× 适度超采样消除雾化与过锐；`提取…` 与 `导出为图片…` 支持对话框内直接输入页码范围）。证据：`npm run typecheck`、`npm test`（14 项单测）、`npm run build` 均通过，用户确认无问题。已按 `feat(p1)` 提交。
- **P2.1–P2.2（ACCEPTED，只读解析）**：于 2026-12-19 经负责人授权收口并提交 `feat(p2): add python sidecar lifecycle and vector text inspection`（`aa3571a`），H1–H10 全部实测通过，退出无残留 `python.exe`；强杀残留风险已登记 `TD-008`。
- **P2.3–P2.5（ACCEPTED）**：于 2026-12-20 经负责人确认验收并统一提交 `feat(p2)`。已实现：原位编辑双策略（Base14 精确匹配 + 背景边缘采样窄带防误删上下行 + 动态扫描 226 种 Windows 字体与中英文别名匹配 + 唯一字体资源名防子集方块字）、元素级编辑（新增文本、插图、高亮、便签、画笔、带偏移水印、页眉页脚、矢量局部平移并插行、一键统一行距与左/中/右对齐、键盘连续微调与 Delete 擦除）、文档内使用字体识别与可搜索联想 `FontPicker`、颜色吸管与色板、`Ctrl+F` 跨页搜索高亮、`Ctrl+S` 原子直接保存（`D-013`）、行距实时测量、双层无边框工具栏、SVG 图标、平滑收起/展开左右侧边栏及框选边缘自动滚动。证据：`npm run typecheck`、`npm test`（14 项）、`npm run build` 及 Python 端到端回归（含紧凑行距 10pt/10pt 不误删上下行、零 `\x00`、精确 `Helvetica-Bold` 等距排布）均通过。跨页连续框选已登记 `TD-009`。

# 项目状态（PROJECT_STATE）

- 项目：PDF 工具箱（`ues-pdf-win`）
- 治理基线：`UES V1.0-RC6`（接入入口见根目录 `AGENTS.md`，历史规范见 `00-Governance/`）
- 当前发布版本：`v0.3.4`（基准提交：`31deb2a`，Windows `x64` + macOS `arm64` 双端已发布）
- 阶段详情：`06-Execution/PHASE_PLAN.md`
- 更新日期：2026-12-25

## 阶段总览（项目阶段 P0–P5，非规范优先级）

| 阶段 | 范围 | 风险 | 重点门禁 | 状态 |
|---|---|---|---|---|
| P0 | 治理文件 + Electron 骨架 + Sidecar 占位 + IPC 类型 | L2 | G0–G1 | ACCEPTED |
| P1 | MVP 骨架与页面级基础（PDF.js 预览、pdf-lib 页面操作、撤销/重做、无损导出） | L1/L2 | G2–G3 | ACCEPTED |
| P2 | 原位编辑与字体兜底（Python Sidecar + PyMuPDF，策略 A/B，元素级编辑） | L3 | G4–G5 | ACCEPTED |
| P3 | OCR、Office 互转（LibreOffice）、加密/压缩/元数据 | L2/L3 | G5–G6 | ACCEPTED |
| P4 | 压测、Windows 安装包、终版验收、首页工具中心与 UI 焕新 | L2 | G6–G7 | ACCEPTED |
| P5 | 逐字划选/标准高光批注（`v0.3.3`）、AutoFirma 电子证书签名与 macOS 更新修复（`v0.3.4`）、UES V1.0-RC6 工程化接入 | L2/L3 | G0–G7 | READY_FOR_ACCEPTANCE（macOS/真实证书待实测） |

## 关键基线（2026-12-25，`31deb2a`）

- `npm run typecheck`：0 错误（exit 0）
- `npm run check:ui`：4/4 项通过（exit 0）
- `npm test`：14/14 通过（exit 0）
- `npx eslint "src/**/*.{ts,tsx}"`（临时 `eslint@10.17.0`）：41 errors 均为 `ruleId: null`（`eslint.config.mjs` 缺 TS 解析器导致的语法解析错误，非业务代码缺陷；见 `TD-003`）
- 真实 AutoFirma 签名、内置 `pyHanko` 签名及 macOS 更新引导：`UNVERIFIED`（当前 Windows 开发机无 AutoFirma 与电子证书）

## 历史里程碑说明

- P0 于 2026-12-19 经负责人授权标记为 `ACCEPTED`。证据：`npm run build` 通过；`npm run dev` 启动成功，Electron 窗口标题为 UES-PDF-WIN，启动日志无报错。五个 Tab 与 Sidecar 状态文字未做肉眼核对（无 GUI 截图）。
- **P0 遗留项（负责人批准带入后续阶段，未关闭）**：未创建 `PROJECT_REQUIREMENTS.md`、`SYSTEM_ARCHITECTURE.md`、`TECHNOLOGY_STACK.md`；未配置 lint；未做 T3 独立审查。
- “重点门禁”为阶段侧重；L3 任务仍须完整 G0–G7。
- 状态枚举：`NOT_STARTED` / `IN_PROGRESS` / `BLOCKED` / `READY_FOR_REVIEW` / `READY_FOR_ACCEPTANCE` / `ACCEPTED`。
- Git：P0 已 commit（`chore(p0): init UES governance and electron-vite skeleton`）；未 push。
- **P1（ACCEPTED）**：已于 2026-12-19 通过人工点测与两项体验修复复核（1.5× 适度超采样消除雾化与过锐；`提取…` 与 `导出为图片…` 支持对话框内直接输入页码范围）。证据：`npm run typecheck`、`npm test`（14 项单测）、`npm run build` 均通过，用户确认无问题。已按 `feat(p1)` 提交。
- **P2.1–P2.2（ACCEPTED，只读解析）**：于 2026-12-19 经负责人授权收口并提交 `feat(p2): add python sidecar lifecycle and vector text inspection`（`aa3571a`），H1–H10 全部实测通过，退出无残留 `python.exe`；强杀残留风险已登记 `TD-008`。
- **P2.3–P2.5（ACCEPTED）**：于 2026-12-20 经负责人确认验收并统一提交 `feat(p2)`（`43f0e78`）；跨页连续框选已登记 `TD-009`。
- **P3（ACCEPTED）**：于 2026-12-20 经负责人确认验收并提交 `feat(p3)`。已完成：`SIDECAR_CONTRACT.md` V0.3、离线 RapidOCR（97.58% 置信度）、扫描件预处理（纠偏/去阴影/去水印）、永久涂黑脱敏、本机安装 `LibreOffice 26.8.3.1`（`soffice.com` + `--infilter=writer_pdf_import` 为主、`pdf2docx 0.5.13` 兜底）、免依赖 `TXT/MD/HTML` 导出、AES-256 加密/解密与权限控制、体积压缩（97.2% 样本测试）、元数据读写/清空、跨页 `Ctrl/Shift` 累积选区与批量擦除（`TD-009 RESOLVED`）、跨页矢量条带流式顺延（保护右侧竖排边注、水平裁剪避开文字行、`split_y` 向下吸附）、移除非字体操作的冗余 `subset_fonts()` 扫描。嵌套 Form XObject 性能提示已登记 `TD-010`。
- **P4（ACCEPTED）**：于 2026-12-20 完成最终收尾：原创 macOS Liquid Glass 风格首页（`HomeHub`，默认仅展示按本地使用频率自动排序的 6 个高频工具，支持深色/浅色模式，软件显示名更新为 `PDF编辑器`）、独立工具流弹窗（`StandaloneToolModal`，支持合并/图片排序队列与显眼下载条，Office/HTML 转 PDF 不强跳编辑器）、补齐修复/裁剪/比较/PDF 转 Excel·PPT·PDF/A/本地摘要/手写签名、Sidecar `--parent-pid` 看门狗（`TD-008 RESOLVED`）、动态撤销上限（`TD-001 SCHEDULED`）、`ErrorBoundary`、修复解密密码字段不一致 Bug、120 页压测（RSS `+4.2 MB`）、25/25 Sidecar+LibreOffice 端到端实测通过、配置 `electron-builder.yml`、归档 `BUILD_DEPLOYMENT.md` / `TESTING_STANDARD.md` / `ACCEPTANCE_REPORT.md`。

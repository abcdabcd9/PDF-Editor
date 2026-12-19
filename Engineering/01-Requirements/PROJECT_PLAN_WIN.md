# Windows 全功能 PDF 工作站（UES-PDF-WIN）工程规划书

- **版本**：V0.1-Draft
- **目标平台**：Windows（主推进；macOS 后续适配）
- **商业定位**：非商业化个人桌面工作站（零 API 成本，本地离线优先）
- **核心定位**：原位编辑（矢量层优先 + 字体兜底）为旗舰核心，页面整理、格式互转、本地 OCR、批注/脱敏、加密压缩等全功能闭环
- **治理基线**：UES V0.1（`Engineering/` 目录、`T0–T7` 任务流、`L1–L3` 风险分级、`G0–G7` 门禁、状态机 `NOT_STARTED` / `IN_PROGRESS` / `BLOCKED` / `READY_FOR_REVIEW` / `READY_FOR_ACCEPTANCE` / `ACCEPTED`）[cite: 2, 3, 5, 7, 9]

---

## 1. 系统架构与技术栈（Electron + 本地引擎）

采用三层解耦架构，避免重型计算阻塞 UI 线程：

1. **渲染层（UI）**：`React + TypeScript + Vite`
   - 顶层按工作模式切 Tab（`编辑` / `页面` / `转换` / `OCR与脱敏` / `安全与导出`）。
   - `PDF.js` 负责预览与缩略图；维护独立操作历史（撤销/重做栈）与脏状态标记。
2. **主进程（Electron Main）**：
   - 窗口生命周期、文件拖拽、系统字体枚举、IPC 路由、任务队列与超时/崩溃恢复。
   - 写盘默认**另存/副本导出**，原文件覆盖需显式二次确认。
3. **本地引擎层（Sidecar / 外部工具）**：
   - **Node 侧（`pdf-lib` 等）**：合并、拆分、删页、旋转、重排、插页、图转 PDF / 导图。
   - **Python Sidecar（FastAPI/本地 RPC + `PyMuPDF`）**：文本块坐标提取、内容流替换、遮罩重绘兜底、水印/页眉页脚、元数据读写。
   - **本地免费 OCR**：集成 `PaddleOCR` 或 `RapidOCR`（离线推理，0 费用），输出可检索/可编辑叠加层；附带纠偏、去阴影、去水印、涂黑脱敏。
   - **格式互转**：静默调用本地 LibreOffice 无头模式（`soffice --headless --convert-to pdf`）处理 Office/HTML/Markdown ⇄ PDF。

> 注：独立的压缩包工具不塞入本仓库，保持独立工程与独立发布链路。

---

## 2. UES 工程目录与文档落位

```text
Engineering/
├── 00-Governance/          # ENGINEERING_STANDARD.md, AI_PROTOCOL.md, AUTHORIZATION_POLICY.md
├── 01-Requirements/        # PROJECT_REQUIREMENTS.md, PROJECT_PLAN_WIN.md
├── 02-Architecture/        # SYSTEM_ARCHITECTURE.md, MODULE_SPECIFICATION.md
├── 03-Technical-Specifications/ # TECHNOLOGY_STACK.md, API_SPECIFICATION.md
├── 04-Development-Standards/    # CODING_STANDARD.md, TESTING_STANDARD.md
├── 05-Data-and-Security/        # SECURITY_SPECIFICATION.md
├── 06-Execution/                # 阶段任务单与 Sidecar 契约
├── 07-Testing-and-QA/           # 样本集清单、回归记录
├── 08-Deployment-and-Operations/# BUILD_DEPLOYMENT.md
├── 09-Project-Management/       # PROJECT_STATE.md
├── 10-Decisions-and-Changes/    # DECISION_LOG.md, CHANGELOG.md
├── 11-Reports/                  # ACCEPTANCE_REPORT.md
└── 12-Archive/                  # TECHNICAL_DEBT.md
```

# 阶段规划（PHASE_PLAN）· UES-PDF-WIN Windows 版

- 来源：用户提供的阶段 0–4 研发规划；与 `01-Requirements/PROJECT_PLAN_WIN.md` 配套
- 治理基线：UES V0.1（`00-Governance/ENGINEERING_STANDARD.md`）
- 原则：不得一次性把全部阶段交给 AI 实施；逐阶段推进，每阶段按 T0–T7 执行。
- 说明：下文“对应门禁”为用户指定的各阶段**重点门禁**；按 UES，门禁是任务级检查点，L3 任务仍须完整经过 G0–G7，不得因此跳过前序门禁。

## 阶段 0：工程治理与仓库初始化（编制路线 S0–S2 / 重点门禁 G0–G1 / L2）

**任务**
1. 建立标准 `Engineering/` 目录树（先落地 00、01、02、03、09、10）。
2. 写入核心文档：`PROJECT_REQUIREMENTS.md`（锁定 Windows 版“全功能”边界）、`SYSTEM_ARCHITECTURE.md`（Electron 主进程 + React 渲染层 + Node/Python Sidecar 三层解耦）、`TECHNOLOGY_STACK.md`、`AI_PROTOCOL.md`（遵循 T0–T7 与 Git Diff 检查）。
3. 用 `electron-vite`（React + TS）初始化仓库，配置 Git、代码检查与 `PROJECT_STATE.md`。

**目标**：空壳程序能在 Windows 本机启动；`Engineering/` 文档与状态机就绪，AI 协作协议生效。

## 阶段 1：MVP 骨架与页面级高频基础（重点门禁 G2–G3 / L1–L2）

**任务**
1. 桌面工作台外壳：拖拽打开 PDF、顶部按功能域切 Tab/模式、多标签页、最近文件管理。
2. 渲染预览：`PDF.js` 高清翻页、缩放、左侧缩略图栏。
3. 页面级基础操作（Node 侧 `pdf-lib`）：合并、拆分、删页、旋转、重排、提取指定页、插空白页、JPG/PNG/WebP 转 PDF、PDF 导出图片。
4. 基础撤销/重做栈与无损导出机制（不直接覆写原文件，导出写新文件或经确认覆盖）。

**目标**：Windows 端秒开日常 PDF，完成页面整理与图片互转，操作不卡顿、不损坏原文件。

## 阶段 2：旗舰核心——原位编辑文字与本地字体兜底（重点门禁 G4–G5 / L3）

单独隔离成模块并挂 Python Sidecar；重点审查 Git Diff 与回滚逻辑；严格跑完 T0–T7。

**任务**
1. 搭建本地 Python Sidecar（`PyMuPDF/fitz`），通过本地 IPC/HTTP 与主进程通信，随主程序启停并支持异常重启。
2. 矢量层文本解析：点击/框选文字块，读取 bbox、字体名、字号、颜色、旋转角度。
3. 原位编辑双策略：
   - 策略 A（直接流编辑）：字体完整且未严重子集化时替换内容流文本。
   - 策略 B（遮罩重绘兜底）：子集化字体、缺字库或排版溢出时，用背景色遮罩原区域，调用 Windows 系统字体（微软雅黑、宋体、Segoe UI 等）按原字号/颜色重绘并嵌入导出。
4. 元素级编辑：图片替换/裁剪/移动、新增文本框、高亮/批注/画笔、水印、页眉页脚。

**目标**：常规矢量 PDF 可原位改字、调色、调字号、换图并无乱码导出；极端字体自动降级兜底，不出现问号/方块。

## 阶段 3：本地 0 成本 OCR 与高精度格式互转（重点门禁 G5–G6 / L2–L3）

**任务**
1. 本地免费 OCR 管线（Python Sidecar，`PaddleOCR` 或 `RapidOCR`，离线、0 API 成本）：扫描件识别、叠加透明可搜索/可编辑文本层，附带去阴影、纠偏、去水印、涂黑脱敏。
2. Office/文档 ⇄ PDF：主进程静默调用 LibreOffice 无头（`soffice --headless --convert-to pdf`），支持 Word/Excel/PPT/Markdown/HTML 与 PDF 互转；大文件队列与进度条，不卡死 UI。
3. 安全与元数据：PDF 加密/解密、权限控制（禁打印/禁复制）、体积压缩（图片重采样与无用对象清理）、元数据修改/清除。

**目标**：扫描件可先 OCR 再编辑；常见办公格式本地高保真互转；导出前可一键压缩、加密、清元数据。

## 阶段 4：Windows 打包、压测与终版验收（重点门禁 G6–G7 / 终态 ACCEPTED）

**任务**
1. 大文件与稳定性压测：100MB+/数百页扫描件在连续编辑、OCR、导出时的内存占用与 Sidecar 回收，防止进程残留与泄漏。
2. Windows 安装包：`electron-builder` 打包 `.exe`（NSIS 或 Portable）；合理拆分 Python 运行环境与 OCR 模型路径（首次启动加载或按需挂载）。
3. 归档交付文档：更新 `BUILD_DEPLOYMENT.md`、`TESTING_STANDARD.md`、`TECHNICAL_DEBT.md`、`ACCEPTANCE_REPORT.md`。

**目标**：产出可直接安装的独立安装包；所有模块闭环通过验收，无高危 Bug、无数据丢失风险。

## 阶段汇总

| 阶段 | 主题 | 重点门禁 | 风险等级 |
|---|---|---|---|
| P0 | 治理与初始化 | G0–G1 | L2 |
| P1 | MVP 骨架与页面级基础 | G2–G3 | L1/L2 |
| P2 | 原位编辑与字体兜底 | G4–G5 | L3 |
| P3 | OCR、格式互转、安全元数据 | G5–G6 | L2/L3 |
| P4 | 打包、压测、终版验收 | G6–G7 | 终验 |

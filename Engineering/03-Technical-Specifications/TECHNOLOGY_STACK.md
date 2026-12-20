# 技术栈说明（TECHNOLOGY_STACK）· UES-PDF-WIN

- 更新日期：2026-12-20

| 层 | 技术 / 依赖 | 用途 |
|---|---|---|
| 桌面壳与构建 | `electron`、`electron-vite`、`vite`、`typescript 7` | 主进程/渲染层构建与打包（路径别名采用无 `baseUrl` 相对 `paths`，见 `D-009`） |
| 渲染层 UI | `react`、`react-dom`、原生 CSS Variables + 自研 SVG Icons | 双层无边框工具栏、平滑侧边栏、弹窗与属性面板 |
| 预览与页面操作 | `pdfjs-dist`、`pdf-lib` | 客户端高清预览/缩略图、Node 侧页面整理与图片转 PDF |
| 单元测试 | `vitest` | `src/main/pdf/ops.test.ts`（14 项核心页面操作测试） |
| Python Sidecar | Python 3.12（`.venv`）、`fastapi`、`uvicorn`、`pydantic`、`python-multipart`、`psutil` | 本地回环 RPC 服务与父进程存活看门狗 |
| PDF 编辑引擎 | `pymupdf`（`import pymupdf`） | 矢量文本提取、原位编辑双策略、元素级编辑、跨页顺延、加密、压缩、元数据 |
| 本地 OCR / 预处理 | `rapidocr-onnxruntime`、`opencv-python-headless`、`pillow`、`numpy` | 离线零成本 OCR 文本层、纠偏/去阴影/去水印、图片重采样 |
| 格式互转 | 本机 `LibreOffice 26.8`（`soffice.com`）、`pdf2docx` | Office/MD/HTML ⇄ PDF、PDF → Word（LibreOffice 优先、`pdf2docx` 兜底） |

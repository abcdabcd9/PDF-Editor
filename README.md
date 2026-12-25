# PDF 工具箱 · PDF Toolbox

> 一句话定位：一款完全本地离线、零 API 成本的全功能桌面 PDF 工作站（阅读 · 编辑 · 转换 · 离线 OCR · 电子证书签名）
> 当前状态：`正式发布（v0.3.4）` · 最近核验：`2026-12-25`（HEAD `31deb2a`）

<p align="center">
  <img src="build/icon.png" width="112" alt="PDF 工具箱 App Icon" />
</p>

<p align="center">
  <img alt="Platform" src="https://img.shields.io/badge/Platform-Windows%20x64%20%7C%20macOS%20arm64-0071e3?style=flat-square" />
  <img alt="Version" src="https://img.shields.io/badge/Version-0.3.4-28a745?style=flat-square" />
  <img alt="Electron" src="https://img.shields.io/badge/Electron-45-47848F?style=flat-square" />
  <img alt="Python" src="https://img.shields.io/badge/Python%20Engine-PyMuPDF%20%7C%20RapidOCR%20%7C%20pyHanko-3776AB?style=flat-square" />
  <img alt="Offline" src="https://img.shields.io/badge/Privacy-100%25%20Offline-6e6e73?style=flat-square" />
</p>

---

## 1. 核心功能与真实状态

- **已实现并验证（Windows x64）**：
  - **独立工具中心首页**：默认展示按使用频率自动排序的高频工具，支持搜索与分类浏览；除「编辑 PDF」外，其余工具均可在首页独立完成。
  - **逐字划选与标准高光批注**：基于官方 `pdf.js` `TextLayer` + 连续选区渲染层（消除公式下标白块与重叠变深）；标准 PDF `Highlight`（`Multiply` 正片叠底）批注，单击虚线选中、右键或 `Delete` 删除、支持撤销。
  - **原位编辑与排版**：矢量层优先改字 + 缺字自动系统字体兜底重绘；字体识别与搜索；流式插行/重排；水印、页码、手写签名与印章库。
  - **页面整理 / 优化修复**：合并、拆分、删页、提取、拖拽重排、旋转、插入空白页、裁剪边距、压缩、修复。
  - **离线 OCR 与脱敏**：内置 `RapidOCR` 识别扫描件并叠加可检索文本层；图像纠偏、去阴影、去水印；永久涂黑脱敏。
  - **格式互转**：图片 ⇄ PDF、PDF → Word / Excel / PowerPoint / Markdown / TXT / HTML / PDF/A；Office / HTML / MD → PDF（可选安装开源 LibreOffice）。
  - **安全与校验**：AES-256 加密/解密与权限控制、元数据读写与清理、逐页文本比较（可导出 HTML 报告）、AcroForm 表单填写、本地抽取式摘要。
- **已实现，待 macOS / 真实证书环境实测（`UNVERIFIED`）**：
  - **电子证书数字签名（AutoFirma 直连）**：支持编辑器内 PDF PAdES 签名，以及首页工具箱独立签名（PDF → PAdES、XML → XAdES `.xsig`、其他文件 → CAdES `.csig`），支持画幅拖拽框选签名位置与签名框文本自定义。
  - **macOS 自动更新下载引导**：检测新版本后引导打开 GitHub `.dmg` 下载页（避免未公证 `.app` 的 `Code signature at URL` 报错）。
- **默认安全原则**：默认另存副本，覆盖原文件需二次确认，`Ctrl+S` 使用临时文件原子替换；Python Sidecar 内置 `--parent-pid` 看门狗防止孤儿进程残留。

---

## 2. 技术栈与支持平台

| 层级 | 技术 | 说明 |
| :--- | :--- | :--- |
| 前端 / UI | React 19 + TypeScript + Vite + `pdfjs-dist` 6 | 浅色 / 深色双主题 |
| 桌面主进程 | Electron 45 + `electron-updater` + `pdf-lib` | IPC、文件关联、自动更新、高速页面级操作 |
| 本地引擎 Sidecar | Python 3.12 + FastAPI + PyMuPDF + RapidOCR + pyHanko | PyInstaller 打包随安装包分发，用户无需安装 Python |
| 可选外部依赖 | LibreOffice / AutoFirma | Office 互转 / 官方电子证书数字签名 |
| 支持平台 | Windows 10/11 `x64`、macOS Apple Silicon `arm64` | macOS 仅适配 M 系列芯片 |

---

## 3. 下载与安装

前往 [GitHub Releases](https://github.com/abcdabcd9/PDF-Editor/releases/latest) 下载对应安装包：

- **Windows（x64）**：`PDF-Editor-Setup-x.x.x-x64.exe`（支持静默自动更新；如出现 SmartScreen 提示，选择「更多信息 → 仍要运行」）。
- **macOS（arm64）**：`PDF-Editor-x.x.x-arm64.dmg`（备用 `.zip`）。由于尚未配置 Apple Developer 付费公证，首次启动若提示「无法打开 / 已损坏」，请在终端执行一次：
  ```bash
  xattr -cr "/Applications/PDF 工具箱.app"
  open "/Applications/PDF 工具箱.app"
  ```

---

## 4. 本地开发与校验命令

### 环境要求
- Node.js 20+
- Python 3.12（虚拟环境位于 `services/pdf-engine/.venv`）

```bash
# 1. 安装依赖
npm install

# 2. 启动开发版（含热更新与自动拉起 Python Sidecar）
npm run dev

# 3. 常用校验（类型检查 / UI 回归 / 单元测试 / 构建）
npm run typecheck
npm run check:ui
npm test
npm run build

# 4. 打包 Windows NSIS 安装包
npm run dist:win
```

> 若修改了 `services/pdf-engine/` 下的 Python 代码，发布前需在 `services/pdf-engine/.venv` 中重新运行 PyInstaller 打包 `pdf-engine`。macOS 安装包由 GitHub Actions `.github/workflows/build-mac.yml` 在推送 `v*` 标签时自动构建并上传至对应 Release。

---

## 5. 目录结构概览

```text
src/                  Electron 主进程、Preload、IPC 契约与 React 渲染层
services/pdf-engine/  Python FastAPI/PyMuPDF/RapidOCR/pyHanko 本地引擎
scripts/              UI/CSS 回归检查、旧产物清理与辅助脚本
Engineering/          公开权威工程文档（治理 / 架构 / 状态 / 决策 / 债务）
.github/workflows/    macOS ARM64 云端打包工作流
```

---

## 6. 文档索引

- AI 协同入口与冻结基线：[AGENTS.md](AGENTS.md)
- 变更日志：[CHANGELOG.md](CHANGELOG.md)
- 项目状态：[Engineering/09-Project-Management/PROJECT_STATE.md](Engineering/09-Project-Management/PROJECT_STATE.md)
- 决策记录：[Engineering/10-Decisions-and-Changes/DECISION_LOG.md](Engineering/10-Decisions-and-Changes/DECISION_LOG.md)
- 技术债务：[Engineering/12-Archive/TECHNICAL_DEBT.md](Engineering/12-Archive/TECHNICAL_DEBT.md)

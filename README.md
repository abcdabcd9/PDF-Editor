# PDF 工具箱 · PDF Toolbox for Windows

<p align="center">
  <img src="build/icon.png" width="112" alt="PDF 工具箱 App Icon" />
</p>

<p align="center">
  <strong>一款完全本地离线、零 API 成本的 Windows 全功能 PDF 工作站</strong><br/>
  <strong>A fully local, offline-first, zero-API-cost all-in-one PDF workstation for Windows.</strong>
</p>

<p align="center">
  <img alt="Platform" src="https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0071e3?style=flat-square" />
  <img alt="Version" src="https://img.shields.io/badge/Version-0.1.0-28a745?style=flat-square" />
  <img alt="Electron" src="https://img.shields.io/badge/Electron-45-47848F?style=flat-square" />
  <img alt="Python" src="https://img.shields.io/badge/Python%20Engine-PyMuPDF%20%7C%20RapidOCR-3776AB?style=flat-square" />
  <img alt="Offline" src="https://img.shields.io/badge/Privacy-100%25%20Offline-6e6e73?style=flat-square" />
</p>

---

## 目录 / Table of Contents

- [简介 / Overview](#简介--overview)
- [核心功能 / Features](#核心功能--features)
- [技术架构 / Architecture](#技术架构--architecture)
- [下载与安装 / Installation](#下载与安装--installation)
- [默认打开与自动更新 / File Association & Auto-Update](#默认打开与自动更新--file-association--auto-update)
- [本地开发与打包 / Development & Build](#本地开发与打包--development--build)
- [路线图 / Roadmap](#路线图--roadmap)
- [作者与仓库 / Author & Repository](#作者与仓库--author--repository)
- [许可与声明 / License](#许可与声明--license)

---

## 简介 / Overview

**中文**：`PDF编辑器` 是一个面向个人与日常办公的桌面 PDF 工作站，坚持 **本地离线优先、零付费 API、保护原文件（默认另存副本）**。安装包已内置独立打包的 Python 引擎（PyInstaller），对方无需安装 Python 即可直接体验原位编辑、离线 OCR、格式转换、表单填写与安全处理等完整能力。界面采用 **macOS Liquid Glass** 质感设计，支持浅色 / 深色双主题自由切换。

**English**: `PDF Editor for Windows` is a local-first desktop PDF workstation designed for zero API cost and complete privacy. It bundles a standalone Python engine (via PyInstaller), so end users do **not** need Python installed to use in-place editing, offline OCR, document conversion, AcroForm filling, or security tools. Its interface adopts a modern **macOS Liquid Glass** aesthetic with Light and Dark themes.

---

## 核心功能 / Features

| 模块 / Module | 功能清单 / Capabilities |
| :--- | :--- |
| **原创工具中心首页 / Standalone Tool Hub** | 默认仅展示按个人使用频率自动排序的 **6 个高频工具**；支持搜索全部工具与分类浏览；除「编辑 PDF」外，其余工具均可在首页独立完成（含**排序队列**与**下载/另存为**条）。 |
| **原位编辑 / In-Place Editing** | 矢量层优先直接改字 + 缺字自动系统字体兜底重绘；本文件字体识别与系统字体联想搜索；统一行距与对齐；跨页框选、批量擦除与流式插行；水印、页码、手写签名与批注。 |
| **页面整理 / Organize Pages** | 合并 PDF（支持自由调整顺序）、拆分、删页、提取、缩略图拖拽重排、旋转、插入空白页、裁剪边距、扫描为 PDF。 |
| **优化与修复 / Optimize & Repair** | 体积压缩（三档强度）、损坏 PDF 重建与校验修复。 |
| **离线 OCR 与脱敏 / OCR & Redaction** | 内置 `RapidOCR` 离线识别扫描件并叠加可检索文本层；图像纠偏、去阴影、去水印；永久涂黑脱敏。 |
| **格式互转 / Format Conversion** | 图片 ⇄ PDF、PDF → Word / Excel / PowerPoint / Markdown / TXT / HTML / PDF/A；Word / PPT / Excel / HTML / MD → PDF（提供**一键安装开源 LibreOffice**）。 |
| **安全与校验 / Security & Compare** | AES-256 加密/解密与权限控制、元数据读写与隐藏信息清理、逐页文本比较（可导出 HTML 差异报告）。 |
| **智能与表单 / Smart & Forms** | AcroForm 交互式表单识别与填写（文本 / 复选框 / 下拉框）；纯本地零 API 抽取式文档摘要与关键词提取。 |

---

## 技术架构 / Architecture

```text
┌──────────────────────────────────────────────────────────┐
│  Renderer (UI)        React + TypeScript + Vite + PDF.js │
├──────────────────────────────────────────────────────────┤
│  Main Process         Electron (IPC / 文件关联 / 自动更新)│
│                       Node pdf-lib (高速页面级操作)       │
├──────────────────────────────────────────────────────────┤
│  Local Sidecar        Python FastAPI (打包为 pdf-engine.exe)│
│                       PyMuPDF · RapidOCR · OpenCV        │
│                       openpyxl · python-pptx · pdf2docx  │
├──────────────────────────────────────────────────────────┤
│  External (Optional)  LibreOffice (一键 winget 安装)      │
└──────────────────────────────────────────────────────────┘
```

- **默认安全写盘**：导出默认另存副本；覆盖原文件需二次确认；`Ctrl+S` 直接保存使用临时文件原子替换。
- **进程回收保障**：Sidecar 内置 `--parent-pid` 看门狗，即使主进程异常强杀也会在 2 秒内自动退出。

---

## 下载与安装 / Installation

1. 前往 [GitHub Releases](https://github.com/abcdabcd9/PDF-Editor/releases) 下载最新版的 **`PDF编辑器-安装包-x.x.x-x64.exe`**。
2. 双击运行安装向导（支持自定义安装目录，自动创建桌面与开始菜单快捷方式）。
   - *提示*：个人项目未购买商业代码签名证书，如 Windows SmartScreen 弹出「已保护你的电脑」，点击 **「更多信息 → 仍要运行」** 即可。
3. **可选组件**：如需 Word / PPT / Excel / HTML ⇄ PDF 及 PDF/A 互转，直接在软件内的「转换」栏或对应工具弹窗点击 **「一键安装 LibreOffice」**（通过 Windows 官方 `winget` 安装）。

### 系统要求 / System Requirements
- Windows 10 / 11（64 位 `x64`）
- 磁盘空间：约 600 MB（含内置独立 Python 引擎与 OCR 模型）

---

## 默认打开与自动更新 / File Association & Auto-Update

- **设为默认 PDF 打开方式**：安装包已注册 `.pdf` 文件关联，并启用单实例锁。安装后在 Windows **「设置 → 应用 → 默认应用」** 中选择 **`PDF编辑器`**，双击任意 PDF 即可直接进入编辑器打开。
- **自动更新（GitHub Releases + `electron-updater`）**：
  - 点击首页左侧栏底部 **「检查更新」**，软件会从 `abcdabcd9/PDF-Editor` 的 Releases 检测新版本，支持 `.blockmap` 差异下载与一键重启升级，升级后保留个人主题、常用工具排序与最近打开记录。

---

## 本地开发与打包 / Development & Build

### 环境依赖
- Node.js 20+（实测 `v24.22.0`）
- Python 3.12（隔离虚拟环境 `services/pdf-engine/.venv`）

```powershell
# 1. 安装前端与 Electron 依赖
npm install

# 2. 启动开发版（含热更新与自动拉起 Python Sidecar）
npm run dev

# 3. 类型检查、生产构建与单元测试
npm run build
npm test

# 4. 打包 Windows NSIS 安装包（仅生成 .exe 安装包、latest.yml 与 .blockmap）
npm run dist:win
```

> 如修改了 `services/pdf-engine/*.py`，请先使用 PyInstaller 重新生成 `services/pdf-engine/dist/pdf-engine/pdf-engine.exe`，再执行 `npm run dist:win`。

---

## 路线图 / Roadmap

- [x] P0–P1：工程治理、PDF.js 预览与 `pdf-lib` 全套页面操作
- [x] P2：原位编辑双策略、字体检索、行距对齐与流式插行
- [x] P3：离线 RapidOCR、预处理、永久涂黑脱敏、LibreOffice 互转、加密压缩
- [x] P4：原创 macOS Liquid Glass 首页、深浅双主题、独立工具流、120 页压测与打包
- [x] V0.2：AcroForm 表单填写、内置独立 `pdf-engine.exe`、一键安装 LibreOffice、默认 `.pdf` 关联、专属图标与 GitHub Releases 自动更新
- [ ] V0.3（规划中）：可选挂载本地离线翻译模型（PDF 翻译）

---

## 作者与仓库 / Author & Repository

- **作者 / Author**：[@abcdabcd9](https://github.com/abcdabcd9)
- **项目仓库 / Repository**：[https://github.com/abcdabcd9/PDF-Editor](https://github.com/abcdabcd9/PDF-Editor)
- **问题反馈 / Issues**：[提交 Issue](https://github.com/abcdabcd9/PDF-Editor/issues)

---

## 许可与声明 / License

- 本项目定位为个人非商业化离线桌面工具，欢迎学习交流与反馈建议。
- 仓库暂未指定开源许可证（如需分发或商用二次开发，请先通过 Issue 联系作者确认）。
- 所集成的开源组件（Electron、React、PDF.js、pdf-lib、PyMuPDF、FastAPI、RapidOCR、OpenCV、LibreOffice 等）各自遵循其原始开源许可协议。

# 构建与部署指南（BUILD_DEPLOYMENT）

- 项目：PDF编辑器（内部工程代号 `UES-PDF-WIN`）
- 版本：`0.1.0`
- 更新日期：2026-12-20

## 1. 本地开发环境要求

| 组件 | 推荐版本 | 说明 |
| :--- | :--- | :--- |
| Windows | Windows 10 / 11 (x64) | 主目标平台 |
| Node.js | 20+（实测 `v24.22.0`） | Electron + React/TS 构建 |
| Python | 3.12（隔离虚拟环境 `services/pdf-engine/.venv`） | Sidecar 本地推理与 PyMuPDF |
| LibreOffice | 26.x（可选，实测 `26.8.3.1`） | Office / HTML / MD ⇄ PDF、PDF/A |

## 2. 常用命令

```powershell
# 启动开发版（含热更新与自动拉起 Python Sidecar）
npm run dev

# 类型检查 + 生产构建
npm run build

# 运行 Node 侧 pdf-lib 单元测试
npm test

# 生成未压缩目录包 / Windows 安装包与便携版（需先安装 electron-builder）
npm run pack:dir
npm run dist:win
```

## 3. Windows 打包策略（`electron-builder.yml`）

- 产出形式：**NSIS 安装包**（支持自定义安装路径与桌面/开始菜单快捷方式）与 **Portable 便携版**（`x64`）。
- **Python Sidecar 外置**：`services/pdf-engine/*.py` 通过 `extraResources` 打包到 `resources/pdf-engine/`，排除 `.venv` 与 `__pycache__` 以避免安装包体积膨胀（部署时按需挂载或首次运行初始化 `.venv`）。
- **外部工具降级**：未安装 LibreOffice 时软件正常启动，仅灰显 Office/PDF-A 转换按钮并给出指引；TXT / Markdown / HTML 导出、OCR、压缩、加密、原位编辑均可离线正常使用。
- **Sidecar 生命周期**：主进程启动时注入 `--parent-pid`，Electron 强杀后 Sidecar 看门狗会在 2 秒内自退，避免孤儿 `python.exe` 残留。

> 注：本仓库暂未预装 `electron-builder` 依赖以保持仓库轻量；执行 `npm run dist:win` 前需先 `npm i -D electron-builder`。

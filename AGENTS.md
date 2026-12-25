# AGENTS.md — 项目 AI 协同入口（遵循 UES V1.0-RC6）

## 1. 本项目基准信息

- **项目名称 / 形态**：`PDF 工具箱`（`ues-pdf-win`）— 桌面软件 / 本地离线工具（Electron + React + TypeScript + `pdfjs-dist` + Python FastAPI/PyMuPDF/RapidOCR/pyHanko Sidecar）
- **默认主分支 / 保护分支**：`main`（未获显式授权禁止 `commit` / `push` / `merge` / `rebase` / `tag` / 发布）
- **UES 专用开发分支**：`chore/ues-governance`（所有 UES 工程化改动均在此分支提交与推送，测试通过且负责人批准后再合并回 `main`）
- **当前已发布版本**：`v0.3.4`（基准提交：`31deb2a`，2026-12-25）
- **支持平台**：Windows 10/11 `x64`、macOS Apple Silicon `arm64`

## 2. 角色 → 工具/模型映射（可随时更换）

- **实施者（Executor）**：当前本地具备文件读写与命令执行权限的 AI 代理
- **架构/安全主审（Lead Reviewer）**：按任务按需指定（独立于实施者）
- **独立复审（Independent Reviewer）**：L3 任务启用（初审阶段与主审隔离，盲审先行）
- **项目负责人（Owner）**：仓库所有者（人类）

## 3. 权威文档与隔离边界

- **公开权威目录**：`Engineering/` —— **严禁**放入真实密钥、证书密码、私有 ref、内部未修复安全审计报告
  - 状态总览：`Engineering/09-Project-Management/PROJECT_STATE.md`
  - 决策记录：`Engineering/10-Decisions-and-Changes/DECISION_LOG.md`
  - 技术债务：`Engineering/12-Archive/TECHNICAL_DEBT.md`
  - 变更日志：`CHANGELOG.md`
  - 治理规范：`Engineering/00-Governance/`
- **内部私有目录**：`.internal/`（已加入 `.gitignore`，物理硬隔离）
  - `tasks/TASK-<ID>/TASK.md`（L2/L3 唯一任务主记录，固定 6 章节）
  - `tasks/TASK-<ID>/evidence/`（外置原始 `*.diff`、`*.log`、截图）
  - `security/`（敏感审计与私有记录）
  - `backups/`（回滚补丁与快照）

## 4. 关键命令与冻结基线（核验日期：2026-12-25，HEAD `31deb2a`）

| 检查项 | 命令 | 冻结基线 / 当前结果 | 验收口径 |
| :--- | :--- | :--- | :--- |
| 类型检查 | `npm run typecheck` | `0` 错误（exit 0） | 必须通过 |
| UI/CSS 回归 | `npm run check:ui` | `4/4` 项通过（exit 0） | 必须通过 |
| 单元测试 | `npm test` | `14/14` 通过（exit 0） | 必须通过 |
| 生产构建 | `npm run build` | exit 0 | 必须通过 |
| 静态检查（ESLint） | `npx eslint "src/**/*.{ts,tsx}"`（未装入 `devDependencies`，且 `eslint.config.mjs` 缺 TS 解析器） | `41 errors`（全部 `ruleId: null` 解析错误） | 待授权接入 `typescript-eslint` 后锁定新基线 |
| Windows 打包 | `npm run dist:win` | `PDF-Editor-Setup-0.3.4-x64.exe` | 仅在负责人批准发布时执行 |
| macOS 打包 | GitHub Actions `.github/workflows/build-mac.yml`（推送 `v*` 标签触发） | `PDF-Editor-0.3.4-arm64.dmg/.zip` | 仅在负责人批准发布时触发 |

> 注意：`services/pdf-engine/main.py` 等 Python 引擎变更后，发布前必须使用 `services/pdf-engine/.venv` 重新运行 PyInstaller 打包 `pdf-engine`。

## 5. 本项目冻结契约（绝对不得破坏）

- **默认保护原文件**：导出默认另存副本；覆盖原文件必须二次确认；`Ctrl+S` 保存使用临时文件原子替换。
- **离线优先与零 API 成本**：核心 PDF 阅读、编辑、OCR、转换、签名均在本地运行，不引入强制云端 API。
- **进程回收安全**：Python Sidecar 必须保留 `--parent-pid` 看门狗，防止孤儿进程残留。
- **选区与高光体验**：保持官方 `pdf.js` `TextLayer` 逐字划选、`Highlight`（`Multiply` 正片叠底）批注、以及「选择」/「编辑与属性」职责分离。
- **电子证书签名语义**：AutoFirma CLI（PAdES / XAdES / CAdES）与内置 `pyHanko` PAdES 均为**防篡改数字签名，不加密正文**；「仅贴图章」仅用于可视化排版预览，无密码学与法律效力。
- **双端一致与安全更新**：Windows 静默自动更新（`electron-updater`）与 macOS `.dmg` 下载引导互不回归。

## 6. 适用裁剪说明（桌面软件 / 本地工具形态）

- **强化重点（P0/P1）**：`UES-DATA-001`（本地文件与原子写盘保护）、`UES-SWE-005`（Win/macOS 跨端兼容）、`UES-OBS-002`（Sidecar 超时与崩溃回收）、`UES-SEC-002`（证书/私钥与敏感配置隔离）、`UES-SEC-003`（安装包与数字签名完整性）。
- **经裁减不适用项**：无云端多租户/后端数据库，故云端 RLS 与多账号切号隔离（`UES-DATA-002` 中的多租户部分）标记为**不适用（本地单机软件）**；若后续引入账号/云同步需立即升级启用。

## 7. 最高规则（P0/P1）

- **先只读预检，再按白名单最小修改**；严禁顺手重构无关文件或覆盖用户未提交修改（如当前工作区既有改动 `src/renderer/src/components/FileBackstage.tsx`）。
- **证据说话**：任何「已通过/已修复」必须附当前版本真实命令与退出码；未执行项一律标注 `UNVERIFIED`（例如当前 Windows 环境无 AutoFirma/电子证书，真实签名实测为 `UNVERIFIED`）。
- **L2/L3 采用 `R0 + R1–R3` 集中返工制与单一 `TASK.md`**，禁止逐 Bug 接力修补或新建重复报告。
- **独立授权红线**：未经显式批准，严禁 `git commit/push/merge/tag`、装删依赖、改动锁文件（含 `npm audit fix`）、执行正式构建/发布。

# 编码与静态检查标准（CODING_STANDARD）

- 文档状态：`ACTIVE`
- 治理基线：`UES V1.0-RC6`（`UES-SWE-002` / `UES-QA-003`）
- 更新日期：2026-12-25

## 1. 分层与命名约定

- `src/main/`：Electron 主进程（IPC 处理、文件系统原子写盘、Sidecar 生命周期、自动更新、AutoFirma CLI 调用）
- `src/preload/`：受控 `contextBridge` 暴露层，严禁直接暴露无限制 Node 能力
- `src/shared/`：主进程与渲染进程共享强类型契约（如 `ipc.ts`、`ranges.ts`）
- `src/renderer/src/`：React 19 UI 层与 `pdf.js` 渲染/划选组件
- `services/pdf-engine/`：Python 3.12 FastAPI Sidecar（PyMuPDF、RapidOCR、pyHanko、LibreOffice 调用）

## 2. 静态检查与冻结基线说明（已核验）

| 检查项 | 命令 | 当前基线（`31deb2a`） | 说明 |
| :--- | :--- | :--- | :--- |
| TypeScript | `npm run typecheck` | `0` 错误（exit 0） | 分别检查 `tsconfig.node.json` 与 `tsconfig.web.json` |
| UI/CSS 回归 | `npm run check:ui` | `4/4` 通过（exit 0） | 守护核心样式与交互不退化 |
| 单元测试 | `npm test` | `14/14` 通过（exit 0） | Vitest |
| 静态检查（Lint） | `npm run lint` | `0 errors, 10 warnings`（`oxlint@1.99.0`） | 已接入 `package.json` 与 `.github/workflows/ci.yml`；因 `typescript-eslint@8.77.0` 仅支持 `typescript <6.1.0` 而本项目使用 `typescript@7.1.2`，经 `D-014` 改用原生支持 TS 7 的 `oxlint` |

> **冻结基线（10 条存量 warning）**：`no-unused-vars`（5）、`no-useless-escape`（2）、`unicorn(no-useless-fallback-in-spread)`（2）、`no-control-regex`（1）。后续改动须保持 **0 error 且相对基线新增诊断 = 0**；存量 warning 留待按模块专项清理，严禁在无关功能改动中顺手重构。

## 3. 错误处理与日志

- 面向用户：给出可读原因与可执行动作（重试、检查路径/权限、安装 LibreOffice/AutoFirma）；
- 禁止空 `catch {}` 静默吞错造伪成功；
- 日志不得包含证书密码、私钥内容或完整敏感路径。

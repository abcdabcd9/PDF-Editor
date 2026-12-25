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
| ESLint | `npx eslint "src/**/*.{ts,tsx}"` | `41 errors, 0 warnings`（`ruleId: null`） | **根因已核验**：`eslint.config.mjs` 仅配置了 3 条规则（`no-debugger`、`no-var`、`prefer-const`），未配置 TypeScript 解析器（`typescript-eslint`），导致 41 个 `.ts`/`.tsx` 文件全部触发语法解析错误，而非业务代码缺陷 |

> **修复路线（`TD-003`）**：待负责人批准依赖变更后，将 `eslint` 与 `typescript-eslint` 正式装入 `devDependencies`，更新 `eslint.config.mjs` 并加入 `package.json` 的 `lint` 脚本与 CI 门禁。在此之前严禁通过关闭规则或随意重构无关文件掩盖问题。

## 3. 错误处理与日志

- 面向用户：给出可读原因与可执行动作（重试、检查路径/权限、安装 LibreOffice/AutoFirma）；
- 禁止空 `catch {}` 静默吞错造伪成功；
- 日志不得包含证书密码、私钥内容或完整敏感路径。

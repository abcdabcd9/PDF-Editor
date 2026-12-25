# 授权政策（AUTHORIZATION_POLICY）

- 文档状态：`ACTIVE`
- 治理基线：`UES V1.0-RC6`（P0 / H1 权限与授权控制）
- 更新日期：2026-12-25

## 1. AI 可自主执行（只读、零副作用）

- 读取源码、文档、目录结构、依赖清单与配置文件；
- 运行只读 Git 命令（`git status`、`git log`、`git diff`、`git branch`）；
- 运行不改写仓库状态与锁文件的验证命令（`npm run typecheck`、`npm run check:ui`、`npm test`）；
- 问题分析、风险评估、编写方案草案与审查清单。

## 2. 必须项目负责人显式授权（一项一授权，不自动延伸）

| 操作类别 | 具体示例 | 授权要求 |
| :--- | :--- | :--- |
| 源码与配置改动 | 修改 `src/`、`services/pdf-engine/`、`tsconfig*.json`、`eslint.config.mjs` | 确认范围白名单后执行 |
| 依赖与锁文件 | `npm install` / `npm uninstall` / `npm audit fix` / 修改 `package-lock.json` 或 `requirements.txt` | 需说明必要性、许可证与影响 |
| Git 写操作 | `git commit` / `push` / `merge` / `rebase` / `tag` / 删除分支 / `reset --hard` | 禁止未经授权操作 `main`；UES 改动走 `chore/ues-governance` |
| 正式构建与发布 | `npm run dist:win`、推送 `v*` 标签触发 macOS CI、创建 GitHub Release | 需通过门禁检查并记录关联 SHA |
| 敏感凭证与签名 | 读取/导出 `.p12`/`.pfx` 私钥、证书密码、签名令牌 | 严禁写入源码、日志或公开文档 |

## 3. 禁止行为（无例外）

- 未经批准覆盖或回退用户未提交的既有改动（如 `src/renderer/src/components/FileBackstage.tsx`）；
- 为了制造通过结果而删减测试、放宽断言、空 `catch` 吞错或偷关检查规则；
- 将未执行或无日志证据的测试标记为「已通过」（必须标注 `UNVERIFIED`）。

# 公开回归验收清单（REGRESSION_CHECKLIST）

- 文档状态：`ACTIVE`
- 治理基线：`UES V1.0-RC6`（`UES-QA-004`）
- 更新日期：2026-12-25

## 1. 自动化必过门禁（CI + 本地）

| 检查项 | 命令 | 验收口径 |
| :--- | :--- | :--- |
| 类型检查 | `npm run typecheck` | exit 0（0 错误） |
| 静态检查 | `npm run lint` | exit 0（0 errors, 0 warnings） |
| UI/CSS 回归 | `npm run check:ui` | exit 0（4/4 项通过） |
| 单元测试 | `npm test` | exit 0（全部用例通过） |
| 生产构建 | `npm run build` | exit 0 |

## 2. 最小必要真实环境清单（自动化无法替代）

| 编号 | 场景 | 目标平台 | 当前状态 |
| :--- | :--- | :--- | :--- |
| M-01 | 逐字划选、公式下标无白块、标准高光（Multiply）批注与点击虚线删除 | Windows `x64` | 已在 `v0.3.3` 实测通过 |
| M-02 | `Ctrl+S` 原子保存与默认另存副本、覆盖原文件二次确认 | Windows `x64` | 已在 `v0.3.3` 实测通过 |
| M-03 | 强杀主进程后 Python Sidecar 看门狗 2s 内自动退出 | Windows `x64` | 已在 P4 实测通过（`TD-008`） |
| M-04 | AutoFirma CLI PAdES / XAdES / CAdES 真实签名与 Adobe Acrobat / `VALIDe` 验签 | macOS `arm64`（含证书） | **`UNVERIFIED`**（见 `TD-012`） |
| M-05 | macOS `v0.3.4` 安装后点击「检查新版本」引导 `.dmg` 下载且不报 `Code signature at URL` | macOS `arm64` | **`UNVERIFIED`**（见 `TD-012`） |

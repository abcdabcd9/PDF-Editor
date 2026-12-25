# 安全与数据保护规范（SECURITY_SPECIFICATION）

- 文档状态：`ACTIVE`
- 治理基线：`UES V1.0-RC6`（`UES-SEC-001~004` / `UES-DATA-001~003`）
- 适用形态：桌面单机离线软件（无云端多租户/后端数据库；云端 RLS 与多账号切号隔离经裁剪标记为**不适用**）
- 更新日期：2026-12-25

## 1. 本地文件与数据保护（`UES-DATA-001`）

- **默认保护原文件**：所有导出与工具处理默认另存副本，不得静默覆盖输入文件。
- **覆盖二次确认**：覆盖原文件前必须弹出显式二次确认。
- **原子写盘**：`Ctrl+S` 保存使用临时文件写入后再原子替换原文件，降低中途断电或崩溃损坏风险。

## 2. 电子证书签名语义与私钥隔离（`UES-SEC-002`）

- **签名不加密正文**：AutoFirma CLI（PAdES / XAdES `.xsig` / CAdES `.csig`）与内置 `pyHanko` PAdES 均写入密码学防篡改数字签名，**不添加打开密码、不加密正文**。
- **仅贴图章边界**：「仅贴图章」仅向页面插入可视化文字，无密码学与法律效力，界面必须明确区分。
- **凭证保护**：`.env`、`.pem`、`.key`、`.p12`、`.pfx`、`.keystore` 已加入 `.gitignore`；临时配置文件在 `finally` 块中清理；严禁在日志、截图或公开文档中留存证书密码或私钥。

## 3. 进程安全与供应链（`UES-OBS-002` / `UES-SEC-003`）

- **Sidecar 看门狗**：Python 引擎必须保留 `--parent-pid` 看门狗，防止 Electron 主进程异常退出后残留孤儿进程。
- **更新安全**：Windows 使用 `electron-updater`（GitHub Releases + `.blockmap`）；macOS 因未配置 Apple Developer 公证，改为引导用户打开 GitHub 下载 `.dmg`，避免 `Squirrel.Mac` `Code signature at URL` 失败。
- **已知接受风险**：商业代码签名与 Apple 公证暂未采购（见 `TD-011`）。

## 4. 公开/内部资料硬隔离（`UES-DOC-001`）

- 公开权威文档位于 `Engineering/` 与根目录 `AGENTS.md`、`CHANGELOG.md`、`README.md`；
- 内部任务记录、原始 Diff/日志/截图、敏感审计与回滚快照必须放入已被 `.gitignore` 忽略的 `.internal/`。

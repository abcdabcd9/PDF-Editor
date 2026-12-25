# Sidecar 通信契约（SIDECAR_CONTRACT）

- 所属阶段：P2–P3（L2–L3，G4–G6）
- 服务位置：`services/pdf-engine/`（独立 Python `.venv`，离线零 API 成本）
- 更新日期：2026-12-20
- 当前范围：**V0.3（P2 原位编辑/元素/搜索 + P3 本地 OCR/预处理/脱敏 + 格式互转 + 加密/权限/压缩/元数据）**

## 1. 传输与进程生命周期

- **协议**：本地回环 HTTP/1.1 + JSON / 二进制 PDF 流，仅绑定 `127.0.0.1`，随机空闲端口。
- **鉴权**：除 `/health` 外所有请求须携带启动时生成的随机 `X-Sidecar-Token`。
- **托管与回收**：Electron 主进程唯一托管（`not_installed` / `stopped` / `starting` / `running` / `error`），10s 心跳，最多自动重启 3 次，退出时 `/shutdown` + `taskkill /T /F` 兜底（强杀残留风险见 `TD-008`）。
- **无损原则**：所有处理接口接收 PDF 字节流并在内存或一次性临时目录生成新 PDF 返回，**绝不直接覆写磁盘原文件**；落盘由前端/主进程显式调用 `保存`（`Ctrl+S`）、`另存为副本` 或 `覆盖原文件…`（二次确认）。

## 2. 接口清单（V0.3）

### 2.1 已有接口（P2）
- `GET /health`（无鉴权）：存活探针、引擎版本、PyMuPDF 版本、RapidOCR/OpenCV 可用性
- `POST /shutdown`：优雅退出
- `GET /v1/fonts`：枚举本机 Windows 系统字体（226+）
- `POST /v1/pdf/doc-fonts`：识别文档内正在使用的全部字体及本机匹配
- `POST /v1/pdf/parse-text`：解析指定页矢量文本 `bbox` / `origin` / `font` / `size` / `color` / `rotation`
- `POST /v1/pdf/search`：跨页文本搜索并返回匹配 `bbox`
- `POST /v1/pdf/edit-text`：原位编辑双策略（`X-Edit-Strategy` / `X-Fallback-Used` / `X-Fallback-Reason` / `X-Font-Used`）
- `POST /v1/pdf/add-element`：文本框、图片、高亮、便签、画笔、水印（含偏移）、页眉页脚、矢量局部平移并插行、统一行距/对齐、微调/擦除

### 2.2 新增接口（P3）

| 方法 | 路径 | 说明 | 超时 |
|---|---|---|---|
| `POST` | `/v1/pdf/ocr` | 使用本地 `RapidOCR` 识别扫描件页面，叠加**不可见可检索/可编辑文本层**，返回新 PDF 及识别行统计头 | 180s |
| `POST` | `/v1/pdf/preprocess` | 扫描件图像预处理：纠偏（deskew）、去阴影（shadowRemoval）、去水印（watermarkRemoval） | 120s |
| `POST` | `/v1/pdf/redact` | **永久涂黑脱敏**（指定页与 `bbox` 列表，真正擦除底层文字与图像像素并覆盖实心黑框/自定义色块，不可恢复） | 30s |
| `POST` | `/v1/pdf/security` | PDF 加密（用户密码/所有者密码 + 权限控制：允许打印/复制/修改/批注）或解密（传入原密码） | 30s |
| `POST` | `/v1/pdf/compress` | PDF 体积压缩（按档位重采样内嵌图片 + `garbage=4, deflate=True` 清理无用对象），响应头返回前后字节数 | 60s |
| `POST` | `/v1/pdf/metadata/read` | 读取 PDF 元数据（title/author/subject/keywords/creator/producer/hidden） | 15s |
| `POST` | `/v1/pdf/metadata/write` | 修改或一键清除 PDF 元数据与隐藏信息（XML XMP / 批注 / JavaScript 可选清理） | 30s |

### 2.3 主进程 LibreOffice 互转通道（IPC）

| 通道 | 说明 | 缺失降级 |
|---|---|---|
| `convert:status` | 检测本机 `soffice.exe`（PATH 及常见安装路径）与版本 | 返回 `{ available: false, installHint }`，不阻塞启动 |
| `convert:toPdf` | Office（`.doc/.docx/.xls/.xlsx/.ppt/.pptx`）/ `.html` / `.md` → PDF | `.md` / `.html` / `.txt` 在无 LibreOffice 时走内置降级提示或 HTML→PDF（PyMuPDF Story/Electron `printToPDF`）；Office 格式提示安装 LibreOffice 并给出官网下载指引 |
| `convert:fromPdf` | PDF → `.docx` / `.txt` / `.md` / `.html` | `.txt` / `.md` / `.html` 可直接由 PyMuPDF 本地提取，无需 LibreOffice；`.docx` 需 LibreOffice |

## 3. 错误码规范

统一错误体：`{ "code": "...", "message": "..." }`

| HTTP | `code` | 含义 |
|---|---|---|
| `400` | `INVALID_PDF` / `ENCRYPTED_PDF` / `WRONG_PASSWORD` / `PAGE_OUT_OF_RANGE` / `BAD_REQUEST` | 文件、密码或参数无效 |
| `401` | `UNAUTHORIZED` | 缺少或错误的 `X-Sidecar-Token` |
| `413` | `FILE_TOO_LARGE` | 超过 200MB |
| `501` | `DEPENDENCY_MISSING` | 缺少可选依赖（如 RapidOCR 未安装） |
| `500` | `INTERNAL_ERROR` | Sidecar 未预期异常 |

## 4. 临时文件与清理

- 加密/解密、压缩、元数据、脱敏均在内存中完成，不落盘。
- LibreOffice 无头转换使用 `%TEMP%/ues-pdf-win/convert-<uuid>/`，转换结束后在 `finally` 块中立即递归删除。

### 2.4 新增接口与编辑类型（v0.3.3–v0.3.4）

| 方法 | 路径 / 元素类型 | 说明 |
|---|---|---|
| `POST` | `/v1/pdf/add-element`（`type: "highlight"` / `"deleteHighlight"`） | 标准 PDF `Highlight`（`Multiply` 正片叠底）批注，支持多行合并为单批注及按坐标命中删除 |
| `POST` | `/v1/pdf/sign-pades` | 内置 `pyHanko` PAdES 防篡改数字签名（不加密正文），支持可选 `sig_box`（PDF 左下原点 `[llx, lly, urx, ury]`）与 `layer2_text`（兼容 `$$SUBJECTCN$$`、`$$SIGNDATE=...$$`、`$$REASON$$`、`$$LOCATION$$` 占位符）；真实证书验签在无证书 Windows 环境为 `UNVERIFIED` |

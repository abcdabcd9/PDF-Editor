# Sidecar 通信契约（SIDECAR_CONTRACT）

- 所属阶段：P2（L3 高风险模块，G4–G5）
- 服务位置：`services/pdf-engine/`（独立 Python `.venv`，不污染全局环境）
- 更新日期：2026-12-19
- 当前范围：**P2.1–P2.2（只读解析、健康检查与生命周期管理）**；写回与字体兜底（P2.3/P2.4）后续补充。

## 1. 传输与进程生命周期

- **协议**：本地回环 HTTP/1.1 + JSON，仅绑定 `127.0.0.1`（禁止 `0.0.0.0`），端口由主进程通过操作系统动态分配（或启动参数 `--port` 传入随机空闲端口）。
- **鉴权**：每次启动由主进程生成随机 `SIDECAR_TOKEN`（32 字节 hex），通过环境变量传入 Sidecar；除 `/health` 外所有请求须携带请求头 `X-Sidecar-Token`。
- **启停由 Electron 主进程唯一托管**：
  - 启动：按顺序检测 `services/pdf-engine/.venv/Scripts/python.exe`（Windows）是否存在；不存在则状态置为 `not_installed`，不自动联网装包。
  - 就绪检测：启动后轮询 `GET /health`（间隔 200ms，总超时 15s）。
  - 心跳与异常重启：运行期每 10s 探活一次；连续 3 次失败或子进程非正常退出时自动重启（指数退避，最多连续重启 3 次，超限后置为 `error` 并通知渲染层，避免死循环）。
  - 优雅退出：应用退出（`before-quit` / `will-quit`）时先发 `POST /shutdown`（超时 2s），再对其进程树执行 `taskkill /PID <pid> /T /F`（Windows）兜底回收，确保无残留 `python.exe` 进程。
- **数据流转原则**：P2.1–P2.2 为纯只读解析，**绝不写回原 PDF 文件**；上传的 PDF 字节流在内存中交给 `fitz.open(stream=..., filetype="pdf")` 处理，不落盘持久化。

## 2. 接口清单（V0.1）

| 方法 | 路径 | 鉴权 | 说明 | 超时 |
|---|---|---|---|---|
| `GET` | `/health` | 否 | 存活探针与引擎版本 | 2s |
| `POST` | `/shutdown` | 是 | 触发优雅退出（返回后 100ms 停止服务） | 2s |
| `POST` | `/v1/pdf/parse-text` | 是 | 解析指定页（0 起始）的矢量层文本块/span 属性 | 15s |

### 2.1 `GET /health`

响应 `200 OK`：

```json
{
  "ok": true,
  "service": "ues-pdf-engine",
  "version": "0.1.0",
  "pymupdfVersion": "1.x.y",
  "pid": 12345
}
```

### 2.2 `POST /shutdown`

响应 `200 OK`：

```json
{ "ok": true, "message": "shutting_down" }
```

### 2.3 `POST /v1/pdf/parse-text`

请求方式：`multipart/form-data`
- `file`：PDF 二进制文件（最大限制 200MB）
- `page_index`：整数，0 起始页码

响应 `200 OK`：

```json
{
  "pageIndex": 0,
  "width": 595.28,
  "height": 842.0,
  "rotation": 0,
  "spans": [
    {
      "id": "b0-l0-s0",
      "blockIndex": 0,
      "lineIndex": 0,
      "spanIndex": 0,
      "text": "示例文本",
      "bbox": [72.0, 100.5, 160.2, 114.8],
      "origin": [72.0, 112.0],
      "font": "MicrosoftYaHei",
      "size": 12.0,
      "color": "#1f2328",
      "rotation": 0,
      "flags": 0
    }
  ]
}
```

- 坐标系：`bbox = [x0, y0, x1, y1]`、`origin = [x, y]` 均为 **PDF 页面逻辑点（pt，左上角为原点，未缩放，y 轴向下）**，与 `PyMuPDF` `get_text("dict")` 的 `page.rect` 及 `PDF.js` 默认视口方向一致。
- `rotation`：根据所在文本行的方向向量 `dir = (dx, dy)` 计算的角度（度数，范围 `(-180, 180]`，水平从左到右为 `0`）。
- `color`：`#rrggbb` 小写十六进制字符串。

## 3. 错误码规范

统一错误响应体：

```json
{
  "code": "PAGE_OUT_OF_RANGE",
  "message": "页码超出范围：5（共 3 页）"
}
```

| HTTP 状态 | `code` | 含义 |
|---|---|---|
| `400` | `INVALID_PDF` | 文件不是有效 PDF 或解析失败 |
| `400` | `ENCRYPTED_PDF` | PDF 已加密，当前只读接口暂不支持 |
| `400` | `PAGE_OUT_OF_RANGE` | `page_index` 越界 |
| `401` | `UNAUTHORIZED` | 缺少或错误的 `X-Sidecar-Token` |
| `413` | `FILE_TOO_LARGE` | 超过 200MB 限制 |
| `500` | `INTERNAL_ERROR` | Sidecar 未预期异常 |

## 4. 临时文件与清理规则

- 当前 P2.1–P2.2 全部解析在内存中进行，不创建临时 PDF 文件。
- 后续涉及临时文件（如 P2.3/P3）时：必须统一写入主进程分配的专属临时目录 `%TEMP%/ues-pdf-win/<session-id>/`；单次请求在 `finally` 中清理；主进程退出及下次启动时清理过期目录。

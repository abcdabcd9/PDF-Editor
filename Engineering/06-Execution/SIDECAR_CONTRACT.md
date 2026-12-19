# Sidecar 通信契约（SIDECAR_CONTRACT）

- 所属阶段：P2（L3 高风险模块，G4–G5）
- 服务位置：`services/pdf-engine/`（独立 Python `.venv`，不污染全局环境）
- 更新日期：2026-12-19
- 当前范围：**P2.1–P2.4（只读解析 + 原位编辑双策略 + 元素级编辑）**

## 1. 传输与进程生命周期

- **协议**：本地回环 HTTP/1.1 + JSON，仅绑定 `127.0.0.1`（禁止 `0.0.0.0`），端口由主进程动态分配。
- **鉴权**：每次启动由主进程生成随机 `SIDECAR_TOKEN`（32 字节 hex），除 `/health` 外所有请求须携带 `X-Sidecar-Token`。
- **启停托管**：Electron 主进程唯一托管（`not_installed` / `stopped` / `starting` / `running` / `error`），10s 心跳，连续失败最多自动重启 3 次，退出时先 `POST /shutdown` 再 `taskkill /PID /T /F` 兜底（强杀残留风险见 `TD-008`）。
- **无损原则**：所有编辑接口接收上传的 PDF 字节，在内存中生成**新的 PDF 字节**并返回给主进程（由渲染层压入撤销/重做栈），**绝不直接覆写磁盘原文件**。

## 2. 接口清单（V0.2）

| 方法 | 路径 | 鉴权 | 说明 | 超时 |
|---|---|---|---|---|
| `GET` | `/health` | 否 | 存活探针与引擎版本 | 2s |
| `POST` | `/shutdown` | 是 | 优雅退出 | 2s |
| `GET` | `/v1/fonts` | 是 | 枚举可用 Windows 系统字体（用于兜底与新增文本） | 5s |
| `POST` | `/v1/pdf/parse-text` | 是 | 解析指定页矢量文本块/span | 15s |
| `POST` | `/v1/pdf/edit-text` | 是 | 原位编辑文字（策略 A 优先，策略 B 兜底），返回新 PDF 与策略元数据 | 30s |
| `POST` | `/v1/pdf/add-element` | 是 | 元素级编辑（文本框、图片、高亮/批注/画笔、水印、页眉页脚） | 30s |

### 2.1 `GET /v1/fonts`

响应 `200 OK`：

```json
{
  "fonts": [
    { "name": "Microsoft YaHei", "path": "C:\\Windows\\Fonts\\msyh.ttc", "family": "cjk" }
  ]
}
```

### 2.2 `POST /v1/pdf/edit-text`

请求方式：`multipart/form-data`
- `file`：PDF 二进制文件（≤200MB）
- `payload`：JSON 字符串：

```json
{
  "pageIndex": 0,
  "bbox": [50.0, 58.5, 168.92, 85.98],
  "origin": [50.0, 80.0],
  "originalText": "Hello Sidecar",
  "newText": "你好世界",
  "font": "Helvetica",
  "size": 20.0,
  "color": "#1a66cc",
  "rotation": 0.0,
  "preferredFontPath": null,
  "forceFallback": false
}
```

响应：`200 OK`，`Content-Type: application/pdf`（二进制新 PDF），元数据通过自定义响应头返回（避免 base64 膨胀）：

| 响应头 | 说明 |
|---|---|
| `X-Edit-Strategy` | `strategy_a`（原字体/标准字体直接替换）或 `strategy_b`（背景色遮罩 + 系统字体兜底重绘） |
| `X-Fallback-Used` | `true` / `false` |
| `X-Fallback-Reason` | URL 编码的 UTF-8 原因说明（如子集化字体、缺字库、文本含 CJK 需系统字体、用户强制兜底、宽度溢出等） |
| `X-Font-Used` | URL 编码的实际使用字体名 |

#### 双策略判定规则
- **策略 A（直接替换）**：原字体名不是子集化前缀（`ABCDEF+`）、且为 PDF 标准 Base14 字体（Helvetica/Times/Courier 等）或未严重子集化的可复用字体，且 `newText` 全部字符可由该字体编码（例如纯 ASCII/Latin-1），且 `forceFallback = false`。通过红action 清除旧文本区后用同一标准/原字体原位重绘。
- **策略 B（遮罩重绘兜底）**：命中以下任一条件自动触发：
  1. 原字体含子集化前缀（如 `ABCDEE+SimSun`）
  2. 新文本包含原字体不支持的字符（如 CJK 中文、特殊符号）
  3. 原字体在文档中不可直接复用
  4. 渲染宽度显著超出原 `bbox`（>125%）需要自适应字号或换行提示
  5. `forceFallback = true`
  自动采样原 `bbox` 边缘像素的背景主色（默认白色兜底），用背景色填充遮罩原区域，调用 Windows 系统字体（优先 CJK 微软雅黑/宋体/黑体，西文 Segoe UI/Arial）按原字号/颜色/旋转角原位重绘并子集嵌入导出。

### 2.3 `POST /v1/pdf/add-element`

请求方式：`multipart/form-data`
- `file`：PDF 二进制文件
- `image`：可选图片文件（`type: "image"` 时必传）
- `payload`：JSON 字符串，`element.type` 支持：
  - `text`：新增文本框（`pageIndex`, `x`, `y`, `width`, `height`, `text`, `size`, `color`, `fontPath?`）
  - `image`：插入/替换图片（`pageIndex`, `x`, `y`, `width`, `height`, `replaceRect?`, `keepAspect?`）
  - `highlight`：矩形高亮批注（`pageIndex`, `bbox`, `color`, `opacity`）
  - `note`：便签批注（`pageIndex`, `x`, `y`, `content`, `title?`）
  - `ink`：自由画笔（`pageIndex`, `points: [[x,y],...]`, `color`, `width`）
  - `watermark`：水印（`pages: number[] | "all"`, `text`, `size`, `color`, `opacity`, `rotation`）
  - `headerFooter`：页眉/页脚（`pages: number[] | "all"`, `headerLeft/Center/Right`, `footerLeft/Center/Right`, `size`, `color`, `margin`）

响应：`200 OK`，`Content-Type: application/pdf`（二进制新 PDF），带 `X-Edit-Strategy: element` 与 `X-Fallback-Used: false`。

## 3. 错误码规范

统一 JSON 错误体：`{ "code": "...", "message": "..." }`

| HTTP | `code` | 含义 |
|---|---|---|
| `400` | `INVALID_PDF` / `ENCRYPTED_PDF` / `PAGE_OUT_OF_RANGE` / `BAD_REQUEST` / `INVALID_IMAGE` | 参数或文件无效 |
| `401` | `UNAUTHORIZED` | 缺少或错误的 `X-Sidecar-Token` |
| `413` | `FILE_TOO_LARGE` | 超过 200MB |
| `500` | `INTERNAL_ERROR` | Sidecar 未预期异常 |

## 4. 临时文件与清理

- P2.3–P2.4 所有 PDF 与图片处理均在内存中完成，不持久化临时文件，不覆写原文件。

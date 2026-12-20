# 系统架构文档（SYSTEM_ARCHITECTURE）· UES-PDF-WIN

- 版本：V1.0（与当前源码一致）
- 更新日期：2026-12-20

## 1. 三层解耦架构

```text
渲染层（React 19 + TS + Vite）
  ├─ PDF.js 懒加载预览（适度超采样 1.5×，缩略图 2×）
  ├─ TextOverlay / InspectorPanel / EditDialogs / P3Dialogs / FontPicker / ColorPicker
  ├─ store.ts 动态上限字节快照撤销/重做栈（按体积 4–30 步）
  └─ ErrorBoundary 异常兜底
        │ contextIsolation + sandbox + preload IPC (src/shared/ipc.ts)
主进程（Electron Main）
  ├─ 窗口生命周期、文件读写与原子保存（src/main/ipc.ts）
  ├─ 页面级无损操作 pdf-lib（src/main/pdf/ops.ts）
  ├─ 最近文件（src/main/recent.ts）
  ├─ LibreOffice 无头调用与隔离临时目录清理（src/main/libreoffice.ts）
  └─ Sidecar 托管（src/main/sidecar.ts：随机端口、Token、心跳、重启、退出回收）
        │ 127.0.0.1 HTTP/JSON + X-Sidecar-Token
本地引擎层（services/pdf-engine/ · 独立 Python 3.12 .venv）
  ├─ main.py：FastAPI 服务 + 父进程 PID 看门狗（TD-008）
  ├─ editor.py：PyMuPDF 原位编辑双策略、系统/文档字体扫描、元素级编辑、跨页流式顺延
  └─ p3_ops.py：RapidOCR、OpenCV 预处理、永久脱敏、AES-256 加密/解密、压缩、元数据、pdf2docx
```

## 2. 关键安全与稳定性设计

- Sidecar 仅绑定 `127.0.0.1` 随机空闲端口，除 `/health` 外均校验 `X-Sidecar-Token`；
- Electron 主进程退出时执行 `/shutdown` + `taskkill /T /F`，且 Sidecar 内置 `psutil` 父进程 PID 监控（强杀 2s 内自退）；
- LibreOffice 与 `pdf2docx` 转换均使用 `%TEMP%/ues-pdf-win/` 独立临时目录，结束后在 `finally` 立即清理。

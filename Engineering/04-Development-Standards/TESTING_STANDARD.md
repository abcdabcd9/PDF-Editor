# 测试与验证标准（TESTING_STANDARD）

- 项目：PDF编辑器（`UES-PDF-WIN`）
- 更新日期：2026-12-20

## 1. 测试分层

| 层级 | 工具/脚本 | 覆盖范围 |
| :--- | :--- | :--- |
| 单元测试 | `vitest` (`src/main/pdf/ops.test.ts`) | `pdf-lib` 合并、拆分、删页、提取、重排、旋转、插空白页、图片转 PDF（14 项） |
| 类型与构建 | `npm run build` | `tsc --noEmit`（Node/Web 双配置）+ `electron-vite build` |
| Sidecar 端到端 HTTP | `verify_all_tools.py` | 真实启动 `uvicorn`，逐一实测全部 24 个 Sidecar 端点 + LibreOffice 互转（25 项） |
| 压力与内存测试 | `stress_test.py` | 120 页文档生成、修复、压缩、裁剪、导出、摘要及 RSS 增量监测 |
| 人工点测 | `npm run dev` | 原生文件对话框、首页独立工具流、排序队列、下载保存、深浅主题与拖拽交互 |

## 2. 通过标准

1. `npm run build` 零 TypeScript / Vite 错误。
2. `npm test` 全部通过（当前基线：`14/14`）。
3. Sidecar HTTP 端到端实测 `25/25 PASSED, 0 FAILED`。
4. 120 页连续处理内存波动 `< 30 MB`（实测 `+4.2 MB`），退出无残留 `python.exe`。
5. 默认导出不直接覆盖原文件；直接覆盖须弹出二次确认；直接保存（`Ctrl+S`）使用临时文件原子替换。

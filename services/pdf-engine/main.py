"""UES-PDF-WIN Python Sidecar (P2.1-P2.2: 健康检查、优雅退出、只读矢量文本解析)."""

from __future__ import annotations

import argparse
import asyncio
import math
import os
import signal
from typing import Any

import pymupdf
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel
import uvicorn

SERVICE_NAME = "ues-pdf-engine"
SERVICE_VERSION = "0.1.0"
MAX_FILE_BYTES = 200 * 1024 * 1024  # 200 MB
SIDECAR_TOKEN = os.environ.get("SIDECAR_TOKEN", "")

_server: uvicorn.Server | None = None

app = FastAPI(title=SERVICE_NAME, version=SERVICE_VERSION)


class ApiError(Exception):
    def __init__(self, status_code: int, code: str, message: str) -> None:
        self.status_code = status_code
        self.code = code
        self.message = message


@app.exception_handler(ApiError)
async def api_error_handler(_req: Request, exc: ApiError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"code": exc.code, "message": exc.message},
    )


@app.exception_handler(Exception)
async def generic_error_handler(_req: Request, exc: Exception) -> JSONResponse:
    return JSONResponse(
        status_code=500,
        content={"code": "INTERNAL_ERROR", "message": str(exc)},
    )


def verify_token(x_sidecar_token: str | None = Header(default=None)) -> None:
    if not SIDECAR_TOKEN:
        return
    if x_sidecar_token != SIDECAR_TOKEN:
        raise ApiError(401, "UNAUTHORIZED", "缺少或无效的 X-Sidecar-Token")


class TextSpan(BaseModel):
    id: str
    blockIndex: int
    lineIndex: int
    spanIndex: int
    text: str
    bbox: list[float]
    origin: list[float]
    font: str
    size: float
    color: str
    rotation: float
    flags: int


class ParseTextResponse(BaseModel):
    pageIndex: int
    width: float
    height: float
    rotation: int
    spans: list[TextSpan]


def _color_int_to_hex(color: int) -> str:
    return f"#{color & 0xFFFFFF:06x}"


def _line_rotation_deg(line_dir: tuple[float, float] | list[float] | None) -> float:
    if not line_dir or len(line_dir) < 2:
        return 0.0
    dx, dy = float(line_dir[0]), float(line_dir[1])
    if abs(dx) < 1e-6 and abs(dy) < 1e-6:
        return 0.0
    angle = math.degrees(math.atan2(dy, dx))
    return round(angle, 2)


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "ok": True,
        "service": SERVICE_NAME,
        "version": SERVICE_VERSION,
        "pymupdfVersion": pymupdf.version[0],
        "pid": os.getpid(),
    }


@app.post("/shutdown", dependencies=[Depends(verify_token)])
async def shutdown() -> dict[str, Any]:
    async def _stop() -> None:
        await asyncio.sleep(0.1)
        if _server is not None:
            _server.should_exit = True
        else:
            os.kill(os.getpid(), signal.SIGTERM)

    asyncio.create_task(_stop())
    return {"ok": True, "message": "shutting_down"}


@app.post(
    "/v1/pdf/parse-text",
    response_model=ParseTextResponse,
    dependencies=[Depends(verify_token)],
)
async def parse_text(
    file: UploadFile = File(...),
    page_index: int = Form(...),
) -> ParseTextResponse:
    data = await file.read()
    if len(data) > MAX_FILE_BYTES:
        raise ApiError(413, "FILE_TOO_LARGE", f"文件超过 {MAX_FILE_BYTES // (1024 * 1024)}MB 限制")

    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise ApiError(400, "INVALID_PDF", f"无法解析 PDF：{exc}") from exc

    try:
        if doc.is_encrypted:
            raise ApiError(400, "ENCRYPTED_PDF", "PDF 已加密，当前只读接口暂不支持")
        if page_index < 0 or page_index >= len(doc):
            raise ApiError(
                400,
                "PAGE_OUT_OF_RANGE",
                f"页码超出范围：{page_index + 1}（共 {len(doc)} 页）",
            )

        page = doc[page_index]
        # 坐标系：page.rect（左上角原点，y 向下），与 PDF.js 默认显示方向一致
        raw = page.get_text("dict")
        spans: list[TextSpan] = []

        for b_idx, block in enumerate(raw.get("blocks", [])):
            if block.get("type") != 0:
                continue
            for l_idx, line in enumerate(block.get("lines", [])):
                rot = _line_rotation_deg(line.get("dir"))
                for s_idx, span in enumerate(line.get("spans", [])):
                    text = span.get("text", "")
                    if not text or not text.strip():
                        continue
                    bbox = [round(float(v), 2) for v in span.get("bbox", [0, 0, 0, 0])]
                    origin = [round(float(v), 2) for v in span.get("origin", [0, 0])]
                    spans.append(
                        TextSpan(
                            id=f"b{b_idx}-l{l_idx}-s{s_idx}",
                            blockIndex=b_idx,
                            lineIndex=l_idx,
                            spanIndex=s_idx,
                            text=text,
                            bbox=bbox,
                            origin=origin,
                            font=str(span.get("font", "")),
                            size=round(float(span.get("size", 0.0)), 2),
                            color=_color_int_to_hex(int(span.get("color", 0))),
                            rotation=rot,
                            flags=int(span.get("flags", 0)),
                        )
                    )

        return ParseTextResponse(
            pageIndex=page_index,
            width=round(float(page.rect.width), 2),
            height=round(float(page.rect.height), 2),
            rotation=int(page.rotation),
            spans=spans,
        )
    finally:
        doc.close()


def main() -> None:
    global _server
    parser = argparse.ArgumentParser(description="UES-PDF-WIN Python Sidecar")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, required=True)
    args = parser.parse_args()

    config = uvicorn.Config(
        app,
        host=args.host,
        port=args.port,
        log_level="warning",
        access_log=False,
    )
    _server = uvicorn.Server(config)
    _server.run()


if __name__ == "__main__":
    main()

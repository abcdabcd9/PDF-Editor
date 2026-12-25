"""UES-PDF-WIN Python Sidecar (P2.1-P2.2: 健康检查、优雅退出、只读矢量文本解析)."""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import os
import re
import signal
import threading
import time
from typing import Any
from urllib.parse import quote

import pymupdf
from fastapi import Depends, FastAPI, File, Form, Header, Request, UploadFile
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel
import uvicorn

from editor import (
    add_element,
    edit_text_in_place,
    list_document_fonts,
    list_system_fonts,
    search_document_text,
)
from p3_ops import (
    apply_security_save,
    compress_pdf,
    cv2_available,
    export_document_text,
    ocr_available,
    pdf_to_docx_bytes,
    preprocess_pdf_pages,
    read_metadata,
    redact_pdf_regions,
    run_ocr_on_pdf,
    write_metadata,
)
from hub_ops import (
    compare_pdf_docs,
    crop_pdf_doc,
    fill_form_fields,
    list_form_fields,
    pdf_to_pptx_bytes,
    pdf_to_xlsx_bytes,
    repair_pdf_bytes,
    summarize_pdf_doc,
)
from flow_engine import extract_flow_ir, render_flow_pdf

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
        "ocrAvailable": ocr_available(),
        "cv2Available": cv2_available(),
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


@app.get("/v1/fonts", dependencies=[Depends(verify_token)])
async def get_fonts() -> dict[str, Any]:
    return {"fonts": list_system_fonts()}


@app.post("/v1/pdf/doc-fonts", dependencies=[Depends(verify_token)])
async def doc_fonts_endpoint(file: UploadFile = File(...)) -> dict[str, Any]:
    data = await file.read()
    doc = _open_pdf_checked(data)
    try:
        return {"fonts": list_document_fonts(doc)}
    finally:
        doc.close()


@app.post("/v1/pdf/search", dependencies=[Depends(verify_token)])
async def search_endpoint(
    file: UploadFile = File(...),
    query: str = Form(...),
) -> dict[str, Any]:
    data = await file.read()
    doc = _open_pdf_checked(data)
    try:
        return {"matches": search_document_text(doc, query)}
    finally:
        doc.close()


def _handle_p3_error(exc: Exception) -> None:
    msg = str(exc)
    code, _, detail = msg.partition(":")
    status = 501 if code == "DEPENDENCY_MISSING" else 400
    raise ApiError(status, code or "BAD_REQUEST", detail or msg) from exc


@app.post("/v1/pdf/ocr", dependencies=[Depends(verify_token)])
async def ocr_endpoint(
    file: UploadFile = File(...),
    payload: str = Form("{}"),
) -> Response:
    try:
        req = json.loads(payload)
    except Exception as exc:
        raise ApiError(400, "BAD_REQUEST", f"payload 不是合法 JSON：{exc}") from exc
    data = await file.read()
    doc = _open_pdf_checked(data)
    try:
        stats = run_ocr_on_pdf(doc, req.get("pages", "all"), int(req.get("dpi", 180)))
        try:
            doc.subset_fonts()
        except Exception:
            pass
        out_bytes = doc.tobytes(garbage=3, deflate=True)
        return Response(
            content=out_bytes,
            media_type="application/pdf",
            headers={
                "X-OCR-Pages": str(stats["pagesProcessed"]),
                "X-OCR-Lines": str(stats["linesDetected"]),
                "X-OCR-Confidence": str(stats["avgConfidence"]),
            },
        )
    except Exception as exc:
        _handle_p3_error(exc)
    finally:
        doc.close()


@app.post("/v1/pdf/preprocess", dependencies=[Depends(verify_token)])
async def preprocess_endpoint(
    file: UploadFile = File(...),
    payload: str = Form("{}"),
) -> Response:
    try:
        req = json.loads(payload)
    except Exception as exc:
        raise ApiError(400, "BAD_REQUEST", f"payload 不是合法 JSON：{exc}") from exc
    data = await file.read()
    doc = _open_pdf_checked(data)
    try:
        stats = preprocess_pdf_pages(
            doc,
            pages_spec=req.get("pages", "all"),
            deskew=bool(req.get("deskew", True)),
            remove_shadow=bool(req.get("removeShadow", True)),
            remove_watermark=bool(req.get("removeWatermark", False)),
            watermark_threshold=int(req.get("watermarkThreshold", 205)),
            dpi=int(req.get("dpi", 180)),
        )
        out_bytes = doc.tobytes(garbage=3, deflate=True)
        return Response(
            content=out_bytes,
            media_type="application/pdf",
            headers={"X-Preprocess-Pages": str(stats["pagesProcessed"])},
        )
    except Exception as exc:
        _handle_p3_error(exc)
    finally:
        doc.close()


@app.post("/v1/pdf/redact", dependencies=[Depends(verify_token)])
async def redact_endpoint(
    file: UploadFile = File(...),
    payload: str = Form(...),
) -> Response:
    try:
        req = json.loads(payload)
    except Exception as exc:
        raise ApiError(400, "BAD_REQUEST", f"payload 不是合法 JSON：{exc}") from exc
    data = await file.read()
    doc = _open_pdf_checked(data)
    try:
        count = redact_pdf_regions(
            doc,
            int(req["pageIndex"]),
            req.get("boxes") or [],
            str(req.get("color", "#000000")),
        )
        out_bytes = doc.tobytes(garbage=4, deflate=True, clean=True)
        return Response(
            content=out_bytes,
            media_type="application/pdf",
            headers={"X-Redact-Count": str(count)},
        )
    except Exception as exc:
        _handle_p3_error(exc)
    finally:
        doc.close()


@app.post("/v1/pdf/security", dependencies=[Depends(verify_token)])
async def security_endpoint(
    file: UploadFile = File(...),
    payload: str = Form(...),
) -> Response:
    try:
        req = json.loads(payload)
    except Exception as exc:
        raise ApiError(400, "BAD_REQUEST", f"payload 不是合法 JSON：{exc}") from exc
    data = await file.read()
    if len(data) > MAX_FILE_BYTES:
        raise ApiError(413, "FILE_TOO_LARGE", f"文件超过 {MAX_FILE_BYTES // (1024 * 1024)}MB 限制")
    try:
        out_bytes = apply_security_save(data, req)
        return Response(content=out_bytes, media_type="application/pdf")
    except Exception as exc:
        _handle_p3_error(exc)


@app.post("/v1/pdf/compress", dependencies=[Depends(verify_token)])
async def compress_endpoint(
    file: UploadFile = File(...),
    payload: str = Form("{}"),
) -> Response:
    try:
        req = json.loads(payload)
    except Exception as exc:
        raise ApiError(400, "BAD_REQUEST", f"payload 不是合法 JSON：{exc}") from exc
    data = await file.read()
    orig_size = len(data)
    doc = _open_pdf_checked(data)
    try:
        out_bytes, replaced = compress_pdf(doc, str(req.get("level", "medium")))
        return Response(
            content=out_bytes,
            media_type="application/pdf",
            headers={
                "X-Orig-Size": str(orig_size),
                "X-New-Size": str(len(out_bytes)),
                "X-Images-Compressed": str(replaced),
            },
        )
    except Exception as exc:
        _handle_p3_error(exc)
    finally:
        doc.close()


@app.post("/v1/pdf/metadata/read", dependencies=[Depends(verify_token)])
async def metadata_read_endpoint(file: UploadFile = File(...)) -> dict[str, Any]:
    data = await file.read()
    if len(data) > MAX_FILE_BYTES:
        raise ApiError(413, "FILE_TOO_LARGE", f"文件超过 {MAX_FILE_BYTES // (1024 * 1024)}MB 限制")
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise ApiError(400, "INVALID_PDF", f"无法解析 PDF：{exc}") from exc
    try:
        return read_metadata(doc)
    finally:
        doc.close()


@app.post("/v1/pdf/metadata/write", dependencies=[Depends(verify_token)])
async def metadata_write_endpoint(
    file: UploadFile = File(...),
    payload: str = Form(...),
) -> Response:
    try:
        req = json.loads(payload)
    except Exception as exc:
        raise ApiError(400, "BAD_REQUEST", f"payload 不是合法 JSON：{exc}") from exc
    data = await file.read()
    doc = _open_pdf_checked(data)
    try:
        write_metadata(doc, req)
        out_bytes = doc.tobytes(garbage=3, deflate=True)
        return Response(content=out_bytes, media_type="application/pdf")
    except Exception as exc:
        _handle_p3_error(exc)
    finally:
        doc.close()


@app.post("/v1/pdf/export-text", dependencies=[Depends(verify_token)])
async def export_text_endpoint(
    file: UploadFile = File(...),
    fmt: str = Form("txt"),
) -> Response:
    data = await file.read()
    doc = _open_pdf_checked(data)
    try:
        content, media_type = export_document_text(doc, fmt)
        return Response(content=content.encode("utf-8"), media_type=media_type)
    except Exception as exc:
        _handle_p3_error(exc)
    finally:
        doc.close()


@app.post("/v1/pdf/to-docx", dependencies=[Depends(verify_token)])
async def pdf_to_docx_endpoint(file: UploadFile = File(...)) -> Response:
    data = await file.read()
    if len(data) > MAX_FILE_BYTES:
        raise ApiError(413, "FILE_TOO_LARGE", f"文件超过 {MAX_FILE_BYTES // (1024 * 1024)}MB 限制")
    try:
        out_bytes = pdf_to_docx_bytes(data)
        return Response(
            content=out_bytes,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"X-Convert-Engine": "pdf2docx"},
        )
    except Exception as exc:
        _handle_p3_error(exc)


def _open_pdf_checked(data: bytes) -> pymupdf.Document:
    if len(data) > MAX_FILE_BYTES:
        raise ApiError(413, "FILE_TOO_LARGE", f"文件超过 {MAX_FILE_BYTES // (1024 * 1024)}MB 限制")
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise ApiError(400, "INVALID_PDF", f"无法解析 PDF：{exc}") from exc
    if doc.is_encrypted:
        doc.close()
        raise ApiError(400, "ENCRYPTED_PDF", "PDF 已加密，当前版本暂不支持编辑")
    return doc


def _has_oversized_font(doc: pymupdf.Document, threshold: int = 500_000) -> bool:
    """快速检测 PDF 是否包含超大未子集化嵌入字体（<0.2ms）。"""
    try:
        for i in range(1, doc.xref_length()):
            obj = doc.xref_object(i, compressed=False)
            if "/Length1" in obj:
                m = re.search(r"/Length1\s+(\d+)", obj)
                if m and int(m.group(1)) > threshold:
                    return True
    except Exception:
        pass
    return False


@app.post("/v1/pdf/edit-text", dependencies=[Depends(verify_token)])
async def edit_text_endpoint(
    file: UploadFile = File(...),
    payload: str = Form(...),
) -> Response:
    try:
        req_data = json.loads(payload)
    except Exception as exc:
        raise ApiError(400, "BAD_REQUEST", f"payload 不是合法 JSON：{exc}") from exc

    data = await file.read()
    doc = _open_pdf_checked(data)
    try:
        meta = edit_text_in_place(doc, req_data)
        # 若原文件较大（通常含未子集化的 5~10MB 巨型嵌入字体），首次自动子集化瘦身（如 4.5MB → 197KB），后续编辑直接走 6ms 极速路径
        if len(data) > 1_000_000 and _has_oversized_font(doc):
            try:
                doc.subset_fonts()
            except Exception:
                pass
            out_bytes = doc.tobytes(garbage=3, deflate=True)
        else:
            out_bytes = doc.tobytes(deflate=True)
        return Response(
            content=out_bytes,
            media_type="application/pdf",
            headers={
                "X-Edit-Strategy": meta["strategyUsed"],
                "X-Fallback-Used": meta["fallbackUsed"],
                "X-Fallback-Reason": quote(meta["fallbackReason"], safe=""),
                "X-Font-Used": quote(meta["fontUsed"], safe=""),
            },
        )
    except ValueError as exc:
        msg = str(exc)
        code, _, detail = msg.partition(":")
        raise ApiError(400, code or "BAD_REQUEST", detail or msg) from exc
    finally:
        doc.close()


@app.post("/v1/pdf/add-element", dependencies=[Depends(verify_token)])
async def add_element_endpoint(
    file: UploadFile = File(...),
    payload: str = Form(...),
    image: UploadFile | None = File(default=None),
) -> Response:
    try:
        req_data = json.loads(payload)
    except Exception as exc:
        raise ApiError(400, "BAD_REQUEST", f"payload 不是合法 JSON：{exc}") from exc

    data = await file.read()
    img_bytes = await image.read() if image is not None else None
    doc = _open_pdf_checked(data)
    try:
        add_element(doc, req_data, img_bytes)
        if len(data) > 1_000_000 and _has_oversized_font(doc):
            try:
                doc.subset_fonts()
            except Exception:
                pass
            out_bytes = doc.tobytes(garbage=3, deflate=True)
        else:
            out_bytes = doc.tobytes(deflate=True)
        return Response(
            content=out_bytes,
            media_type="application/pdf",
            headers={
                "X-Edit-Strategy": "element",
                "X-Fallback-Used": "false",
            },
        )
    except ValueError as exc:
        msg = str(exc)
        code, _, detail = msg.partition(":")
        raise ApiError(400, code or "BAD_REQUEST", detail or msg) from exc
    finally:
        doc.close()


@app.post("/v1/pdf/repair", dependencies=[Depends(verify_token)])
async def repair_endpoint(file: UploadFile = File(...)) -> Response:
    data = await file.read()
    if len(data) > MAX_FILE_BYTES:
        raise ApiError(413, "FILE_TOO_LARGE", "文件超过 200 MB 上限")
    try:
        out_bytes, meta = repair_pdf_bytes(data)
        return Response(
            content=out_bytes,
            media_type="application/pdf",
            headers={
                "X-Repair-Pages": str(meta["pageCount"]),
                "X-Repair-Verified-Pages": str(meta["verifiedPages"]),
                "X-Orig-Size": str(meta["origSize"]),
                "X-New-Size": str(meta["newSize"]),
            },
        )
    except ValueError as exc:
        msg = str(exc)
        code, _, detail = msg.partition(":")
        raise ApiError(400, code or "REPAIR_FAILED", detail or msg) from exc
    except Exception as exc:
        raise ApiError(400, "REPAIR_FAILED", f"修复失败：{exc}") from exc


@app.post("/v1/pdf/crop", dependencies=[Depends(verify_token)])
async def crop_endpoint(
    file: UploadFile = File(...),
    payload: str = Form(...),
) -> Response:
    try:
        opts = json.loads(payload)
    except Exception as exc:
        raise ApiError(400, "BAD_REQUEST", f"payload 不是合法 JSON：{exc}") from exc
    data = await file.read()
    doc = _open_pdf_checked(data)
    try:
        cropped = crop_pdf_doc(
            doc,
            top=float(opts.get("top", 0)),
            right=float(opts.get("right", 0)),
            bottom=float(opts.get("bottom", 0)),
            left=float(opts.get("left", 0)),
            pages=opts.get("pages", "all"),
        )
        out_bytes = doc.tobytes(garbage=3, deflate=True)
        return Response(
            content=out_bytes,
            media_type="application/pdf",
            headers={"X-Cropped-Pages": str(cropped)},
        )
    except ValueError as exc:
        msg = str(exc)
        code, _, detail = msg.partition(":")
        raise ApiError(400, code or "INVALID_CROP", detail or msg) from exc
    finally:
        doc.close()


@app.post("/v1/pdf/compare", dependencies=[Depends(verify_token)])
async def compare_endpoint(
    fileA: UploadFile = File(...),
    fileB: UploadFile = File(...),
) -> JSONResponse:
    data_a = await fileA.read()
    data_b = await fileB.read()
    doc_a = _open_pdf_checked(data_a)
    doc_b = _open_pdf_checked(data_b)
    try:
        return JSONResponse(content=compare_pdf_docs(doc_a, doc_b))
    finally:
        doc_a.close()
        doc_b.close()


@app.post("/v1/pdf/to-xlsx", dependencies=[Depends(verify_token)])
async def to_xlsx_endpoint(file: UploadFile = File(...)) -> Response:
    data = await file.read()
    doc = _open_pdf_checked(data)
    try:
        out_bytes, meta = pdf_to_xlsx_bytes(doc)
        return Response(
            content=out_bytes,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={
                "X-Tables-Found": str(meta["tablesFound"]),
                "X-Pages-Processed": str(meta["pages"]),
            },
        )
    finally:
        doc.close()


@app.post("/v1/pdf/to-pptx", dependencies=[Depends(verify_token)])
async def to_pptx_endpoint(
    file: UploadFile = File(...),
    dpi: int = Form(default=150),
) -> Response:
    data = await file.read()
    doc = _open_pdf_checked(data)
    try:
        out_bytes, meta = pdf_to_pptx_bytes(doc, dpi=dpi)
        return Response(
            content=out_bytes,
            media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
            headers={"X-Pages-Processed": str(meta["pages"])},
        )
    finally:
        doc.close()


@app.post("/v1/pdf/summarize", dependencies=[Depends(verify_token)])
async def summarize_endpoint(
    file: UploadFile = File(...),
    maxSentences: int = Form(default=8),
    maxKeywords: int = Form(default=12),
) -> JSONResponse:
    data = await file.read()
    doc = _open_pdf_checked(data)
    try:
        return JSONResponse(
            content=summarize_pdf_doc(doc, max_sentences=maxSentences, max_keywords=maxKeywords)
        )
    finally:
        doc.close()


@app.post("/v1/pdf/forms/list", dependencies=[Depends(verify_token)])
async def forms_list_endpoint(file: UploadFile = File(...)) -> JSONResponse:
    data = await file.read()
    doc = _open_pdf_checked(data)
    try:
        fields = list_form_fields(doc)
        return JSONResponse(content={"fields": fields, "count": len(fields)})
    finally:
        doc.close()


@app.post("/v1/pdf/forms/fill", dependencies=[Depends(verify_token)])
async def forms_fill_endpoint(
    file: UploadFile = File(...),
    payload: str = Form(...),
) -> Response:
    try:
        values = json.loads(payload)
        if not isinstance(values, dict):
            raise ValueError("values 必须是 JSON 对象")
    except Exception as exc:
        raise ApiError(400, "BAD_REQUEST", f"payload 不是合法 JSON 对象：{exc}") from exc
    data = await file.read()
    doc = _open_pdf_checked(data)
    try:
        updated = fill_form_fields(doc, values)
        out_bytes = doc.tobytes(garbage=3, deflate=True)
        return Response(
            content=out_bytes,
            media_type="application/pdf",
            headers={"X-Fields-Updated": str(updated)},
        )
    finally:
        doc.close()


@app.post("/v1/pdf/flow/extract", dependencies=[Depends(verify_token)])
async def flow_extract_endpoint(file: UploadFile = File(...)) -> JSONResponse:
    data = await file.read()
    doc = _open_pdf_checked(data)
    try:
        return JSONResponse(content=extract_flow_ir(doc))
    finally:
        doc.close()


@app.post("/v1/pdf/flow/render", dependencies=[Depends(verify_token)])
async def flow_render_endpoint(
    payload: str = Form(...),
    keepVerticalMargin: str = Form(default="true"),
    source: UploadFile | None = File(default=None),
) -> Response:
    try:
        ir = json.loads(payload)
    except Exception as exc:
        raise ApiError(400, "BAD_REQUEST", f"payload 不是合法 JSON：{exc}") from exc
    src_bytes = await source.read() if source is not None else None
    keep_vm = keepVerticalMargin.lower() not in ("false", "0", "no")
    try:
        out_bytes, meta = render_flow_pdf(ir, source_bytes=src_bytes, keep_vertical_margin=keep_vm)
        return Response(
            content=out_bytes,
            media_type="application/pdf",
            headers={
                "X-Flow-Pages": str(meta["pageCount"]),
                "X-Flow-Blocks": str(meta["blocksRendered"]),
            },
        )
    except Exception as exc:
        raise ApiError(500, "FLOW_RENDER_FAILED", f"流式重排渲染失败：{exc}") from exc


def _start_parent_watchdog(parent_pid: int) -> None:
    """监控 Electron 父进程存活：即使主进程被任务管理器强杀，Sidecar 也在 2s 内自动退出，杜绝孤儿进程（TD-008）。"""
    if parent_pid <= 0:
        return
    try:
        import psutil
    except Exception:
        return

    def _watch() -> None:
        while True:
            time.sleep(2.0)
            try:
                if not psutil.pid_exists(parent_pid):
                    if _server is not None:
                        _server.should_exit = True
                        time.sleep(0.5)
                    os._exit(0)
            except Exception:
                os._exit(0)

    threading.Thread(target=_watch, daemon=True, name="parent-watchdog").start()


@app.post("/v1/pdf/sign-pades", dependencies=[Depends(verify_token)])
async def sign_pades_endpoint(
    file: UploadFile = File(...),
    cert: UploadFile = File(...),
    password: str = Form(default=""),
    reason: str = Form(default=""),
    location: str = Form(default=""),
    field_name: str = Form(default="Signature1"),
    visible: str = Form(default="true"),
    page_index: int = Form(default=0),
    sig_box: str = Form(default=""),
    layer2_text: str = Form(default=""),
) -> Response:
    """使用用户提供的 .p12/.pfx 证书执行标准 PAdES 密码学数字签名（零第三方软件依赖，私钥不落盘保留）。"""
    import io
    import tempfile
    from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
    from pyhanko.sign import fields, signers
    from pyhanko.sign.fields import SigFieldSpec

    pdf_bytes = await file.read()
    cert_bytes = await cert.read()
    if len(pdf_bytes) > MAX_FILE_BYTES:
        raise ApiError(413, "FILE_TOO_LARGE", "PDF 文件超过 200 MB 上限")
    if not cert_bytes:
        raise ApiError(400, "BAD_REQUEST", "证书文件为空")

    tmp_cert_path = ""
    try:
        fd, tmp_cert_path = tempfile.mkstemp(suffix=".p12")
        with os.fdopen(fd, "wb") as tf:
            tf.write(cert_bytes)

        passphrase = password.encode("utf-8") if password else None
        try:
            signer = signers.SimpleSigner.load_pkcs12(pfx_file=tmp_cert_path, passphrase=passphrase)
        except Exception as exc:
            raise ApiError(400, "CERT_LOAD_FAILED", f"无法加载证书（请检查密码或文件格式）：{exc}") from exc

        in_buf = io.BytesIO(pdf_bytes)
        w = IncrementalPdfFileWriter(in_buf)

        # 生成唯一签名域名称，支持多次会签
        fname = (field_name or "Signature1").strip() or "Signature1"
        existing_fields = fields.enumerate_sig_fields(w)
        existing_names = {f[0] for f in existing_fields}
        if fname in existing_names:
            idx = 2
            while f"Signature{idx}" in existing_names:
                idx += 1
            fname = f"Signature{idx}"

        if visible.lower() == "true":
            box = (36, 36, 260, 96)
            if sig_box.strip():
                try:
                    parts = [float(v.strip()) for v in sig_box.split(",")]
                    if len(parts) == 4 and parts[2] > parts[0] and parts[3] > parts[1]:
                        box = (int(parts[0]), int(parts[1]), int(parts[2]), int(parts[3]))
                except ValueError:
                    pass
            fields.append_signature_field(
                w,
                sig_field_spec=SigFieldSpec(
                    sig_field_name=fname,
                    on_page=max(0, int(page_index)),
                    box=box,
                ),
            )
        else:
            fields.append_signature_field(w, sig_field_spec=SigFieldSpec(sig_field_name=fname))

        meta = signers.PdfSignatureMetadata(
            field_name=fname,
            reason=reason.strip() or None,
            location=location.strip() or None,
            subfilter=fields.SigSeedSubFilter.PADES,
        )
        out_buf = io.BytesIO()
        if visible.lower() == "true" and layer2_text.strip():
            from pyhanko.stamp import TextStampStyle
            clean_txt = layer2_text.strip()
            # 将 AutoFirma 常用占位符兼容映射为 pyHanko 占位符
            clean_txt = (
                clean_txt.replace("$$SUBJECTCN$$", "%(signer)s")
                .replace("$$GIVENNAME$$", "%(signer)s")
                .replace("$$SURNAME$$", "")
                .replace("$$REASON$$", reason.strip())
                .replace("$$LOCATION$$", location.strip())
            )
            import re as _re
            clean_txt = _re.sub(r"\$\$SIGNDATE=[^$]+\$\$", "%(ts)s", clean_txt)
            style = TextStampStyle(stamp_text=clean_txt)
            pdf_signer = signers.PdfSigner(meta, signer=signer, stamp_style=style)
            pdf_signer.sign_pdf(w, output=out_buf)
        else:
            signers.sign_pdf(w, signature_meta=meta, signer=signer, output=out_buf)
        return Response(content=out_buf.getvalue(), media_type="application/pdf")
    except ApiError:
        raise
    except Exception as exc:
        raise ApiError(400, "SIGN_FAILED", f"PAdES 签名失败：{exc}") from exc
    finally:
        if tmp_cert_path and os.path.exists(tmp_cert_path):
            try:
                os.remove(tmp_cert_path)
            except OSError:
                pass


def main() -> None:
    global _server
    parser = argparse.ArgumentParser(description="UES-PDF-WIN Python Sidecar")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--parent-pid", type=int, default=0)
    args = parser.parse_args()

    if args.parent_pid:
        _start_parent_watchdog(args.parent_pid)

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

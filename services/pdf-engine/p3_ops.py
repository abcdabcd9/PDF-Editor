"""P3 引擎模块：本地离线 RapidOCR、扫描件预处理、永久脱敏、加密/解密、体积压缩、元数据与纯文本/MD/HTML导出."""

from __future__ import annotations

import html
import io
from typing import Any

import numpy as np
import pymupdf
from PIL import Image

from editor import _unique_font_alias, hex_to_rgb, pick_fallback_font

# 懒加载 RapidOCR 实例（避免启动拖慢）
_OCR_ENGINE: Any = None


def ocr_available() -> bool:
    try:
        import rapidocr_onnxruntime  # noqa: F401
        return True
    except Exception:
        return False


def cv2_available() -> bool:
    try:
        import cv2  # noqa: F401
        return True
    except Exception:
        return False


def _get_ocr_engine() -> Any:
    global _OCR_ENGINE
    if _OCR_ENGINE is None:
        try:
            from rapidocr_onnxruntime import RapidOCR
        except Exception as exc:
            raise RuntimeError(f"DEPENDENCY_MISSING:未安装 rapidocr-onnxruntime：{exc}") from exc
        _OCR_ENGINE = RapidOCR()
    return _OCR_ENGINE


def _parse_page_indices(doc: pymupdf.Document, pages_spec: Any) -> list[int]:
    if pages_spec == "all" or pages_spec is None:
        return list(range(len(doc)))
    out = sorted({int(p) for p in pages_spec if 0 <= int(p) < len(doc)})
    if not out:
        raise ValueError("PAGE_OUT_OF_RANGE:没有有效的目标页码")
    return out


def run_ocr_on_pdf(
    doc: pymupdf.Document,
    pages_spec: Any = "all",
    dpi: int = 180,
) -> dict[str, Any]:
    """使用 RapidOCR 离线识别指定页，并叠加不可见可检索/可编辑文本层（render_mode=3）。"""
    engine = _get_ocr_engine()
    dpi = max(100, min(300, int(dpi)))
    zoom = dpi / 72.0
    mat = pymupdf.Matrix(zoom, zoom)
    targets = _parse_page_indices(doc, pages_spec)

    total_lines = 0
    score_sum = 0.0
    all_detected_text: list[str] = []

    for p_idx in targets:
        page = doc[p_idx]
        pix = page.get_pixmap(matrix=mat, alpha=False)
        img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
        result, _ = engine(img)
        if not result:
            continue

        sx = page.rect.width / float(pix.width)
        sy = page.rect.height / float(pix.height)

        page_text = " ".join(str(item[1]) for item in result if item and len(item) >= 2)
        _, font_path = pick_fallback_font(page_text or "中文Aa")
        font_alias = _unique_font_alias()

        for item in result:
            if not item or len(item) < 3:
                continue
            box, text, score = item[0], str(item[1]), float(item[2])
            if not text.strip():
                continue
            xs = [float(pt[0]) * sx for pt in box]
            ys = [float(pt[1]) * sy for pt in box]
            x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
            box_h = max(4.0, y1 - y0)
            fontsize = round(max(4.0, box_h * 0.82), 2)
            origin = pymupdf.Point(x0, y1 - box_h * 0.14)

            kwargs: dict[str, Any] = {
                "fontsize": fontsize,
                "render_mode": 3,  # 不可见文字层，保留原扫描画面且可搜索/可框选/可编辑
            }
            if font_path:
                kwargs["fontname"] = font_alias
                kwargs["fontfile"] = font_path
            else:
                kwargs["fontname"] = "helv"

            page.insert_text(origin, text, **kwargs)
            total_lines += 1
            score_sum += score
            all_detected_text.append(text)

    avg_conf = round(score_sum / total_lines, 4) if total_lines > 0 else 0.0
    return {
        "pagesProcessed": len(targets),
        "linesDetected": total_lines,
        "avgConfidence": avg_conf,
        "sampleText": " ".join(all_detected_text[:8]),
    }


def _deskew_image(cv2: Any, gray: np.ndarray, bgr: np.ndarray) -> tuple[np.ndarray, float]:
    """检测倾斜角度并旋转纠偏（仅处理 0.5°–15° 范围内）。"""
    inv = cv2.bitwise_not(gray)
    thresh = cv2.threshold(inv, 0, 255, cv2.THRESH_BINARY | cv2.THRESH_OTSU)[1]
    coords = np.column_stack(np.where(thresh > 0))
    if len(coords) < 50:
        return bgr, 0.0
    angle = cv2.minAreaRect(coords)[-1]
    if angle < -45:
        angle = -(90 + angle)
    elif angle > 45:
        angle = 90 - angle
    else:
        angle = -angle
    if abs(angle) < 0.5 or abs(angle) > 15.0:
        return bgr, 0.0
    h, w = bgr.shape[:2]
    center = (w // 2, h // 2)
    m = cv2.getRotationMatrix2D(center, angle, 1.0)
    rotated = cv2.warpAffine(
        bgr, m, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_CONSTANT, borderValue=(255, 255, 255)
    )
    return rotated, round(float(angle), 2)


def _remove_shadow(cv2: Any, bgr: np.ndarray) -> np.ndarray:
    """光照均衡去阴影。"""
    planes = cv2.split(bgr)
    out_planes = []
    kernel = np.ones((7, 7), np.uint8)
    for plane in planes:
        dilated = cv2.dilate(plane, kernel)
        bg = cv2.medianBlur(dilated, 21)
        diff = 255 - cv2.absdiff(plane, bg)
        norm = cv2.normalize(diff, None, alpha=0, beta=255, norm_type=cv2.NORM_MINMAX)
        out_planes.append(norm)
    return cv2.merge(out_planes)


def _remove_watermark(cv2: Any, bgr: np.ndarray, threshold: int = 205) -> np.ndarray:
    """淡色水印清理：将高亮度、低对比的浅灰/淡彩水印像素拉白。"""
    out = bgr.copy()
    hsv = cv2.cvtColor(out, cv2.COLOR_BGR2HSV)
    # 高亮度且低饱和度的浅灰水印，或极亮淡彩水印
    mask_gray = (hsv[:, :, 2] >= threshold) & (hsv[:, :, 1] <= 45)
    mask_pale = hsv[:, :, 2] >= min(245, threshold + 28)
    out[mask_gray | mask_pale] = (255, 255, 255)
    return out


def preprocess_pdf_pages(
    doc: pymupdf.Document,
    pages_spec: Any = "all",
    deskew: bool = True,
    remove_shadow: bool = True,
    remove_watermark: bool = False,
    watermark_threshold: int = 205,
    dpi: int = 180,
) -> dict[str, Any]:
    """扫描件图像预处理：纠偏 / 去阴影 / 去水印。"""
    try:
        import cv2
    except Exception as exc:
        raise RuntimeError(f"DEPENDENCY_MISSING:未安装 opencv-python-headless：{exc}") from exc

    dpi = max(100, min(300, int(dpi)))
    zoom = dpi / 72.0
    mat = pymupdf.Matrix(zoom, zoom)
    targets = _parse_page_indices(doc, pages_spec)
    angles: list[float] = []

    for p_idx in targets:
        page = doc[p_idx]
        pix = page.get_pixmap(matrix=mat, alpha=False)
        rgb = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
        bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)

        if remove_shadow:
            bgr = _remove_shadow(cv2, bgr)
        if remove_watermark:
            bgr = _remove_watermark(cv2, bgr, int(watermark_threshold))
        if deskew:
            gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
            bgr, ang = _deskew_image(cv2, gray, bgr)
            angles.append(ang)

        out_rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        buf = io.BytesIO()
        Image.fromarray(out_rgb).save(buf, format="JPEG", quality=88, optimize=True)
        w, h = page.rect.width, page.rect.height
        new_page = doc.new_page(pno=p_idx, width=w, height=h)
        new_page.insert_image(pymupdf.Rect(0, 0, w, h), stream=buf.getvalue())
        doc.delete_page(p_idx + 1)

    return {"pagesProcessed": len(targets), "deskewAngles": angles}


def redact_pdf_regions(
    doc: pymupdf.Document,
    page_index: int,
    boxes: list[list[float]],
    color_hex: str = "#000000",
) -> int:
    """永久涂黑脱敏：真正销毁区域内文本与图像像素，不可恢复。"""
    if page_index < 0 or page_index >= len(doc):
        raise ValueError(f"PAGE_OUT_OF_RANGE:页码越界 {page_index + 1}")
    if not boxes:
        raise ValueError("BAD_REQUEST:未提供脱敏区域")
    page = doc[page_index]
    rgb = hex_to_rgb(color_hex)
    count = 0
    for bb in boxes:
        if len(bb) < 4:
            continue
        rect = pymupdf.Rect(float(bb[0]), float(bb[1]), float(bb[2]), float(bb[3]))
        if rect.is_empty:
            continue
        page.add_redact_annot(rect, fill=rgb)
        count += 1
    if count > 0:
        page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_PIXELS)
    return count


def apply_security_save(
    data: bytes,
    payload: dict[str, Any],
) -> bytes:
    """PDF 加密（AES-256 + 权限控制）或解密。"""
    mode = str(payload.get("mode", "encrypt"))
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise ValueError(f"INVALID_PDF:无法解析 PDF：{exc}") from exc

    try:
        if mode == "decrypt":
            password = str(payload.get("password") or payload.get("currentPassword") or "")
            if doc.is_encrypted:
                ok = doc.authenticate(password)
                if not ok:
                    raise ValueError("WRONG_PASSWORD:密码错误，无法解密")
            return doc.tobytes(encryption=pymupdf.PDF_ENCRYPT_NONE, garbage=3, deflate=True)

        # encrypt
        if doc.is_encrypted:
            cur_pw = str(payload.get("currentPassword", ""))
            if not doc.authenticate(cur_pw):
                raise ValueError("WRONG_PASSWORD:文档已加密，当前密码错误")

        user_pw = str(payload.get("userPassword", ""))
        owner_pw = str(payload.get("ownerPassword", "")) or user_pw
        if not user_pw and not owner_pw:
            raise ValueError("BAD_REQUEST:请至少设置打开密码或权限密码")

        perms = 0
        if payload.get("allowPrint", True):
            perms |= pymupdf.PDF_PERM_PRINT | pymupdf.PDF_PERM_PRINT_HQ
        if payload.get("allowCopy", True):
            perms |= pymupdf.PDF_PERM_COPY
        if payload.get("allowModify", True):
            perms |= pymupdf.PDF_PERM_MODIFY
        if payload.get("allowAnnotate", True):
            perms |= pymupdf.PDF_PERM_ANNOTATE

        return doc.tobytes(
            encryption=pymupdf.PDF_ENCRYPT_AES_256,
            user_pw=user_pw,
            owner_pw=owner_pw,
            permissions=perms,
            garbage=3,
            deflate=True,
        )
    finally:
        doc.close()


def compress_pdf(doc: pymupdf.Document, level: str = "medium") -> tuple[bytes, int]:
    """PDF 体积压缩：对大内嵌图片做重采样 + garbage=4, deflate=True 清理无用对象。"""
    presets = {
        "low": (900, 58),     # 最大压缩
        "medium": (1400, 74), # 均衡
        "high": (2000, 86),   # 轻度无感
    }
    max_side, quality = presets.get(level, presets["medium"])
    replaced = 0
    seen_xrefs: set[int] = set()

    for page in doc:
        for img_info in page.get_images(full=True):
            xref = int(img_info[0])
            if xref in seen_xrefs:
                continue
            seen_xrefs.add(xref)
            try:
                base = doc.extract_image(xref)
                raw = base.get("image")
                if not raw or len(raw) < 25 * 1024:
                    continue
                pil = Image.open(io.BytesIO(raw))
                if pil.mode in ("RGBA", "LA", "P"):
                    pil = pil.convert("RGB")
                elif pil.mode != "RGB":
                    pil = pil.convert("RGB")
                w, h = pil.size
                if max(w, h) > max_side:
                    ratio = max_side / float(max(w, h))
                    pil = pil.resize((max(1, int(w * ratio)), max(1, int(h * ratio))), Image.LANCZOS)
                buf = io.BytesIO()
                pil.save(buf, format="JPEG", quality=quality, optimize=True)
                new_raw = buf.getvalue()
                if len(new_raw) < len(raw) * 0.92:
                    page.replace_image(xref, stream=new_raw)
                    replaced += 1
            except Exception:
                continue

    out = doc.tobytes(garbage=4, deflate=True, clean=True)
    return out, replaced


def read_metadata(doc: pymupdf.Document) -> dict[str, Any]:
    meta = doc.metadata or {}
    xmp = ""
    try:
        xmp = doc.get_xml_metadata() or ""
    except Exception:
        pass
    return {
        "title": meta.get("title") or "",
        "author": meta.get("author") or "",
        "subject": meta.get("subject") or "",
        "keywords": meta.get("keywords") or "",
        "creator": meta.get("creator") or "",
        "producer": meta.get("producer") or "",
        "hasXmp": bool(xmp.strip()),
        "pageCount": len(doc),
        "isEncrypted": bool(doc.is_encrypted),
    }


def write_metadata(doc: pymupdf.Document, payload: dict[str, Any]) -> None:
    if payload.get("clearAll"):
        doc.set_metadata({})
    else:
        doc.set_metadata({
            "title": str(payload.get("title", "")),
            "author": str(payload.get("author", "")),
            "subject": str(payload.get("subject", "")),
            "keywords": str(payload.get("keywords", "")),
            "creator": str(payload.get("creator", "")),
            "producer": str(payload.get("producer", "")),
        })
    if payload.get("clearXmp") or payload.get("clearAll"):
        try:
            doc.del_xml_metadata()
        except Exception:
            pass
    if payload.get("clearAnnots"):
        for page in doc:
            annot = page.first_annot
            while annot:
                nxt = annot.next
                page.delete_annot(annot)
                annot = nxt


def export_document_text(doc: pymupdf.Document, fmt: str = "txt") -> tuple[str, str]:
    """本地零依赖导出 PDF 文本为 txt / md / html。"""
    fmt = fmt.lower()
    chunks: list[str] = []
    for idx, page in enumerate(doc):
        txt = page.get_text("text").strip()
        if fmt == "md":
            chunks.append(f"<!-- Page {idx + 1} -->\n\n{txt}")
        elif fmt == "html":
            paras = [f"<p>{html.escape(line)}</p>" for line in txt.splitlines() if line.strip()]
            chunks.append(f'<section data-page="{idx + 1}"><h2>第 {idx + 1} 页</h2>' + "\n".join(paras) + "</section>")
        else:
            chunks.append(f"=== 第 {idx + 1} 页 ===\n{txt}")

    if fmt == "md":
        return "\n\n---\n\n".join(chunks), "text/markdown; charset=utf-8"
    if fmt == "html":
        body = "\n".join(chunks)
        doc_html = (
            "<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'>"
            "<style>body{font-family:'Microsoft YaHei',sans-serif;max-width:860px;margin:24px auto;line-height:1.6;padding:0 16px;}"
            "section{border-bottom:1px solid #ddd;padding-bottom:16px;margin-bottom:24px;}</style></head><body>"
            f"{body}</body></html>"
        )
        return doc_html, "text/html; charset=utf-8"
    return "\n\n".join(chunks), "text/plain; charset=utf-8"


def pdf_to_docx_bytes(data: bytes) -> bytes:
    """使用 pdf2docx 高保真重建 Word (.docx) 排版（段落/表格/边距/对齐远优于 LibreOffice）。"""
    import os
    import tempfile
    import uuid

    try:
        from pdf2docx import Converter
    except Exception as exc:
        raise RuntimeError(f"DEPENDENCY_MISSING:未安装 pdf2docx：{exc}") from exc

    work_dir = os.path.join(tempfile.gettempdir(), "ues-pdf-win", f"docx-{uuid.uuid4().hex}")
    os.makedirs(work_dir, exist_ok=True)
    pdf_path = os.path.join(work_dir, "input.pdf")
    docx_path = os.path.join(work_dir, "output.docx")
    try:
        with open(pdf_path, "wb") as f:
            f.write(data)
        cv = Converter(pdf_path)
        try:
            cv.convert(docx_path)
        finally:
            cv.close()
        with open(docx_path, "rb") as f:
            return f.read()
    finally:
        for p in (pdf_path, docx_path):
            try:
                if os.path.exists(p):
                    os.remove(p)
            except OSError:
                pass
        try:
            os.rmdir(work_dir)
        except OSError:
            pass

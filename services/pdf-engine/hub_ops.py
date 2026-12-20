"""UES-PDF-WIN 独立工具中心扩展操作（纯离线、零 API 成本）."""

from __future__ import annotations

import difflib
import io
import math
import re
from collections import Counter
from typing import Any

import pymupdf

_STOP_EN = {
    "the", "and", "for", "that", "this", "with", "from", "are", "was", "were", "have", "has", "had",
    "not", "but", "you", "your", "can", "will", "would", "could", "should", "into", "about", "more",
    "than", "then", "them", "they", "their", "there", "been", "being", "also", "other", "which",
    "when", "where", "what", "who", "how", "all", "any", "some", "one", "two", "its", "our", "out",
    "use", "used", "using", "may", "pdf", "page", "las", "los", "del", "que", "por", "para", "con",
    "una", "uno", "como", "más", "mas", "sus", "sin", "sobre", "entre", "esta", "este", "estos",
}

_STOP_ZH = {
    "我们", "你们", "他们", "可以", "进行", "通过", "以及", "因为", "所以", "如果", "但是", "而且",
    "或者", "这个", "那个", "这些", "那些", "一个", "一种", "一些", "没有", "不是", "需要", "已经",
    "作为", "关于", "对于", "根据", "其中", "同时", "相关", "主要", "包括", "使用", "实现", "具有",
}


def _parse_page_indices(pages: Any, page_count: int) -> list[int]:
    if pages is None or pages == "all":
        return list(range(page_count))
    if isinstance(pages, list):
        out: list[int] = []
        seen: set[int] = set()
        for p in pages:
            try:
                idx = int(p)
            except Exception:
                continue
            if 0 <= idx < page_count and idx not in seen:
                seen.add(idx)
                out.append(idx)
        return out
    return list(range(page_count))


def repair_pdf_bytes(data: bytes) -> tuple[bytes, dict[str, Any]]:
    """尽力修复损坏/交叉引用异常的 PDF 并重建对象流."""
    orig_size = len(data)
    doc = pymupdf.open(stream=data, filetype="pdf")
    try:
        if doc.is_encrypted and not doc.authenticate(""):
            raise ValueError("PASSWORD_REQUIRED:该 PDF 已加密，请先使用「PDF 解锁」后再修复")
        page_count = doc.page_count
        out_bytes = doc.tobytes(
            garbage=4,
            clean=True,
            deflate=True,
            deflate_images=True,
            deflate_fonts=True,
        )
        # 二次打开验证可读性
        check = pymupdf.open(stream=out_bytes, filetype="pdf")
        try:
            verified_pages = check.page_count
        finally:
            check.close()
        return out_bytes, {
            "pageCount": page_count,
            "verifiedPages": verified_pages,
            "origSize": orig_size,
            "newSize": len(out_bytes),
        }
    finally:
        doc.close()


def crop_pdf_doc(
    doc: pymupdf.Document,
    top: float = 0.0,
    right: float = 0.0,
    bottom: float = 0.0,
    left: float = 0.0,
    pages: Any = "all",
) -> int:
    """按边距（pt）调整指定页面的 CropBox."""
    indices = _parse_page_indices(pages, doc.page_count)
    cropped = 0
    for idx in indices:
        page = doc[idx]
        rect = page.cropbox
        new_x0 = rect.x0 + max(0.0, float(left))
        new_y0 = rect.y0 + max(0.0, float(top))
        new_x1 = rect.x1 - max(0.0, float(right))
        new_y1 = rect.y1 - max(0.0, float(bottom))
        if new_x1 - new_x0 < 20 or new_y1 - new_y0 < 20:
            raise ValueError(f"INVALID_CROP:第 {idx + 1} 页裁剪边距过大，剩余区域不足 20pt")
        page.set_cropbox(pymupdf.Rect(new_x0, new_y0, new_x1, new_y1))
        cropped += 1
    return cropped


def compare_pdf_docs(doc_a: pymupdf.Document, doc_b: pymupdf.Document) -> dict[str, Any]:
    """逐页对比两份 PDF 的文本差异并返回结构化摘要与 HTML 报告."""
    pages_a = doc_a.page_count
    pages_b = doc_b.page_count
    total_pages = max(pages_a, pages_b)
    page_diffs: list[dict[str, Any]] = []
    changed_pages = 0
    total_added = 0
    total_removed = 0
    html_sections: list[str] = []

    for i in range(total_pages):
        text_a = doc_a[i].get_text("text") if i < pages_a else ""
        text_b = doc_b[i].get_text("text") if i < pages_b else ""
        lines_a = [ln.rstrip() for ln in text_a.splitlines()]
        lines_b = [ln.rstrip() for ln in text_b.splitlines()]
        diff_lines = list(
            difflib.unified_diff(
                lines_a,
                lines_b,
                fromfile=f"文档A-第{i + 1}页",
                tofile=f"文档B-第{i + 1}页",
                lineterm="",
                n=2,
            )
        )
        added = sum(1 for ln in diff_lines if ln.startswith("+") and not ln.startswith("+++"))
        removed = sum(1 for ln in diff_lines if ln.startswith("-") and not ln.startswith("---"))
        same = added == 0 and removed == 0
        if not same:
            changed_pages += 1
            total_added += added
            total_removed += removed
            page_diffs.append(
                {
                    "page": i + 1,
                    "added": added,
                    "removed": removed,
                    "diff": "\n".join(diff_lines[:200]),
                }
            )
            escaped = []
            for ln in diff_lines[:250]:
                safe = ln.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                if ln.startswith("+") and not ln.startswith("+++"):
                    escaped.append(f'<div class="add">{safe}</div>')
                elif ln.startswith("-") and not ln.startswith("---"):
                    escaped.append(f'<div class="del">{safe}</div>')
                else:
                    escaped.append(f'<div class="ctx">{safe}</div>')
            html_sections.append(
                f"<section><h2>第 {i + 1} 页（+{added} / -{removed}）</h2>"
                f'<div class="diff">{"".join(escaped)}</div></section>'
            )

    html = (
        "<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'>"
        "<title>PDF 比较报告</title><style>"
        "body{font-family:'Segoe UI','Microsoft YaHei',sans-serif;max-width:960px;margin:24px auto;padding:0 16px;color:#1b2430;background:#f7f8fa}"
        "h1{font-size:20px;margin-bottom:8px}.meta{color:#647082;margin-bottom:20px;font-size:13px}"
        "section{background:#fff;border:1px solid #dfe3eb;border-radius:8px;padding:12px 16px;margin-bottom:14px}"
        "h2{font-size:14px;margin:0 0 8px}.diff{font-family:Consolas,monospace;font-size:12px;line-height:1.5;white-space:pre-wrap;word-break:break-word}"
        ".add{background:#ecfdf5;color:#065f46;padding:1px 6px}.del{background:#fef2f2;color:#991b1b;padding:1px 6px}.ctx{color:#475569;padding:1px 6px}"
        "</style></head><body>"
        f"<h1>PDF 文本比较报告</h1>"
        f"<div class='meta'>文档 A：{pages_a} 页 ｜ 文档 B：{pages_b} 页 ｜ 存在差异页数：{changed_pages} ｜ 新增行：{total_added} ｜ 删除行：{total_removed}</div>"
        + ("".join(html_sections) if html_sections else "<section><p>两份 PDF 的文本内容完全一致。</p></section>")
        + "</body></html>"
    )

    return {
        "pagesA": pages_a,
        "pagesB": pages_b,
        "changedPages": changed_pages,
        "totalAdded": total_added,
        "totalRemoved": total_removed,
        "diffs": page_diffs,
        "htmlReport": html,
    }


def pdf_to_xlsx_bytes(doc: pymupdf.Document) -> tuple[bytes, dict[str, Any]]:
    """提取 PDF 表格导出为 Excel (.xlsx)；若某页无结构化表格则按行写入文本."""
    import openpyxl

    wb = openpyxl.Workbook()
    # 移除默认空 sheet
    wb.remove(wb.active)

    tables_found = 0
    for i in range(doc.page_count):
        page = doc[i]
        ws = wb.create_sheet(title=f"Page_{i + 1}"[:31])
        page_tables = []
        try:
            tf = page.find_tables()
            if tf and getattr(tf, "tables", None):
                page_tables = tf.tables
        except Exception:
            page_tables = []

        row_cursor = 1
        if page_tables:
            for t_idx, tbl in enumerate(page_tables):
                tables_found += 1
                if t_idx > 0:
                    row_cursor += 1
                rows = tbl.extract() or []
                for r in rows:
                    for c_idx, cell in enumerate(r, start=1):
                        val = "" if cell is None else str(cell).strip()
                        ws.cell(row=row_cursor, column=c_idx, value=val)
                    row_cursor += 1
        else:
            lines = [ln.strip() for ln in page.get_text("text").splitlines() if ln.strip()]
            for ln in lines:
                ws.cell(row=row_cursor, column=1, value=ln)
                row_cursor += 1

    if len(wb.sheetnames) == 0:
        wb.create_sheet(title="Empty")

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue(), {"pages": doc.page_count, "tablesFound": tables_found}


def pdf_to_pptx_bytes(doc: pymupdf.Document, dpi: int = 150) -> tuple[bytes, dict[str, Any]]:
    """将每页 PDF 渲染为高清幻灯片导出为 PowerPoint (.pptx)."""
    from pptx import Presentation
    from pptx.util import Pt

    prs = Presentation()
    blank_layout = prs.slide_layouts[6]
    dpi = max(72, min(300, int(dpi)))

    if doc.page_count > 0:
        first_rect = doc[0].rect
        prs.slide_width = Pt(max(100.0, float(first_rect.width)))
        prs.slide_height = Pt(max(100.0, float(first_rect.height)))

    for i in range(doc.page_count):
        page = doc[i]
        pix = page.get_pixmap(dpi=dpi, alpha=False)
        img_buf = io.BytesIO(pix.tobytes("png"))
        slide = prs.slides.add_slide(blank_layout)
        # 按比例适配幻灯片
        sw = float(prs.slide_width)
        sh = float(prs.slide_height)
        pw = float(page.rect.width) or 1.0
        ph = float(page.rect.height) or 1.0
        scale = min(sw / pw, sh / ph)
        w = pw * scale
        h = ph * scale
        left = (sw - w) / 2.0
        top = (sh - h) / 2.0
        slide.shapes.add_picture(img_buf, int(left), int(top), width=int(w), height=int(h))

    out_buf = io.BytesIO()
    prs.save(out_buf)
    return out_buf.getvalue(), {"pages": doc.page_count, "dpi": dpi}


def _tokenize(text: str) -> list[str]:
    tokens: list[str] = []
    for w in re.findall(r"[A-Za-z][A-Za-z0-9\-]{2,}", text.lower()):
        if w not in _STOP_EN:
            tokens.append(w)
    for chunk in re.findall(r"[\u4e00-\u9fff]{2,}", text):
        # 使用二元词切分简化离线中文关键词统计
        for i in range(len(chunk) - 1):
            bg = chunk[i : i + 2]
            if bg not in _STOP_ZH:
                tokens.append(bg)
    return tokens


def summarize_pdf_doc(
    doc: pymupdf.Document, max_sentences: int = 8, max_keywords: int = 12
) -> dict[str, Any]:
    """纯本地零成本抽取式摘要与关键词提取."""
    max_sentences = max(3, min(20, int(max_sentences)))
    max_keywords = max(5, min(30, int(max_keywords)))

    raw_pages = [doc[i].get_text("text") for i in range(doc.page_count)]
    full_text = "\n".join(raw_pages)
    clean_text = re.sub(r"[ \t]+", " ", full_text)
    clean_text = re.sub(r"\n{2,}", "\n", clean_text).strip()

    if not clean_text:
        return {
            "pageCount": doc.page_count,
            "charCount": 0,
            "keywords": [],
            "sentences": [],
            "markdown": "# 本地摘要报告\n\n未检测到可提取的文本内容（若为扫描件，请先执行「本地 OCR 识别」）。\n",
        }

    # 按中英文句末标点与换行切句
    parts = re.split(r"(?<=[。！？.!?])\s+|\n+", clean_text)
    sentences: list[tuple[int, str, list[str]]] = []
    tf: Counter[str] = Counter()
    for idx, p in enumerate(parts):
        s = p.strip()
        if len(s) < 12 or len(s) > 400:
            continue
        toks = _tokenize(s)
        if not toks:
            continue
        tf.update(toks)
        sentences.append((idx, s, toks))

    keywords = [w for w, _ in tf.most_common(max_keywords)]
    max_freq = max(tf.values()) if tf else 1

    scored: list[tuple[float, int, str]] = []
    for idx, s, toks in sentences:
        # 词频权重 + 长度归一化 + 位置轻度加权
        score = sum(tf[t] / max_freq for t in toks) / math.sqrt(len(toks) + 1.0)
        if idx < 5:
            score *= 1.15
        scored.append((score, idx, s))

    scored.sort(key=lambda x: x[0], reverse=True)
    top = sorted(scored[:max_sentences], key=lambda x: x[1])
    top_sentences = [s for _, _, s in top]

    md_lines = [
        "# 本地抽取式摘要",
        "",
        f"- **页数**：{doc.page_count}",
        f"- **总字符数**：{len(clean_text)}",
        f"- **高频关键词**：{'、'.join(keywords) if keywords else '无'}",
        "",
        "## 关键要点",
        "",
    ]
    for i, s in enumerate(top_sentences, start=1):
        md_lines.append(f"{i}. {s}")
    md_lines.append("")

    return {
        "pageCount": doc.page_count,
        "charCount": len(clean_text),
        "keywords": keywords,
        "sentences": top_sentences,
        "markdown": "\n".join(md_lines),
    }


def list_form_fields(doc: pymupdf.Document) -> list[dict[str, Any]]:
    """读取 PDF 中所有 AcroForm 表单字段（文本框、复选框、单选框、下拉/列表框）."""
    fields: list[dict[str, Any]] = []
    for p_idx in range(doc.page_count):
        page = doc[p_idx]
        widgets = page.widgets()
        if not widgets:
            continue
        for w in widgets:
            ftype = (w.field_type_string or "").lower()
            name = w.field_name or ""
            if not name:
                continue
            val = w.field_value
            if isinstance(val, bool):
                str_val = "true" if val else "false"
            else:
                str_val = "" if val is None else str(val)
            choices = list(w.choice_values) if getattr(w, "choice_values", None) else []
            fields.append(
                {
                    "name": name,
                    "type": ftype,
                    "value": str_val,
                    "page": p_idx + 1,
                    "choices": [str(c) for c in choices],
                    "readonly": bool(getattr(w, "field_flags", 0) & 1),
                }
            )
    return fields


def fill_form_fields(doc: pymupdf.Document, values: dict[str, Any]) -> int:
    """将表单字段值写回 PDF 并刷新外观."""
    updated = 0
    for p_idx in range(doc.page_count):
        page = doc[p_idx]
        widgets = page.widgets()
        if not widgets:
            continue
        for w in widgets:
            name = w.field_name or ""
            if not name or name not in values:
                continue
            raw = values[name]
            ftype = (w.field_type_string or "").lower()
            if "check" in ftype:
                truthy = raw in (True, "true", "True", "1", "Yes", "On", 1)
                w.field_value = True if truthy else False
            else:
                w.field_value = "" if raw is None else str(raw)
            try:
                w.update()
            except Exception:
                pass
            updated += 1
    return updated

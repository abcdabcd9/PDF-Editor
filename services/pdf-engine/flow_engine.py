"""UES-PDF-WIN 流式重排引擎（Flow IR 提取 + 固定页高自动折行与分页渲染）."""

from __future__ import annotations

import base64
import math
import re
import uuid
from typing import Any

import pymupdf

from editor import _find_bold_variant, hex_to_rgb, match_system_font


def _color_int_to_hex(color: int) -> str:
    return f"#{int(color) & 0xFFFFFF:06x}"


def _is_vertical_line(line_dir: Any) -> bool:
    if not line_dir or len(line_dir) < 2:
        return False
    dx, dy = abs(float(line_dir[0])), abs(float(line_dir[1]))
    return dy > dx * 1.4 and dy > 0.35


def _detect_vertical_margin_x(page: pymupdf.Page) -> float | None:
    """检测右侧边缘旋转竖排边注（如公文防伪验证码），避免被正文吞并或截断."""
    pw = float(page.rect.width)
    min_x: float | None = None
    d = page.get_text("dict")
    for blk in d.get("blocks", []):
        if blk.get("type") != 0:
            continue
        for ln in blk.get("lines", []):
            if not _is_vertical_line(ln.get("dir")):
                continue
            bx0 = float(ln["bbox"][0])
            if bx0 >= pw * 0.72:
                if min_x is None or bx0 < min_x:
                    min_x = bx0
    return min_x


def _line_text_and_style(ln: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    spans = ln.get("spans", [])
    parts: list[str] = []
    # 以字符数最多的 span 作为主样式
    dominant: dict[str, Any] = {}
    best_len = -1
    for sp in spans:
        t = str(sp.get("text", ""))
        if not t:
            continue
        parts.append(t)
        if len(t.strip()) > best_len:
            best_len = len(t.strip())
            dominant = sp
    text = "".join(parts)
    # 合并多余空格但保留单词间隔
    text = re.sub(r"[ \t]+", " ", text).strip()
    font_name = str(dominant.get("font", "Helvetica"))
    size = float(dominant.get("size", 11.0))
    flags = int(dominant.get("flags", 0))
    bold = bool(flags & 16) or bool(re.search(r"bold|black|heavy|semibold|demi|\bbd\b", font_name, re.I))
    italic = bool(flags & 2) or bool(re.search(r"italic|oblique|\bit\b", font_name, re.I))
    color = _color_int_to_hex(int(dominant.get("color", 0)))
    return text, {
        "font": font_name,
        "size": round(size, 2),
        "color": color,
        "bold": bold,
        "italic": italic,
    }


def _guess_alignment(x0: float, x1: float, left_m: float, right_edge: float) -> str:
    content_w = max(40.0, right_edge - left_m)
    line_w = max(0.0, x1 - x0)
    if line_w < content_w * 0.72:
        center_page = (left_m + right_edge) / 2.0
        center_line = (x0 + x1) / 2.0
        if abs(center_line - center_page) < 22.0 and (x0 - left_m) > 20.0:
            return "center"
        if abs(right_edge - x1) < 16.0 and (x0 - left_m) > content_w * 0.35:
            return "right"
    return "left"


def extract_flow_ir(doc: pymupdf.Document, max_pages: int = 40) -> dict[str, Any]:
    """将 PDF 提取为结构化 Flow IR（保留页面尺寸、估算页边距、段落、图片及竖排边注标记）."""
    if doc.page_count == 0:
        return {
            "pageWidth": 595.0,
            "pageHeight": 842.0,
            "margins": {"top": 54.0, "right": 54.0, "bottom": 54.0, "left": 54.0},
            "sourcePages": 0,
            "hasVerticalMargin": False,
            "verticalMarginX": None,
            "blocks": [],
        }

    p0 = doc[0]
    pw = round(float(p0.rect.width), 2)
    ph = round(float(p0.rect.height), 2)

    all_x0: list[float] = []
    all_x1: list[float] = []
    all_y0: list[float] = []
    all_y1: list[float] = []
    vert_x_global: float | None = None

    blocks_out: list[dict[str, Any]] = []
    pages_to_read = min(doc.page_count, max_pages)

    for p_idx in range(pages_to_read):
        page = doc[p_idx]
        vx = _detect_vertical_margin_x(page)
        if vx is not None:
            if vert_x_global is None or vx < vert_x_global:
                vert_x_global = vx

        d = page.get_text("dict")
        # 收集本页文本行（排除右侧竖排边注）
        raw_lines: list[dict[str, Any]] = []
        for blk in d.get("blocks", []):
            btype = blk.get("type")
            if btype == 1:
                # 图片块：仅收集尺寸合理的正文图片（跳过极小图标/整页底图扫描背景）
                bx0, by0, bx1, by1 = [float(v) for v in blk.get("bbox", (0, 0, 0, 0))]
                bw, bh = bx1 - bx0, by1 - by0
                img_bytes = blk.get("image")
                if img_bytes and bw >= 40 and bh >= 25 and not (bw > pw * 0.92 and bh > ph * 0.92):
                    blocks_out.append(
                        {
                            "id": f"img-{p_idx}-{len(blocks_out)}",
                            "type": "image",
                            "srcPage": p_idx,
                            "y": by0,
                            "width": round(bw, 2),
                            "height": round(bh, 2),
                            "align": "center",
                            "spaceAfter": 8.0,
                            "dataUrl": "data:image/png;base64," + base64.b64encode(img_bytes).decode("ascii"),
                        }
                    )
                continue

            if btype != 0:
                continue

            for ln in blk.get("lines", []):
                if _is_vertical_line(ln.get("dir")):
                    continue
                bx0, by0, bx1, by1 = [float(v) for v in ln.get("bbox", (0, 0, 0, 0))]
                if vx is not None and bx0 >= vx - 4.0:
                    continue
                txt, style = _line_text_and_style(ln)
                if not txt:
                    continue
                all_x0.append(bx0)
                all_x1.append(bx1)
                all_y0.append(by0)
                all_y1.append(by1)
                raw_lines.append(
                    {
                        "x0": bx0,
                        "y0": by0,
                        "x1": bx1,
                        "y1": by1,
                        "text": txt,
                        "style": style,
                    }
                )

        raw_lines.sort(key=lambda r: (round(r["y0"], 1), r["x0"]))

        # 先将同一水平基线（|y0 差| <= 3.5pt）的多列/表格单元格合并为同行，避免表格被拆散竖排
        merged_rows: list[dict[str, Any]] = []
        for ln in raw_lines:
            if merged_rows and abs(ln["y0"] - merged_rows[-1]["y0"]) <= 3.5:
                prev_r = merged_rows[-1]
                gap_x = ln["x0"] - prev_r["x1"]
                if gap_x > 16.0:
                    prev_r["text"] += "    " + ln["text"]
                elif gap_x > 2.0:
                    prev_r["text"] += " " + ln["text"]
                else:
                    prev_r["text"] += ln["text"]
                prev_r["x1"] = max(prev_r["x1"], ln["x1"])
                prev_r["y1"] = max(prev_r["y1"], ln["y1"])
                prev_r["multiCol"] = True
            else:
                merged_rows.append({**ln, "multiCol": False})

        # 将相邻行智能聚合成段落（多列/表格行保持独立不与正文合并）
        para_groups: list[list[dict[str, Any]]] = []
        for ln in merged_rows:
            if not para_groups:
                para_groups.append([ln])
                continue
            prev = para_groups[-1][-1]
            if ln.get("multiCol") or prev.get("multiCol"):
                para_groups.append([ln])
                continue
            same_size = abs(ln["style"]["size"] - prev["style"]["size"]) <= 0.8
            same_bold = ln["style"]["bold"] == prev["style"]["bold"]
            gap = ln["y0"] - prev["y1"]
            line_h = max(8.0, prev["y1"] - prev["y0"])
            # 若间距合理且字号/粗细一致，且上一行不是明显提前断行的短句，则合并为同一段落
            prev_ends_punct = bool(re.search(r"[。！？.!?:：]$", prev["text"]))
            prev_w = prev["x1"] - prev["x0"]
            est_max_w = max(200.0, (pw - 108.0) if vert_x_global is None else (vert_x_global - 70.0))
            looks_wrapped = prev_w >= est_max_w * 0.62 and not prev_ends_punct
            if same_size and same_bold and -2.0 <= gap <= line_h * 0.85 and looks_wrapped:
                para_groups[-1].append(ln)
            else:
                para_groups.append([ln])

        left_ref = min(all_x0) if all_x0 else 54.0
        right_ref = max(all_x1) if all_x1 else (pw - 54.0)
        if vert_x_global is not None:
            right_ref = min(right_ref, vert_x_global - 12.0)

        page_items: list[dict[str, Any]] = []
        for idx, grp in enumerate(para_groups):
            first = grp[0]
            last = grp[-1]
            # 中英文智能拼接：若行尾/行首是中文则直接拼，否则加空格
            merged = first["text"]
            for g in grp[1:]:
                prev_cjk = bool(merged and re.search(r"[\u4e00-\u9fff]$", merged))
                next_cjk = bool(g["text"] and re.search(r"^[\u4e00-\u9fff]", g["text"]))
                if prev_cjk and next_cjk:
                    merged += g["text"]
                elif merged.endswith("-") and len(merged) > 1 and not next_cjk:
                    merged = merged[:-1] + g["text"]
                else:
                    merged += " " + g["text"]

            style = first["style"]
            align = _guess_alignment(first["x0"], last["x1"], left_ref, right_ref)
            # 估算段后距
            space_after = 6.0
            if idx + 1 < len(para_groups):
                next_y0 = para_groups[idx + 1][0]["y0"]
                raw_gap = next_y0 - last["y1"]
                space_after = round(max(2.0, min(28.0, raw_gap)), 1)

            page_items.append(
                {
                    "id": f"p-{p_idx}-{idx}",
                    "type": "paragraph",
                    "srcPage": p_idx,
                    "y": first["y0"],
                    "text": merged,
                    "font": style["font"],
                    "size": style["size"],
                    "color": style["color"],
                    "bold": style["bold"],
                    "italic": style["italic"],
                    "align": align,
                    "indent": round(max(0.0, min(140.0, first["x0"] - left_ref)), 1) if align == "left" else 0.0,
                    "lineHeight": 1.38,
                    "spaceAfter": space_after,
                }
            )

        # 按 Y 坐标穿插本页图片与段落
        page_imgs = [b for b in blocks_out if b.get("srcPage") == p_idx and b.get("type") == "image"]
        blocks_out = [b for b in blocks_out if not (b.get("srcPage") == p_idx and b.get("type") == "image")]
        combined = sorted(page_items + page_imgs, key=lambda it: float(it.get("y", 0.0)))
        for it in combined:
            it.pop("y", None)
        blocks_out.extend(combined)

    # 估算统一页边距
    left_m = max(28.0, min(90.0, round(min(all_x0), 1))) if all_x0 else 54.0
    right_m = max(28.0, min(110.0, round(pw - max(all_x1), 1))) if all_x1 else 54.0
    if vert_x_global is not None:
        right_m = max(right_m, round(pw - vert_x_global + 12.0, 1))
    top_m = max(32.0, min(90.0, round(min(all_y0), 1))) if all_y0 else 54.0
    bottom_m = max(32.0, min(90.0, round(ph - max(all_y1), 1))) if all_y1 else 54.0

    return {
        "pageWidth": pw,
        "pageHeight": ph,
        "margins": {
            "top": top_m,
            "right": right_m,
            "bottom": bottom_m,
            "left": left_m,
        },
        "sourcePages": doc.page_count,
        "hasVerticalMargin": vert_x_global is not None,
        "verticalMarginX": round(vert_x_global, 2) if vert_x_global is not None else None,
        "blocks": blocks_out,
    }


def _has_non_latin1(text: str) -> bool:
    try:
        text.encode("latin-1")
        return False
    except UnicodeEncodeError:
        return True


def _resolve_render_font(
    font_name: str,
    bold: bool,
    italic: bool,
    sample_text: str,
) -> tuple[pymupdf.Font, str, str | None]:
    """返回 (用于测宽的 Font 对象, base14 别名或 fontname, 系统字体文件路径或 None)."""
    needs_unicode = _has_non_latin1(sample_text)
    if needs_unicode:
        matched = match_system_font(font_name, sample_text)
        if matched:
            _name, path = matched
            if bold:
                bv = _find_bold_variant(path)
                if bv:
                    path = bv
            try:
                return pymupdf.Font(fontfile=path), f"F_FLOW_{uuid.uuid4().hex[:8]}", path
            except Exception:
                pass
    else:
        # 优先匹配精确 Base14 字体，保证西语/拉丁文零失真与极小体积
        fn = font_name.lower()
        if "times" in fn or "serif" in fn or "georgia" in fn:
            b14 = "tibo" if bold else ("tiit" if italic else "tiro")
        elif "cour" in fn or "mono" in fn or "consol" in fn:
            b14 = "cobo" if bold else ("coit" if italic else "cour")
        else:
            b14 = "hebo" if bold else ("heit" if italic else "helv")
        if bold and italic:
            if b14.startswith("he"):
                b14 = "hebi"
            elif b14.startswith("ti"):
                b14 = "tibi"
            elif b14.startswith("co"):
                b14 = "cobi"
        try:
            return pymupdf.Font(fontname=b14), b14, None
        except Exception:
            pass
    # 兜底
    matched = match_system_font(font_name, sample_text)
    if matched:
        _name, path = matched
        if bold:
            bv = _find_bold_variant(path)
            if bv:
                path = bv
        try:
            return pymupdf.Font(fontfile=path), f"F_FLOW_{uuid.uuid4().hex[:8]}", path
        except Exception:
            pass
    return pymupdf.Font(fontname="helv"), "helv", None


def _wrap_text(text: str, font_obj: pymupdf.Font, fontsize: float, max_width: float) -> list[str]:
    """按真实字体宽度精确折行（兼容英文按词换行与中文按字换行）."""
    if not text:
        return [""]
    lines: list[str] = []
    for raw_line in text.split("\n"):
        if not raw_line.strip():
            lines.append("")
            continue
        # 将长文本切成词或单 CJK 字符 token
        tokens = re.findall(r"[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]|[^\s\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+|\s+", raw_line)
        cur = ""
        for tok in tokens:
            candidate = cur + tok
            if not cur or font_obj.text_length(candidate, fontsize=fontsize) <= max_width:
                cur = candidate
                continue
            # 超宽：先把当前行推入，再处理 tok
            stripped = cur.rstrip()
            if stripped:
                lines.append(stripped)
            tok_l = tok.lstrip()
            if not tok_l:
                cur = ""
                continue
            # 若单个 token 本身就超过行宽，则强制按字符拆分
            if font_obj.text_length(tok_l, fontsize=fontsize) > max_width:
                piece = ""
                for ch in tok_l:
                    if piece and font_obj.text_length(piece + ch, fontsize=fontsize) > max_width:
                        lines.append(piece)
                        piece = ch
                    else:
                        piece += ch
                cur = piece
            else:
                cur = tok_l
        if cur.strip() or not lines:
            lines.append(cur.rstrip())
    return lines or [""]


def render_flow_pdf(
    ir: dict[str, Any],
    source_bytes: bytes | None = None,
    keep_vertical_margin: bool = True,
) -> tuple[bytes, dict[str, Any]]:
    """根据 Flow IR 执行固定页高自动折行与跨页重排，返回标准矢量 PDF."""
    pw = max(200.0, float(ir.get("pageWidth", 595.0)))
    ph = max(200.0, float(ir.get("pageHeight", 842.0)))
    margins = ir.get("margins") or {}
    m_top = max(20.0, float(margins.get("top", 54.0)))
    m_right = max(20.0, float(margins.get("right", 54.0)))
    m_bottom = max(20.0, float(margins.get("bottom", 54.0)))
    m_left = max(20.0, float(margins.get("left", 54.0)))
    max_w = max(80.0, pw - m_left - m_right)

    blocks = ir.get("blocks") or []
    out_doc = pymupdf.open()

    def _new_page() -> pymupdf.Page:
        return out_doc.new_page(width=pw, height=ph)

    page = _new_page()
    y = m_top
    font_cache: dict[tuple[str, bool, bool, bool], tuple[pymupdf.Font, str, str | None]] = {}

    for blk in blocks:
        btype = blk.get("type", "paragraph")
        space_after = max(0.0, float(blk.get("spaceAfter", 6.0)))

        if btype == "image":
            data_url = str(blk.get("dataUrl", ""))
            if not data_url:
                continue
            b64 = data_url.split(",", 1)[-1]
            try:
                img_bytes = base64.b64decode(b64)
            except Exception:
                continue
            iw = max(10.0, float(blk.get("width", 200.0)))
            ih = max(10.0, float(blk.get("height", 100.0)))
            scale = min(1.0, max_w / iw, (ph - m_top - m_bottom) / ih)
            dw, dh = iw * scale, ih * scale
            if y + dh > ph - m_bottom and y > m_top + 4.0:
                page = _new_page()
                y = m_top
            align = str(blk.get("align", "center"))
            if align == "center":
                ix = m_left + (max_w - dw) / 2.0
            elif align == "right":
                ix = pw - m_right - dw
            else:
                ix = m_left
            page.insert_image(pymupdf.Rect(ix, y, ix + dw, y + dh), stream=img_bytes)
            y += dh + space_after
            continue

        # paragraph
        text = str(blk.get("text", ""))
        fontsize = max(5.0, min(72.0, float(blk.get("size", 11.0))))
        line_height_ratio = max(1.0, min(3.0, float(blk.get("lineHeight", 1.38))))
        line_step = fontsize * line_height_ratio
        color_hex = str(blk.get("color", "#000000"))
        rgb = hex_to_rgb(color_hex)
        font_name = str(blk.get("font", "Helvetica"))
        bold = bool(blk.get("bold", False))
        italic = bool(blk.get("italic", False))
        align = str(blk.get("align", "left"))
        indent = max(0.0, min(max_w * 0.45, float(blk.get("indent", 0.0)))) if align == "left" else 0.0
        eff_max_w = max(60.0, max_w - indent)

        ckey = (font_name, bold, italic, _has_non_latin1(text))
        if ckey not in font_cache:
            font_cache[ckey] = _resolve_render_font(font_name, bold, italic, text)
        font_obj, font_alias, font_file = font_cache[ckey]

        wrapped = _wrap_text(text, font_obj, fontsize, eff_max_w)
        # 在页面上注册字体（若是系统字体文件，每个页面使用独立别名防 subset 冲突）
        page_font_alias = font_alias
        registered_on_page: set[int] = set()

        for ln in wrapped:
            if y + fontsize > ph - m_bottom and y > m_top + 4.0:
                page = _new_page()
                y = m_top
            if font_file and page.number not in registered_on_page:
                page_font_alias = f"F_FLOW_{uuid.uuid4().hex[:8]}"
                try:
                    page.insert_font(fontname=page_font_alias, fontfile=font_file)
                except Exception:
                    page_font_alias = "helv"
                registered_on_page.add(page.number)
            if ln:
                lw = font_obj.text_length(ln, fontsize=fontsize)
                if align == "center":
                    lx = m_left + max(0.0, (max_w - lw) / 2.0)
                elif align == "right":
                    lx = m_left + max(0.0, max_w - lw)
                else:
                    lx = m_left + indent
                baseline_y = y + fontsize * 0.85
                page.insert_text(
                    (lx, baseline_y),
                    ln,
                    fontname=page_font_alias,
                    fontsize=fontsize,
                    color=rgb,
                )
            y += line_step
        y += space_after

    # 可选：将原 PDF 右侧旋转竖排边注叠回对应页（保护防伪码等边缘装饰）
    vx = ir.get("verticalMarginX")
    if keep_vertical_margin and source_bytes and vx is not None:
        try:
            src_doc = pymupdf.open(stream=source_bytes, filetype="pdf")
            vx_f = float(vx)
            clip_rect = pymupdf.Rect(max(0.0, vx_f - 4.0), 0.0, pw, ph)
            for p_i in range(out_doc.page_count):
                src_i = min(p_i, src_doc.page_count - 1)
                if src_i < 0:
                    continue
                out_doc[p_i].show_pdf_page(
                    clip_rect,
                    src_doc,
                    src_i,
                    clip=clip_rect,
                    overlay=True,
                )
            src_doc.close()
        except Exception:
            pass

    try:
        out_doc.subset_fonts()
    except Exception:
        pass

    out_bytes = out_doc.tobytes(garbage=3, deflate=True)
    meta = {
        "pageCount": out_doc.page_count,
        "sourcePages": int(ir.get("sourcePages", 0)),
        "blocksRendered": len(blocks),
    }
    out_doc.close()
    return out_bytes, meta

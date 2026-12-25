"""PDF 原位编辑双策略与元素级编辑引擎（PyMuPDF）."""

from __future__ import annotations

import os
import re
import uuid
from typing import Any

import pymupdf

SUBSET_PREFIX_RE = re.compile(r"^[A-Z]{6}\+")

# 常见中英文 PDF 字体别名 → 规范化关键字
FONT_ALIASES: dict[str, list[str]] = {
    "simsun": ["simsun", "宋体", "songti", "nsimsun", "新宋体"],
    "nsimsun": ["nsimsun", "新宋体", "simsun", "宋体"],
    "microsoftyahei": ["microsoftyahei", "msyh", "微软雅黑"],
    "msyh": ["microsoftyahei", "msyh", "微软雅黑"],
    "simhei": ["simhei", "黑体", "heiti"],
    "kaiti": ["kaiti", "楷体", "stkaiti"],
    "fangsong": ["fangsong", "仿宋", "stfangsong"],
    "dengxian": ["dengxian", "deng", "等线"],
    "youyuan": ["youyuan", "幼圆"],
    "lishu": ["lishu", "隶书"],
    "arial": ["arial"],
    "helvetica": ["arial", "segoeui", "helvetica"],
    "timesnewroman": ["timesnewroman", "times"],
    "times": ["timesnewroman", "times"],
    "courier": ["consolas", "cour", "courier"],
    "calibri": ["calibri"],
    "segoeui": ["segoeui"],
}

# 缓存系统字体扫描结果、字体对象与原字体匹配结果（避免每次编辑重复从磁盘加载 10MB+ CJK .ttc）
_FONT_CACHE: list[dict[str, str]] | None = None
_FONT_OBJ_CACHE: dict[str, pymupdf.Font | None] = {}
_MATCH_CACHE: dict[tuple[str, str], tuple[str, str] | None] = {}


def _get_font_obj(font_path: str) -> pymupdf.Font | None:
    if not font_path:
        return None
    if font_path in _FONT_OBJ_CACHE:
        return _FONT_OBJ_CACHE[font_path]
    try:
        fobj = pymupdf.Font(fontfile=font_path)
    except Exception:
        fobj = None
    _FONT_OBJ_CACHE[font_path] = fobj
    return fobj


def _norm_font_name(name: str) -> str:
    s = SUBSET_PREFIX_RE.sub("", name or "").lower()
    # 去掉常见样式后缀与分隔符
    s = re.sub(r"[\s\-_,]+", "", s)
    s = re.sub(r"(regular|mt|psmt|ps|std|sc|tc|cn|gb|ucs)$", "", s)
    return s


def _unique_font_alias() -> str:
    """生成唯一字体资源名，避免多次编辑与 subset_fonts() 发生字典名冲突导致方块(□)。"""
    return f"F_UES_{uuid.uuid4().hex[:8]}"


def _is_cjk_font_hint(name: str, filename: str) -> bool:
    s = (name + " " + filename).lower()
    keywords = (
        "yahei", "msyh", "simsun", "simhei", "simkai", "simfang", "deng",
        "song", "hei", "kai", "fang", "noto", "sourcehan", "pingfang",
        "microsoft jhenghei", "msjh", "yugothic", "meiryo", "malgun",
        "雅黑", "宋体", "黑体", "楷体", "仿宋", "等线", "幼圆", "隶书", "思源", "华文",
    )
    return any(k in s for k in keywords)


def list_system_fonts() -> list[dict[str, str]]:
    """动态扫描 Windows 系统字体目录与当前用户字体目录，按名称缓存。"""
    global _FONT_CACHE
    if _FONT_CACHE is not None:
        return _FONT_CACHE

    if os.name == "nt":
        windir = os.environ.get("WINDIR", r"C:\Windows")
        dirs = [
            os.path.join(windir, "Fonts"),
            os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), "Common Files", "Microsoft Shared", "Fonts"),
            os.path.join(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"), "Common Files", "Microsoft Shared", "Fonts"),
        ]
        local_app = os.environ.get("LOCALAPPDATA")
        if local_app:
            dirs.append(os.path.join(local_app, "Microsoft", "Windows", "Fonts"))
            # 兼容 Microsoft Office / WPS 等额外字体目录
            dirs.append(os.path.join(local_app, "Microsoft", "FontCache", "4", "CloudFonts"))
    else:
        dirs = [
            "/System/Library/Fonts",
            "/System/Library/Fonts/Supplemental",
            "/Library/Fonts",
            os.path.expanduser("~/Library/Fonts"),
            "/opt/homebrew/share/fonts",
            "/usr/local/share/fonts",
            "/usr/share/fonts",
        ]

    seen_names: set[str] = set()
    fonts: list[dict[str, str]] = []
    exts = (".ttf", ".otf", ".ttc")

    for d in dirs:
        if not os.path.isdir(d):
            continue
        try:
            entries = sorted(os.listdir(d))
        except OSError:
            continue
        for fname in entries:
            if not fname.lower().endswith(exts):
                continue
            full = os.path.join(d, fname)
            if not os.path.isfile(full):
                continue
            display_name = os.path.splitext(fname)[0]
            try:
                fobj = pymupdf.Font(fontfile=full)
                if fobj.name:
                    display_name = fobj.name.strip()
            except Exception:
                continue

            key = display_name.lower()
            if key in seen_names:
                continue
            seen_names.add(key)

            lower = (display_name + " " + fname).lower()
            if _is_cjk_font_hint(display_name, fname):
                family = "cjk"
            elif any(k in lower for k in ("mono", "consola", "cour", "cascadia", "fira code", "jetbrains")):
                family = "mono"
            else:
                family = "latin"
            fonts.append({"name": display_name, "path": full, "family": family})

    # 将常用中文字体排在前面，其余按字母序
    def _sort_key(item: dict[str, str]) -> tuple[int, str]:
        fam_rank = 0 if item["family"] == "cjk" else (1 if item["family"] == "latin" else 2)
        return (fam_rank, item["name"].lower())

    fonts.sort(key=_sort_key)
    _FONT_CACHE = fonts
    return fonts


def _font_covers_text(font_path: str, text: str) -> bool:
    """检查字体是否包含文本中的全部非空白字符字形（带内存字体对象缓存）。"""
    if not text or not font_path:
        return True
    fobj = _get_font_obj(font_path)
    if fobj is None:
        return False
    try:
        for ch in text:
            if ch.isspace():
                continue
            if not fobj.has_glyph(ord(ch)):
                return False
        return True
    except Exception:
        return False


def match_system_font(orig_font: str, text: str) -> tuple[str, str] | None:
    """按 PDF 原字体名模糊匹配本机已安装字体（含中英文别名与缓存）。"""
    if not orig_font:
        return None
    cache_key = (orig_font, text)
    if cache_key in _MATCH_CACHE:
        return _MATCH_CACHE[cache_key]
    fonts = list_system_fonts()
    if not fonts:
        return None
    target = _norm_font_name(orig_font)
    if not target:
        return None

    # 展开别名候选
    candidates = [target]
    for alias_key, alias_list in FONT_ALIASES.items():
        if alias_key in target or target in alias_key:
            candidates.extend(_norm_font_name(a) for a in alias_list)

    # 1. 精确匹配
    for cand in candidates:
        for f in fonts:
            if _norm_font_name(f["name"]) == cand and _font_covers_text(f["path"], text):
                res = (f["name"], f["path"])
                _MATCH_CACHE[cache_key] = res
                return res

    # 2. 包含匹配
    for cand in candidates:
        if len(cand) < 3:
            continue
        for f in fonts:
            fn = _norm_font_name(f["name"])
            if (cand in fn or fn in cand) and _font_covers_text(f["path"], text):
                res = (f["name"], f["path"])
                _MATCH_CACHE[cache_key] = res
                return res

    _MATCH_CACHE[cache_key] = None
    return None


def pick_fallback_font(
    text: str,
    preferred_path: str | None = None,
    orig_font: str = "",
) -> tuple[str, str]:
    """返回 (字体显示名, 字体文件路径)，确保覆盖 text 全部字符。"""
    fonts = list_system_fonts()
    if preferred_path and os.path.isfile(preferred_path):
        if _font_covers_text(preferred_path, text):
            name = next((f["name"] for f in fonts if f["path"] == preferred_path), os.path.splitext(os.path.basename(preferred_path))[0])
            return name, preferred_path

    # 优先尝试与原字体最接近的本机系统字体
    matched = match_system_font(orig_font, text)
    if matched:
        return matched

    has_non_ascii = any(ord(ch) > 0x7F for ch in text)
    # 优先常用中文字体（微软雅黑 → 宋体 → 黑体 → 其他 CJK）
    preferred_cjk = ("msyh.ttc", "simsun.ttc", "simhei.ttf", "deng.ttf")
    if has_non_ascii:
        for pname in preferred_cjk:
            for f in fonts:
                if os.path.basename(f["path"]).lower() == pname and _font_covers_text(f["path"], text):
                    return f["name"], f["path"]
        for f in fonts:
            if f["family"] == "cjk" and _font_covers_text(f["path"], text):
                return f["name"], f["path"]
        # 遍历所有字体兜底找能覆盖字形的字体
        for f in fonts:
            if _font_covers_text(f["path"], text):
                return f["name"], f["path"]

    for f in fonts:
        if f["family"] == "latin" and _font_covers_text(f["path"], text):
            return f["name"], f["path"]
    if fonts:
        return fonts[0]["name"], fonts[0]["path"]
    return "Helvetica", ""


# PDF 标准 Base14 字体别名映射
BASE14_MAP: dict[str, str] = {
    "helvetica": "helv",
    "helvetica-bold": "hebo",
    "helvetica-oblique": "heit",
    "helvetica-boldoblique": "hebi",
    "arial": "helv",
    "arialmt": "helv",
    "times-roman": "tiro",
    "times-bold": "tibo",
    "times-italic": "tiit",
    "times-bolditalic": "tibi",
    "timesnewroman": "tiro",
    "courier": "cour",
    "courier-bold": "cobo",
    "courier-oblique": "coit",
    "courier-boldoblique": "cobi",
}


def hex_to_rgb(color: str) -> tuple[float, float, float]:
    c = (color or "#000000").strip().lstrip("#")
    if len(c) == 3:
        c = "".join(ch * 2 for ch in c)
    if len(c) != 6:
        return (0.0, 0.0, 0.0)
    try:
        return (int(c[0:2], 16) / 255.0, int(c[2:4], 16) / 255.0, int(c[4:6], 16) / 255.0)
    except ValueError:
        return (0.0, 0.0, 0.0)


def is_subset_font(font_name: str) -> bool:
    return bool(SUBSET_PREFIX_RE.match(font_name or ""))


def resolve_base14(font_name: str) -> str | None:
    if not font_name:
        return None
    clean = SUBSET_PREFIX_RE.sub("", font_name).lower().replace(" ", "")
    return BASE14_MAP.get(clean)


def sample_background_color(page: pymupdf.Page, bbox: list[float]) -> tuple[float, float, float]:
    """采样 bbox 外围边缘像素的中位色作为背景遮罩色，失败时回退白色。"""
    try:
        pad = 2.0
        clip = pymupdf.Rect(
            max(page.rect.x0, bbox[0] - pad),
            max(page.rect.y0, bbox[1] - pad),
            min(page.rect.x1, bbox[2] + pad),
            min(page.rect.y1, bbox[3] + pad),
        )
        if clip.is_empty or clip.width < 2 or clip.height < 2:
            return (1.0, 1.0, 1.0)
        pix = page.get_pixmap(clip=clip, matrix=pymupdf.Matrix(1, 1), alpha=False)
        w, h, n = pix.width, pix.height, pix.n
        samples = pix.samples
        rs: list[int] = []
        gs: list[int] = []
        bs: list[int] = []
        for x in range(w):
            for y in (0, h - 1):
                i = (y * w + x) * n
                rs.append(samples[i])
                gs.append(samples[i + 1])
                bs.append(samples[i + 2])
        for y in range(1, h - 1):
            for x in (0, w - 1):
                i = (y * w + x) * n
                rs.append(samples[i])
                gs.append(samples[i + 1])
                bs.append(samples[i + 2])
        if not rs:
            return (1.0, 1.0, 1.0)
        rs.sort()
        gs.sort()
        bs.sort()
        mid = len(rs) // 2
        return (rs[mid] / 255.0, gs[mid] / 255.0, bs[mid] / 255.0)
    except Exception:
        return (1.0, 1.0, 1.0)


def _is_ascii_printable(text: str) -> bool:
    return all(ord(ch) < 0x80 for ch in text)


def _calc_pymupdf_rotate(rotation_deg: float) -> tuple[int, bool]:
    """将 atan2(dy, dx) 角度（y 向下）转换为 PyMuPDF insert_text 的逆时针角度。"""
    ccw = (-rotation_deg) % 360.0
    nearest = int(round(ccw / 90.0) * 90) % 360
    is_orthogonal = abs(((ccw - nearest + 180) % 360) - 180) < 1.5
    return nearest, is_orthogonal


def _safe_redact_rect(
    bbox: list[float],
    origin: list[float] | None = None,
    size: float | None = None,
) -> pymupdf.Rect:
    """对紧凑行距使用基线附近的极窄横向命中带（避免碰到上下行的 ascender/descender 导致整行被误删）。
    PyMuPDF apply_redactions 会删除任何与矩形相交的字符，因此窄带足以完整删除目标行而不伤及邻行。
    """
    x0, y0, x1, y1 = [float(v) for v in bbox]
    w = max(0.0, x1 - x0)
    inset_x = min(0.3, w * 0.02)
    if origin and len(origin) >= 2 and size and float(size) > 0:
        oy = float(origin[1])
        sz = float(size)
        ry0 = oy - sz * 0.56
        ry1 = oy - sz * 0.14
        return pymupdf.Rect(x0 + inset_x, ry0, x1 - inset_x, ry1)
    h = max(0.0, y1 - y0)
    mid_y = (y0 + y1) / 2
    half = min(2.0, h * 0.18)
    return pymupdf.Rect(x0 + inset_x, mid_y - half, x1 - inset_x, mid_y + half)


def _apply_safe_redactions(page: pymupdf.Page) -> None:
    """仅擦除命中文本，不误删底图和表格细线。"""
    kwargs: dict[str, Any] = {"images": pymupdf.PDF_REDACT_IMAGE_NONE}
    if hasattr(pymupdf, "PDF_REDACT_LINE_ART_NONE"):
        kwargs["graphics"] = pymupdf.PDF_REDACT_LINE_ART_NONE
    page.apply_redactions(**kwargs)


def edit_text_in_place(doc: pymupdf.Document, payload: dict[str, Any]) -> dict[str, str]:
    """执行原位文本编辑双策略，直接修改传入的内存 doc，返回策略元信息。"""
    page_index = int(payload["pageIndex"])
    if page_index < 0 or page_index >= len(doc):
        raise ValueError(f"PAGE_OUT_OF_RANGE:页码越界 {page_index + 1}")

    page = doc[page_index]
    bbox = [float(v) for v in payload["bbox"]]
    origin = [float(v) for v in payload.get("origin") or [bbox[0], bbox[3]]]
    new_text = str(payload.get("newText", ""))
    orig_font = str(payload.get("font", ""))
    size = max(1.0, float(payload.get("size", 12.0)))
    color = hex_to_rgb(str(payload.get("color", "#000000")))
    rotation = float(payload.get("rotation", 0.0))
    preferred_font_path = payload.get("preferredFontPath") or None
    force_fallback = bool(payload.get("forceFallback", False))

    rect = _safe_redact_rect(bbox, origin=origin, size=size)
    orig_width = max(1.0, bbox[2] - bbox[0])

    reasons: list[str] = []
    base14 = resolve_base14(orig_font)

    if force_fallback:
        reasons.append("用户指定使用系统字体兜底重绘")
    if is_subset_font(orig_font):
        reasons.append(f"原字体为子集化字体（{orig_font}）")
    if not base14:
        reasons.append(f"原字体（{orig_font or '未知'}）非标准可直接复用字体")
    if not _is_ascii_printable(new_text):
        reasons.append("新文本包含非 ASCII 字符（如中文/符号），需系统字体嵌入")

    use_strategy_a = len(reasons) == 0 and base14 is not None

    draw_size = size
    font_name = ""
    font_path = ""
    if new_text:
        if use_strategy_a and base14 is not None:
            est_width = pymupdf.get_text_length(new_text, fontname=base14, fontsize=size)
            if est_width > orig_width * 1.25 and orig_width > 20:
                reasons.append(f"新文本宽度超过原区域，已保持原字号 {size}pt（可按需手动调小）")
        if not use_strategy_a:
            font_name, font_path = pick_fallback_font(new_text, preferred_font_path, orig_font)
            if font_path:
                f_obj = pymupdf.Font(fontfile=font_path)
                est_width = f_obj.text_length(new_text, fontsize=size)
                if est_width > orig_width * 1.35 and orig_width > 20:
                    reasons.append(f"新文本宽度超过原区域，已保持字号 {size}pt（如遮挡右侧内容可手动调小字号）")
    else:
        font_name, font_path = pick_fallback_font(orig_font, preferred_font_path, orig_font)

    bg_color = sample_background_color(page, bbox)
    page.add_redact_annot(rect, fill=bg_color)
    _apply_safe_redactions(page)

    if use_strategy_a:
        strategy_used = "strategy_a"
        fallback_used = False
        font_used = base14 or orig_font
        insert_kwargs: dict[str, Any] = {
            "fontsize": draw_size,
            "fontname": base14,
            "color": color,
        }
    else:
        strategy_used = "strategy_b"
        fallback_used = True
        font_used = font_name
        if font_path:
            insert_kwargs = {
                "fontsize": draw_size,
                "fontname": _unique_font_alias(),
                "fontfile": font_path,
                "color": color,
            }
        else:
            insert_kwargs = {
                "fontsize": draw_size,
                "fontname": "helv",
                "color": color,
            }

    if new_text:
        pt = pymupdf.Point(origin[0], origin[1])
        ortho_angle, is_ortho = _calc_pymupdf_rotate(rotation)
        if is_ortho:
            insert_kwargs["rotate"] = ortho_angle
            page.insert_text(pt, new_text, **insert_kwargs)
        else:
            ccw = (-rotation) % 360.0
            insert_kwargs["morph"] = (pt, pymupdf.Matrix(-ccw))
            page.insert_text(pt, new_text, **insert_kwargs)

    return {
        "strategyUsed": strategy_used,
        "fallbackUsed": "true" if fallback_used else "false",
        "fallbackReason": "；".join(reasons),
        "fontUsed": font_used,
    }


def list_document_fonts(doc: pymupdf.Document) -> list[dict[str, Any]]:
    """扫描整个 PDF 文档正在使用的所有字体，并尝试匹配本地系统字体。"""
    seen: dict[str, dict[str, Any]] = {}
    for page_idx in range(len(doc)):
        try:
            page_fonts = doc[page_idx].get_fonts(full=True)
        except Exception:
            continue
        for info in page_fonts:
            # (xref, ext, type, basefont, name, encoding, ...)
            if len(info) < 4:
                continue
            raw_name = str(info[3] or "").strip()
            if not raw_name:
                continue
            is_sub = is_subset_font(raw_name)
            clean_name = SUBSET_PREFIX_RE.sub("", raw_name)
            entry = seen.get(clean_name)
            if not entry:
                matched = match_system_font(raw_name, "Aa中") or match_system_font(raw_name, "Aa")
                base14 = resolve_base14(raw_name)
                entry = {
                    "name": clean_name,
                    "rawName": raw_name,
                    "subset": is_sub,
                    "pages": set(),
                    "matchedPath": matched[1] if matched else "",
                    "matchedName": matched[0] if matched else "",
                    "base14": base14 or "",
                }
                seen[clean_name] = entry
            entry["pages"].add(page_idx + 1)

    out: list[dict[str, Any]] = []
    for entry in seen.values():
        out.append({
            "name": entry["name"],
            "rawName": entry["rawName"],
            "subset": entry["subset"],
            "pageCount": len(entry["pages"]),
            "matchedPath": entry["matchedPath"],
            "matchedName": entry["matchedName"],
            "base14": entry["base14"],
        })
    out.sort(key=lambda x: (-x["pageCount"], x["name"].lower()))
    return out


def search_document_text(doc: pymupdf.Document, query: str, max_hits: int = 200) -> list[dict[str, Any]]:
    """跨页搜索 PDF 文本，返回匹配的页码与 bbox 列表。"""
    q = (query or "").strip()
    if not q:
        return []
    hits: list[dict[str, Any]] = []
    for page_idx in range(len(doc)):
        page = doc[page_idx]
        rects = page.search_for(q)
        for r in rects:
            hits.append({
                "pageIndex": page_idx,
                "bbox": [round(float(r.x0), 2), round(float(r.y0), 2), round(float(r.x1), 2), round(float(r.y1), 2)],
                "text": q,
            })
            if len(hits) >= max_hits:
                return hits
    return hits


def _target_pages(doc: pymupdf.Document, pages_spec: Any) -> list[int]:
    if pages_spec == "all" or pages_spec is None:
        return list(range(len(doc)))
    return [int(p) for p in pages_spec if 0 <= int(p) < len(doc)]


def _font_kwargs(text: str, preferred_path: str | None = None) -> dict[str, Any]:
    if _is_ascii_printable(text) and not preferred_path:
        return {"fontname": "helv"}
    _, font_path = pick_fallback_font(text, preferred_path)
    if font_path:
        return {"fontname": _unique_font_alias(), "fontfile": font_path}
    return {"fontname": "helv"}


def _is_latin1_encodable(text: str) -> bool:
    try:
        text.encode("latin-1")
        return True
    except UnicodeEncodeError:
        return False


def _is_already_bold_font(font_name: str, font_path: str) -> bool:
    s = (font_name + " " + os.path.basename(font_path or "")).lower()
    return any(k in s for k in ("bold", "bd.", "heavy", "black", "hebo", "hebi", "tibo", "tibi", "cobo", "cobi"))


def _base14_bold_variant(base14: str) -> str:
    return {
        "helv": "hebo",
        "heit": "hebi",
        "tiro": "tibo",
        "tiit": "tibi",
        "cour": "cobo",
        "coit": "cobi",
    }.get(base14, base14)


def _insert_text_with_bold(
    page: pymupdf.Page,
    pt: pymupdf.Point,
    text: str,
    fontsize: float,
    color: tuple[float, float, float],
    font_path: str,
    bold: bool,
    base14: str | None = None,
) -> None:
    """绘制文本。
    - 若原字体本身就是标准 Base14 且文本可 Latin-1 编码，直接使用对应 Base14 字体，粗细与原 PDF 100% 一致。
    - 否则使用系统字体；绝不对已经是 Bold 的字体叠加 faux-bold 描边，避免变巨粗。
    """
    if base14 and _is_latin1_encodable(text):
        chosen = _base14_bold_variant(base14) if bold else base14
        page.insert_text(pt, text, fontsize=fontsize, color=color, fontname=chosen)
        return

    kwargs: dict[str, Any] = {
        "fontsize": fontsize,
        "color": color,
    }
    used_path = font_path
    if bold and font_path and not _is_already_bold_font("", font_path):
        bold_path = _find_bold_variant(font_path)
        if bold_path:
            used_path = bold_path

    if used_path:
        kwargs["fontname"] = _unique_font_alias()
        kwargs["fontfile"] = used_path
        # 仅对“明确要求加粗、且字体本身不是 Bold、且没找到独立 Bold 文件”的情况加极细描边
        if bold and not _is_already_bold_font("", used_path):
            kwargs["render_mode"] = 2
            kwargs["border_width"] = 0.02
    else:
        kwargs["fontname"] = "hebo" if bold else "helv"

    page.insert_text(pt, text, **kwargs)


def _find_bold_variant(font_path: str) -> str | None:
    """在同目录查找常见粗体变体（如 msyh.ttc→msyhbd.ttc, calibri.ttf→calibrib.ttf）。"""
    d, fname = os.path.split(font_path)
    stem, ext = os.path.splitext(fname)
    low = stem.lower()
    if low.endswith(("bd", "b", "bold")):
        return None
    for suffix in ("bd", "b", "-Bold", "Bold"):
        cand = os.path.join(d, f"{stem}{suffix}{ext}")
        if os.path.isfile(cand):
            return cand
    return None


def add_element(
    doc: pymupdf.Document,
    payload: dict[str, Any],
    image_bytes: bytes | None = None,
) -> None:
    """向内存 doc 添加元素级编辑（文本框/图片/高亮/批注/画笔/水印/页眉页脚）。"""
    el_type = payload.get("type")

    if el_type == "text":
        page = doc[int(payload["pageIndex"])]
        text = str(payload.get("text", ""))
        size = max(1.0, float(payload.get("size", 14.0)))
        color = hex_to_rgb(str(payload.get("color", "#000000")))
        bold = bool(payload.get("bold", False))
        x = float(payload["x"])
        y = float(payload["y"])
        w = max(20.0, float(payload.get("width", 220.0)))
        h = max(size * 1.4, float(payload.get("height", max(40.0, size * 2.5))))
        rect = pymupdf.Rect(x, y, x + w, y + h)
        fk = _font_kwargs(text, payload.get("fontPath"))
        if bold and "fontfile" in fk:
            bold_path = _find_bold_variant(fk["fontfile"])
            if bold_path:
                fk["fontfile"] = bold_path
            else:
                fk["render_mode"] = 2
                fk["border_width"] = 0.02
        elif bold:
            fk["fontname"] = "hebo"
        page.insert_textbox(rect, text, fontsize=size, color=color, **fk)

    elif el_type == "image":
        if not image_bytes:
            raise ValueError("INVALID_IMAGE:缺少图片字节")
        page = doc[int(payload["pageIndex"])]
        if payload.get("replaceRect"):
            rb = [float(v) for v in payload["replaceRect"]]
            page.draw_rect(pymupdf.Rect(rb[0], rb[1], rb[2], rb[3]), color=None, fill=(1, 1, 1))
        x = float(payload["x"])
        y = float(payload["y"])
        w = max(4.0, float(payload.get("width", 160.0)))
        h = max(4.0, float(payload.get("height", 120.0)))
        page.insert_image(
            pymupdf.Rect(x, y, x + w, y + h),
            stream=image_bytes,
            keep_proportion=bool(payload.get("keepAspect", True)),
        )

    elif el_type == "highlight":
        page = doc[int(payload["pageIndex"])]
        raw_bboxes = payload.get("bboxes")
        if raw_bboxes and isinstance(raw_bboxes, list):
            rects = [pymupdf.Rect(float(b[0]), float(b[1]), float(b[2]), float(b[3])) for b in raw_bboxes if len(b) == 4]
        else:
            bbox = [float(v) for v in payload["bbox"]]
            rects = [pymupdf.Rect(bbox[0], bbox[1], bbox[2], bbox[3])]
        if not rects:
            raise ValueError("BAD_REQUEST:高亮区域不能为空")
        color = hex_to_rgb(str(payload.get("color", "#ffeb3b")))
        opacity = min(1.0, max(0.05, float(payload.get("opacity", 0.45))))
        annot = page.add_highlight_annot(rects if len(rects) > 1 else rects[0])
        annot.set_colors(stroke=color)
        annot.set_opacity(opacity)
        if hasattr(annot, "set_blendmode"):
            annot.set_blendmode("Multiply")
        annot.update()

    elif el_type == "deleteHighlight":
        page = doc[int(payload["pageIndex"])]
        px = float(payload["x"])
        py = float(payload["y"])
        pt = pymupdf.Point(px, py)
        removed = False
        annots = list(page.annots() or [])
        # 从后往前遍历，优先删除最上层（最近添加）的高光批注
        for annot in reversed(annots):
            atype = annot.type[0] if annot.type else -1
            if atype not in (8, 4):  # 8 = Highlight, 4 = Square (兼容旧版本矩形高光)
                continue
            hit = False
            verts = getattr(annot, "vertices", None)
            if atype == 8 and verts and len(verts) >= 4:
                for i in range(0, len(verts) - 3, 4):
                    xs = [v[0] for v in verts[i : i + 4]]
                    ys = [v[1] for v in verts[i : i + 4]]
                    qr = pymupdf.Rect(min(xs) - 2, min(ys) - 2, max(xs) + 2, max(ys) + 2)
                    if qr.contains(pt):
                        hit = True
                        break
            else:
                r = annot.rect
                if pymupdf.Rect(r.x0 - 2, r.y0 - 2, r.x1 + 2, r.y1 + 2).contains(pt):
                    hit = True
            if hit:
                page.delete_annot(annot)
                removed = True
                break
        if not removed:
            raise ValueError("NOT_FOUND:未在该位置找到可删除的高光")

    elif el_type == "note":
        page = doc[int(payload["pageIndex"])]
        pt = pymupdf.Point(float(payload["x"]), float(payload["y"]))
        content = str(payload.get("content", ""))
        title = str(payload.get("title", "批注"))
        annot = page.add_text_annot(pt, content)
        annot.set_info(title=title, content=content)
        annot.update()

    elif el_type == "ink":
        page = doc[int(payload["pageIndex"])]
        points = payload.get("points") or []
        if len(points) < 2:
            raise ValueError("BAD_REQUEST:画笔路径至少需要 2 个点")
        color = hex_to_rgb(str(payload.get("color", "#e6331a")))
        width = max(0.5, float(payload.get("width", 2.0)))
        annot = page.add_ink_annot([[(float(p[0]), float(p[1])) for p in points]])
        annot.set_colors(stroke=color)
        annot.set_border(width=width)
        annot.update()

    elif el_type == "watermark":
        text = str(payload.get("text", "")).strip()
        if not text:
            raise ValueError("BAD_REQUEST:水印文字不能为空")
        size = max(8.0, float(payload.get("size", 36.0)))
        color = hex_to_rgb(str(payload.get("color", "#888888")))
        opacity = min(1.0, max(0.05, float(payload.get("opacity", 0.25))))
        rotation = float(payload.get("rotation", 45.0))
        offset_x = float(payload.get("offsetX", 0.0))
        offset_y = float(payload.get("offsetY", 0.0))
        fk = _font_kwargs(text, payload.get("fontPath"))
        for idx in _target_pages(doc, payload.get("pages", "all")):
            page = doc[idx]
            cx = page.rect.width / 2 + offset_x
            cy = page.rect.height / 2 + offset_y
            # 精确测量水印文本真实宽度与视觉垂直居中基线，避免点击位置与生成位置偏移
            try:
                if fk.get("fontfile"):
                    real_w = pymupdf.Font(fontfile=fk["fontfile"]).text_length(text, fontsize=size)
                else:
                    real_w = pymupdf.get_text_length(text, fontname=fk.get("fontname", "helv"), fontsize=size)
            except Exception:
                real_w = size * max(1, len(text)) * (0.95 if any(ord(ch) > 127 for ch in text) else 0.55)
            pt = pymupdf.Point(cx - real_w / 2, cy + size * 0.33)
            page.insert_text(
                pt,
                text,
                fontsize=size,
                color=color,
                fill_opacity=opacity,
                morph=(pymupdf.Point(cx, cy), pymupdf.Matrix(-rotation)),
                **fk,
            )

    elif el_type == "headerFooter":
        size = max(6.0, float(payload.get("size", 10.0)))
        color = hex_to_rgb(str(payload.get("color", "#57606a")))
        margin = max(8.0, float(payload.get("margin", 24.0)))
        total = len(doc)
        pages = _target_pages(doc, payload.get("pages", "all"))
        hl = str(payload.get("headerLeft", ""))
        hc = str(payload.get("headerCenter", ""))
        hr = str(payload.get("headerRight", ""))
        fl = str(payload.get("footerLeft", ""))
        fc = str(payload.get("footerCenter", ""))
        fr = str(payload.get("footerRight", ""))
        fk = _font_kwargs(hl + hc + hr + fl + fc + fr, payload.get("fontPath"))

        def fmt(t: str, pno: int) -> str:
            return t.replace("{page}", str(pno)).replace("{total}", str(total))

        for idx in pages:
            page = doc[idx]
            pno = idx + 1
            w = page.rect.width
            h = page.rect.height
            y_top = margin
            y_bot = h - margin
            for txt, align in ((hl, 0), (hc, 1), (hr, 2)):
                s = fmt(txt, pno)
                if s:
                    rect = pymupdf.Rect(margin, y_top - size, w - margin, y_top + size)
                    page.insert_textbox(rect, s, fontsize=size, color=color, align=align, **fk)
            for txt, align in ((fl, 0), (fc, 1), (fr, 2)):
                s = fmt(txt, pno)
                if s:
                    rect = pymupdf.Rect(margin, y_bot - size, w - margin, y_bot + size)
                    page.insert_textbox(rect, s, fontsize=size, color=color, align=align, **fk)

    elif el_type == "shiftContent":
        page_index = int(payload["pageIndex"])
        if page_index < 0 or page_index >= len(doc):
            raise ValueError(f"PAGE_OUT_OF_RANGE:页码越界 {page_index + 1}")
        split_y = float(payload["splitY"])
        delta_y = float(payload["deltaY"])
        extend_page = bool(payload.get("extendPage", True))
        overflow_mode = str(payload.get("overflowMode") or ("extend" if extend_page else "clip"))
        top_margin = max(0.0, float(payload.get("topMargin", 36.0)))
        bottom_margin = max(0.0, float(payload.get("bottomMargin", 36.0)))

        if abs(delta_y) < 0.5 and not (isinstance(payload.get("insertText"), dict) and str(payload["insertText"].get("text", "")).strip()):
            return

        def _strip_has_content(src_d: pymupdf.Document, pno: int, clip_r: pymupdf.Rect) -> bool:
            """判断条带区域内是否包含真实文字/图片/非白像素，避免把纯空白页底推成多余空页。"""
            if clip_r.is_empty or clip_r.height < 1.0:
                return False
            pg = src_d[pno]
            if pg.get_text("text", clip=clip_r).strip():
                return True
            try:
                pix = pg.get_pixmap(clip=clip_r, matrix=pymupdf.Matrix(0.5, 0.5), alpha=False)
                # 若存在任何明显非白像素则视为有内容
                samples = pix.samples
                for i in range(0, len(samples), 3):
                    if samples[i] < 245 or samples[i + 1] < 245 or samples[i + 2] < 245:
                        return True
            except Exception:
                return True
            return False

        def _overlay_insert_text(target_page: pymupdf.Page, w_: float, h_: float, ins_dict: dict[str, Any]) -> None:
            ins_text = str(ins_dict["text"])
            ins_size = max(1.0, float(ins_dict.get("size", 12.0)))
            ins_color = hex_to_rgb(str(ins_dict.get("color", "#000000")))
            ins_bold = bool(ins_dict.get("bold", False))
            ins_x = float(ins_dict.get("x", 40.0))
            ins_font = str(ins_dict.get("font", ""))
            pref_path = ins_dict.get("fontPath") or None
            exact_base14 = None if pref_path else resolve_base14(ins_font)
            if exact_base14 and ins_bold and exact_base14 == "helv":
                exact_base14 = "hebo"
            _, fp = pick_fallback_font(ins_text, pref_path, orig_font=ins_font)
            lines = ins_text.splitlines() or [ins_text]
            gap_h = max(ins_size, delta_y) if delta_y > 0 else ins_size * 1.4
            line_step = gap_h / max(1, len(lines))
            txt_doc = pymupdf.open()
            try:
                tp = txt_doc.new_page(width=w_, height=h_)
                for li, line_str in enumerate(lines):
                    if not line_str:
                        continue
                    ly = split_y + line_step * li + (line_step + ins_size * 0.72) / 2
                    _insert_text_with_bold(
                        tp,
                        pymupdf.Point(ins_x, ly),
                        line_str,
                        ins_size,
                        ins_color,
                        fp,
                        ins_bold,
                        base14=exact_base14,
                    )
                target_page.show_pdf_page(target_page.rect, txt_doc, 0, overlay=True)
            finally:
                txt_doc.close()

        src_page = doc[page_index]
        w = src_page.rect.width
        h = src_page.rect.height
        split_y = max(1.0, min(h - 1.0, split_y))
        ins = payload.get("insertText")
        has_ins = isinstance(ins, dict) and bool(str(ins.get("text", "")).strip())

        def _detect_vertical_margin_x(pg: pymupdf.Page, pw: float) -> float:
            """检测右侧竖排防伪码/边注（旋转 90°/270°），返回正文右边界以免竖排边注被水平裁剪腰斩。"""
            right_limit = pw
            try:
                raw = pg.get_text("dict")
                for b in raw.get("blocks", []):
                    if b.get("type") != 0:
                        continue
                    for l in b.get("lines", []):
                        ldir = l.get("dir") or (1.0, 0.0)
                        if abs(float(ldir[0])) >= 0.5:
                            continue  # 跳过水平文本
                        for s in l.get("spans", []):
                            if not str(s.get("text", "")).strip():
                                continue
                            x0 = float(s["bbox"][0])
                            if x0 > pw * 0.82 and x0 - 2.0 < right_limit:
                                right_limit = x0 - 2.0
            except Exception:
                pass
            return right_limit

        def _snap_cut_above_text(pg: pymupdf.Page, cut_y: float, min_y: float = 0.0) -> float:
            """若水平裁剪线穿过任意水平文字行的字框，自动向上吸附到该行顶部上方（忽略竖排边注）。"""
            snapped = cut_y
            try:
                raw = pg.get_text("dict")
                for _ in range(8):
                    hit_top: float | None = None
                    for b in raw.get("blocks", []):
                        if b.get("type") != 0:
                            continue
                        for l in b.get("lines", []):
                            ldir = l.get("dir") or (1.0, 0.0)
                            if abs(float(ldir[0])) < 0.5:
                                continue  # 忽略竖排防伪码/边注
                            for s in l.get("spans", []):
                                if not str(s.get("text", "")).strip():
                                    continue
                                y0, y1 = float(s["bbox"][1]), float(s["bbox"][3])
                                if y0 + 0.5 < snapped < y1 - 0.5:
                                    if hit_top is None or y0 < hit_top:
                                        hit_top = y0
                    if hit_top is None or hit_top - 0.5 < min_y:
                        break
                    snapped = hit_top - 0.5
            except Exception:
                pass
            return snapped

        def _snap_cut_below_text(pg: pymupdf.Page, cut_y: float, max_y: float) -> float:
            """用于用户点击的 split_y：若轻微碰到某行字框底部，向下吸附到该行下方，避免误插到该行上面。"""
            snapped = cut_y
            try:
                raw = pg.get_text("dict")
                hit_bottom: float | None = None
                for b in raw.get("blocks", []):
                    if b.get("type") != 0:
                        continue
                    for l in b.get("lines", []):
                        ldir = l.get("dir") or (1.0, 0.0)
                        if abs(float(ldir[0])) < 0.5:
                            continue
                        for s in l.get("spans", []):
                            if not str(s.get("text", "")).strip():
                                continue
                            y0, y1 = float(s["bbox"][1]), float(s["bbox"][3])
                            if y0 + 0.5 < snapped < y1 - 0.5:
                                if hit_bottom is None or y1 > hit_bottom:
                                    hit_bottom = y1
                if hit_bottom is not None and hit_bottom + 0.5 <= max_y:
                    snapped = hit_bottom + 0.5
            except Exception:
                pass
            return snapped

        if overflow_mode == "flow" and delta_y > 0:
            # 流式顺延模式：每页保持原高度，保护右侧竖排边注，仅平移正文宽度的内容，避免腰斩水平文字行
            body_right = _detect_vertical_margin_x(src_page, w)
            split_y = _snap_cut_below_text(src_page, split_y, h - 1.0)
            body_bottom = _snap_cut_above_text(src_page, max(split_y + 1.0, h - bottom_margin), split_y)
            carry: tuple[pymupdf.Document, float] | None = None

            # 1. 处理起始页 page_index
            src_copy = pymupdf.open()
            src_copy.insert_pdf(doc, from_page=page_index, to_page=page_index)
            overflow_y0 = _snap_cut_above_text(src_copy[0], max(split_y, body_bottom - delta_y), split_y)
            overflow_rect = pymupdf.Rect(0, overflow_y0, body_right, body_bottom)
            if _strip_has_content(src_copy, 0, overflow_rect):
                ov_h = overflow_rect.height
                c_doc = pymupdf.open()
                cp = c_doc.new_page(width=body_right, height=ov_h)
                cp.show_pdf_page(pymupdf.Rect(0, 0, body_right, ov_h), src_copy, 0, clip=overflow_rect)
                carry = (c_doc, ov_h)

            new_page = doc.new_page(pno=page_index, width=w, height=h)
            top_clip = pymupdf.Rect(0, 0, body_right, split_y)
            new_page.show_pdf_page(top_clip, src_copy, 0, clip=top_clip)
            stay_bot = pymupdf.Rect(0, split_y, body_right, overflow_y0)
            if stay_bot.height > 0.5:
                dest_bot = pymupdf.Rect(0, split_y + delta_y, body_right, split_y + delta_y + stay_bot.height)
                new_page.show_pdf_page(dest_bot, src_copy, 0, clip=stay_bot)
            # 保留原页脚区域（body_bottom 以下）不动
            if h - body_bottom > 1.0:
                footer_clip = pymupdf.Rect(0, body_bottom, body_right, h)
                new_page.show_pdf_page(footer_clip, src_copy, 0, clip=footer_clip)
            # 完整原位保留右侧竖排边注/防伪码（绝不被切开或下移）
            if body_right < w - 1.0:
                margin_r = pymupdf.Rect(body_right, 0, w, h)
                new_page.show_pdf_page(margin_r, src_copy, 0, clip=margin_r)
            if has_ins:
                _overlay_insert_text(new_page, w, h, ins)
            doc.delete_page(page_index + 1)
            src_copy.close()

            # 2. 级联顺延到后续页面（最多 50 页防止异常循环）
            cur_idx = page_index + 1
            hops = 0
            while carry is not None and hops < 50:
                hops += 1
                c_doc, c_h = carry
                carry = None
                try:
                    if cur_idx >= len(doc):
                        np = doc.new_page(width=w, height=h)
                        dest_c = pymupdf.Rect(0, top_margin, body_right, min(h, top_margin + c_h))
                        np.show_pdf_page(dest_c, c_doc, 0, clip=pymupdf.Rect(0, 0, body_right, dest_c.height))
                        break

                    pg_cur = doc[cur_idx]
                    cw, ch = pg_cur.rect.width, pg_cur.rect.height
                    c_right = _detect_vertical_margin_x(pg_cur, cw)
                    c_top = _snap_cut_above_text(pg_cur, min(top_margin, ch * 0.2), 0.0)
                    c_bot_lim = _snap_cut_above_text(pg_cur, max(c_top + c_h + 1.0, ch - bottom_margin), c_top)
                    sc = pymupdf.open()
                    sc.insert_pdf(doc, from_page=cur_idx, to_page=cur_idx)
                    try:
                        ov_y0 = _snap_cut_above_text(sc[0], max(c_top, c_bot_lim - c_h), c_top)
                        ov_r = pymupdf.Rect(0, ov_y0, c_right, c_bot_lim)
                        if _strip_has_content(sc, 0, ov_r):
                            nh = ov_r.height
                            next_c = pymupdf.open()
                            ncp = next_c.new_page(width=c_right, height=nh)
                            ncp.show_pdf_page(pymupdf.Rect(0, 0, c_right, nh), sc, 0, clip=ov_r)
                            carry = (next_c, nh)

                        np = doc.new_page(pno=cur_idx, width=cw, height=ch)
                        if c_top > 1.0:
                            hdr_r = pymupdf.Rect(0, 0, c_right, c_top)
                            np.show_pdf_page(hdr_r, sc, 0, clip=hdr_r)
                        dest_in = pymupdf.Rect(0, c_top, min(body_right, c_right), min(c_bot_lim, c_top + c_h))
                        np.show_pdf_page(dest_in, c_doc, 0, clip=pymupdf.Rect(0, 0, dest_in.width, dest_in.height))
                        stay_r = pymupdf.Rect(0, c_top, c_right, ov_y0)
                        if stay_r.height > 0.5:
                            dest_stay = pymupdf.Rect(0, c_top + c_h, c_right, min(c_bot_lim, c_top + c_h + stay_r.height))
                            np.show_pdf_page(dest_stay, sc, 0, clip=stay_r)
                        if ch - c_bot_lim > 1.0:
                            ftr_r = pymupdf.Rect(0, c_bot_lim, c_right, ch)
                            np.show_pdf_page(ftr_r, sc, 0, clip=ftr_r)
                        if c_right < cw - 1.0:
                            mr = pymupdf.Rect(c_right, 0, cw, ch)
                            np.show_pdf_page(mr, sc, 0, clip=mr)
                        doc.delete_page(cur_idx + 1)
                    finally:
                        sc.close()
                finally:
                    c_doc.close()
                cur_idx += 1
        else:
            # 传统单页模式（自动增高或裁切）
            src_copy = pymupdf.open()
            src_copy.insert_pdf(doc, from_page=page_index, to_page=page_index)
            try:
                new_h = max(h, h + delta_y) if (overflow_mode == "extend" and delta_y > 0) else h
                new_page = doc.new_page(pno=page_index, width=w, height=new_h)
                top_clip = pymupdf.Rect(0, 0, w, split_y)
                bot_clip = pymupdf.Rect(0, split_y, w, h)
                new_page.show_pdf_page(top_clip, src_copy, 0, clip=top_clip)
                target_y0 = split_y + delta_y
                target_y1 = h + delta_y
                if target_y1 > 0 and target_y0 < new_h:
                    dest_bot = pymupdf.Rect(0, target_y0, w, target_y1)
                    new_page.show_pdf_page(dest_bot, src_copy, 0, clip=bot_clip)
                if has_ins:
                    _overlay_insert_text(new_page, w, new_h, ins)
                doc.delete_page(page_index + 1)
            finally:
                src_copy.close()

    elif el_type == "distributeLines":
        page_index = int(payload["pageIndex"])
        if page_index < 0 or page_index >= len(doc):
            raise ValueError(f"PAGE_OUT_OF_RANGE:页码越界 {page_index + 1}")
        raw_spans = payload.get("spans") or []
        if len(raw_spans) < 2:
            raise ValueError("BAD_REQUEST:至少需要选中 2 个文本片段")
        page = doc[page_index]

        # 按 Y 基线从上到下排序
        items = sorted(raw_spans, key=lambda s: (float(s["origin"][1]), float(s["bbox"][0])))
        first_y = float(items[0]["origin"][1])
        last_y = float(items[-1]["origin"][1])
        min_x = min(float(s["bbox"][0]) for s in items)
        max_x = max(float(s["bbox"][2]) for s in items)
        center_x = (min_x + max_x) / 2

        distribute = bool(payload.get("distribute", True))
        align_mode = str(payload.get("alignMode") or ("left" if payload.get("alignLeft") else "none"))

        target_step = payload.get("targetStep")
        if target_step is not None and float(target_step) > 0:
            step = float(target_step)
        else:
            step = (last_y - first_y) / max(1, len(items) - 1)
            if step < 1.0:
                step = float(items[0].get("size", 12.0)) * 1.4

        # 先批量擦除全部选中区域（竖向窄带避免误删上下行，不删底图与表格线）
        for s in items:
            bb = [float(v) for v in s["bbox"]]
            rect = _safe_redact_rect(bb, origin=s.get("origin"), size=s.get("size"))
            bg = sample_background_color(page, bb)
            page.add_redact_annot(rect, fill=bg)
        _apply_safe_redactions(page)

        # 再按统一行距/对齐方式与原始精确字体重绘（Base14 优先，避免双重加粗）
        for idx, s in enumerate(items):
            txt = str(s.get("text", ""))
            if not txt:
                continue
            font_name = str(s.get("font", ""))
            size = max(1.0, float(s.get("size", 12.0)))
            color = hex_to_rgb(str(s.get("color", "#000000")))
            span_w = max(0.0, float(s["bbox"][2]) - float(s["bbox"][0]))
            if align_mode == "left":
                px = min_x
            elif align_mode == "center":
                px = center_x - span_w / 2
            elif align_mode == "right":
                px = max_x - span_w
            else:
                px = float(s["origin"][0])
            py = (first_y + idx * step) if distribute else float(s["origin"][1])
            exact_base14 = resolve_base14(font_name)
            _, fp = pick_fallback_font(txt, None, orig_font=font_name)
            _insert_text_with_bold(
                page,
                pymupdf.Point(px, py),
                txt,
                size,
                color,
                fp,
                bold=("bold" in font_name.lower() or "hebo" in (exact_base14 or "")),
                base14=exact_base14,
            )

    elif el_type == "nudgeSpans":
        page_index = int(payload["pageIndex"])
        if page_index < 0 or page_index >= len(doc):
            raise ValueError(f"PAGE_OUT_OF_RANGE:页码越界 {page_index + 1}")
        raw_spans = payload.get("spans") or []
        if not raw_spans:
            raise ValueError("BAD_REQUEST:未选中文本片段")
        dx = float(payload.get("dx", 0.0))
        dy = float(payload.get("dy", 0.0))
        erase_only = bool(payload.get("eraseOnly", False))
        page = doc[page_index]

        for s in raw_spans:
            bb = [float(v) for v in s["bbox"]]
            rect = _safe_redact_rect(bb, origin=s.get("origin"), size=s.get("size"))
            bg = sample_background_color(page, bb)
            page.add_redact_annot(rect, fill=bg)
        _apply_safe_redactions(page)

        if not erase_only:
            for s in raw_spans:
                txt = str(s.get("text", ""))
                if not txt:
                    continue
                font_name = str(s.get("font", ""))
                size = max(1.0, float(s.get("size", 12.0)))
                color = hex_to_rgb(str(s.get("color", "#000000")))
                px = float(s["origin"][0]) + dx
                py = float(s["origin"][1]) + dy
                exact_base14 = resolve_base14(font_name)
                _, fp = pick_fallback_font(txt, None, orig_font=font_name)
                _insert_text_with_bold(
                    page,
                    pymupdf.Point(px, py),
                    txt,
                    size,
                    color,
                    fp,
                    bold=("bold" in font_name.lower() or "hebo" in (exact_base14 or "")),
                    base14=exact_base14,
                )
    else:
        raise ValueError(f"BAD_REQUEST:不支持的元素类型 {el_type}")

"""Graphics on the artwork: logo candidates, logo library matching, barcodes and QR codes.

Logos on packaging are vector art, not text, so they are found by grouping the
drawing objects that sit together and comparing each group's outline with the
approved files in the logo library. A match is by shape only: it cannot judge
colour, and anything short of a clear match is sent to a person.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pymupdf

try:
    import zxingcpp
except ImportError:  # barcode and QR checks are skipped, and the report says so
    zxingcpp = None

PT_PER_MM = 72 / 25.4
LOGO_TYPES = (".png", ".jpg", ".jpeg", ".svg", ".pdf", ".ai", ".tif", ".tiff", ".bmp")
SHAPE_H = 48          # every outline is compared at this height, in pixels
MATCH, SIMILAR = 0.82, 0.72


@dataclass
class Graphic:
    page: int
    bbox: tuple
    kind: str            # "vector", "image" or "group" (two neighbours taken together)
    name: str = ""       # library logo it matched, if any
    score: float = 0.0


@dataclass
class Barcode:
    page: int
    bbox: tuple
    format: str
    text: str
    quiet_ok: bool | None = None


# --------------------------------------------------------------- finding them
def _cluster(rects: list[list[float]], gap: float) -> list[list[float]]:
    """Union boxes that touch or sit within `gap` of each other."""
    parent = list(range(len(rects)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    cell, grid = 8 * PT_PER_MM, {}
    for i, (x0, y0, x1, y1) in enumerate(rects):
        for gx in range(int((x0 - gap) // cell), int((x1 + gap) // cell) + 1):
            for gy in range(int((y0 - gap) // cell), int((y1 + gap) // cell) + 1):
                grid.setdefault((gx, gy), []).append(i)
    for ids in grid.values():
        for a, i in enumerate(ids):
            ax0, ay0, ax1, ay1 = rects[i]
            for j in ids[a + 1:]:
                ri, rj = find(i), find(j)
                if ri == rj:
                    continue
                bx0, by0, bx1, by1 = rects[j]
                if ax0 - gap <= bx1 and bx0 - gap <= ax1 and ay0 - gap <= by1 and by0 - gap <= ay1:
                    parent[ri] = rj
    boxes = {}
    for i, r in enumerate(rects):
        k = find(i)
        if k in boxes:
            b = boxes[k]
            b[0], b[1], b[2], b[3] = min(b[0], r[0]), min(b[1], r[1]), max(b[2], r[2]), max(b[3], r[3])
        else:
            boxes[k] = list(r)
    return list(boxes.values())


def find_graphics(pdf: pymupdf.Document, min_mm: float = 3, max_mm: float = 60) -> list[Graphic]:
    """Every separate piece of artwork between min_mm and max_mm across, in reading order."""
    lo, hi = min_mm * PT_PER_MM, max_mm * PT_PER_MM
    out = []
    for page in pdf:
        trim = page.trimbox
        inside = lambda r: trim.contains(pymupdf.Point((r[0] + r[2]) / 2, (r[1] + r[3]) / 2))
        rects = []
        for dr in page.get_drawings():
            r = dr["rect"]
            if not r.is_empty and r.width <= hi and r.height <= hi and inside(r):
                rects.append([r.x0, r.y0, r.x1, r.y1])
        singles = [b for b in _cluster(rects, 1.2 * PT_PER_MM)
                   if max(b[2] - b[0], b[3] - b[1]) >= lo and min(b[2] - b[0], b[3] - b[1]) >= 1.5 * PT_PER_MM
                   and b[2] - b[0] <= hi and b[3] - b[1] <= hi]
        singles.sort(key=lambda b: (round(b[1] / 40), b[0]))
        out += [Graphic(page.number, tuple(b), "vector") for b in singles]
        for info in page.get_image_info():
            b = info["bbox"]
            if lo <= max(b[2] - b[0], b[3] - b[1]) <= hi and inside(b):
                out.append(Graphic(page.number, tuple(b), "image"))
        # marks drawn as separate pieces (the C and the E of CE): also offer close pairs
        near = 3 * PT_PER_MM
        for i, a in enumerate(singles):
            for b in singles[i + 1:]:
                gap_x = max(a[0], b[0]) - min(a[2], b[2])
                gap_y = max(a[1], b[1]) - min(a[3], b[3])
                u = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]
                if gap_x <= near and gap_y <= near and u[2] - u[0] <= hi and u[3] - u[1] <= hi:
                    out.append(Graphic(page.number, tuple(u), "group"))
    return out


# ------------------------------------------------------------ comparing shape
def _gray(pix: pymupdf.Pixmap) -> np.ndarray:
    if pix.alpha:  # transparent logo files: flatten onto white
        rgba = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n).astype(np.float32)
        alpha = rgba[..., -1:] / 255
        colour = rgba[..., :-1].mean(axis=2, keepdims=True)
        return (colour * alpha + 255 * (1 - alpha))[..., 0]
    arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n).astype(np.float32)
    return arr.mean(axis=2)


def _resize(mask: np.ndarray, h: int, w: int) -> np.ndarray:
    ys = np.clip(((np.arange(h) + 0.5) * mask.shape[0] / h).astype(int), 0, mask.shape[0] - 1)
    xs = np.clip(((np.arange(w) + 0.5) * mask.shape[1] / w).astype(int), 0, mask.shape[1] - 1)
    return mask[np.ix_(ys, xs)]


def _blur(a: np.ndarray) -> np.ndarray:
    p = np.pad(a, 1, mode="edge")
    return (p[:-2, :-2] + p[:-2, 1:-1] + p[:-2, 2:] + p[1:-1, :-2] + p[1:-1, 1:-1] + p[1:-1, 2:]
            + p[2:, :-2] + p[2:, 1:-1] + p[2:, 2:]) / 9


def shape_of(gray: np.ndarray) -> np.ndarray | None:
    """The outline as a soft mask SHAPE_H pixels tall, whatever its colour or background."""
    if gray.size == 0:
        return None
    border = np.concatenate([gray[0], gray[-1], gray[:, 0], gray[:, -1]])
    ink = np.abs(gray - np.median(border)) > 70
    rows, cols = np.flatnonzero(ink.any(axis=1)), np.flatnonzero(ink.any(axis=0))
    if len(rows) < 4 or len(cols) < 4:
        return None
    ink = ink[rows[0]:rows[-1] + 1, cols[0]:cols[-1] + 1].astype(np.float32)
    width = max(4, round(ink.shape[1] * SHAPE_H / ink.shape[0]))
    if width > SHAPE_H * 40:
        return None
    return _blur(_resize(ink, SHAPE_H, width))


def _corr(a: np.ndarray, b: np.ndarray) -> float:
    a, b = a - a.mean(), b - b.mean()
    denom = float(np.sqrt((a * a).sum() * (b * b).sum()))
    return float((a * b).sum() / denom) if denom else 0.0


def similarity(graphic: np.ndarray, logo: np.ndarray) -> tuple[float, float]:
    """(score 0-1, fraction of the graphic's width the logo occupies). The logo may
    sit inside a wider graphic, such as a mark with a heading set beside it."""
    wg, wl = graphic.shape[1], logo.shape[1]
    if abs(wg - wl) <= 0.18 * max(wg, wl):
        w = round((wg + wl) / 2)
        return _corr(_resize(graphic, SHAPE_H, w), _resize(logo, SHAPE_H, w)), 1.0
    if wg > wl:
        best = max(_corr(graphic[:, x:x + wl], logo) for x in range(0, wg - wl + 1, 2))
        return best, wl / wg
    return 0.0, 1.0


def render(page: pymupdf.Page, bbox, height_px: int = 220, pad: float = 0.0) -> pymupdf.Pixmap:
    rect = pymupdf.Rect(bbox) + (-pad, -pad, pad, pad)
    zoom = min(12.0, height_px / max(rect.height, 1))
    return page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=rect & page.rect, alpha=False)


# ------------------------------------------------------------------- library
class LogoLibrary:
    """A folder of approved logo files. The file name (without extension) is the
    logo's name. Optional logos.json beside them holds size rules, e.g.
    {"CE": {"min_height_mm": 5, "clear_space_mm": 1}}."""

    def __init__(self, folder: Path):
        self.folder = Path(folder)
        self.shapes: dict[str, np.ndarray] = {}
        self.rules: dict[str, dict] = {}
        self.problems: list[str] = []
        if not self.folder.is_dir():
            return
        for path in sorted(self.folder.iterdir()):
            if path.suffix.lower() not in LOGO_TYPES:
                continue
            try:
                with pymupdf.open(path, filetype="pdf" if path.suffix.lower() == ".ai" else None) as src:
                    page = src[0]
                    zoom = min(8.0, 400 / max(page.rect.height, 1))
                    shape = shape_of(_gray(page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=True)))
            except Exception:
                shape = None
            if shape is None:
                self.problems.append(f"{path.name} could not be read as a logo")
            else:
                self.shapes[path.stem] = shape
        rules = self.folder / "logos.json"
        if rules.is_file():
            try:
                self.rules = json.loads(rules.read_text(encoding="utf-8"))
            except ValueError:
                self.problems.append("logos.json is not valid JSON, so size rules were ignored")

    @property
    def names(self) -> list[str]:
        return sorted(self.shapes)

    def identify(self, pdf: pymupdf.Document, graphics: list[Graphic]) -> None:
        """Name each graphic that matches a library logo, keeping the best match."""
        if not self.shapes:
            return
        for g in graphics:
            shape = shape_of(_gray(render(pdf[g.page], g.bbox, pad=1.5)))
            if shape is None:
                continue
            for name, logo in self.shapes.items():
                score, share = similarity(shape, logo)
                if score > g.score and score >= SIMILAR:
                    g.name, g.score = name, score
                    g._share = share


def save_logo(pdf: pymupdf.Document, graphic: Graphic, folder: Path, name: str) -> Path:
    """Add a graphic from an approved artwork to the library as a PNG."""
    name = re.sub(r"[^\w .()+\-]", "_", name).strip(" .")
    if not name:
        raise ValueError("Give the logo a name.")
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{name}.png"
    render(pdf[graphic.page], graphic.bbox, height_px=400, pad=1.5).save(path)
    return path


# ------------------------------------------------------------------ barcodes
_QUIET = {"EAN13": (11, 7, 95), "UPCA": (9, 9, 95), "EAN8": (7, 7, 67)}


def read_barcodes(pdf: pymupdf.Document, dpi: int = 300) -> list[Barcode] | None:
    """Every barcode and QR code a scanner can read off the rendered page.
    None when the reader is not installed."""
    if zxingcpp is None:
        return None
    out = []
    for page in pdf:
        pix = page.get_pixmap(dpi=dpi, colorspace=pymupdf.csGRAY, alpha=False)
        img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width)
        scale = 72 / dpi
        for hit in zxingcpp.read_barcodes(img):
            pos = hit.position
            xs = [pos.top_left.x, pos.top_right.x, pos.bottom_right.x, pos.bottom_left.x]
            ys = [pos.top_left.y, pos.top_right.y, pos.bottom_right.y, pos.bottom_left.y]
            fmt = re.sub(r"[^A-Za-z0-9]", "", str(getattr(hit.format, "name", hit.format))).upper()
            fmt = fmt.replace("BARCODEFORMAT", "")
            text = hit.text
            if fmt == "EAN13" and text.startswith("0"):  # a UPC-A read as its EAN-13 twin
                fmt, text = "UPCA", text[1:]
            code = Barcode(page.number, (min(xs) * scale, min(ys) * scale, max(xs) * scale, max(ys) * scale), fmt, text)
            if fmt in _QUIET and max(xs) - min(xs) > (max(ys) - min(ys)) * 0.5:  # upright, not rotated
                left, right, modules = _QUIET[fmt]
                x0, x1, y0, y1 = int(min(xs)), int(max(xs)), int(min(ys)), int(max(ys))
                module = (x1 - x0) / modules
                rows = slice(max(0, y0 + (y1 - y0) // 4), max(1, y1 - (y1 - y0) // 4))
                lz = img[rows, max(0, int(x0 - left * module)):max(0, x0 - 1)]
                rz = img[rows, min(img.shape[1], x1 + 2):min(img.shape[1], int(x1 + right * module))]
                # a clear quiet zone is one flat tone: no bars, text or edges inside it
                code.quiet_ok = all(z.size > 0 and float(z.max()) - float(z.min()) < 60 for z in (lz, rz))
            out.append(code)
    return out

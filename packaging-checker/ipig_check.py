#!/usr/bin/env python3
"""IPIG / packaging artwork rules checker.

Reads the live text, fonts and page boxes of an exported artwork PDF and runs
deterministic checks. No AI, no OCR and no network access: the artwork never
leaves the machine this runs on.

  python ipig_check.py init  artwork.pdf -o product.json
  python ipig_check.py check artwork.pdf --config product.json \
        [--reference approved.pdf] [--master copy.xlsx copy.docx] [-o out_dir]

Output: <name>_report.xlsx (one row per finding, five fixed fields) and
<name>_annotated.pdf (findings boxed on the artwork).

The checker flags; it never approves. Human sign-off stays mandatory.
"""
from __future__ import annotations

import argparse
import difflib
import json
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path

import pymupdf

import codes
import graphics

try:
    from py3langid.langid import MODEL_FILE, LanguageIdentifier
except ImportError:  # language detection degrades to script-only
    LanguageIdentifier = None
try:
    import hanzidentifier
except ImportError:
    hanzidentifier = None

PASS, FAIL, MANUAL = "Pass", "Fail", "Check manually"
PT_PER_MM = 72 / 25.4

# code -> (English name, header as printed on artwork)
LANGUAGES = {
    "en": ("English", "ENGLISH"), "fr": ("French", "FRANÇAIS"), "es": ("Spanish", "ESPAÑOL"),
    "de": ("German", "DEUTSCH"), "it": ("Italian", "ITALIANO"), "pt": ("Portuguese", "PORTUGUÊS"),
    "pl": ("Polish", "POLSKI"), "ru": ("Russian", "РУССКИЙ"), "uk": ("Ukrainian", "УКРАЇНСЬКА"),
    "tr": ("Turkish", "TÜRKÇE"), "ja": ("Japanese", "日本語"), "ko": ("Korean", "한국어"),
    "zh-Hans": ("Simplified Chinese", "简体中文"), "zh-Hant": ("Traditional Chinese", "繁體中文"),
    "ar": ("Arabic", "عربي"), "he": ("Hebrew", "עברית"), "da": ("Danish", "DANSK"),
    "el": ("Greek", "ΕΛΛΗΝΙΚΑ"), "nl": ("Dutch", "NEDERLANDS"), "sv": ("Swedish", "SVENSKA"),
    "fi": ("Finnish", "SUOMI"), "no": ("Norwegian", "NORSK"), "cs": ("Czech", "ČEŠTINA"),
    "hu": ("Hungarian", "MAGYAR"), "ro": ("Romanian", "ROMÂNĂ"), "bg": ("Bulgarian", "БЪЛГАРСКИ"),
    "sk": ("Slovak", "SLOVENČINA"), "sl": ("Slovenian", "SLOVENŠČINA"), "hr": ("Croatian", "HRVATSKI"),
    "lt": ("Lithuanian", "LIETUVIŲ"), "lv": ("Latvian", "LATVIEŠU"), "et": ("Estonian", "EESTI"),
    "th": ("Thai", "ไทย"), "vi": ("Vietnamese", "TIẾNG VIỆT"), "id": ("Indonesian", "BAHASA INDONESIA"),
}
LATIN_LANGS = ["en", "fr", "es", "de", "it", "pt", "pl", "tr", "da", "nl", "sv", "fi", "no", "cs",
               "hu", "ro", "sk", "sl", "hr", "lt", "lv", "et", "vi", "id"]
CYRILLIC_LANGS = ["ru", "uk", "bg"]

DEFAULT_CONFIG = {
    "product_name": "",
    "panels_per_page": 0,
    "expected_languages": [],
    "expected_identifiers": [],
    "identifier_patterns": [r"\bR[ZC]\d{2}-\d{4,8}(?:-[A-Z0-9]{2,6})*\b"],
    "allowed_domains": [],
    "copyright_year": None,
    "min_font_pt": 4.0,
    "bleed_mm": 3.0,
    "safe_zone_mm": 3.0,
    "reference_substitutions": {},
    "required_logos": [],
}


# ----------------------------------------------------------------- data model
@dataclass
class Line:
    page: int
    bbox: tuple
    text: str
    font: str
    size: float
    block: int


@dataclass
class Block:
    page: int
    bbox: tuple
    text: str
    idx: int


@dataclass
class Finding:
    check: str
    result: str
    evidence: str
    confidence: int = 100
    page: int | None = None
    bbox: tuple | None = None
    ref: str = ""
    location: str = ""
    source: str = "Rules"


@dataclass
class Doc:
    path: Path
    pdf: pymupdf.Document
    lines: list = field(default_factory=list)
    blocks: list = field(default_factory=list)

    @property
    def flat(self) -> str:
        return squash("".join(b.text for b in self.blocks))


# ------------------------------------------------------------------- helpers
_QUOTES = str.maketrans({"’": "'", "‘": "'", "“": '"', "”": '"', "\u00a0": " ", "\u00ad": "",
                         "–": "-", "—": "-", "‐": "-", "‑": "-"})


_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\ufeff]")


def norm(text: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", text).translate(_QUOTES)).strip()


def squash(text: str) -> str:
    """Whitespace-free form, so line breaks and reflow never cause a mismatch."""
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text).translate(_QUOTES))


def script_of(ch: str) -> str | None:
    cp = ord(ch)
    if not ch.isalpha():
        return None
    if cp < 0x250 or 0x1E00 <= cp <= 0x1EFF:
        return "Latin"
    if 0x370 <= cp <= 0x3FF or 0x1F00 <= cp <= 0x1FFF:
        return "Greek"
    if 0x400 <= cp <= 0x52F:
        return "Cyrillic"
    if 0x590 <= cp <= 0x5FF:
        return "Hebrew"
    if 0x600 <= cp <= 0x6FF or 0x750 <= cp <= 0x77F or 0xFB50 <= cp <= 0xFDFF or 0xFE70 <= cp <= 0xFEFF:
        return "Arabic"
    if 0xE00 <= cp <= 0xE7F:
        return "Thai"
    if 0x3040 <= cp <= 0x30FF:
        return "Kana"
    if 0xAC00 <= cp <= 0xD7AF or 0x1100 <= cp <= 0x11FF:
        return "Hangul"
    if 0x4E00 <= cp <= 0x9FFF or 0x3400 <= cp <= 0x4DBF:
        return "Han"
    return None


_identifier = None


def detect_language(text: str) -> tuple[str | None, float]:
    """Return (language code, confidence 0-1). Script decides first; a statistical
    model only separates languages that share a script."""
    global _identifier
    scripts = Counter(s for s in map(script_of, text) if s)
    total = sum(scripts.values())
    if total < 12:
        return None, 0.0
    share = {s: n / total for s, n in scripts.items()}
    if share.get("Hangul", 0) > 0.2:
        return "ko", 0.99
    if share.get("Kana", 0) > 0.08:
        return "ja", 0.99
    if share.get("Han", 0) > 0.4:
        if hanzidentifier:
            kind = hanzidentifier.identify(text)
            if kind == hanzidentifier.SIMPLIFIED:
                return "zh-Hans", 0.95
            if kind == hanzidentifier.TRADITIONAL:
                return "zh-Hant", 0.95
            if kind == hanzidentifier.MIXED:
                return "zh-mixed", 0.9
        return "zh", 0.6
    for script, code in (("Arabic", "ar"), ("Hebrew", "he"), ("Greek", "el"), ("Thai", "th")):
        if share.get(script, 0) > 0.5:
            return code, 0.99
    top = scripts.most_common(1)[0][0]
    if top not in ("Latin", "Cyrillic") or LanguageIdentifier is None or total < 40:
        return None, 0.0
    if _identifier is None:
        _identifier = {}
    if top not in _identifier:
        make = getattr(LanguageIdentifier, "from_model_file", None) or LanguageIdentifier.from_pickled_model
        _identifier[top] = make(MODEL_FILE, norm_probs=True)
        _identifier[top].set_languages(LATIN_LANGS if top == "Latin" else CYRILLIC_LANGS)
    code, prob = _identifier[top].classify(text.lower())
    return code, float(prob)


def diff_snippet(old: str, new: str, width: int = 220) -> str:
    """Compact inline diff: [-removed-] {+added+} with a little context."""
    # whole words where the text has spaces, single characters where it does not (CJK)
    split = (lambda t: re.findall(r"\S+|\s+", t)) if old.count(" ") > len(old) / 25 else list
    a, b = split(old), split(new)
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    parts = []
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            seg = "".join(a[i1:i2])
            parts.append(seg if len(seg) <= 40 else seg[:18] + " … " + seg[-18:])
        else:
            if i2 > i1:
                parts.append(f"[-{''.join(a[i1:i2]).strip()}-] ")
            if j2 > j1:
                parts.append(f"{{+{''.join(b[j1:j2]).strip()}+}} ")
    out = "".join(parts)
    return out if len(out) <= width else out[:width] + " …"


def clip(text: str, n: int = 160) -> str:
    text = norm(text)
    return text if len(text) <= n else text[:n] + " …"


def closest(text: str, candidates: list[str]) -> tuple[int, float]:
    """Index and similarity of the candidate most like text."""
    best, best_ratio = -1, 0.0
    sm = difflib.SequenceMatcher(None, autojunk=False)
    sm.set_seq2(text)
    for i, cand in enumerate(candidates):
        if not cand or not 0.4 < len(cand) / max(len(text), 1) < 2.5:
            continue
        sm.set_seq1(cand)
        if sm.real_quick_ratio() <= best_ratio or sm.quick_ratio() <= best_ratio:
            continue
        ratio = sm.ratio()
        if ratio > best_ratio:
            best, best_ratio = i, ratio
    return best, best_ratio


# ---------------------------------------------------------------- extraction
def open_pdf(path: Path):
    """Open a PDF, turning the library's errors into ones a designer can act on."""
    try:
        pdf = pymupdf.open(path)
    except Exception:
        raise ValueError(f"{Path(path).name} could not be opened. It is empty, damaged or not a PDF; export it again.")
    if pdf.needs_pass:
        raise ValueError(f"{Path(path).name} is password-protected. Export it without a password.")
    if not pdf.is_pdf or len(pdf) == 0:
        raise ValueError(f"{Path(path).name} is not a PDF with pages in it.")
    return pdf


def load(path: Path) -> Doc:
    doc = Doc(path=path, pdf=open_pdf(path))
    for page in doc.pdf:
        data = page.get_text("dict", flags=pymupdf.TEXT_PRESERVE_WHITESPACE)
        trim = page.trimbox
        for raw in data["blocks"]:
            if raw.get("type") != 0:
                continue
            texts = []
            for ln in raw["lines"]:
                spans = [s for s in ln["spans"] if s["text"].strip()]
                if not spans:
                    continue
                text = _CONTROL.sub("", "".join(s["text"] for s in ln["spans"])).strip()
                cx, cy = (ln["bbox"][0] + ln["bbox"][2]) / 2, (ln["bbox"][1] + ln["bbox"][3]) / 2
                if not text or not trim.contains(pymupdf.Point(cx, cy)):
                    continue  # empty, or slug / printer-mark text outside the trim
                texts.append(text)
                doc.lines.append(Line(page.number, tuple(ln["bbox"]), text, spans[0]["font"],
                                      min(s["size"] for s in spans), len(doc.blocks)))
            if texts:
                doc.blocks.append(Block(page.number, tuple(raw["bbox"]), "\n".join(texts), len(doc.blocks)))
    return doc


class Locator:
    def __init__(self, doc: Doc, panels: int):
        self.doc, self.panels = doc, panels

    def trim(self, page_no: int) -> pymupdf.Rect:
        return self.doc.pdf[page_no].trimbox

    def folds(self, page_no: int) -> list[float]:
        t = self.trim(page_no)
        return [t.x0 + t.width * i / self.panels for i in range(1, self.panels)] if self.panels > 1 else []

    def describe(self, page_no: int | None, bbox: tuple | None) -> str:
        if page_no is None:
            return "Whole document"
        if not bbox:
            return f"Page {page_no + 1}"
        t = self.trim(page_no)
        cx, cy = (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2
        rows = ["top", "middle", "bottom"][min(2, max(0, int((cy - t.y0) / t.height * 3)))]
        if self.panels > 1:
            panel = min(self.panels, max(1, int((cx - t.x0) / t.width * self.panels) + 1))
            return f"Page {page_no + 1}, panel {panel} of {self.panels}, {rows}"
        return (f"Page {page_no + 1}, {rows} "
                f"({(cx - t.x0) / PT_PER_MM:.0f} mm from left, {(cy - t.y0) / PT_PER_MM:.0f} mm from top)")


# -------------------------------------------------------------------- checks
def check_preflight(doc: Doc, cfg: dict, loc: Locator) -> list[Finding]:
    out = []
    missing = sorted({f[3] for p in doc.pdf for f in p.get_fonts(full=True) if not f[1] or f[1] == "n/a"})
    out.append(Finding("Fonts embedded", FAIL if missing else PASS,
                       f"Not embedded: {', '.join(missing)}" if missing
                       else f"All {len({f[3] for p in doc.pdf for f in p.get_fonts()})} fonts embedded",
                       ref="A3.5.6"))

    want = cfg["bleed_mm"]
    for page in doc.pdf:
        t, b = page.trimbox, page.bleedbox
        got = min(t.x0 - b.x0, t.y0 - b.y0, b.x1 - t.x1, b.y1 - t.y1) / PT_PER_MM
        if want and got < want - 0.05:
            out.append(Finding("Bleed in exported PDF", FAIL,
                               f"Bleed box is {got:.1f} mm outside trim; {want:g} mm required. "
                               "Export with 'Use Document Bleed Settings' ticked.",
                               page=page.number, ref="A3.5.1"))
        elif want:
            out.append(Finding("Bleed in exported PDF", PASS, f"{got:.1f} mm bleed", page=page.number, ref="A3.5.1"))

        low = []
        for info in page.get_image_info():
            w_in = (info["bbox"][2] - info["bbox"][0]) / 72
            if w_in > 0 and info["width"] / w_in < 295:
                low.append((info["width"] / w_in, info["bbox"]))
        for ppi, bbox in low:
            out.append(Finding("Image resolution", FAIL, f"Placed image is {ppi:.0f} ppi (300 ppi minimum)",
                               page=page.number, bbox=bbox, ref="A3.5.5"))
        if not low:
            n = len(page.get_image_info())
            out.append(Finding("Image resolution", PASS,
                               f"{n} raster image(s), all at 300 ppi or above" if n else "No raster images (all vector)",
                               page=page.number, ref="A3.5.5"))

    small = [ln for ln in doc.lines if ln.size < cfg["min_font_pt"] - 0.01]
    for page_no in sorted({ln.page for ln in small}):
        hits = [ln for ln in small if ln.page == page_no]
        worst = min(hits, key=lambda ln: ln.size)
        out.append(Finding("Minimum text size", MANUAL,
                           f"{len(hits)} line(s) below {cfg['min_font_pt']:g} pt; smallest {worst.size:.1f} pt: "
                           f"\"{clip(worst.text, 60)}\"", 80, page_no, worst.bbox, "A3.5"))
    if not small:
        out.append(Finding("Minimum text size", PASS,
                           f"Smallest text is {min(ln.size for ln in doc.lines):.1f} pt "
                           f"(limit {cfg['min_font_pt']:g} pt)", ref="A3.5"))

    safe = cfg["safe_zone_mm"] * PT_PER_MM
    edge, fold = [], []
    for ln in doc.lines:
        t = loc.trim(ln.page)
        x0, y0, x1, y1 = ln.bbox
        if min(x0 - t.x0, y0 - t.y0, t.x1 - x1, t.y1 - y1) < safe - 0.5:
            edge.append(ln)
        elif any(x0 < f - 1 and x1 > f + 1 for f in loc.folds(ln.page)):
            fold.append(ln)
    for ln in edge:
        out.append(Finding("Safe zone at trim edge", MANUAL,
                           f"Text within {cfg['safe_zone_mm']:g} mm of trim: \"{clip(ln.text, 60)}\"",
                           85, ln.page, ln.bbox, "A3.5.2"))
    for ln in fold:
        out.append(Finding("Text across a fold", MANUAL, f"Line runs across a panel fold: \"{clip(ln.text, 60)}\"",
                           85, ln.page, ln.bbox, "A3.5.2"))
    if not edge and not fold:
        out.append(Finding("Safe zone and folds", PASS, "No text near the trim edge or across a fold", ref="A3.5.2"))
    return out


def find_headers(doc: Doc) -> list[tuple[Line, str, str]]:
    """Language header lines as (line, language code, exact expected header)."""
    known = {squash(h).casefold(): (code, h) for code, (_, h) in LANGUAGES.items()}
    found = []
    for ln in doc.lines:
        key = squash(ln.text).casefold()
        if not 2 <= len(key) <= 18 or re.search(r"\d", key):
            continue
        if key in known:
            found.append((ln, *known[key]))
            continue
        if len(key) <= 4:
            continue
        match = difflib.get_close_matches(key, list(known), n=1, cutoff=0.84)
        if match:
            found.append((ln, *known[match[0]]))
    return found


def sections(doc: Doc, headers) -> list[tuple[Line, str, list[Line]]]:
    """Lines directly under each language header, in the same column, up to the
    next header or a clear gap. Deliberately conservative: it only has to be
    right about what sits immediately below a header."""
    header_ids = {id(h[0]) for h in headers}
    by_page = defaultdict(list)
    for ln in doc.lines:
        by_page[ln.page].append(ln)
    out = []
    for head, code, _ in headers:
        rtl = code in ("ar", "he")
        anchor = head.bbox[2] if rtl else head.bbox[0]
        column = sorted((ln for ln in by_page[head.page]
                         if abs((ln.bbox[2] if rtl else ln.bbox[0]) - anchor) <= 8 and ln.bbox[1] > head.bbox[1]),
                        key=lambda ln: ln.bbox[1])
        body, last_y = [], head.bbox[3]
        for ln in column:
            if id(ln) in header_ids or ln.bbox[1] - last_y > 14:
                break
            body.append(ln)
            last_y = ln.bbox[3]
        out.append((head, code, body))
    return out


def check_languages(doc: Doc, cfg: dict) -> list[Finding]:
    out = []
    headers = find_headers(doc)

    # which languages are actually on the artwork
    seen = defaultdict(int)
    unreadable = defaultdict(list)
    for blk in doc.blocks:
        code, prob = detect_language(blk.text)
        if code and prob >= 0.9:
            seen[code] += sum(1 for c in blk.text if c.isalpha())
        if "\ufffd" in blk.text:
            unreadable[blk.page].append(blk)
        if hanzidentifier and code and code.startswith("zh"):
            # a few characters of one Chinese variant inside a block of the other
            kind_of = lambda c: hanzidentifier.identify(c) if script_of(c) == "Han" else None
            simp = sum(kind_of(c) == hanzidentifier.SIMPLIFIED for c in blk.text)
            trad = sum(kind_of(c) == hanzidentifier.TRADITIONAL for c in blk.text)
            if simp and trad and min(simp, trad) <= 0.15 * (simp + trad):
                odd, kind, rest = (hanzidentifier.SIMPLIFIED, "Simplified", "Traditional") if simp < trad \
                    else (hanzidentifier.TRADITIONAL, "Traditional", "Simplified")
                for ln in (l for l in doc.lines if l.block == blk.idx):
                    few = [c for c in ln.text if kind_of(c) == odd]
                    if few:
                        out.append(Finding("Mixed Simplified / Traditional Chinese", MANUAL,
                                           f"{kind} character(s) {' '.join(few)} in {rest} Chinese text: "
                                           f"\"{clip(ln.text, 60)}\"", 85, ln.page, ln.bbox, "A3.3.2"))
    for _, code, _ in headers:
        seen[code] += 200
    present = {c for c, n in seen.items() if n >= 150 and c in LANGUAGES}
    expected = set(cfg["expected_languages"])
    name = lambda c: LANGUAGES.get(c, (c,))[0]
    if expected:
        for code in sorted(expected - present):
            out.append(Finding("Required language present", FAIL, f"{name(code)} ({code}) not found on the artwork",
                               ref="A3.3.1"))
        for code in sorted(present - expected):
            out.append(Finding("Unexpected language", MANUAL,
                               f"{name(code)} ({code}) is on the artwork but not in the expected list", 85,
                               ref="A3.3.2"))
        if expected <= present:
            out.append(Finding("Required language present", PASS,
                               f"All {len(expected)} expected languages found", ref="A3.3.1"))
    else:
        out.append(Finding("Languages detected", MANUAL,
                           "No expected_languages in config. Found: " + ", ".join(sorted(map(name, present))),
                           ref="A3.3.1"))

    # header spelling and mixed alphabets
    flagged = set()
    for ln, code, exact in headers:
        got = norm(ln.text)
        if squash(got).casefold() != squash(exact).casefold():
            flagged.add(id(ln))
            odd = [c for c in got if script_of(c) and script_of(c) != script_of(exact[0])]
            out.append(Finding("Language header spelling", FAIL,
                               f"Header reads \"{got}\"; expected \"{exact}\""
                               + (f" (look-alike letter from another alphabet: {' '.join(odd)})" if odd else ""),
                               100, ln.page, ln.bbox, "A3.3"))
    for ln in doc.lines:
        if id(ln) in flagged:
            continue
        for word in re.findall(r"[^\W\d_]+", ln.text):
            kinds = {script_of(c) for c in word} - {None}
            if "Latin" in kinds and kinds & {"Cyrillic", "Greek"} and len(word) > 2:
                other = (kinds - {"Latin"}).pop()
                odd = [c for c in word if script_of(c) == ("Latin" if sum(script_of(x) == other for x in word)
                                                           > len(word) / 2 else other)]
                out.append(Finding("Mixed alphabets in one word", FAIL,
                                   f"\"{word}\" mixes Latin and {other} letters "
                                   f"(look-alike character{'s' if len(odd) > 1 else ''}: {' '.join(odd)})",
                                   100, ln.page, ln.bbox, "A3.3.4"))

    # what sits under each header
    secs = sections(doc, headers)
    owner = {}
    for head, code, body in secs:
        text = " ".join(ln.text for ln in body)
        got, prob = detect_language(text)
        base = lambda c: (c or "").split("-")[0]
        if got and prob >= 0.95 and base(got) != base(code) and len(squash(text)) >= 80:
            out.append(Finding("Language under header", MANUAL,
                               f"Text under the {name(code)} header reads as {name(got)}: \"{clip(text, 90)}\"",
                               int(prob * 100) - 10, head.page, body[0].bbox, "A3.3.2"))
        for ln in body:
            key = squash(ln.text).casefold()
            words = norm(ln.text).split()
            if (len(words) < 2 or len(key) < 12 or re.search(r"\d|\.com|www|@", key)
                    or (cfg["product_name"] and squash(cfg["product_name"]).casefold() in key)):
                continue
            if key in owner and owner[key][0] != code:
                first_code, first_ln = owner[key]
                # the same wording under two languages: one of them is a paste-over
                guess, _ = detect_language(ln.text + " " + ln.text + " " + ln.text)
                wrong = ln if guess != code else first_ln
                out.append(Finding("Same text under two languages", FAIL,
                                   f"\"{norm(ln.text)}\" appears under both {name(first_code)} and {name(code)}",
                                   100, wrong.page, wrong.bbox, "A3.3.2"))
            else:
                owner.setdefault(key, (code, ln))

    for page_no, blks in unreadable.items():
        out.append(Finding("Text not machine-readable", MANUAL,
                           f"{len(blks)} block(s) contain characters the PDF cannot map back to text "
                           "(common with Arabic fonts). These blocks were NOT checked; proofread by eye.",
                           50, page_no, blks[0].bbox, "A3.3.4"))
    return out


def check_copy(doc: Doc, cfg: dict) -> list[Finding]:
    out = []
    # identifiers (model / product codes)
    hits = defaultdict(list)
    for ln in doc.lines:
        for pat in cfg["identifier_patterns"]:
            for m in re.finditer(pat, ln.text):
                hits[m.group(0)].append(ln)
    expected = cfg["expected_identifiers"]
    for ident in expected:
        if ident in hits:
            out.append(Finding("Product / model code", PASS, f"{ident} appears {len(hits[ident])} time(s)", ref="A3.2.2"))
        else:
            out.append(Finding("Product / model code", FAIL, f"{ident} not found anywhere on the artwork", ref="A3.2.2"))
    for ident, lines in hits.items():
        if expected and ident not in expected:
            near = difflib.get_close_matches(ident, expected, n=1, cutoff=0.6)
            for ln in lines:
                out.append(Finding("Product / model code", FAIL,
                                   f"{ident} is not in the expected list"
                                   + (f" (closest: {near[0]})" if near else "") + f": \"{clip(ln.text, 70)}\"",
                                   100, ln.page, ln.bbox, "A3.2.2"))
    if not expected:
        out.append(Finding("Product / model code", MANUAL,
                           "No expected_identifiers in config. Found: "
                           + ", ".join(f"{k} ×{len(v)}" for k, v in sorted(hits.items())), ref="A3.2.2"))

    # product name casing
    pname = cfg["product_name"]
    if pname:
        pat = re.compile(r"\s*".join(map(re.escape, pname.split())), re.I)
        count = 0
        for ln in doc.lines:
            for m in pat.finditer(ln.text):
                count += 1
                got = norm(m.group(0))
                if got not in (pname, pname.upper()):
                    out.append(Finding("Product name consistency", FAIL, f"\"{got}\" should read \"{pname}\"",
                                       100, ln.page, ln.bbox, "A3.4.2"))
        out.append(Finding("Product name consistency", PASS if count else FAIL,
                           f"\"{pname}\" appears {count} time(s) in live text", ref="A3.4.2"))

    # domains
    allowed = [d.lower() for d in cfg["allowed_domains"]]
    domains = defaultdict(list)
    for ln in doc.lines:
        for m in re.finditer(r"\b((?:[a-z0-9-]+\.)+(?:com|net|org|io|gg|co|cn|eu|de|uk|jp|kr|tw|sg|ly|me))\b(/[\w./-]*)?",
                             ln.text, re.I):
            domains[m.group(1).lower()].append(ln)
    for dom, lines in sorted(domains.items()):
        if allowed and not any(dom == a or dom.endswith("." + a) for a in allowed):
            out.append(Finding("Web address", MANUAL, f"{dom} is not in allowed_domains: \"{clip(lines[0].text, 70)}\"",
                               85, lines[0].page, lines[0].bbox, "A3.4"))
    if domains:
        out.append(Finding("Web address", PASS if allowed else MANUAL,
                           f"{len(domains)} domain(s): " + ", ".join(sorted(domains)), ref="A3.4"))

    # copyright year
    years = [(m.group(1), ln) for ln in doc.lines
             for m in re.finditer(r"(?:©|\(c\)|Copyright)\s*(20\d{2})", ln.text, re.I)]
    for year, ln in years:
        want = cfg["copyright_year"]
        if want and int(year) != int(want):
            out.append(Finding("Copyright year", FAIL, f"Reads © {year}; config expects {want}", 100, ln.page, ln.bbox, "A3.4"))
        else:
            out.append(Finding("Copyright year", PASS if want else MANUAL,
                               f"© {year}" + ("" if want else " (no copyright_year in config to compare against)"),
                               100, ln.page, ln.bbox, "A3.4"))

    # repeated words and phrases
    for blk in doc.blocks:
        text = norm(blk.text)
        if detect_language(text)[0] in ("ja", "ko", "zh", "zh-Hans", "zh-Hant", "zh-mixed", "th"):
            continue
        toks = re.findall(r"\w+(?:['’.,-]\w+)*", text)
        low = [t.casefold() for t in toks]
        found = None
        for n in (4, 3, 2):
            for i in range(len(low) - 2 * n + 1):
                gram = low[i:i + n]
                if sum(map(len, gram)) < 9:
                    continue
                for gap in (0, 1):
                    if low[i + n + gap:i + 2 * n + gap] == gram:
                        found = " ".join(toks[i:i + 2 * n + gap])
                        break
                if found:
                    break
            if found:
                break
        if not found:
            # a doubled word only counts when nothing but a space separates the two
            for line in blk.text.splitlines():
                m = re.search(r"\b([^\W\d_]{3,}) \1\b", line)
                if m:
                    found = m.group(0)
                    break
        if found:
            out.append(Finding("Repeated word or phrase", MANUAL, f"\"{found}\" in: \"{clip(text, 110)}\"",
                               80, blk.page, blk.bbox, "A3.4.1"))
    return out


def check_reference(doc: Doc, ref: Doc, cfg: dict) -> list[Finding]:
    out = []
    subs = cfg["reference_substitutions"]

    def apply(text: str) -> str:
        for old, new in subs.items():
            text = text.replace(old, new)
        return text

    ref_blocks = [squash(apply(b.text)) for b in ref.blocks]
    ref_flat = "".join(ref_blocks)
    new_blocks = [squash(b.text) for b in doc.blocks]
    new_flat = "".join(new_blocks)
    same, paired = 0, set()
    for blk, sq in zip(doc.blocks, new_blocks):
        if len(sq) < 6 or sq in ref_flat:
            same += 1
            continue
        idx, ratio = closest(sq, ref_blocks)
        if ratio >= 0.6:
            paired.add(idx)
            out.append(Finding("Changed vs approved reference", MANUAL,
                               diff_snippet(norm(apply(ref.blocks[idx].text)), norm(blk.text)),
                               100, blk.page, blk.bbox, "A3.3.5"))
        else:
            out.append(Finding("New text not in approved reference", MANUAL, clip(blk.text, 200),
                               100, blk.page, blk.bbox, "A3.3.5"))
    for i, sq in enumerate(ref_blocks):
        if len(sq) >= 6 and sq not in new_flat and i not in paired:
            out.append(Finding("Text removed vs approved reference", MANUAL,
                               f"On reference page {ref.blocks[i].page + 1}: {clip(apply(ref.blocks[i].text), 200)}",
                               100, ref="A3.3.5"))
    out.append(Finding("Comparison with approved reference", PASS if len(out) == 0 else MANUAL,
                       f"{same} of {len(doc.blocks)} text blocks identical to {ref.path.name}"
                       + (f" after {len(subs)} substitution(s)" if subs else "")
                       + (f"; {len(out)} difference(s) listed" if out else ""), ref="A3.3.5"))
    return out


def read_master(path: Path) -> list[tuple[str, str]]:
    """(label, text) for every piece of approved copy in a Word or Excel file."""
    try:
        return _read_master(path)
    except ValueError:
        raise
    except PermissionError:
        raise ValueError(f"{path.name} is locked by another program. Close it in Word or Excel and try again.")
    except Exception:
        raise ValueError(f"{path.name} could not be read. Old .doc / .xls files and password-protected files are not "
                         "supported: save it as .docx or .xlsx without a password.")


def _read_master(path: Path) -> list[tuple[str, str]]:
    items = []
    if path.suffix.lower() in (".xlsx", ".xlsm"):
        import openpyxl
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        for ws in wb.worksheets:
            heads = {}
            for r, row in enumerate(ws.iter_rows(values_only=True), 1):
                for c, val in enumerate(row, 1):
                    if not isinstance(val, str) or not val.strip():
                        continue
                    if r == 1:
                        heads[c] = val.strip()
                    col = openpyxl.utils.get_column_letter(c)
                    label = f"{path.name} › {ws.title}!{col}{r}" + (f" ({heads[c]})" if c in heads and r > 1 else "")
                    items += [(label, part) for part in val.splitlines() if part.strip()]
    elif path.suffix.lower() == ".docx":
        import docx
        d = docx.Document(str(path))
        for i, p in enumerate(d.paragraphs, 1):
            if p.text.strip():
                items.append((f"{path.name} › paragraph {i}", p.text))
        for t, table in enumerate(d.tables, 1):
            for r, row in enumerate(table.rows, 1):
                for c, cell in enumerate(row.cells, 1):
                    items += [(f"{path.name} › table {t} row {r} col {c}", part)
                              for part in cell.text.splitlines() if part.strip()]
    else:
        raise ValueError(f"Master file must be .xlsx or .docx: {path.name}")
    seen, unique = set(), []
    for label, text in items:
        if squash(text) not in seen:
            seen.add(squash(text))
            unique.append((label, text))
    return unique


def check_master(doc: Doc, masters: list[Path], min_chars: int) -> list[Finding]:
    out = []
    flat = doc.flat
    flat_fold = flat.casefold()
    blocks = [squash(b.text) for b in doc.blocks]
    for path in masters:
        items = [(lab, txt) for lab, txt in read_master(path) if len(squash(txt)) >= min_chars]
        ok = 0
        for label, text in items:
            sq = squash(text)
            if sq in flat:
                ok += 1
                continue
            if sq.casefold() in flat_fold:
                out.append(Finding("Copy matches approved master", MANUAL,
                                   f"Wording matches but capitalisation differs (may be an all-caps style). "
                                   f"Master ({label}): \"{clip(text, 120)}\"", 85, ref="A3.3.5"))
                continue
            idx, ratio = closest(sq, blocks)
            if ratio >= 0.6:
                blk = doc.blocks[idx]
                out.append(Finding("Copy matches approved master", FAIL,
                                   f"Differs from master ({label}): {diff_snippet(norm(text), norm(blk.text))}",
                                   100, blk.page, blk.bbox, "A3.3.5"))
            else:
                out.append(Finding("Copy matches approved master", FAIL,
                                   f"Master text not found on artwork ({label}): \"{clip(text, 140)}\"",
                                   ref="A3.3.5"))
        out.append(Finding("Copy matches approved master", PASS if ok == len(items) else MANUAL,
                           f"{ok} of {len(items)} master strings from {path.name} found word-for-word",
                           ref="A3.3.5"))
    return out


def check_logos(doc: Doc, cfg: dict, library: "graphics.LogoLibrary | None", found: list) -> list[Finding]:
    """Regulatory and brand marks against the approved logo library, by shape."""
    out = []
    shown = [g for g in found if g.kind != "group"]
    if library is None or not library.names:
        out.append(Finding("Logos and marks", MANUAL,
                           f"{len(shown)} graphics found on the artwork, but the logo library is empty, so none "
                           "could be identified. Add approved logos to the library, or check them by eye / with the AI pack.",
                           50, ref="A3.1"))
        return out
    for problem in library.problems:
        out.append(Finding("Logo library", MANUAL, problem, 80, ref="A3.1.8"))
    library.identify(doc.pdf, found)
    required = cfg["required_logos"]
    for name in required:
        if name not in library.shapes:
            out.append(Finding("Required logo present", MANUAL,
                               f"\"{name}\" is required but there is no file of that name in the logo library", 80, ref="A3.1.1"))
            continue
        hits = sorted((g for g in found if g.name == name), key=lambda g: -g.score)
        sure = [g for g in hits if g.score >= graphics.MATCH]
        if sure:
            # a mark and the pair it belongs to are the same sighting: count each place once
            places = []
            for g in sure:
                if not any(pymupdf.Rect(g.bbox).intersects(pymupdf.Rect(o.bbox)) and g.page == o.page for o in places):
                    places.append(g)
            best = places[0]
            out.append(Finding("Required logo present", PASS,
                               f"{name}: found {len(places)} time(s), {best.score:.0%} match to the approved file",
                               100, best.page, best.bbox, "A3.1.1"))
            rule = library.rules.get(name, {})
            for g in places:
                height = (g.bbox[3] - g.bbox[1]) / PT_PER_MM
                if rule.get("min_height_mm") and height < rule["min_height_mm"] - 0.05:
                    out.append(Finding("Logo minimum size", FAIL,
                                       f"{name} is {height:.1f} mm tall; minimum is {rule['min_height_mm']:g} mm",
                                       100, g.page, g.bbox, "A3.1.3"))
                elif rule.get("min_height_mm"):
                    out.append(Finding("Logo minimum size", PASS,
                                       f"{name} is {height:.1f} mm tall (minimum {rule['min_height_mm']:g} mm)",
                                       100, g.page, g.bbox, "A3.1.3"))
                space = rule.get("clear_space_mm")
                if space and getattr(g, "_share", 1) > 0.9:
                    box = pymupdf.Rect(g.bbox) + (-space * PT_PER_MM,) * 2 + (space * PT_PER_MM,) * 2
                    crowd = [ln for ln in doc.lines if ln.page == g.page and box.intersects(pymupdf.Rect(ln.bbox))
                             and not pymupdf.Rect(g.bbox).contains(pymupdf.Rect(ln.bbox))]
                    if crowd:
                        out.append(Finding("Logo clear space", MANUAL,
                                           f"Text within {space:g} mm of {name}: \"{clip(crowd[0].text, 50)}\"",
                                           85, g.page, g.bbox, "A3.1.3"))
        elif hits:
            g = hits[0]
            out.append(Finding("Required logo present", MANUAL,
                               f"{name}: no exact match, but a graphic is {g.score:.0%} similar. It may be a different "
                               "version, distorted, or a look-alike mark.", int(g.score * 100), g.page, g.bbox, "A3.1.2"))
        else:
            out.append(Finding("Required logo present", FAIL, f"{name} was not found on the artwork", 90, ref="A3.1.1"))
    if required:
        extra = sorted({g.name for g in found if g.name and g.score >= graphics.MATCH} - set(required))
        for name in extra:
            g = max((g for g in found if g.name == name), key=lambda g: g.score)
            out.append(Finding("Logo not in the required list", MANUAL,
                               f"{name} is on the artwork but is not required for this product", 85, g.page, g.bbox, "A3.1.1"))
    else:
        seen = sorted({g.name for g in found if g.name and g.score >= graphics.MATCH})
        out.append(Finding("Logos and marks", MANUAL,
                           "No required logos chosen in the product details. Library logos found: "
                           + (", ".join(seen) or "none"), 80, ref="A3.1.1"))
    return out


def check_barcodes(doc: Doc, cfg: dict, barcodes: list | None, master: tuple | None, master_name: str = "") -> list[Finding]:
    """Barcodes and QR codes as a scanner reads them, the numbers printed on the
    artwork, and both against the product-code master."""
    out = []
    if barcodes is None:
        out.append(Finding("Barcodes and QR codes", MANUAL,
                           "The barcode reader is not installed, so barcodes and QR codes were not read. "
                           "Run the installer again.", 50, ref="A3.2.4"))
        barcodes = []
    printed = codes.printed_numbers(doc.lines)
    linear = [b for b in barcodes if b.format in ("EAN13", "UPCA", "EAN8", "UPCE", "ITF14", "ITF")]
    allowed = [d.lower() for d in cfg["allowed_domains"]]

    for b in barcodes:
        if b in linear:
            continue
        m = re.match(r"https?://([^/?#]+)", b.text, re.I)
        if m:
            host = m.group(1).lower()
            ok = any(host == a or host.endswith("." + a) for a in allowed)
            out.append(Finding("QR code destination", PASS if ok else MANUAL,
                               f"{b.format} opens {b.text}" + ("" if ok else f" ({host} is not in the allowed web domains)"),
                               100 if ok else 85, b.page, b.bbox, "A3.4"))
        else:
            out.append(Finding("QR code destination", MANUAL, f"{b.format} contains: {clip(b.text, 120)}",
                               85, b.page, b.bbox, "A3.4"))

    on_art = {}  # number -> (page, bbox) of where it is, bars first
    for b in linear:
        on_art.setdefault(b.text, (b.page, b.bbox))
        if codes.forms(b.text) & set(printed):
            out.append(Finding("Barcode matches printed number", PASS,
                               f"{b.format} bars and the printed digits both read {b.text}", 100, b.page, b.bbox, "A3.2.5"))
        else:
            near = difflib.get_close_matches(b.text, list(printed), n=1, cutoff=0.7)
            out.append(Finding("Barcode matches printed number", FAIL,
                               f"The bars encode {b.text}, but "
                               + (f"the printed number reads {near[0]}" if near else "that number is not printed on the artwork"),
                               100, b.page, b.bbox, "A3.2.5"))
        if b.format in ("EAN13", "UPCA"):
            width = (b.bbox[2] - b.bbox[0]) / PT_PER_MM
            mag = width / codes.EAN13_NOMINAL_MM
            if mag < codes.MIN_MAGNIFICATION - 0.02:
                out.append(Finding("Barcode size", FAIL,
                                   f"{b.format} is {width:.1f} mm wide, {mag:.0%} of nominal. Minimum is "
                                   f"{codes.MIN_MAGNIFICATION:.0%} ({codes.EAN13_NOMINAL_MM * codes.MIN_MAGNIFICATION:.1f} mm).",
                                   95, b.page, b.bbox, "A3.2.4"))
            else:
                out.append(Finding("Barcode size", PASS, f"{b.format} is {width:.1f} mm wide, {mag:.0%} of nominal",
                                   100, b.page, b.bbox, "A3.2.4"))
        if b.quiet_ok is False:
            out.append(Finding("Barcode quiet zone", MANUAL,
                               f"Something sits inside the clear margin beside the {b.format} barcode", 80, b.page, b.bbox, "A3.2.4"))
    for number, lines in printed.items():
        if codes.valid_gtin(number):
            on_art.setdefault(number, (lines[0].page, lines[0].bbox))

    if master is None:
        for number, lines in printed.items():
            if not codes.valid_gtin(number) and len(number) in (12, 13):
                out.append(Finding("Printed EAN / UPC check digit", MANUAL,
                                   f"{number} looks like an EAN / UPC but fails its check digit "
                                   f"(last digit would be {codes.check_digit(number[:-1])})", 80, lines[0].page, lines[0].bbox, "A3.2.1"))
        return out

    rows, problems = master
    for problem in problems[:25]:
        out.append(Finding("Product-code master file", FAIL, f"{master_name}: {problem}", 100, ref="A3.2.1"))
    flat = doc.flat.casefold()
    mine = [r for r in rows if squash(r["product_code"]).casefold() in flat]
    owner = {}
    for r in rows:
        for kind in ("ean", "upc"):
            if codes.valid_gtin(r[kind]):
                owner.setdefault(r[kind], []).append(r)
    all_codes = list(owner)
    if not mine:
        out.append(Finding("Product code against master", MANUAL,
                           f"None of the {len(rows)} product codes in {master_name} appear on this artwork", 85, ref="A3.2.2"))
    if not on_art and not any(len(n) in (11, 12, 13) for n in printed):
        if mine:
            out.append(Finding("Product code against master", PASS,
                               "Product code(s) on the artwork are in the master: "
                               + ", ".join(r["product_code"] for r in mine) + ". No EAN / UPC is printed on this artwork.",
                               ref="A3.2.2"))
        return out
    art_forms = {form: pos for number, pos in on_art.items() for form in codes.forms(number)}
    for r in mine:
        has_one = any(codes.valid_gtin(r[k]) and r[k] in art_forms for k in ("ean", "upc"))
        for kind in ("ean", "upc"):
            code = r[kind]
            if not codes.valid_gtin(code):
                continue
            if code in art_forms:
                page, bbox = art_forms[code]
                out.append(Finding(f"{kind.upper()} against master", PASS, f"{r['product_code']}: {kind.upper()} {code} is on the artwork",
                                   100, page, bbox, "A3.2.2"))
            elif code.lstrip("0") != code and code.lstrip("0") in printed:
                ln = printed[code.lstrip("0")][0]
                out.append(Finding(f"{kind.upper()} against master", FAIL,
                                   f"{r['product_code']}: printed as {code.lstrip('0')}; the leading zero of {code} is missing",
                                   100, ln.page, ln.bbox, "A3.2.3"))
            elif has_one:
                out.append(Finding(f"{kind.upper()} against master", MANUAL,
                                   f"{r['product_code']}: the master also lists {kind.upper()} {code}, which is not on this artwork. "
                                   "Fine if this version carries only one of the two.", 85, ref="A3.2.2"))
            else:
                out.append(Finding(f"{kind.upper()} against master", FAIL,
                                   f"{r['product_code']}: {kind.upper()} {code} from the master is not on the artwork", 100, ref="A3.2.2"))
        if r["description"]:
            ok = squash(r["description"]).casefold() in flat
            out.append(Finding("Description against master", PASS if ok else MANUAL,
                               f"{r['product_code']}: \"{clip(r['description'], 90)}\" " + ("is on the artwork" if ok else "was not found word-for-word"),
                               100 if ok else 85, ref="A3.2.2"))
    mine_codes = {r["product_code"] for r in mine}
    done = set()
    for number, (page, bbox) in on_art.items():
        if codes.forms(number) & done:
            continue
        done |= codes.forms(number)
        owners = next((owner[f] for f in codes.forms(number) if f in owner), None)
        if owners and not mine_codes & {o["product_code"] for o in owners}:
            out.append(Finding("Barcode belongs to this product", FAIL,
                               f"{number} belongs to {owners[0]['product_code']} in the master, not to this artwork's product",
                               100, page, bbox, "A3.2.5"))
        elif not owners:
            near = difflib.get_close_matches(number, all_codes, n=1, cutoff=0.8)
            out.append(Finding("Barcode belongs to this product", FAIL,
                               f"{number} is not in the master"
                               + (f". Closest is {near[0]} ({owner[near[0]][0]['product_code']})" if near else ""),
                               100, page, bbox, "A3.2.2"))
    for number, lines in printed.items():
        if not codes.valid_gtin(number) and len(number) in (12, 13) and number not in art_forms:
            near = difflib.get_close_matches(number, all_codes, n=1, cutoff=0.8)
            out.append(Finding("Printed EAN / UPC check digit", FAIL if near else MANUAL,
                               f"{number} fails its check digit" + (f". The master has {near[0]}" if near else ""),
                               100 if near else 80, lines[0].page, lines[0].bbox, "A3.2.1"))
    return out


# -------------------------------------------------------------------- output
ORDER = {FAIL: 0, MANUAL: 1, PASS: 2}
FILL = {FAIL: "F8CBAD", MANUAL: "FFE699", PASS: "C6E0B4"}
NOTE = ("Rules check of the PDF's live text, vector graphics and barcodes, plus any AI findings pasted in (marked AI). "
        "It does not judge colour, Pantone, CMF or dielines. A logo match is by shape only. It flags; it does not "
        "approve. Human sign-off stays mandatory.")
HEAD = ["#", "Check", "Result", "Location", "Confidence", "Evidence", "Source", "Requirement"]


def sort_findings(findings: list[Finding]) -> list[Finding]:
    return sorted(findings, key=lambda f: (ORDER[f.result], f.page if f.page is not None else -1, f.check))


def _findings_sheet(ws, rows: list[list], result_col: int) -> None:
    from openpyxl.styles import Alignment, Font, PatternFill
    for r, row in enumerate(rows, 2):
        ws.append(row)
        ws.cell(row=r, column=result_col).fill = PatternFill("solid", fgColor=FILL[row[result_col - 1]])
        ws.cell(row=r, column=result_col + 2).number_format = "0%"
        ws.cell(row=r, column=result_col + 3).alignment = Alignment(wrap_text=True, vertical="top")
    for cell in ws[1]:
        cell.font = Font(bold=True)
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions


def _summary_sheet(wb, rows: list[tuple]) -> None:
    from openpyxl.styles import Alignment, Font
    sm = wb.create_sheet("Summary", 0)
    for row in rows:
        sm.append(row)
    sm.column_dimensions["A"].width = 34
    for col in "BCDE":
        sm.column_dimensions[col].width = 18
    for r in range(1, sm.max_row + 1):
        sm.cell(row=r, column=1).font = Font(bold=True)
        sm.cell(row=r, column=2).alignment = Alignment(wrap_text=len(rows[r - 1]) == 2 and len(str(rows[r - 1][1])) > 60,
                                                       vertical="top", horizontal="left")
    return sm


def write_xlsx(findings: list[Finding], name: str, pages: int, meta: dict, path: Path) -> Path:
    """One artwork's report. Finding number N is row N of the Findings sheet."""
    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Findings"
    ws.append(HEAD)
    _findings_sheet(ws, [[i, f.check, f.result, f.location, f.confidence / 100, f.evidence, f.source, f.ref]
                         for i, f in enumerate(findings, 1)], 3)
    for col, width in zip("ABCDEFGH", (5, 34, 15, 34, 11, 110, 9, 12)):
        ws.column_dimensions[col].width = width
    counts = Counter(f.result for f in findings)
    sm = _summary_sheet(wb, [("Artwork", name), ("Pages", pages), *meta.items(), ("", ""),
                             (FAIL, counts[FAIL]), (MANUAL, counts[MANUAL]), (PASS, counts[PASS]), ("", ""),
                             ("Note", NOTE)])
    sm.column_dimensions["B"].width = 120
    path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(path)
    return path


def write_annotated(doc: Doc, findings: list[Finding], path: Path) -> Path:
    colour = {FAIL: (0.9, 0.1, 0.1), MANUAL: (1, 0.6, 0)}
    for i, f in enumerate(findings, 1):
        if f.bbox and f.result in colour and f.page is not None:
            page = doc.pdf[f.page]
            rect = pymupdf.Rect(f.bbox) + (-1.5, -1.5, 1.5, 1.5)
            annot = page.add_rect_annot(rect)
            annot.set_colors(stroke=colour[f.result])
            annot.set_border(width=0.8)
            annot.set_info(title=f"#{i} {f.result}", content=f"{f.check}\n{f.evidence}")
            annot.update()
            page.insert_text((rect.x0, rect.y0 - 1), f"#{i}", fontsize=5, color=colour[f.result])
    path.parent.mkdir(parents=True, exist_ok=True)
    doc.pdf.save(path, garbage=3, deflate=True)
    return path


def write_batch_xlsx(results: list, differences: list[tuple], path: Path) -> Path:
    """One workbook for several artworks: totals per file, every finding, and what
    differs between the files."""
    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Findings"
    ws.append(["Artwork", *HEAD])
    _findings_sheet(ws, [[r.name, i, f.check, f.result, f.location, f.confidence / 100, f.evidence, f.source, f.ref]
                         for r in results for i, f in enumerate(r.findings, 1)], 4)
    for col, width in zip("ABCDEFGHI", (34, 5, 34, 15, 34, 11, 110, 9, 12)):
        ws.column_dimensions[col].width = width
    rows = [("Artwork", FAIL, MANUAL, PASS)]
    for r in results:
        c = Counter(f.result for f in r.findings)
        rows.append((r.name, c[FAIL], c[MANUAL], c[PASS]))
    rows += [("", ""), ("Note", NOTE)]
    sm = _summary_sheet(wb, rows)
    sm.merge_cells(start_row=sm.max_row, start_column=2, end_row=sm.max_row, end_column=8)
    sm.row_dimensions[sm.max_row].height = 60
    sm.cell(row=sm.max_row, column=2).alignment = openpyxl.styles.Alignment(wrap_text=True, vertical="top")
    for cell in sm[1]:
        cell.font = openpyxl.styles.Font(bold=True)
    if len(results) > 1:
        df = wb.create_sheet("Differences")
        df.append(["Artwork", "Compared with", "Difference", "Location", "Detail"])
        for row in differences:
            df.append(list(row))
        for col, width in zip("ABCDE", (34, 34, 34, 34, 120)):
            df.column_dimensions[col].width = width
        for cell in df[1]:
            cell.font = openpyxl.styles.Font(bold=True)
        for r in range(2, df.max_row + 1):
            df.cell(row=r, column=5).alignment = openpyxl.styles.Alignment(wrap_text=True, vertical="top")
        df.freeze_panes = "A2"
    path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(path)
    return path


# ----------------------------------------------------------------------- cli
def merge_config(user: dict) -> dict:
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    if not isinstance(user, dict):
        raise ValueError("The product details must be a set of named values, as in example-product.json.")
    unknown = set(map(str, user)) - set(cfg)
    if unknown:
        raise ValueError(f"Unknown config key(s): {', '.join(sorted(unknown))}")
    cfg.update(user)
    # every value is checked here so a typo in a saved product cannot crash a check halfway
    for key in ("expected_languages", "expected_identifiers", "identifier_patterns", "allowed_domains", "required_logos"):
        val = [cfg[key]] if isinstance(cfg[key], str) else cfg[key]
        if not isinstance(val, list) or not all(isinstance(v, str) for v in val):
            raise ValueError(f"{key} must be a list of text values.")
        cfg[key] = [v.strip() for v in val if v.strip()]
    for key, low, high in (("panels_per_page", 0, 40), ("min_font_pt", 0, 72), ("bleed_mm", 0, 50), ("safe_zone_mm", 0, 50)):
        try:
            num = float(cfg[key])
        except (TypeError, ValueError):
            raise ValueError(f"{key} must be a number, not {cfg[key]!r}.")
        if not low <= num <= high:
            raise ValueError(f"{key} must be between {low} and {high}, not {cfg[key]}.")
        cfg[key] = int(num) if key == "panels_per_page" else num
    if cfg["copyright_year"] not in (None, ""):
        try:
            cfg["copyright_year"] = int(cfg["copyright_year"])
        except (TypeError, ValueError):
            raise ValueError(f"copyright_year must be a year such as 2027, not {cfg['copyright_year']!r}.")
    else:
        cfg["copyright_year"] = None
    cfg["product_name"] = str(cfg["product_name"] or "").strip()
    subs = cfg["reference_substitutions"]
    if not isinstance(subs, dict) or not all(isinstance(k, str) and isinstance(v, str) for k, v in subs.items()):
        raise ValueError("reference_substitutions must map old text to new text.")
    for pat in cfg["identifier_patterns"]:
        try:
            re.compile(pat)
        except re.error as err:
            raise ValueError(f"Code pattern {pat!r} is not valid: {err}")
    return cfg


def load_config(path: Path | None) -> dict:
    try:
        return merge_config(json.loads(path.read_text(encoding="utf-8-sig")) if path else {})
    except json.JSONDecodeError as err:
        raise SystemExit(f"{path.name} is not valid JSON (line {err.lineno}): {err.msg}")
    except OSError as err:
        raise SystemExit(f"Could not read {path}: {err.strerror}")
    except ValueError as err:
        raise SystemExit(str(err))


def draft_config(doc: Doc) -> dict:
    """A starting config read off the artwork itself. It proves nothing until corrected."""
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    seen = defaultdict(int)
    for blk in doc.blocks:
        code, prob = detect_language(blk.text)
        if code in LANGUAGES and prob >= 0.9:
            seen[code] += sum(1 for c in blk.text if c.isalpha())
    for _, code, _ in find_headers(doc):
        seen[code] += 200
    cfg["expected_languages"] = sorted(c for c, n in seen.items() if n >= 150)
    text = "\n".join(ln.text for ln in doc.lines)
    cfg["expected_identifiers"] = sorted({m.group(0) for p in cfg["identifier_patterns"] for m in re.finditer(p, text)})
    doms = {m.group(1).lower() for m in re.finditer(r"\b((?:[a-z0-9-]+\.)+(?:com|net|org|io|gg|ly|me))\b", text, re.I)}
    cfg["allowed_domains"] = sorted({".".join(d.split(".")[-2:]) for d in doms})
    years = re.findall(r"©\s*(20\d{2})", text)
    cfg["copyright_year"] = int(years[0]) if years else None
    return cfg


@dataclass
class Result:
    name: str
    findings: list
    xlsx: Path
    annotated: Path
    doc: Doc
    graphics: list
    barcodes: list | None
    meta: dict
    cfg: dict


def run_check(pdf: Path, cfg: dict, out_dir: Path, reference: Path | None = None, masters=(),
              min_master_chars: int = 12, config_label: str = "", code_master: Path | None = None,
              logo_dir: Path | None = None) -> Result:
    """Run every check on one artwork and write both reports. Findings come back in
    report order, so finding number N is findings[N - 1]."""
    doc = load(pdf)
    found = graphics.find_graphics(doc.pdf)
    barcodes = graphics.read_barcodes(doc.pdf)
    if not doc.lines and not found and not barcodes:
        raise ValueError(f"{pdf.name}: nothing readable in this PDF (a flat image with no text, vector art or barcodes).")
    loc = Locator(doc, cfg["panels_per_page"])
    findings = check_preflight(doc, cfg, loc)
    if doc.lines:
        findings += check_languages(doc, cfg) + check_copy(doc, cfg)
    else:
        findings.append(Finding("Live text", MANUAL, "No live text in this PDF (outlined or rasterised), so the text, "
                                "language and copy checks could not run.", 50))
    library = graphics.LogoLibrary(logo_dir) if logo_dir else None
    findings += check_logos(doc, cfg, library, found)
    meta = {"Product details": config_label or "none (defaults)"}
    master = None
    if code_master:
        master = codes.read_master(code_master)
        meta["Product-code master"] = code_master.name
    findings += check_barcodes(doc, cfg, barcodes, master, code_master.name if code_master else "")
    if reference:
        findings += check_reference(doc, load(reference), cfg)
        meta["Approved reference"] = reference.name
    if masters:
        findings += check_master(doc, list(masters), min_master_chars)
        meta["Approved copy"] = ", ".join(p.name for p in masters)
    if library:
        meta["Logo library"] = f"{len(library.names)} logo(s)"
    seen, unique = set(), []
    for f in findings:
        key = (f.check, f.result, f.page, tuple(round(v) for v in f.bbox) if f.bbox else None, f.evidence)
        if key not in seen:
            seen.add(key)
            unique.append(f)
    for f in unique:
        f.location = loc.describe(f.page, f.bbox)
        if f.confidence < 90 and f.result == FAIL:
            f.result = MANUAL
    findings = sort_findings(unique)
    xlsx = write_xlsx(findings, pdf.name, len(doc.pdf), meta, out_dir / f"{pdf.stem}_report.xlsx")
    annotated = write_annotated(doc, findings, out_dir / f"{pdf.stem}_annotated.pdf")
    return Result(pdf.name, findings, xlsx, annotated, doc, found, barcodes, meta, cfg)


def compare_variants(results: list[Result]) -> list[tuple]:
    """What each artwork's text has that the first one does not, and the reverse."""
    rows = []
    if len(results) < 2:
        return rows
    base = results[0]
    blank = dict(base.cfg, reference_substitutions={})
    for other in results[1:]:
        loc = Locator(other.doc, other.cfg["panels_per_page"])
        for f in check_reference(other.doc, base.doc, blank)[:-1]:
            label = f.check.replace("approved reference", "the first artwork").replace("vs ", "from ")
            rows.append((other.name, base.name, label, loc.describe(f.page, f.bbox) if f.page is not None else "", f.evidence))
        if not any(r[0] == other.name for r in rows):
            rows.append((other.name, base.name, "No text differences", "", ""))
    return rows


def run_batch(pdfs: list[Path], cfg: dict, out_dir: Path, **kwargs) -> tuple[list[Result], list[tuple], Path | None]:
    """Check several artworks with the same product details. Returns the results,
    the differences between the files, and the combined workbook (None for one file)."""
    stems = Counter(p.stem for p in pdfs)
    clash = [s for s, n in stems.items() if n > 1]
    if clash:
        raise ValueError(f"Two artworks are both named {clash[0]}.pdf. Rename one so the reports do not overwrite each other.")
    results = [run_check(p, cfg, out_dir, **kwargs) for p in pdfs]
    differences = compare_variants(results)
    combined = write_batch_xlsx(results, differences, out_dir / "batch_report.xlsx") if len(results) > 1 else None
    return results, differences, combined


def cmd_init(args) -> int:
    try:
        doc = load(args.pdf)
    except ValueError as err:
        raise SystemExit(str(err))
    cfg = draft_config(doc)
    t = doc.pdf[0].trimbox
    out = args.output or args.pdf.with_suffix(".json")
    out.write_text(json.dumps(cfg, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Draft config written to {out}")
    print(f"  Trim size {t.width / PT_PER_MM:.0f} x {t.height / PT_PER_MM:.0f} mm, {len(doc.pdf)} page(s)")
    print("  Everything in it was read off THIS artwork, so it proves nothing yet.")
    print("  Set product_name and panels_per_page, then correct the lists against the approved spec.")
    return 0


def cmd_check(args) -> int:
    cfg = load_config(args.config)
    if args.panels:
        cfg["panels_per_page"] = args.panels
    logo_dir = args.logos or (Path(__file__).resolve().parent / "logos")
    try:
        results, differences, combined = run_batch(
            args.pdf, cfg, args.output or args.pdf[0].parent, reference=args.reference, masters=args.master or (),
            min_master_chars=args.min_master_chars, config_label=str(args.config) if args.config else "",
            code_master=args.codes, logo_dir=logo_dir if logo_dir.is_dir() else None)
    except ValueError as err:
        raise SystemExit(str(err))
    except PermissionError as err:
        raise SystemExit(f"Could not write {Path(err.filename or '').name or 'a report'}: it is open in another program. "
                         "Close the earlier report in Excel or Acrobat and run again.")
    failed = 0
    for r in results:
        counts = Counter(f.result for f in r.findings)
        failed += counts[FAIL]
        print(f"{r.name}: {counts[FAIL]} fail, {counts[MANUAL]} check manually, {counts[PASS]} pass")
        for f in r.findings:
            if f.result != PASS:
                print(f"  [{f.result:<14}] {f.check} | {f.location} | {f.evidence[:150]}")
        print(f"  Report:    {r.xlsx}\n  Annotated: {r.annotated}")
    if combined:
        changed = [d for d in differences if d[2] != "No text differences"]
        print(f"Combined report: {combined} ({len(changed)} text difference(s) between the files)")
    return 1 if failed else 0


def safe_console() -> None:
    """A Windows console often cannot print Greek, Cyrillic or Chinese. Show '?' instead of crashing."""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(errors="replace")
        except (AttributeError, ValueError):
            pass


def main(argv=None) -> int:
    safe_console()
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("init", help="draft a product config from an artwork PDF")
    p.add_argument("pdf", type=Path)
    p.add_argument("-o", "--output", type=Path)
    p.set_defaults(fn=cmd_init)
    p = sub.add_parser("check", help="run all checks on an artwork PDF")
    p.add_argument("pdf", type=Path, nargs="+", help="one or more artwork PDFs sharing the same product details")
    p.add_argument("--config", type=Path, help="product config JSON (see init)")
    p.add_argument("--codes", type=Path, help="product-code master (.csv / .xlsx) with Product Code, EAN, UPC")
    p.add_argument("--logos", type=Path, help="logo library folder (default: the logos folder beside this script)")
    p.add_argument("--reference", type=Path, help="previously approved PDF to diff against")
    p.add_argument("--master", type=Path, nargs="+", help="approved copy in .xlsx / .docx")
    p.add_argument("--min-master-chars", type=int, default=12, help="ignore master strings shorter than this")
    p.add_argument("--panels", type=int, help="panels per page (overrides config)")
    p.add_argument("-o", "--output", type=Path, help="output folder (default: next to the PDF)")
    p.set_defaults(fn=cmd_check)
    args = ap.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    sys.exit(main())

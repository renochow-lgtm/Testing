"""The AI pack: everything needed to run the judgement checks in an approved
internal AI tool (Copilot / Azure OpenAI in the company tenant), and the reader
for what the AI answers.

The checker itself never calls an AI. It writes a zip of prompts, images and
text; a person takes those to the approved tool and pastes the answer back.
"""
from __future__ import annotations

import re
import zipfile
from pathlib import Path

import pymupdf

import graphics
import ipig_check as ic

FORMAT = """Answer ONLY with a Markdown table with exactly these five columns, one row per check, and nothing before or after it:

| Check | Result | Location | Confidence | Evidence |

- Check: a short name for what you checked.
- Result: exactly one of Pass, Fail, Check manually.
- Location: the page and panel from the image file name, plus the position on it (for example "Page 2, panel 5, top right").
- Confidence: a whole number from 0 to 100.
- Evidence: what you actually saw, quoted or measured. If you could not see something clearly, say so.

Rules you must follow:
- Report only what is visible in the attached files. Never guess, and never fill in from memory what a product "usually" has.
- If an image is too small or blurred to be sure, the Result is "Check manually", not Pass.
- Do not judge colour accuracy, Pantone, materials, finishes, dielines or dimensions.
- Do not rewrite or re-translate any copy. Flag the difference; a person decides.
- A Pass must be something you positively confirmed, not something you found no problem with."""

PROMPTS = {
    "1_logos_and_regulatory_marks": ("Attach: logos/contact_sheet.png and the page images that contain the marks.", """You are checking regulatory and brand marks on packaging artwork for {product}.

The contact sheet shows every separate graphic found on the artwork, numbered, with its page and size in millimetres.

Marks required for this product: {logos}

For each required mark:
1. Is it present? Give the graphic number from the contact sheet.
2. Is it the current, correct version? Describe the version you see (for example "CE with the two letters on overlapping circles" or "crossed-out wheeled bin with a solid bar beneath").
3. Is it sharp and undistorted: not stretched, blurred, clipped or broken?
4. Is it used in one colour consistently with the marks around it?

Then list any regulatory-looking mark on the contact sheet that is NOT in the required list, as "Check manually".

{format}"""),

    "2_product_codes_and_barcodes": ("Attach: the page images that show codes, barcodes or QR codes.", """You are checking product codes on packaging artwork for {product}.

Expected model / product codes: {codes}

Check:
1. Every model or product code you can read on the images is one of the expected codes, spelled identically. Quote any code that differs by even one character.
2. Each barcode has its number printed beneath it, the number is complete and readable, and nothing overlaps the bars or the clear margin either side.
3. Each QR code has clear space around it and a caption or URL saying where it leads.
4. Codes that appear more than once are identical everywhere.

Do not try to decode barcodes or work out check digits: the rules checker has already done that exactly.

{format}"""),

    "3_language_and_localisation": ("Attach: text/artwork_text.txt, and the page images for anything you need to see in place.", """You are proofreading the translated copy on packaging artwork for {product}.

The text file lists every block of text on the artwork with its page, panel and detected language. The English blocks are the source.

Languages that must be present: {languages}

Check, language by language:
1. Each translated block says the same thing as its English source: nothing missing, nothing added, numbers and units identical (temperatures, hours, decibels, watts, years).
2. No sentence has been left in English, or in another language, inside a translated block.
3. Product names, model codes and web addresses are unchanged in every language.
4. Headings are in the language of their section.
5. Obvious grammar slips: a repeated phrase, a sentence that stops mid-way, a doubled word.

Arabic and Hebrew may be missing or garbled in the text file because of how the PDF stores them. For those two, read the page images instead, and say so in Evidence.

Report one row per problem found, and one "Pass" row per language you fully read with no problem.

{format}"""),

    "4_copy_and_claims": ("Attach: text/artwork_text.txt and the page images of the main panels.", """You are checking the English copy and claims on packaging artwork for {product}.

Check:
1. Spelling and grammar in the English copy.
2. The product name is written the same way everywhere: same words, same capitals, same spacing. The correct form is: {product}
3. Trademark symbols (TM and (R)) appear where a brand or product name is first used, and are used consistently.
4. Capitalisation of headings is consistent.
5. Any claim stated as an exact figure that could vary in manufacturing (weight, battery life, range, dimensions): flag it as "Check manually" and suggest wording with "around" or "up to".
6. Any two statements on the artwork that contradict each other (for example two different warranty periods, wattages or temperature ranges).

{format}"""),

    "5_layout_and_print_readiness": ("Attach: every page image, one panel at a time if needed.", """You are doing a visual pre-press check of packaging artwork for {product}.

Each image is one panel of the artwork. Check each panel for:
1. Text or logos that are cut off, overlapping each other, or running into the edge of the panel or a fold.
2. Text that visibly overflows its area, or a paragraph that ends abruptly.
3. Characters shown as empty boxes or question marks (a missing font or glyph).
4. Repeated elements (language headings, bullet icons, legal blocks) that are misaligned with the others of their kind.
5. Anything that looks pixelated or blurred compared with the text around it.

The rules checker has already measured bleed, embedded fonts, image resolution and minimum text size. Do not repeat those.

{format}"""),
}

README = """ARTWORK CHECKER: AI PACK
=========================

This pack is for the checks a rule cannot make: whether a logo is the right
version, whether a translation says the same thing, whether a claim is risky.

Use ONLY the AI tool your company has approved for unreleased artwork.
Do not put these files into a public AI tool.

How to use it
1. Open the approved AI tool and start a new chat.
2. Open a prompt in the prompts folder. The first line says which files to attach.
3. Attach those files, paste the prompt, and send.
4. Copy the table it answers with.
5. Back in the checker page, paste it into "AI findings" and click "Add to report".
6. Repeat for the other prompts. Use a new chat for each one.

What comes back is marked "AI" in the report. An AI "Fail" is recorded as
"Check manually": the AI can point at something, but a person confirms it.

What is in here
- prompts/   five prompts, already filled in with this product's details
- images/    each page cut into panels, large enough to read
- logos/     every graphic found on the artwork, numbered, plus a contact sheet
- text/      all the text on the artwork, by page, panel and language
"""


def _tiles(doc: ic.Doc, panels: int) -> list[tuple[str, int, pymupdf.Rect]]:
    out = []
    for page in doc.pdf:
        trim = page.trimbox
        n = panels if panels > 1 else max(1, round(trim.width / max(trim.height, 1) / 0.85))
        for i in range(n):
            rect = pymupdf.Rect(trim.x0 + trim.width * i / n, trim.y0, trim.x0 + trim.width * (i + 1) / n, trim.y1)
            out.append((f"page{page.number + 1}_panel{i + 1}.png", page.number, rect))
    return out


def contact_sheet(pdf: pymupdf.Document, found: list) -> bytes:
    shown = [g for g in found if g.kind != "group"]
    cols, cw, ch = 6, 170, 170
    sheet = pymupdf.open()
    page = sheet.new_page(width=cols * cw, height=max(1, (len(shown) - 1) // cols + 1) * ch)
    for i, g in enumerate(shown):
        x, y = (i % cols) * cw, (i // cols) * ch
        w, h = (g.bbox[2] - g.bbox[0]) / ic.PT_PER_MM, (g.bbox[3] - g.bbox[1]) / ic.PT_PER_MM
        label = f"#{i + 1}  page {g.page + 1}  {w:.0f} x {h:.0f} mm" + (f"  = {g.name}" if g.name and g.score >= graphics.MATCH else "")
        page.insert_text((x + 6, y + 13), label, fontsize=7.5)
        page.show_pdf_page(pymupdf.Rect(x + 8, y + 20, x + cw - 8, y + ch - 8), pdf, g.page,
                           clip=pymupdf.Rect(g.bbox) + (-3, -3, 3, 3))
    return page.get_pixmap(dpi=130).tobytes("png")


def artwork_text(doc: ic.Doc, loc: ic.Locator) -> str:
    out = [f"TEXT ON {doc.path.name}", "Each block: [page, panel, position | detected language]", ""]
    for blk in doc.blocks:
        code, prob = ic.detect_language(blk.text)
        lang = ic.LANGUAGES.get(code, (code or "short or mixed",))[0] if code and prob >= 0.9 else "short or mixed"
        out += [f"[{loc.describe(blk.page, blk.bbox)} | {lang}]", blk.text, ""]
    return "\n".join(out)


def build(result: "ic.Result", path: Path) -> Path:
    """Write the AI pack zip for one checked artwork."""
    cfg, doc = result.cfg, result.doc
    loc = ic.Locator(doc, cfg["panels_per_page"])
    names = lambda codes_: ", ".join(ic.LANGUAGES.get(c, (c,))[0] for c in codes_)
    fill = {
        "product": cfg["product_name"] or "(product name not given)",
        "logos": ", ".join(cfg["required_logos"]) or "(none listed: report every regulatory mark you can identify, as Check manually)",
        "codes": ", ".join(cfg["expected_identifiers"]) or "(none listed: report every code you find, as Check manually)",
        "languages": names(cfg["expected_languages"]) or "(none listed: report the languages you find)",
        "format": FORMAT,
    }
    shown = [g for g in result.graphics if g.kind != "group"]
    with pymupdf.open(doc.path) as clean, zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("README.txt", README)
        for name, (attach, body) in PROMPTS.items():
            z.writestr(f"prompts/{name}.txt", attach + "\n\n" + body.format(**fill))
        for name, page_no, rect in _tiles(doc, cfg["panels_per_page"]):
            zoom = min(4.0, 2000 / max(rect.height, 1))
            z.writestr(f"images/{name}", clean[page_no].get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=rect).tobytes("png"))
        if shown:
            z.writestr("logos/contact_sheet.png", contact_sheet(clean, result.graphics))
            for i, g in enumerate(shown, 1):
                z.writestr(f"logos/graphic_{i:02d}_page{g.page + 1}.png",
                           graphics.render(clean[g.page], g.bbox, height_px=500, pad=3).tobytes("png"))
        z.writestr("text/artwork_text.txt", artwork_text(doc, loc))
    return path


def parse_table(text: str) -> tuple[list["ic.Finding"], int]:
    """Read the AI's answer table. Returns (findings, rows that could not be read)."""
    found, skipped = [], 0
    for line in text.splitlines():
        line = line.strip()
        if not line.startswith("|"):
            continue
        cells = [c.strip().strip("*`") for c in line.strip("|").split("|")]
        if all(re.fullmatch(r":?-+:?", c) for c in cells) or (cells and cells[0].lower() == "check"):
            continue
        if len(cells) > 5:  # a stray | inside the evidence
            cells = cells[:4] + [" | ".join(cells[4:])]
        if len(cells) < 5 or not cells[0]:
            skipped += 1
            continue
        check, result, location, conf, evidence = cells
        number = re.search(r"\d+", conf)
        confidence = max(0, min(100, int(number.group(0)))) if number else 50
        said_pass = result.lower().startswith("pass")
        # an AI may confirm or point; only a person or a rule may fail a file
        final = ic.PASS if said_pass and confidence >= 90 else ic.MANUAL
        said = result.lower()
        note = "" if said_pass or said.startswith("check") else "AI says Fail. " if said.startswith("fail") else f'AI says "{result[:30]}". '
        found.append(ic.Finding(f"AI: {check}", final, note + evidence, confidence, location=location or "Not stated", source="AI"))
    return found, skipped

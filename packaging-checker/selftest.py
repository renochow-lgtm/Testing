"""Confirms the checker works on this computer. Uses a made-up artwork, so it needs no Razer files.

  python selftest.py
"""
from __future__ import annotations

import importlib
import sys
import tempfile
from pathlib import Path

OK, BAD = "  ok      ", "  PROBLEM "


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(errors="replace")
        except (AttributeError, ValueError):
            pass
    problems = 0

    def report(good: bool, what: str, fix: str = "") -> bool:
        nonlocal problems
        problems += not good
        print((OK if good else BAD) + what + ("" if good or not fix else f"\n            {fix}"))
        return good

    print(f"Python {sys.version.split()[0]} on {sys.platform}")
    report(sys.version_info >= (3, 10), "Python is 3.10 or newer", "Install Python 3.10 or newer.")
    missing = []
    for module, purpose in (("pymupdf", "reading PDFs"), ("openpyxl", "Excel reports"), ("docx", "Word master copy"),
                            ("numpy", "logo matching"), ("py3langid", "language detection"),
                            ("hanzidentifier", "Simplified / Traditional Chinese"), ("zxingcpp", "barcodes and QR codes")):
        try:
            importlib.import_module(module)
            report(True, f"{module} ({purpose})")
        except Exception as err:
            missing.append(module)
            report(False, f"{module} ({purpose}) did not load: {err}",
                   "Delete the .venv folder and double-click Start Checker.bat again.")
    if {"pymupdf", "openpyxl", "numpy"} & set(missing):
        print("\nThe checker cannot run until the problems above are fixed.")
        return 1

    import openpyxl
    import pymupdf

    import codes
    import graphics
    import ipig_check as ic

    mm = ic.PT_PER_MM
    good = "400000000001" + codes.check_digit("400000000001")
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        pdf = pymupdf.open()
        page = pdf.new_page(width=120 * mm, height=70 * mm)
        page.insert_text((8 * mm, 10 * mm), "ENGLISH", fontsize=9)
        page.insert_text((8 * mm, 16 * mm), "Razer Example Mouse RZ01-9999. Do not expose the the product to rain.", fontsize=7)
        x0, w = 40 * mm, 31.35 * mm / 95
        for i, bit in enumerate(codes.ean13_modules(good)):
            if bit == "1":
                page.draw_rect(pymupdf.Rect(x0 + i * w, 25 * mm, x0 + (i + 1) * w, 45 * mm), color=None, fill=(0, 0, 0))
        page.insert_text((x0, 49 * mm), good[:-1] + str((int(good[-1]) + 1) % 10), fontsize=8)   # printed number is wrong
        artwork = tmp / "selftest artwork.pdf"
        pdf.save(artwork)
        cfg = ic.merge_config({"product_name": "Razer Example Mouse", "expected_languages": ["en"],
                               "expected_identifiers": ["RZ01-0001"], "bleed_mm": 0})
        try:
            result = ic.run_check(artwork, cfg, tmp / "out")
        except Exception as err:
            report(False, f"Running a check failed: {type(err).__name__}: {err}")
            return 1
        rows = [(f.check, f.result, f.evidence) for f in result.findings]

        def caught(check: str, text: str) -> bool:
            return any(c == check and r == ic.FAIL and text in e for c, r, e in rows)

        report(caught("Product / model code", "RZ01-9999"), "A wrong model code is caught")
        report(any("the the" in e for _, _, e in rows), "A doubled word is caught")
        if "zxingcpp" not in missing:
            report(caught("Barcode matches printed number", ""), "A barcode that disagrees with its printed number is caught")
        report(len(openpyxl.load_workbook(result.xlsx)["Findings"]["A"]) > 1, "The Excel report is written and opens")
        with pymupdf.open(result.annotated) as marked:
            report(len(marked) == 1, "The annotated PDF is written and opens")
        report(len(graphics.find_graphics(result.doc.pdf)) >= 1, "Graphics on the artwork are found")
        result.doc.pdf.close()
    print("\n" + ("Everything works." if not problems else f"{problems} problem(s) found. Send this window's text to whoever set this up."))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())

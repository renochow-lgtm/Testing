"""Builds a small artwork PDF with known errors and checks each one is caught.
Run: python -m pytest test_ipig_check.py"""
import json
from pathlib import Path

import openpyxl
import pytest
import pymupdf

import ipig_check as ic

EN = ("ENGLISH", "Keep the device away from liquid, humidity or moisture. Operate the device only within "
      "the specific temperature range of 0 to 40 degrees. Model RZ04-0000. Visit support.razer.com for help.")
FR = ("FRANÇAIS", "Gardez l'appareil à l'abri des liquides et de l'humidité. Faites fonctionner l'appareil "
      "uniquement dans la plage de températures spécifique de 0 à 40 degrés. Modèle RZ04-0000.")
DE = ("DEUTSCH", "Halte das Gerät von Flüssigkeiten und Feuchtigkeit fern. Betreibe das Gerät nur innerhalb "
      "des angegebenen Temperaturbereichs von 0 bis 40 Grad. Modell RZ04-0000.")


def build(path: Path, sections, bleed=True):
    doc = pymupdf.open()
    page = doc.new_page(width=700, height=320)
    page.set_trimbox(pymupdf.Rect(20, 20, 680, 300))
    page.set_bleedbox(pymupdf.Rect(11, 11, 689, 309) if bleed else pymupdf.Rect(20, 20, 680, 300))
    for i, (head, body) in enumerate(sections):
        x = 40 + i * 210
        page.insert_text((x, 50), head, fontsize=7, fontname="helv")
        page.insert_textbox(pymupdf.Rect(x, 56, x + 190, 280), body, fontsize=6, fontname="helv")
    doc.save(path)


def run(tmp_path, pdf, cfg, *extra):
    cfg_path = tmp_path / "cfg.json"
    cfg_path.write_text(json.dumps(cfg), encoding="utf-8")
    ic.main(["check", str(pdf), "--config", str(cfg_path), "-o", str(tmp_path / "out"), *extra])
    ws = openpyxl.load_workbook(tmp_path / "out" / f"{pdf.stem}_report.xlsx")["Findings"]
    return [(r[1], r[2], r[5]) for r in ws.iter_rows(min_row=2, values_only=True)]


CFG = {"expected_languages": ["en", "fr", "de"], "expected_identifiers": ["RZ04-0000"],
       "allowed_domains": ["razer.com"], "min_font_pt": 4, "bleed_mm": 3}


def has(rows, check, result, text=""):
    return any(c == check and r == result and text in e for c, r, e in rows)


def test_clean_artwork_has_no_fails(tmp_path):
    build(tmp_path / "good.pdf", [EN, FR, DE])
    rows = run(tmp_path, tmp_path / "good.pdf", CFG)
    assert not [r for r in rows if r[1] == ic.FAIL and r[0] != "Fonts embedded"], rows
    assert has(rows, "Required language present", ic.PASS)


def test_seeded_errors_are_caught(tmp_path):
    bad = [EN,
           ("FRANCAIS", FR[1].replace("RZ04-0000", "RZ04-0001")),          # header typo + wrong model code
           ("DEUTSCH", DE[1].replace("fern.", "fern. Besuche razor.com."))]  # look-alike domain
    build(tmp_path / "bad.pdf", bad, bleed=False)
    rows = run(tmp_path, tmp_path / "bad.pdf", dict(CFG, expected_languages=["en", "fr", "de", "it"]))
    assert has(rows, "Bleed in exported PDF", ic.FAIL)
    assert has(rows, "Language header spelling", ic.FAIL, "FRANCAIS")
    assert has(rows, "Product / model code", ic.FAIL, "RZ04-0001")
    assert has(rows, "Required language present", ic.FAIL, "Italian")
    assert has(rows, "Web address", ic.MANUAL, "razor.com")


def test_reference_diff_and_master(tmp_path):
    build(tmp_path / "approved.pdf", [EN, FR, DE])
    build(tmp_path / "new.pdf", [EN, (FR[0], FR[1].replace("40 degrés", "45 degrés")), DE])
    wb = openpyxl.Workbook()
    wb.active.append(["English", "German"])
    wb.active.append(["Keep the device away from liquid, humidity or moisture.",
                      "Halte das Gerät von Flüssigkeiten und Nässe fern."])
    wb.save(tmp_path / "master.xlsx")
    rows = run(tmp_path, tmp_path / "new.pdf", CFG, "--reference", str(tmp_path / "approved.pdf"),
               "--master", str(tmp_path / "master.xlsx"))
    assert has(rows, "Changed vs approved reference", ic.MANUAL, "{+45+}")
    assert sum(c == "Changed vs approved reference" for c, _, _ in rows) == 1
    assert has(rows, "Copy matches approved master", ic.FAIL, "Nässe")
    assert has(rows, "Copy matches approved master", ic.MANUAL, "1 of 2")


def test_web_page_runs_a_check(tmp_path):
    import base64
    import threading
    import urllib.error
    import urllib.request
    from http.server import ThreadingHTTPServer

    import web_app

    build(tmp_path / "bad.pdf", [EN, ("FRANCAIS", FR[1]), DE], bleed=False)
    server = ThreadingHTTPServer(("127.0.0.1", 0), web_app.Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}"
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def post(path, body, headers={"X-Artwork-Checker": "1"}):
        req = urllib.request.Request(base + path, json.dumps(body).encode(), headers)
        return json.loads(opener.open(req).read())

    try:
        pdf = {"name": "bad.pdf", "data": base64.b64encode((tmp_path / "bad.pdf").read_bytes()).decode()}
        assert "fr" in post("/api/draft", {"pdf": pdf})["config"]["expected_languages"]
        result = post("/api/check", {"pdf": pdf, "config": CFG})
        first = result["files"][0]
        assert first["counts"]["fail"] >= 2
        assert any("FRANCAIS" in f["evidence"] for f in first["findings"])
        n = next(f["n"] for f in first["findings"] if f["preview"])
        job = f"{base}/job/{result['job']}"
        assert opener.open(f"{job}/0/preview/{n}").read()[:4] == b"\x89PNG"
        assert opener.open(f"{job}/0/report").read()[:2] == b"PK"
        assert opener.open(f"{job}/0/aipack").read()[:2] == b"PK"
        table = "| Check | Result | Location | Confidence | Evidence |\n|---|---|---|---|---|\n| Mark version | Fail | Page 1 | 95 | Old mark |"
        added = post("/api/ai", {"job": result["job"], "file": 0, "text": table})
        assert added["added"] == 1
        ai = [f for f in added["file"]["findings"] if f["source"] == "AI"]
        assert len(ai) == 1 and ai[0]["result"] == ic.MANUAL             # an AI Fail never becomes a Fail
        both = post("/api/check", {"pdfs": [pdf, dict(pdf, name="bad2.pdf")], "config": CFG})
        assert len(both["files"]) == 2
        assert opener.open(f"{base}/job/{both['job']}/batch").read()[:2] == b"PK"
        assert opener.open(f"{base}/job/{both['job']}/all").read()[:2] == b"PK"
        for bad in ({"pdf": {"name": "x.exe", "data": ""}}, {"pdf": {"name": "x.pdf", "data": "bm90IGEgcGRm"}}):
            try:
                post("/api/check", bad)
                raise AssertionError("bad upload was accepted")
            except urllib.error.HTTPError as err:
                assert err.code == 400 and json.loads(err.read())["error"]
        try:  # a post without the page's own header (another site's form) is refused
            post("/api/check", {"pdf": pdf}, headers={})
            raise AssertionError("cross-site post was accepted")
        except urllib.error.HTTPError as err:
            assert err.code == 403
    finally:
        server.shutdown()


# ---------------------------------------------------------------- codes and barcodes
import codes  # noqa: E402
import graphics  # noqa: E402

MM = ic.PT_PER_MM
EAN = "888641912345" + codes.check_digit("888641912345")
UPC = "08887912345" + codes.check_digit("08887912345")
OTHER = "888641900000" + codes.check_digit("888641900000")


def label(path, bars, printed, width_mm=31.35, logo=None):
    """A small label: product code, a vector barcode, the number under it, and optionally a mark."""
    doc = pymupdf.open()
    page = doc.new_page(width=100 * MM, height=60 * MM)
    page.insert_text((8 * MM, 10 * MM), "Razer Example Mouse  RZ01-0001", fontsize=8)
    x0, w = 30 * MM, width_mm * MM / 95
    for i, bit in enumerate(codes.ean13_modules(bars)):
        if bit == "1":
            page.draw_rect(pymupdf.Rect(x0 + i * w, 20 * MM, x0 + (i + 1) * w, 40 * MM), color=None, fill=(0, 0, 0))
    page.insert_text((x0, 44 * MM), printed, fontsize=8)
    if logo:
        logo(page)
    doc.save(path)
    return path


def master_csv(path):
    path.write_text("Product Code,EAN,UPC,Description,Serial Code\n"
                    f"RZ01-0001,{EAN},{UPC},Razer Example Mouse,SN1\n"
                    f"RZ01-0002,{OTHER},,Other Mouse,SN2\n", encoding="utf-8")
    return path


def check_label(tmp_path, pdf, **kw):
    cfg = ic.merge_config({"bleed_mm": 0, "expected_identifiers": ["RZ01-0001"], **kw.pop("cfg", {})})
    result = ic.run_check(pdf, cfg, tmp_path / "out", **kw)
    return [(f.check, f.result, f.evidence) for f in result.findings], result


def test_check_digits_and_master_file(tmp_path):
    assert codes.valid_gtin(EAN) and codes.valid_gtin(UPC) and not codes.valid_gtin(EAN[:-1] + "0")
    assert len(codes.ean13_modules(EAN)) == 95 and codes.ean13_modules(UPC) == codes.ean13_modules("0" + UPC)
    bad = tmp_path / "bad.csv"
    bad.write_text(f"Product Code,EAN,UPC\nA,8.88642E+12,{UPC[1:]}\nB,{EAN[:-1]}0,\n", encoding="utf-8")
    rows, problems = codes.read_master(bad)
    assert len(rows) == 2
    assert any("scientific notation" in p for p in problems)
    assert any("leading zero was stripped" in p for p in problems)
    assert any("fails its check digit" in p for p in problems)
    rows, problems = codes.read_master(master_csv(tmp_path / "m.csv"))
    assert not problems
    merged = codes.write_data_merge(rows, tmp_path / "m.csv").read_bytes()
    assert merged[:2] == b"\xff\xfe" and UPC in merged.decode("utf-16")   # leading zero survives


@pytest.mark.skipif(graphics.zxingcpp is None, reason="barcode reader not installed")
def test_barcode_checks(tmp_path):
    m = master_csv(tmp_path / "m.csv")
    rows, _ = check_label(tmp_path, label(tmp_path / "good.pdf", EAN, f"{EAN[0]} {EAN[1:7]} {EAN[7:]}"), code_master=m)
    assert has(rows, "Barcode matches printed number", ic.PASS) and has(rows, "EAN against master", ic.PASS)
    assert has(rows, "Barcode size", ic.PASS) and not [r for r in rows if r[1] == ic.FAIL and r[0] != "Fonts embedded"]

    rows, _ = check_label(tmp_path, label(tmp_path / "wrongsku.pdf", OTHER, OTHER), code_master=m)
    assert has(rows, "Barcode belongs to this product", ic.FAIL, "RZ01-0002")

    rows, _ = check_label(tmp_path, label(tmp_path / "mismatch.pdf", EAN, EAN[:-2] + "99"), code_master=m)
    assert has(rows, "Barcode matches printed number", ic.FAIL, EAN[:-2] + "99")

    rows, _ = check_label(tmp_path, label(tmp_path / "small.pdf", EAN, EAN, width_mm=22), code_master=m)
    assert has(rows, "Barcode size", ic.FAIL, "70%")

    rows, _ = check_label(tmp_path, label(tmp_path / "nozero.pdf", UPC, UPC[1:]), code_master=m)
    assert has(rows, "UPC against master", ic.PASS)                       # the bars are right
    assert has(rows, "Barcode matches printed number", ic.FAIL, UPC[1:])  # the printed number lost its zero


def draw_mark(page, squash=1.0):
    """A made-up regulatory mark: a ring with a bar through it."""
    c = pymupdf.Point(15 * MM, 30 * MM)
    r = 4 * MM
    shape = page.new_shape()
    shape.draw_oval(pymupdf.Rect(c.x - r, c.y - r * squash, c.x + r, c.y + r * squash))
    shape.finish(color=(0, 0, 0), width=1.2)
    shape.draw_rect(pymupdf.Rect(c.x - r * 0.6, c.y - 1.2 * squash, c.x + r * 0.6, c.y + 1.2 * squash))
    shape.finish(color=None, fill=(0, 0, 0))
    shape.commit()


def test_logo_library(tmp_path):
    approved = label(tmp_path / "approved.pdf", EAN, EAN, logo=draw_mark)
    with pymupdf.open(approved) as pdf:
        found = graphics.find_graphics(pdf)
        mark = next(g for g in found if g.bbox[0] < 25 * MM and g.kind == "vector")
        graphics.save_logo(pdf, mark, tmp_path / "logos", "TESTMARK")
    (tmp_path / "logos" / "logos.json").write_text('{"TESTMARK": {"min_height_mm": 12}}')
    cfg = {"required_logos": ["TESTMARK", "NOTINLIB"]}

    rows, _ = check_label(tmp_path, approved, logo_dir=tmp_path / "logos", cfg=cfg)
    assert has(rows, "Required logo present", ic.PASS, "TESTMARK")
    assert has(rows, "Logo minimum size", ic.FAIL, "minimum is 12 mm")
    assert has(rows, "Required logo present", ic.MANUAL, "NOTINLIB")

    rows, _ = check_label(tmp_path, label(tmp_path / "none.pdf", EAN, EAN), logo_dir=tmp_path / "logos", cfg=cfg)
    assert has(rows, "Required logo present", ic.FAIL, "TESTMARK was not found")

    squashed = label(tmp_path / "squashed.pdf", EAN, EAN, logo=lambda p: draw_mark(p, squash=0.55))
    rows, _ = check_label(tmp_path, squashed, logo_dir=tmp_path / "logos", cfg=cfg)
    assert not has(rows, "Required logo present", ic.PASS, "TESTMARK")   # a distorted mark is not a match


def test_batch_and_ai_pack(tmp_path):
    import zipfile

    import aipack
    build(tmp_path / "a.pdf", [EN, FR, DE])
    build(tmp_path / "b.pdf", [EN, (FR[0], FR[1].replace("40 degrés", "45 degrés")), DE])
    results, differences, combined = ic.run_batch([tmp_path / "a.pdf", tmp_path / "b.pdf"], ic.merge_config(CFG), tmp_path / "out")
    assert len(results) == 2 and combined.exists()
    assert [d for d in differences if "{+45+}" in d[4]]
    wb = openpyxl.load_workbook(combined)
    assert wb.sheetnames == ["Summary", "Findings", "Differences"]
    assert {r[0] for r in wb["Findings"].iter_rows(min_row=2, values_only=True)} == {"a.pdf", "b.pdf"}

    pack = aipack.build(results[0], tmp_path / "pack.zip")
    names = zipfile.ZipFile(pack).namelist()
    assert sum(n.startswith("prompts/") for n in names) == 5 and "text/artwork_text.txt" in names
    assert any(n.startswith("images/page1_panel") for n in names)
    prompt = zipfile.ZipFile(pack).read("prompts/3_language_and_localisation.txt").decode()
    assert "English, French, German" in prompt and "| Check | Result | Location | Confidence | Evidence |" in prompt

    found, skipped = aipack.parse_table("Sure!\n| Check | Result | Location | Confidence | Evidence |\n|---|---|---|---|---|\n"
                                        "| Mark version | Pass | Page 1 | 95 | Current version |\n"
                                        "| Claim | Fail | Page 1 | 80% | Exact weight stated |\n"
                                        "| Unsure | Pass | Page 2 | 60 | Looks fine |\n| broken |\n")
    assert [(f.result, f.source) for f in found] == [(ic.PASS, "AI"), (ic.MANUAL, "AI"), (ic.MANUAL, "AI")]
    assert skipped == 1 and found[1].evidence.startswith("AI says Fail.")


def test_indesign_barcode_script_draws_a_scannable_barcode(tmp_path):
    """Runs Place Vector Barcodes.jsx against a stand-in for InDesign and scans what it draws."""
    import shutil
    import subprocess
    if not shutil.which("node") or graphics.zxingcpp is None:
        pytest.skip("needs node and the barcode reader")
    script = Path(__file__).parent / "indesign" / "Place Vector Barcodes.jsx"
    harness = tmp_path / "harness.js"
    harness.write_text(r"""
const fs = require('fs');
const made = [], alerts = [];
const item = () => ({ isValid: false });
const page = {
  name: '1', textFrames: Object.assign([{ contents: 'Razer Example Mouse RZ01-0001' }], { add: () => { const t = { paragraphs: [{}] }; made.push(t); return t; } }),
  allPageItems: [{ name: 'Barcode', label: '', geometricBounds: [10, 10, 36, 47.29], itemLayer: 'L' }],
  rectangles: { add: () => { const r = {}; made.push(r); return r; } },
  groups: Object.assign([], { add: items => ({ items }) }),
};
globalThis.app = { documents: { length: 1 }, activeDocument: { pages: [page], swatches: { itemByName: n => n }, paragraphStyles: { itemByName: item } },
  scriptPreferences: {}, doScript: fn => fn() };
globalThis.MeasurementUnits = {}; globalThis.ScriptLanguage = {}; globalThis.UndoModes = {}; globalThis.Justification = {};
globalThis.alert = m => alerts.push(m);
globalThis.File = { openDialog: () => ({ open: () => true, close() {}, read: () => fs.readFileSync(process.argv[3], 'utf8') }) };
(0, eval)(fs.readFileSync(process.argv[2], 'utf8'));
console.log(JSON.stringify({ rects: made.filter(m => m.fillColor).map(m => m.geometricBounds), digits: made.filter(m => m.contents).map(m => m.contents),
  modules: ean13Modules(process.argv[4]), alerts }));
""")
    out = subprocess.run(["node", str(harness), str(script), str(master_csv(tmp_path / "m.csv")), UPC],
                         capture_output=True, text=True, check=True).stdout
    drawn = json.loads(out)
    assert drawn["modules"] == codes.ean13_modules(UPC)            # the script and the checker encode identically
    assert drawn["digits"] == [EAN] and "Placed 1 barcode" in drawn["alerts"][0]
    doc = pymupdf.open()
    page = doc.new_page(width=80 * MM, height=50 * MM)
    for top, left, bottom, right in drawn["rects"]:
        page.draw_rect(pymupdf.Rect(left * MM, top * MM, right * MM, bottom * MM), color=None, fill=(0, 0, 0))
    read = graphics.read_barcodes(doc)
    assert [b.text for b in read] == [EAN] and read[0].quiet_ok


# ---------------------------------------------------------------- awkward inputs
def test_unusable_files_are_explained_not_crashed_on(tmp_path):
    build(tmp_path / "ok.pdf", [EN, FR, DE])
    locked = pymupdf.open()
    locked.new_page().insert_text((72, 72), "secret")
    locked.save(tmp_path / "locked.pdf", encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw="a", owner_pw="b")
    (tmp_path / "empty.pdf").write_bytes(b"")
    (tmp_path / "junk.pdf").write_bytes(b"%PDF-1.4 not really")
    (tmp_path / "junk.xlsx").write_bytes(b"not a workbook")
    (tmp_path / "junk.docx").write_bytes(b"not a document")
    cfg = ic.merge_config(CFG)
    for name, say in (("locked.pdf", "password-protected"), ("empty.pdf", "could not be opened"), ("junk.pdf", "could not be opened")):
        with pytest.raises(ValueError, match=say):
            ic.run_check(tmp_path / name, cfg, tmp_path / "out")
    with pytest.raises(ValueError, match="password-protected"):
        ic.run_check(tmp_path / "ok.pdf", cfg, tmp_path / "out", reference=tmp_path / "locked.pdf")
    for name in ("junk.xlsx", "junk.docx"):
        with pytest.raises(ValueError, match="could not be read"):
            ic.run_check(tmp_path / "ok.pdf", cfg, tmp_path / "out", masters=[tmp_path / name])
    with pytest.raises(ValueError, match="could not be read"):
        codes.read_master(tmp_path / "junk.xlsx")


@pytest.mark.parametrize("bad, say", [
    ({"panels_per_page": "five"}, "panels_per_page must be a number"),
    ({"bleed_mm": -1}, "bleed_mm must be between"),
    ({"copyright_year": "soon"}, "copyright_year must be a year"),
    ({"identifier_patterns": ["(["]}, "is not valid"),
    ({"expected_languages": [1, 2]}, "must be a list of text"),
    ({"reference_substitutions": ["a"]}, "must map old text"),
    ({"no_such_setting": 1}, "Unknown config key"),
    ([1], "named values"),
])
def test_bad_product_details_are_rejected_up_front(bad, say):
    with pytest.raises(ValueError, match=say):
        ic.merge_config(bad)


def test_product_details_are_tidied():
    cfg = ic.merge_config({"expected_languages": "en", "panels_per_page": "5", "copyright_year": "2027", "product_name": None})
    assert cfg["expected_languages"] == ["en"] and cfg["panels_per_page"] == 5
    assert cfg["copyright_year"] == 2027 and cfg["product_name"] == ""


def test_code_list_accepts_numbers_typed_for_the_eye(tmp_path):
    path = tmp_path / "m.csv"
    path.write_bytes(f"﻿Product Code;EAN;UPC\r\nA;{EAN[0]} {EAN[1:7]} {EAN[7:]};'{UPC}\r\n".encode("utf-8"))
    rows, problems = codes.read_master(path)
    assert not problems and rows[0]["ean"] == EAN and rows[0]["upc"] == UPC


def test_cli_survives_a_console_that_cannot_print_every_language(tmp_path):
    import os
    import subprocess
    import sys
    pdf = tmp_path / "Ελληνικά 中文.pdf"          # the file name is printed, and a Windows console cannot show it
    build(pdf, [EN, FR, DE])
    run = subprocess.run([sys.executable, ic.__file__, "check", str(pdf), "-o", str(tmp_path / "out")],
                         capture_output=True, env={**os.environ, "PYTHONIOENCODING": "cp1252"})
    assert b"????" in run.stdout and b"Traceback" not in run.stderr
    assert (tmp_path / "out" / "Ελληνικά 中文_report.xlsx").exists()


def test_self_test_passes():
    import selftest
    assert selftest.main() == 0


def test_ai_text_cannot_become_a_formula_or_a_fail(tmp_path):
    import aipack
    found, skipped = aipack.parse_table("| Check | Result | Location | Confidence | Evidence |\n|-|-|-|-|-|\n"
                                        "| =cmd | Maybe | x | n/a | =HYPERLINK(\"http://x\") |\n")
    assert len(found) == 1 and skipped == 0 and found[0].result == ic.MANUAL and 'AI says "Maybe"' in found[0].evidence
    path = ic.write_xlsx(found, "x.pdf", 1, {}, tmp_path / "r.xlsx")
    cells = [c for ws in openpyxl.load_workbook(path) for row in ws.iter_rows() for c in row]
    assert not [c for c in cells if c.data_type == "f"]

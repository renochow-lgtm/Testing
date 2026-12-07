"""Builds a small artwork PDF with known errors and checks each one is caught.
Run: python -m pytest test_ipig_check.py"""
import json
from pathlib import Path

import openpyxl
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
        assert result["counts"]["fail"] >= 2
        assert any("FRANCAIS" in f["evidence"] for f in result["findings"])
        n = next(f["n"] for f in result["findings"] if f["preview"])
        assert opener.open(f"{base}/job/{result['job']}/preview/{n}").read()[:4] == b"\x89PNG"
        assert opener.open(f"{base}/job/{result['job']}/report").read()[:2] == b"PK"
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

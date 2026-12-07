#!/usr/bin/env python3
"""Local web page for the artwork checker.

  python web_app.py

Opens http://127.0.0.1:8765 in the browser. The page is served by this computer
and only this computer can reach it: nothing is uploaded anywhere. Close the
window this runs in to stop it.
"""
from __future__ import annotations

import atexit
import base64
import json
import re
import secrets
import shutil
import sys
import tempfile
import threading
import webbrowser
from collections import Counter, OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pymupdf

import ipig_check as ic

HERE = Path(__file__).resolve().parent
PRODUCTS = HERE / "products"
WORK = Path(tempfile.mkdtemp(prefix="artwork-checker-"))
atexit.register(shutil.rmtree, WORK, ignore_errors=True)
JOBS: OrderedDict[str, dict] = OrderedDict()
KEEP_JOBS = 8
MAX_BODY = 400 * 1024 * 1024
LOCK = threading.Lock()  # one check at a time; the language model is not thread-safe


class Problem(Exception):
    """An error the user can act on; shown on the page as-is."""


def safe_name(name: str, fallback: str) -> str:
    name = re.sub(r"[^\w .()\-]", "_", Path(str(name).replace("\\", "/")).name).strip(" .")
    return name or fallback


def save_upload(item: dict, folder: Path, allowed: tuple[str, ...]) -> Path:
    name = safe_name(item.get("name", ""), "file")
    if not name.lower().endswith(allowed):
        raise Problem(f"{name}: expected a {' or '.join(allowed)} file")
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / name
    try:
        path.write_bytes(base64.b64decode(item["data"], validate=True))
    except (KeyError, ValueError):
        raise Problem(f"{name}: the file did not arrive intact. Try again.")
    return path


def open_pdf(path: Path) -> None:
    try:
        with pymupdf.open(path) as pdf:
            if pdf.needs_pass:
                raise Problem(f"{path.name} is password-protected. Export it without a password.")
    except Problem:
        raise
    except Exception:
        raise Problem(f"{path.name} could not be opened as a PDF.")


def new_job() -> tuple[str, Path]:
    job = secrets.token_hex(8)
    folder = WORK / job
    folder.mkdir()
    JOBS[job] = {"dir": folder}
    while len(JOBS) > KEEP_JOBS:
        _, old = JOBS.popitem(last=False)
        shutil.rmtree(old["dir"], ignore_errors=True)
    return job, folder


def api_meta(_body: dict) -> dict:
    PRODUCTS.mkdir(exist_ok=True)
    return {
        "languages": [{"code": c, "name": n, "header": h} for c, (n, h) in ic.LANGUAGES.items()],
        "defaults": ic.DEFAULT_CONFIG,
        "products": sorted(p.stem for p in PRODUCTS.glob("*.json")),
        "langid": ic.LanguageIdentifier is not None,
    }


def api_product_load(body: dict) -> dict:
    path = PRODUCTS / (safe_name(body.get("name", ""), "") + ".json")
    if not path.is_file():
        raise Problem("That saved product no longer exists.")
    try:
        return {"config": ic.merge_config(json.loads(path.read_text(encoding="utf-8")))}
    except ValueError as err:
        raise Problem(f"{path.name} is not a valid product file: {err}")


def api_product_save(body: dict) -> dict:
    name = safe_name(body.get("name", ""), "")
    if not name:
        raise Problem("Give the product a name before saving.")
    try:
        cfg = ic.merge_config(body.get("config") or {})
    except ValueError as err:
        raise Problem(str(err))
    PRODUCTS.mkdir(exist_ok=True)
    (PRODUCTS / f"{name}.json").write_text(json.dumps(cfg, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return {"saved": name, "products": sorted(p.stem for p in PRODUCTS.glob("*.json"))}


def api_draft(body: dict) -> dict:
    _, folder = new_job()
    pdf = save_upload(body.get("pdf") or {}, folder / "artwork", (".pdf",))
    open_pdf(pdf)
    with LOCK:
        doc = ic.load(pdf)
        if not doc.lines:
            raise Problem("No live text in this PDF (outlined or rasterised). The checker cannot read it.")
        cfg = ic.draft_config(doc)
    trim = doc.pdf[0].trimbox
    return {"config": cfg, "pages": len(doc.pdf),
            "trim_mm": [round(trim.width / ic.PT_PER_MM), round(trim.height / ic.PT_PER_MM)]}


def api_check(body: dict) -> dict:
    job, folder = new_job()
    pdf = save_upload(body.get("pdf") or {}, folder / "artwork", (".pdf",))
    open_pdf(pdf)
    reference = None
    if body.get("reference"):
        reference = save_upload(body["reference"], folder / "reference", (".pdf",))
        open_pdf(reference)
    masters = [save_upload(m, folder / "master", (".xlsx", ".xlsm", ".docx")) for m in body.get("masters") or []]
    try:
        cfg = ic.merge_config(body.get("config") or {})
        with LOCK:
            findings, xlsx, annotated, doc = ic.run_check(pdf, cfg, folder / "out", reference, masters,
                                                          config_label=cfg["product_name"] or "entered on the page")
    except ValueError as err:
        raise Problem(str(err))
    doc.pdf.close()
    JOBS[job].update(xlsx=xlsx, annotated=annotated, findings=findings)
    counts = Counter(f.result for f in findings)
    return {
        "job": job, "artwork": pdf.name,
        "counts": {"fail": counts[ic.FAIL], "manual": counts[ic.MANUAL], "pass": counts[ic.PASS]},
        "findings": [{"n": i, "check": f.check, "result": f.result, "location": f.location,
                      "confidence": f.confidence, "evidence": f.evidence, "ref": f.ref,
                      "preview": f.page is not None and f.result != ic.PASS}
                     for i, f in enumerate(findings, 1)],
        "files": {"xlsx": xlsx.name, "annotated": annotated.name},
    }


def render_preview(job: dict, n: int) -> bytes:
    """PNG of the annotated artwork around finding n (or the whole page if it has no box)."""
    finding = job["findings"][n - 1]
    with pymupdf.open(job["annotated"]) as pdf:
        page = pdf[finding.page]
        if finding.bbox:
            box = pymupdf.Rect(finding.bbox)
            clip = pymupdf.Rect(box.x0 - 70, box.y0 - 45, box.x1 + 70, box.y1 + 45) & page.rect
            zoom = min(5.0, 1500 / max(clip.width, 1))
        else:
            clip, zoom = page.rect, min(2.0, 1800 / page.rect.width)
        return page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip).tobytes("png")


ROUTES = {"/api/meta": api_meta, "/api/product/load": api_product_load, "/api/product/save": api_product_save,
          "/api/draft": api_draft, "/api/check": api_check}


class Handler(BaseHTTPRequestHandler):
    server_version = "ArtworkChecker"

    def log_message(self, *args):  # keep the console quiet
        pass

    def local_only(self) -> bool:
        host = (self.headers.get("Host") or "").split(":")[0]
        if host in ("127.0.0.1", "localhost"):
            return True
        self.send_error(403, "This page only answers on this computer.")
        return False

    def send(self, status: int, body: bytes, ctype: str, download: str | None = None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if download:
            self.send_header("Content-Disposition", f'attachment; filename="{download.encode("ascii", "replace").decode()}"')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self.local_only():
            return
        path = self.path.split("?")[0]
        if path == "/":
            return self.send(200, (HERE / "web" / "index.html").read_bytes(), "text/html; charset=utf-8")
        m = re.fullmatch(r"/job/([0-9a-f]{16})/(report|annotated|preview/(\d+))", path)
        job = JOBS.get(m.group(1)) if m else None
        if not job or "xlsx" not in job:
            return self.send_error(404, "That result is no longer available. Run the check again.")
        if m.group(2) == "report":
            return self.send(200, job["xlsx"].read_bytes(),
                             "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", job["xlsx"].name)
        if m.group(2) == "annotated":
            return self.send(200, job["annotated"].read_bytes(), "application/pdf", job["annotated"].name)
        n = int(m.group(3))
        if not 1 <= n <= len(job["findings"]) or job["findings"][n - 1].page is None:
            return self.send_error(404)
        self.send(200, render_preview(job, n), "image/png")

    def do_POST(self):
        if not self.local_only():
            return
        # a custom header cannot be sent by another website's form, so only this page can post
        if self.headers.get("X-Artwork-Checker") != "1" or self.path not in ROUTES:
            return self.send_error(403)
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            return self.reply(413, {"error": "Those files are too large for the checker (limit about 300 MB in total)."})
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
            self.reply(200, ROUTES[self.path](body))
        except Problem as err:
            self.reply(400, {"error": str(err)})
        except json.JSONDecodeError:
            self.reply(400, {"error": "The request did not arrive intact. Try again."})
        except Exception as err:  # show the cause rather than a dead page
            import traceback
            traceback.print_exc()
            self.reply(500, {"error": f"The checker hit an unexpected problem: {type(err).__name__}: {err}"})

    def reply(self, status: int, payload: dict):
        self.send(status, json.dumps(payload, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")


def serve(port: int = 8765, open_browser: bool = True) -> None:
    server = None
    for candidate in range(port, port + 20):
        try:
            server = ThreadingHTTPServer(("127.0.0.1", candidate), Handler)
            break
        except OSError:
            continue
    if server is None:
        sys.exit(f"No free port between {port} and {port + 19}. Close other copies of the checker and try again.")
    url = f"http://127.0.0.1:{server.server_address[1]}"
    print(f"Artwork checker is running at {url}\nKeep this window open while you use it. Close it to stop.")
    if open_browser:
        threading.Timer(0.6, webbrowser.open, [url]).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    serve(open_browser="--no-browser" not in sys.argv)

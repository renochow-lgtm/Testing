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
import zipfile
from collections import Counter, OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pymupdf

import aipack
import graphics
import ipig_check as ic

HERE = Path(__file__).resolve().parent
PRODUCTS = HERE / "products"
LOGOS = HERE / "logos"
WORK = Path(tempfile.mkdtemp(prefix="artwork-checker-"))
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
        drop_job(JOBS.popitem(last=False)[1])
    return job, folder


def drop_job(job: dict) -> None:
    for result in job.get("results", []):  # Windows will not delete a file that is still open
        result.doc.pdf.close()
    shutil.rmtree(job["dir"], ignore_errors=True)


@atexit.register
def _cleanup() -> None:
    for job in JOBS.values():
        drop_job(job)
    shutil.rmtree(WORK, ignore_errors=True)


def api_meta(_body: dict) -> dict:
    PRODUCTS.mkdir(exist_ok=True)
    return {
        "languages": [{"code": c, "name": n, "header": h} for c, (n, h) in ic.LANGUAGES.items()],
        "defaults": ic.DEFAULT_CONFIG,
        "products": sorted(p.stem for p in PRODUCTS.glob("*.json")),
        "logos": graphics.LogoLibrary(LOGOS).names,
        "langid": ic.LanguageIdentifier is not None,
        "barcodes": graphics.zxingcpp is not None,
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


def file_payload(job: dict, index: int) -> dict:
    result = job["results"][index]
    counts = Counter(f.result for f in result.findings)
    shown = [g for g in result.graphics if g.kind != "group"]
    return {
        "name": result.name,
        "counts": {"fail": counts[ic.FAIL], "manual": counts[ic.MANUAL], "pass": counts[ic.PASS]},
        "findings": [{"n": i, "check": f.check, "result": f.result, "location": f.location,
                      "confidence": f.confidence, "evidence": f.evidence, "ref": f.ref, "source": f.source,
                      "preview": f.page is not None and f.result != ic.PASS}
                     for i, f in enumerate(result.findings, 1)],
        "graphics": [{"n": i, "page": g.page + 1, "kind": g.kind,
                      "w": round((g.bbox[2] - g.bbox[0]) / ic.PT_PER_MM, 1),
                      "h": round((g.bbox[3] - g.bbox[1]) / ic.PT_PER_MM, 1),
                      "name": g.name if g.score >= graphics.MATCH else "", "score": round(g.score, 2)}
                     for i, g in enumerate(shown, 1)],
        "files": {"xlsx": result.xlsx.name, "annotated": result.annotated.name,
                  "aipack": f"{Path(result.name).stem}_ai_pack.zip"},
    }


def api_check(body: dict) -> dict:
    job, folder = new_job()
    uploads = body.get("pdfs") or ([body["pdf"]] if body.get("pdf") else [])
    if not uploads:
        raise Problem("Choose at least one artwork PDF.")
    pdfs = [save_upload(item, folder / "artwork", (".pdf",)) for item in uploads]
    if len({p.name.lower() for p in pdfs}) < len(pdfs):
        raise Problem("Two of the artwork files have the same name. Rename one and try again.")
    for pdf in pdfs:
        open_pdf(pdf)
    reference = None
    if body.get("reference"):
        reference = save_upload(body["reference"], folder / "reference", (".pdf",))
        open_pdf(reference)
    masters = [save_upload(m, folder / "master", (".xlsx", ".xlsm", ".docx")) for m in body.get("masters") or []]
    code_master = save_upload(body["codes"], folder / "codes", (".csv", ".txt", ".xlsx", ".xlsm")) if body.get("codes") else None
    try:
        cfg = ic.merge_config(body.get("config") or {})
        with LOCK:
            results, differences, combined = ic.run_batch(
                pdfs, cfg, folder / "out", reference=reference, masters=masters, code_master=code_master,
                logo_dir=LOGOS, config_label=cfg["product_name"] or "entered on the page")
    except ValueError as err:
        raise Problem(str(err))
    JOBS[job].update(results=results, differences=differences, combined=combined)
    return {"job": job, "files": [file_payload(JOBS[job], i) for i in range(len(results))],
            "differences": [{"artwork": d[0], "base": d[1], "kind": d[2], "location": d[3], "detail": d[4]}
                            for d in differences],
            "combined": combined.name if combined else None, "logos": graphics.LogoLibrary(LOGOS).names}


def get_job(body: dict) -> tuple[dict, int]:
    job = JOBS.get(str(body.get("job")))
    index = body.get("file", 0)
    if not job or "results" not in job or not isinstance(index, int) or not 0 <= index < len(job["results"]):
        raise Problem("That result is no longer available. Run the check again.")
    return job, index


def api_ai(body: dict) -> dict:
    """Add the table an AI tool answered with to one artwork's report."""
    job, index = get_job(body)
    found, skipped = aipack.parse_table(str(body.get("text", "")))
    if not found:
        raise Problem("No table rows found. Paste the whole table the AI answered with, including the | characters.")
    result = job["results"][index]
    result.findings += found  # appended, so the numbers already on the annotated PDF stay true
    with LOCK:
        ic.write_xlsx(result.findings, result.name, len(result.doc.pdf), result.meta, result.xlsx)
        if job["combined"]:
            ic.write_batch_xlsx(job["results"], job["differences"], job["combined"])
    return {"added": len(found), "skipped": skipped, "file": file_payload(job, index)}


def api_logo_save(body: dict) -> dict:
    """Add one graphic from a checked artwork to the logo library."""
    job, index = get_job(body)
    result = job["results"][index]
    shown = [g for g in result.graphics if g.kind != "group"]
    n = body.get("graphic")
    if not isinstance(n, int) or not 1 <= n <= len(shown):
        raise Problem("That graphic is no longer available. Run the check again.")
    name = safe_name(str(body.get("name", "")), "")
    if not name:
        raise Problem("Type a name for the logo first, for example CE or UKCA.")
    with pymupdf.open(result.doc.path) as clean:
        graphics.save_logo(clean, shown[n - 1], LOGOS, name)
    return {"saved": name, "logos": graphics.LogoLibrary(LOGOS).names}


def api_logo_delete(body: dict) -> dict:
    name = safe_name(str(body.get("name", "")), "")
    for path in LOGOS.glob(name + ".*") if name else []:
        if path.suffix.lower() in graphics.LOGO_TYPES:
            path.unlink()
    return {"logos": graphics.LogoLibrary(LOGOS).names}


def render_preview(result, n: int) -> bytes:
    """PNG of the annotated artwork around finding n (or the whole page if it has no box)."""
    finding = result.findings[n - 1]
    with pymupdf.open(result.annotated) as pdf:
        page = pdf[finding.page]
        if finding.bbox:
            box = pymupdf.Rect(finding.bbox)
            clip = pymupdf.Rect(box.x0 - 70, box.y0 - 45, box.x1 + 70, box.y1 + 45) & page.rect
            zoom = min(5.0, 1500 / max(clip.width, 1))
        else:
            clip, zoom = page.rect, min(2.0, 1800 / page.rect.width)
        return page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip).tobytes("png")


def render_graphic(result, n: int) -> bytes:
    g = [g for g in result.graphics if g.kind != "group"][n - 1]
    with pymupdf.open(result.doc.path) as pdf:
        return graphics.render(pdf[g.page], g.bbox, height_px=220, pad=2).tobytes("png")


def everything_zip(job: dict) -> bytes:
    path = job["dir"] / "all_reports.zip"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        if job["combined"]:
            z.write(job["combined"], job["combined"].name)
        for result in job["results"]:
            z.write(result.xlsx, result.xlsx.name)
            z.write(result.annotated, result.annotated.name)
    return path.read_bytes()


ROUTES = {"/api/meta": api_meta, "/api/product/load": api_product_load, "/api/product/save": api_product_save,
          "/api/draft": api_draft, "/api/check": api_check, "/api/ai": api_ai,
          "/api/logo/save": api_logo_save, "/api/logo/delete": api_logo_delete}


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
        xlsx_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        m = re.fullmatch(r"/job/([0-9a-f]{16})/(batch|all)", path)
        job = JOBS.get(m.group(1)) if m else None
        if m and job and "results" in job:
            if m.group(2) == "batch" and job["combined"]:
                return self.send(200, job["combined"].read_bytes(), xlsx_type, job["combined"].name)
            if m.group(2) == "all":
                return self.send(200, everything_zip(job), "application/zip", "artwork_check_reports.zip")
        m = re.fullmatch(r"/job/([0-9a-f]{16})/(\d+)/(report|annotated|aipack|preview/(\d+)|graphic/(\d+))", path)
        job = JOBS.get(m.group(1)) if m else None
        if not job or "results" not in job or int(m.group(2)) >= len(job["results"]):
            return self.send_error(404, "That result is no longer available. Run the check again.")
        result = job["results"][int(m.group(2))]
        what = m.group(3)
        if what == "report":
            return self.send(200, result.xlsx.read_bytes(), xlsx_type, result.xlsx.name)
        if what == "annotated":
            return self.send(200, result.annotated.read_bytes(), "application/pdf", result.annotated.name)
        if what == "aipack":
            name = f"{Path(result.name).stem}_ai_pack.zip"
            with LOCK:
                data = aipack.build(result, job["dir"] / name).read_bytes()
            return self.send(200, data, "application/zip", name)
        if what.startswith("preview"):
            n = int(m.group(4))
            if not 1 <= n <= len(result.findings) or result.findings[n - 1].page is None:
                return self.send_error(404)
            return self.send(200, render_preview(result, n), "image/png")
        n = int(m.group(5))
        if not 1 <= n <= sum(g.kind != "group" for g in result.graphics):
            return self.send_error(404)
        self.send(200, render_graphic(result, n), "image/png")

    def do_POST(self):
        if not self.local_only():
            return
        # a custom header cannot be sent by another website's form, so only this page can post
        if self.headers.get("X-Artwork-Checker") != "1" or self.path not in ROUTES:
            return self.send_error(403)
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = -1
        if length < 0:
            return self.reply(400, {"error": "The request did not arrive intact. Try again."})
        if length > MAX_BODY:
            return self.reply(413, {"error": "Those files are too large for the checker (limit about 300 MB in total)."})
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
            if not isinstance(body, dict):
                raise Problem("The request did not arrive intact. Try again.")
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
    ic.safe_console()
    serve(open_browser="--no-browser" not in sys.argv)

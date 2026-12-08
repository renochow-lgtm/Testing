"""Product codes and barcodes: check digits, the product-code master, and what is
printed and encoded on the artwork.

  python codes.py validate master.csv          check the master itself
  python codes.py prepare  master.csv          also write a Data Merge file for InDesign
"""
from __future__ import annotations

import csv
import io
import re
import sys
from pathlib import Path

COLUMNS = {"product code": "product_code", "productcode": "product_code", "sku": "product_code",
           "ean": "ean", "ean13": "ean", "ean-13": "ean", "upc": "upc", "upc-a": "upc", "upca": "upc",
           "description": "description", "product description": "description",
           "serial code": "serial_code", "serialcode": "serial_code", "serial": "serial_code"}
EAN13_NOMINAL_MM = 31.35   # width of the bars alone at 100% magnification
MIN_MAGNIFICATION = 0.80


def check_digit(body: str) -> str:
    """GS1 check digit for the digits before it (works for EAN-8/13, UPC-A, GTIN-14)."""
    total = sum(int(d) * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(body)))
    return str((10 - total % 10) % 10)


def valid_gtin(code: str) -> bool:
    return code.isdigit() and len(code) in (8, 12, 13, 14) and check_digit(code[:-1]) == code[-1]


_L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"]
_PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"]


def ean13_modules(code: str) -> str:
    """The 95 bars and spaces of an EAN-13 as a string of 1s (bar) and 0s (space).
    A 12-digit UPC-A is the same symbol with a 0 in front."""
    code = code.zfill(13) if len(code) == 12 else code
    if len(code) != 13 or not valid_gtin(code):
        raise ValueError(f"{code} is not a valid EAN-13 / UPC-A")
    g = lambda d: "".join("1" if c == "0" else "0" for c in _L[d])[::-1]   # G: R-code reversed
    r = lambda d: "".join("1" if c == "0" else "0" for c in _L[d])        # R: L-code inverted
    left = "".join(_L[int(d)] if par == "L" else g(int(d)) for d, par in zip(code[1:7], _PARITY[int(code[0])]))
    return "101" + left + "01010" + "".join(r(int(d)) for d in code[7:]) + "101"


def forms(code: str) -> set[str]:
    """A UPC-A and the EAN-13 with a 0 in front of it are the same barcode."""
    out = {code}
    if len(code) == 13 and code[0] == "0":
        out.add(code[1:])
    if len(code) == 12:
        out.add("0" + code)
    return out


def explain_bad(code: str, kind: str) -> str | None:
    """Why a value from the master is not a usable EAN / UPC, or None if it is fine."""
    want = {"ean": 13, "upc": 12}[kind]
    raw = code.strip()
    if not raw:
        return None
    if re.fullmatch(r"\d+(\.\d+)?[eE]\+?\d+", raw):
        return f"{raw} is in scientific notation: a spreadsheet has damaged this value"
    if raw.endswith(".0") and raw[:-2].isdigit():
        return f"{raw} was saved as a number, not text"
    if not raw.isdigit():
        return f"{raw} contains characters other than digits"
    if len(raw) == want - 1 and valid_gtin(raw.zfill(want)):
        return f"{raw} has {len(raw)} digits: a leading zero was stripped (should be {raw.zfill(want)})"
    if len(raw) != want:
        return f"{raw} has {len(raw)} digits; {kind.upper()} needs {want}"
    if not valid_gtin(raw):
        return f"{raw} fails its check digit (last digit should be {check_digit(raw[:-1])})"
    return None


def read_master(path: Path) -> tuple[list[dict], list[str]]:
    """Rows of the product-code master, plus anything wrong with the file itself."""
    problems, table = [], []
    if path.suffix.lower() == ".xls":
        raise ValueError(f"{path.name} is an old-format Excel file. Save it as .xlsx or .csv.")
    if path.suffix.lower() in (".xlsx", ".xlsm"):
        import openpyxl
        try:
            ws = openpyxl.load_workbook(path, read_only=True, data_only=True).worksheets[0]
        except PermissionError:
            raise ValueError(f"{path.name} is locked by another program. Close it in Excel and try again.")
        except Exception:
            raise ValueError(f"{path.name} could not be read. Save it as .xlsx without a password, or as .csv.")
        for row in ws.iter_rows(values_only=True):
            table.append(["" if v is None else (str(int(v)) if isinstance(v, float) and v.is_integer() else str(v))
                          for v in row])
    else:
        data = path.read_bytes()
        for enc in ("utf-8-sig", "utf-16", "cp1252"):
            try:
                text = data.decode(enc)
                break
            except UnicodeError:
                continue
        else:
            raise ValueError(f"{path.name} is not a readable text file.")
        if enc == "cp1252":
            problems.append("The file is not saved as UTF-8, so accented and Asian characters may be wrong.")
        sample = text[:4000]
        delim = max(",;\t", key=sample.count)
        table = list(csv.reader(io.StringIO(text), delimiter=delim))
    table = [r for r in table if any(c.strip() for c in r)]
    if not table:
        raise ValueError(f"{path.name} is empty.")
    head = [COLUMNS.get(re.sub(r"\s+", " ", h.strip().lower()), None) for h in table[0]]
    if "product_code" not in head or not ({"ean", "upc"} & set(head)):
        raise ValueError(f"{path.name} needs a 'Product Code' column and an 'EAN' or 'UPC' column in its first row. "
                         f"Found: {', '.join(h.strip() for h in table[0])}")
    rows, seen = [], {}
    for n, raw in enumerate(table[1:], 2):
        row = {"row": n, "product_code": "", "ean": "", "upc": "", "description": "", "serial_code": ""}
        for key, val in zip(head, raw):
            if key:
                row[key] = val.strip()
        for kind in ("ean", "upc"):   # '4 000000 000013 and 4-000000-000013 are the same number typed for the eye
            tidy = re.sub(r"[\s\u00a0-]", "", row[kind].lstrip("'\u2019"))
            if tidy.isdigit():
                row[kind] = tidy
        if not row["product_code"]:
            continue
        for kind in ("ean", "upc"):
            why = explain_bad(row[kind], kind)
            if why:
                problems.append(f"Row {n} ({row['product_code']}), {kind.upper()}: {why}")
            elif row[kind]:
                if row[kind] in seen and seen[row[kind]] != row["product_code"]:
                    problems.append(f"Row {n}: {kind.upper()} {row[kind]} is also used by {seen[row[kind]]}")
                seen[row[kind]] = row["product_code"]
        rows.append(row)
    return rows, problems


def printed_numbers(lines) -> dict[str, list]:
    """Digit strings printed on the artwork, with the gaps a barcode's caption has
    closed up: '0 88879 12345 6' reads as 088879123456. Maps number -> lines."""
    found = {}
    for ln in lines:
        for m in re.finditer(r"(?<![\w.,-])\d[\d ]{6,18}\d(?![\w.,-]|\s*(?:mm|cm|g|kg|Hz|V|W|m)\b)", ln.text):
            digits = m.group(0).replace(" ", "")
            if 11 <= len(digits) <= 14:
                found.setdefault(digits, []).append(ln)
    return found


def write_data_merge(rows: list[dict], path: Path, barcode_folder: str = "") -> Path:
    """Tab-separated UTF-16 text: the one format InDesign Data Merge reads reliably
    for every language, and one where leading zeros cannot be lost."""
    out = path.with_name(path.stem + "_datamerge.txt")
    head = ["Product Code", "EAN", "UPC", "Description", "Serial Code"] + (["@BarcodeImage"] if barcode_folder else [])
    lines = ["\t".join(head)]
    for r in rows:
        cells = [r["product_code"], r["ean"], r["upc"], r["description"], r["serial_code"]]
        if barcode_folder:
            cells.append(str(Path(barcode_folder) / f"{r['product_code']}.png"))
        lines.append("\t".join(c.replace("\t", " ").replace("\n", " ") for c in cells))
    out.write_bytes(b"\xff\xfe" + "\r\n".join(lines).encode("utf-16-le"))
    return out


def main(argv=None) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(errors="replace")
        except (AttributeError, ValueError):
            pass
    args = sys.argv[1:] if argv is None else argv
    if len(args) < 2 or args[0] not in ("validate", "prepare"):
        print(__doc__)
        return 2
    path = Path(args[1])
    try:
        rows, problems = read_master(path)
    except (ValueError, OSError) as err:
        print(err)
        return 2
    print(f"{path.name}: {len(rows)} product(s), {len(problems)} problem(s)")
    for p in problems:
        print("  " + p)
    if args[0] == "prepare":
        if problems:
            print("Fix the problems above before preparing a Data Merge file.")
            return 1
        print(f"Data Merge file: {write_data_merge(rows, path, args[2] if len(args) > 2 else '')}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())

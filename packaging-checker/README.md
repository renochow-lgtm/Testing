# Packaging artwork rules checker (IPIG first)

Reads an exported artwork PDF and flags errors in its text, languages, codes and
print setup. It runs on your own laptop: no AI, no OCR, no upload. It flags
problems; it never approves a file. Sign-off stays with people.

It works because InDesign PDFs keep their text live. If the text has been
outlined or the PDF is a flat image, this tool cannot read it and says so.

## Set up (once)

1. Install Python 3.10 or newer.
2. In this folder, run:

```bash
pip install -r requirements.txt
```

## Use

**1. Draft a config for the product** (once per product):

```bash
python ipig_check.py init MyProduct_IPIG.pdf -o myproduct.json
```

Open `myproduct.json` and correct it against the approved spec. The draft is
read off the artwork itself, so until you correct it, it proves nothing.
Set `product_name` and `panels_per_page`. See `example-product.json`.

**2. Check an artwork:**

```bash
python ipig_check.py check MyProduct_IPIG.pdf --config myproduct.json
```

**3. Compare against the last approved IPIG** (best for a new variant):

```bash
python ipig_check.py check New_IPIG.pdf --config new.json --reference Approved_IPIG.pdf
```

Put the expected changes in `reference_substitutions` (old product name to new,
old model code to new). Everything else that differs is listed.

**4. Compare against approved copy in Word or Excel:**

```bash
python ipig_check.py check MyProduct_IPIG.pdf --config myproduct.json --master copy.xlsx legal.docx
```

Every cell or paragraph of 12 characters or more must appear word-for-word on
the artwork. Line breaks and curly quotes are ignored.

## Output

Two files, written next to the PDF (or to the folder given with `-o`):

- `<name>_report.xlsx`: one row per finding with Check, Result, Location,
  Confidence, Evidence.
- `<name>_annotated.pdf`: the artwork with each finding boxed and numbered.
  Red is Fail, orange is Check manually.

## What it checks

| Area | Checks |
|---|---|
| Print setup | Fonts embedded, bleed in the export, image resolution, minimum text size, text near the trim edge or across a fold |
| Languages | Every expected language present, unexpected languages, language header spelling, look-alike letters from another alphabet, the same text under two languages, Simplified characters in Traditional Chinese text |
| Codes and copy | Model / product codes against the expected list, product name spelling, web addresses, copyright year, repeated words and phrases |
| Approved reference | Every text block added, removed or changed against a previously approved PDF |
| Approved master | Every string in the Word / Excel master found word-for-word |

## What it does not check

- Logos and regulatory marks (presence, version, size, clear space). They are
  vector art, not text. This is the job of the AI vision step.
- Colour, Pantone, CMF, dielines, dimensions.
- Whether a translation is correct. It only checks that text matches the
  approved master or reference.
- Arabic, when the PDF font cannot be mapped back to text. The report says
  which blocks were skipped so they can be proofread by eye.
- Barcodes. IPIGs have none; this comes with the retail box and label checker.

## Tests

```bash
python -m pytest test_ipig_check.py
```

The tests build a small artwork with known errors and confirm each is caught.

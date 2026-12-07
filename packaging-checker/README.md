# Packaging artwork rules checker (IPIG first)

Reads an exported artwork PDF and flags errors in its text, languages, codes and
print setup. It runs on your own laptop: no AI, no OCR, no upload. It flags
problems; it never approves a file. Sign-off stays with people.

It works because InDesign PDFs keep their text live. If the text has been
outlined or the PDF is a flat image, this tool cannot read it and says so.

## Start it (Windows)

1. Install Python 3.10 or newer (python.org or the company software portal).
   Tick "Add python.exe to PATH" in the installer.
2. Double-click **Start Checker.bat**. The first run sets itself up, which
   takes a minute or two and needs internet access once.
3. The checker opens in the browser at `http://127.0.0.1:8765`.

Keep the black window open while you use the page. Close it to stop.

The page is served by your own computer and only answers on that computer.
Files you drop on it are not uploaded anywhere.

## Use the page

1. **Files.** Drop in the artwork PDF. Optionally add the last approved PDF
   (to list what changed) and the approved copy in Word or Excel.
2. **Product details.** Say what the artwork should contain: product name,
   model codes, languages, panels per page. "Fill in from artwork" gives a
   starting point read off the PDF itself. Correct it against the approved
   spec, because until you do, it only confirms the artwork agrees with itself.
   "Save" keeps the details for next time, in the `products` folder.
3. **Run check.** Findings appear on the right. Click a finding to see that
   spot on the artwork. Click Fail / Check manually / Pass to filter.

For a new variant, put the expected swaps under "Expected changes from the
reference" (old product name => new, old model code => new). Everything else
that differs from the approved PDF is listed.

Approved copy: every cell or paragraph of 12 characters or more must appear
word-for-word on the artwork. Line breaks and curly quotes are ignored.

## Command line (optional)

The same checks run without the page, which suits batches:

```bash
pip install -r requirements.txt
```

```bash
python ipig_check.py init MyProduct_IPIG.pdf -o myproduct.json
```

```bash
python ipig_check.py check MyProduct_IPIG.pdf --config myproduct.json --reference Approved_IPIG.pdf --master copy.xlsx legal.docx
```

See `example-product.json` for the config format.

## Output

Two files, downloaded from the page (or written next to the PDF on the command line):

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

The tests build a small artwork with known errors and confirm each is caught,
through both the command line and the web page.

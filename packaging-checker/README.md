# Packaging artwork checker

Reads exported artwork PDFs (IPIGs, retail boxes, labels) and flags errors in
text, languages, codes, barcodes, logos and print setup. It runs on your own
laptop: it never calls an AI and never uploads anything. It flags problems; it
never approves a file. Sign-off stays with people.

It works because InDesign PDFs keep their text and vector art live. If text has
been outlined or the PDF is a flat image, the tool cannot read it and says so.

The `indesign` folder holds three InDesign scripts for the production side
(preflight, regional batch export, vector barcodes). They have their own README.

## Start it (Windows)

1. Install Python 3.10 or newer (python.org or the company software portal).
   Tick "Add python.exe to PATH" in the installer.
2. Double-click **Start Checker.bat**. The first run sets itself up, which
   takes a minute or two and needs internet access once.
3. The checker opens in the browser at `http://127.0.0.1:8765`.

Keep the black window open while you use the page. Close it to stop.

To confirm everything works on this computer, double-click **Run Self Test.bat**.
It checks a made-up artwork with known errors and says "Everything works." or
lists what is wrong. It uses no real artwork.

After copying in a newer version of the checker, just start it as usual: it
installs anything new by itself.

The page is served by your own computer and only answers on that computer.
Files you drop on it stay on it.

## Use the page

1. **Files.** Drop in one or more artwork PDFs. Several PDFs are checked as one
   batch against the same product details. Optional extras:
   - the last approved PDF, to list what changed;
   - the approved copy in Word or Excel;
   - the product-code list (CSV or Excel), for barcode checks.
2. **Product details.** Say what the artwork should contain: product name,
   model codes, languages, panels per page, logos that must be present.
   "Fill in from artwork" gives a starting point read off the PDF itself.
   Correct it against the approved spec, because until you do, it only confirms
   the artwork agrees with itself. "Save" keeps the details for next time.
3. **Run check.** Findings appear on the right, one tab per file. Click a
   finding to see that spot on the artwork. Click Fail / Check manually / Pass
   to filter.

### Batches of variants

With two or more PDFs, a "Differences between files" tab lists every text block
that is not identical across the set, using the first file as the baseline.
Expected swaps (product name, model code) go under "Expected changes from the
reference" so they are not reported. "Combined Excel" gives one workbook with a
summary, every finding, and the differences.

### Logo library

The checker cannot know what a CE mark looks like until you show it one.

1. Run a check on an approved artwork and open "Graphics found".
2. Type a name under a logo (for example `CE`) and press "Save to logo library".
   The crop is kept in the `logos` folder on your laptop.
3. Tick that logo under "Logos that must be present" in the product details.

From then on each artwork is searched for every saved logo. Matching is by
shape: a stretched, cropped or redrawn mark does not match and is reported for
a manual look. To enforce a minimum size or clear space, copy
`example-logos.json` into the `logos` folder as `logos.json` and edit it.

Matching by shape cannot tell two versions of a mark apart if their outlines
are near-identical, and it does not look at colour. Use the AI step or your
eyes for version and colour.

### Barcodes, QR codes and the product-code list

Every barcode and QR code on the artwork is read the way a scanner would.

- The bars must encode the same number that is printed under them.
- The check digit must be valid.
- The barcode must be at least 80% of nominal size, with a clear quiet zone.
- QR codes must open a web address on the allowed list.
- With a product-code list loaded, the barcode must belong to the product code
  printed on the same artwork, and the EAN and UPC must match the list.

The list needs a `Product Code` column and an `EAN` and/or `UPC` column (see
`example-product-codes.csv`). The list itself is checked first: numbers turned
into `8.88E+12` by Excel, UPCs that lost their leading zero, bad check digits
and one code used by two products are all reported.

### AI checks (optional, inside the Razer tenant only)

The checker does not use AI. For the judgement calls it cannot make (logo
version, claims wording, layout sense) it prepares the material for the
approved internal assistant:

1. Open "AI checks" and download the AI pack. It is a zip with five prompts
   (one per check family), panel images, logo crops and the artwork text.
2. In Copilot inside the Razer tenant, paste one prompt and attach the images
   it names. Do not use a public AI tool for unreleased artwork.
3. Paste the table Copilot returns into the box and press "Add to report".

AI rows are marked "AI" in the report. An AI "Fail" is recorded as "Check
manually", and an AI "Pass" under 90% confidence is too. Only the rules can
fail a file, and nothing can pass it but a person.

## Output

- `<name>_report.xlsx`: one row per finding with Check, Result, Location,
  Confidence, Evidence, plus Source (Rules or AI) and the requirement it serves.
- `<name>_annotated.pdf`: the artwork with each finding boxed and numbered.
  Red is Fail, orange is Check manually.
- `batch_report.xlsx` for batches, and a zip of everything.

## What it checks

| Area | Checks |
|---|---|
| Print setup | Fonts embedded, bleed in the export, image resolution, minimum text size, text near the trim edge or across a fold |
| Languages | Every expected language present, unexpected languages, language header spelling, look-alike letters from another alphabet, the same text under two languages, Simplified characters in Traditional Chinese text |
| Codes and copy | Model / product codes against the expected list, product name spelling, web addresses, copyright year, repeated words and phrases |
| Barcodes | Bars against printed number, check digit, size, quiet zone, right product, EAN / UPC against the product-code list, QR destinations |
| Logos | Required logos present, minimum size, clear space, look-alikes that are not an exact match |
| Approved reference | Every text block added, removed or changed against a previously approved PDF |
| Approved master | Every string in the Word / Excel master found word-for-word |
| Batch | Every text block that differs between variant files |

## What it does not check

- Colour, Pantone, CMF, dielines, dimensions. These stay with people.
- Whether a translation is correct. It only checks that text matches the
  approved master or reference.
- Whether a logo is the current version, when the versions share an outline.
- Arabic, when the PDF font cannot be mapped back to text. The report says
  which blocks were skipped so they can be proofread by eye.
- Barcode print quality on the real substrate. A verifier at the printer does that.

## Command line (optional)

```bash
pip install -r requirements.txt
```

```bash
python ipig_check.py init MyProduct_IPIG.pdf -o myproduct.json
```

```bash
python ipig_check.py check Variant_A.pdf Variant_B.pdf --config myproduct.json --reference Approved_IPIG.pdf --master copy.xlsx legal.docx --codes product-codes.csv
```

Check the product-code list on its own, or turn it into a Data Merge file for
InDesign (UTF-16, tab-separated, leading zeros kept):

```bash
python codes.py validate product-codes.csv
```

```bash
python codes.py prepare product-codes.csv
```

See `example-product.json` for the config format.

## Tests

```bash
python selftest.py
```

A quick check that the install works (the same thing the .bat file runs).

```bash
python -m pip install pytest
```

```bash
python -m pytest test_ipig_check.py
```

The full suite. It builds small artworks and labels with known errors and
confirms each is caught, through both the command line and the web page. It
also feeds the checker damaged, empty and password-protected files and bad
product details, and confirms each gets a plain explanation, not a crash. One
test runs the InDesign barcode script against a stand-in for InDesign (needs
Node.js; skipped without it) and scans the bars it draws.

## Status

Built and tested on Linux against one sample IPIG and synthetic labels. Not yet
run on Windows, and not yet run on a real retail box or label.

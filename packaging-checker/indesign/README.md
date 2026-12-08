# InDesign scripts

Three scripts for InDesign on Windows or Mac. They are plain `.jsx` files and
need no install beyond copying.

**Status: not yet run inside InDesign.** They were written against the InDesign
scripting reference and syntax-checked, and the barcode maths is tested (the
bars it draws scan correctly in a simulation). The first run should be on a
copy of a document, never on a live job.

## Install

1. In InDesign open Window > Utilities > Scripts.
2. Right-click the "User" folder and choose "Reveal in Explorer".
3. Copy the three `.jsx` files into the "Scripts Panel" folder that opens.
4. Double-click a script in the panel to run it on the open document.

## Settings

Each script has a short settings block at the top. Open it in Notepad and
change the values to match the template:

| Setting | Default | Used by |
|---|---|---|
| `REGION_LAYERS` | `EU`, `AP`, `NASA` | Batch Export Regions |
| `DIELINE_LAYER` | `Dieline - Do Not Print` | Preflight Gate, Batch Export Regions |
| `PDF_PRESET` | `[High Quality Print]` | Batch Export Regions |
| `OUTPUT_FOLDER_NAME` | `Packaging_Exports` | Batch Export Regions |
| `MIN_PPI`, `MIN_BLEED_MM` | 300, 3 | Preflight Gate, Batch Export Regions |
| `FRAME_NAME` | `Barcode` | Place Vector Barcodes |
| `CODE_COLUMNS`, `PRODUCT_COLUMN` | `EAN` then `UPC`; `Product Code` | Place Vector Barcodes |

Layer names must match exactly, including capitals.

## Preflight Gate

Lists what would go wrong at the printer: overset text, missing or out-of-date
links, missing fonts, images under 300 ppi, document bleed under 3 mm, and a
dieline layer that would print. It changes nothing.

## Batch Export Regions

Exports one PDF per region layer (`Name_EU.pdf`, `Name_AP.pdf`,
`Name_NASA.pdf`) into a folder beside the document. It shows one region layer
at a time, runs the preflight checks first, and puts layer visibility back as
it was afterwards, even if an export fails.

Set up the document with shared artwork on common layers and each region's
marks and text on its own layer.

## Place Vector Barcodes

Draws EAN-13 / UPC-A barcodes as vector bars from the product-code CSV.

1. Lay out the document so each page shows its product code as text (a Data
   Merged document already does).
2. On each page, name the placeholder frame `Barcode` in the Layers panel.
3. Run the script and pick the CSV (the same list the checker uses).

Each page gets the barcode of the product code printed on it. A code that fails
its check digit is refused. A frame too small for a scannable barcode gets a
warning. Running it again replaces the earlier bars; one Undo removes them.

Export the result and run it through the checker with the same CSV: the checker
scans the bars and confirms they belong to that product.

## Data Merge

For variant text (product name, codes, descriptions), use InDesign's own Data
Merge with a file prepared by the checker, which keeps leading zeros and every
language intact:

```bash
python codes.py prepare product-codes.csv
```

Then Window > Utilities > Data Merge > Select Data Source and choose the
`_datamerge.txt` file it wrote.

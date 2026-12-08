/*
  Place Vector Barcodes.jsx
  Draws EAN-13 / UPC-A barcodes as vector bars straight from the product-code
  CSV, one per page, so a barcode can never come from the wrong SKU or a stale
  PNG, and never prints soft.

  How it finds things:
  - Each page is matched to the CSV row whose Product Code appears in the text on
    that page (this is how a Data Merged document is laid out).
  - On that page it fills the frame named "Barcode" (name it in the Layers panel,
    or give it the script label "Barcode").

  It refuses any code that fails its check digit, and warns when a frame is too
  small for the barcode to scan. Running it again replaces the earlier bars.
  One Undo removes everything it drew.

  Run: Window > Utilities > Scripts, then double-click this script.
*/

// ---- settings: edit to match the template --------------------------------
var FRAME_NAME = "Barcode";          // name or script label of the placeholder frame
var CODE_COLUMNS = ["EAN", "UPC"];   // use the first of these that has a value
var PRODUCT_COLUMN = "Product Code";
var DRAW_DIGITS = true;              // print the number under the bars
var DIGIT_STYLE = "Barcode Digits";  // paragraph style for the number, if it exists
var BAR_SWATCH = "Black";
// --------------------------------------------------------------------------

var L_CODES = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
var PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
var QUIET_LEFT = 11, QUIET_RIGHT = 7, SYMBOL = 95;   // widths in modules
var NOMINAL_MODULE_MM = 0.33, MIN_MAGNIFICATION = 0.8;

function checkDigit(body) {
    var total = 0;
    for (var i = 0; i < body.length; i++) {
        var digit = parseInt(body.charAt(body.length - 1 - i), 10);
        total += digit * (i % 2 === 0 ? 3 : 1);
    }
    return String((10 - (total % 10)) % 10);
}

function validGtin(code) {
    if (!/^\d+$/.test(code)) { return false; }
    if (code.length != 12 && code.length != 13) { return false; }
    return checkDigit(code.substr(0, code.length - 1)) == code.charAt(code.length - 1);
}

function invert(bits) {
    var out = "";
    for (var i = 0; i < bits.length; i++) { out += bits.charAt(i) == "0" ? "1" : "0"; }
    return out;
}

function reverse(bits) {
    var out = "";
    for (var i = bits.length - 1; i >= 0; i--) { out += bits.charAt(i); }
    return out;
}

function ean13Modules(code) {
    // 95 characters of 1 (bar) and 0 (space). A 12-digit UPC-A gets a 0 in front.
    if (code.length == 12) { code = "0" + code; }
    if (code.length != 13 || !validGtin(code)) { throw new Error(code + " is not a valid EAN-13 / UPC-A"); }
    var parity = PARITY[parseInt(code.charAt(0), 10)];
    var out = "101";
    var i, d;
    for (i = 1; i <= 6; i++) {
        d = parseInt(code.charAt(i), 10);
        out += parity.charAt(i - 1) == "L" ? L_CODES[d] : reverse(invert(L_CODES[d]));
    }
    out += "01010";
    for (i = 7; i <= 12; i++) { out += invert(L_CODES[parseInt(code.charAt(i), 10)]); }
    return out + "101";
}

function barRuns(modules) {
    // [start, width] in modules for each run of bars, so each bar is one rectangle.
    var runs = [], start = -1;
    for (var i = 0; i <= modules.length; i++) {
        var on = i < modules.length && modules.charAt(i) == "1";
        if (on && start < 0) { start = i; }
        if (!on && start >= 0) { runs.push([start, i - start]); start = -1; }
    }
    return runs;
}

function parseCsv(text) {
    // Rows of cells. Handles quoted cells, commas inside quotes, tabs and semicolons.
    text = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
    var firstLine = text.split("\n")[0];
    var delim = ",";
    if (firstLine.split("\t").length > firstLine.split(delim).length) { delim = "\t"; }
    if (firstLine.split(";").length > firstLine.split(delim).length) { delim = ";"; }
    var rows = [], row = [], cell = "", quoted = false;
    for (var i = 0; i < text.length; i++) {
        var ch = text.charAt(i);
        if (quoted) {
            if (ch == "\"" && text.charAt(i + 1) == "\"") { cell += "\""; i++; }
            else if (ch == "\"") { quoted = false; }
            else { cell += ch; }
        } else if (ch == "\"") { quoted = true; }
        else if (ch == delim) { row.push(cell); cell = ""; }
        else if (ch == "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
        else { cell += ch; }
    }
    if (cell.length || row.length) { row.push(cell); rows.push(row); }
    return rows;
}

function trim(s) { return String(s).replace(/^\s+|\s+$/g, ""); }

function readProducts(rows) {
    // [{product, code, column}] plus a list of rows that cannot be used.
    var head = rows[0], col = {}, i;
    for (i = 0; i < head.length; i++) { col[trim(head[i]).toLowerCase()] = i; }
    if (col[PRODUCT_COLUMN.toLowerCase()] === undefined) {
        throw new Error("The CSV has no \"" + PRODUCT_COLUMN + "\" column in its first row.");
    }
    var products = [], bad = [];
    for (i = 1; i < rows.length; i++) {
        var product = trim(rows[i][col[PRODUCT_COLUMN.toLowerCase()]] || "");
        if (!product) { continue; }
        var code = "", column = "";
        for (var c = 0; c < CODE_COLUMNS.length; c++) {
            var idx = col[CODE_COLUMNS[c].toLowerCase()];
            if (idx !== undefined && trim(rows[i][idx] || "")) { code = trim(rows[i][idx]); column = CODE_COLUMNS[c]; break; }
        }
        if (!code) { bad.push(product + ": no " + CODE_COLUMNS.join(" or ") + " in the CSV"); }
        else if (!validGtin(code)) { bad.push(product + ": " + column + " " + code + " is not valid (wrong length, or fails its check digit)"); }
        else { products.push({ product: product, code: code, column: column }); }
    }
    return { products: products, bad: bad };
}

function pageText(page) {
    var text = "";
    for (var i = 0; i < page.textFrames.length; i++) {
        try { text += " " + page.textFrames[i].contents; } catch (e) {}
    }
    return text;
}

function findFrame(page) {
    var items = page.allPageItems;
    for (var i = 0; i < items.length; i++) {
        if (items[i].name == FRAME_NAME || items[i].label == FRAME_NAME) { return items[i]; }
    }
    return null;
}

function removeOld(page) {
    var groups = page.groups;
    for (var i = groups.length - 1; i >= 0; i--) {
        if (groups[i].label == "Vector barcode") { groups[i].remove(); }
    }
}

function drawBarcode(doc, page, frame, item) {
    // Returns a warning string, or "" when the barcode is full size.
    var b = frame.geometricBounds;                 // [top, left, bottom, right] in mm
    var width = b[3] - b[1], height = b[2] - b[0];
    var module = width / (QUIET_LEFT + SYMBOL + QUIET_RIGHT);
    var digitsHeight = DRAW_DIGITS ? Math.min(height * 0.2, module * 9) : 0;
    var top = b[0], bottom = b[2] - digitsHeight, left = b[1] + QUIET_LEFT * module;
    var black = doc.swatches.itemByName(BAR_SWATCH), none = doc.swatches.itemByName("None");
    var runs = barRuns(ean13Modules(item.code));
    var pieces = [];
    for (var i = 0; i < runs.length; i++) {
        var rect = page.rectangles.add(frame.itemLayer);
        rect.geometricBounds = [top, left + runs[i][0] * module, bottom, left + (runs[i][0] + runs[i][1]) * module];
        rect.fillColor = black;
        rect.strokeColor = none;
        rect.strokeWeight = 0;
        pieces.push(rect);
    }
    if (DRAW_DIGITS) {
        var tf = page.textFrames.add(frame.itemLayer);
        tf.geometricBounds = [bottom, b[1], b[2], b[3]];
        tf.contents = item.code;
        var para = tf.paragraphs[0];
        var style = doc.paragraphStyles.itemByName(DIGIT_STYLE);
        if (style.isValid) { para.appliedParagraphStyle = style; }
        else { para.justification = Justification.CENTER_ALIGN; para.pointSize = Math.max(4, digitsHeight * 2.2); }
        pieces.push(tf);
    }
    var group = page.groups.add(pieces);
    group.label = "Vector barcode";
    group.name = "Barcode " + item.code;
    var magnification = module / NOMINAL_MODULE_MM;
    if (magnification < MIN_MAGNIFICATION) {
        return "frame is too narrow: barcode is " + Math.round(magnification * 100) + "% of nominal (minimum 80%, needs " +
               (Math.round((QUIET_LEFT + SYMBOL + QUIET_RIGHT) * NOMINAL_MODULE_MM * MIN_MAGNIFICATION * 10) / 10) + " mm wide)";
    }
    return "";
}

function placeAll(doc, products) {
    var log = { placed: [], warned: [], skipped: [] };
    for (var p = 0; p < doc.pages.length; p++) {
        var page = doc.pages[p];
        var text = pageText(page), match = null, matches = 0;
        for (var i = 0; i < products.length; i++) {
            if (text.indexOf(products[i].product) >= 0) { match = products[i]; matches++; }
        }
        if (matches === 0) { log.skipped.push("Page " + page.name + ": no product code from the CSV found in its text"); continue; }
        if (matches > 1) { log.skipped.push("Page " + page.name + ": more than one product code on the page, so the barcode is ambiguous"); continue; }
        var frame = findFrame(page);
        if (!frame) { log.skipped.push("Page " + page.name + " (" + match.product + "): no frame named \"" + FRAME_NAME + "\""); continue; }
        removeOld(page);
        var warning = drawBarcode(doc, page, frame, match);
        log.placed.push("Page " + page.name + ": " + match.product + " = " + match.column + " " + match.code);
        if (warning) { log.warned.push("Page " + page.name + " (" + match.product + "): " + warning); }
    }
    return log;
}

function mainBarcodes() {
    if (!app.documents.length) { alert("Open the merged document first."); return; }
    var doc = app.activeDocument;
    var file = File.openDialog("Choose the product-code CSV");
    if (!file) { return; }
    file.encoding = "UTF-8";
    if (!file.open("r")) { alert("Could not open " + file.name); return; }
    var text = file.read();
    file.close();

    var data;
    try { data = readProducts(parseCsv(text)); }
    catch (err) { alert(err.message); return; }
    if (!data.products.length) { alert("No usable rows in the CSV.\n\n" + data.bad.slice(0, 10).join("\n")); return; }

    var oldUnits = app.scriptPreferences.measurementUnit, log = null;
    app.scriptPreferences.measurementUnit = MeasurementUnits.MILLIMETERS;
    try {
        app.doScript(function () { log = placeAll(doc, data.products); }, ScriptLanguage.JAVASCRIPT, [],
                     UndoModes.ENTIRE_SCRIPT, "Place Vector Barcodes");
    } finally {
        app.scriptPreferences.measurementUnit = oldUnits;
    }

    var lines = ["Placed " + log.placed.length + " barcode(s)."];
    if (log.warned.length) { lines.push("", "TOO SMALL TO SCAN RELIABLY:"); lines = lines.concat(log.warned.slice(0, 8)); }
    if (log.skipped.length) { lines.push("", "SKIPPED:"); lines = lines.concat(log.skipped.slice(0, 8)); }
    if (data.bad.length) { lines.push("", "CSV ROWS NOT USED:"); lines = lines.concat(data.bad.slice(0, 8)); }
    alert("Place Vector Barcodes\n\n" + lines.join("\n"));
}

if (typeof app !== "undefined" && app.documents) { mainBarcodes(); }

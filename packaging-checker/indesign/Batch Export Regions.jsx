/*
  Batch Export Regions.jsx
  Exports one print PDF per region from the open document by showing one region
  layer at a time: Name_EU.pdf, Name_AP.pdf, Name_NASA.pdf.

  Before exporting it runs the same checks as Preflight Gate and stops if there
  are problems, unless you choose to continue. Layer visibility is put back
  exactly as it was, even if the export fails.

  Run: Window > Utilities > Scripts, then double-click this script.
*/

// ---- settings: edit to match the template --------------------------------
var REGION_LAYERS = ["EU", "AP", "NASA"];
var DIELINE_LAYER = "Dieline - Do Not Print";
var PDF_PRESET = "[High Quality Print]";
var OUTPUT_FOLDER_NAME = "Packaging_Exports";   // created beside the document
var MIN_PPI = 300;
var MIN_BLEED_MM = 3;
// --------------------------------------------------------------------------

function pageOf(item) {
    try {
        if (item.parentPage && item.parentPage.isValid) { return "page " + item.parentPage.name; }
    } catch (e) {}
    return "pasteboard";
}

function blockers(doc) {
    // The problems that make a PDF wrong: overset text, missing links, missing fonts.
    var found = [];
    var i;
    for (i = 0; i < doc.stories.length; i++) {
        if (doc.stories[i].overflows) {
            var frames = doc.stories[i].textContainers;
            found.push("Overset text on " + (frames.length ? pageOf(frames[frames.length - 1]) : "unknown page"));
        }
    }
    for (i = 0; i < doc.links.length; i++) {
        if (doc.links[i].status == LinkStatus.LINK_MISSING) { found.push("Missing link: " + doc.links[i].name); }
    }
    for (i = 0; i < doc.fonts.length; i++) {
        if (doc.fonts[i].status != FontStatus.INSTALLED) { found.push("Font not available: " + doc.fonts[i].name); }
    }
    return found;
}

function oversetWithLayer(doc, layerName) {
    // Overset text can differ by region, because each region shows different frames.
    var found = [];
    for (var i = 0; i < doc.stories.length; i++) {
        var story = doc.stories[i];
        if (!story.overflows) { continue; }
        var frames = story.textContainers;
        for (var j = 0; j < frames.length; j++) {
            if (frames[j].itemLayer.name == layerName) { found.push(pageOf(frames[j])); break; }
        }
    }
    return found;
}

function mainExport() {
    if (!app.documents.length) { alert("Open a document first."); return; }
    var doc = app.activeDocument;

    var docFolder = null;
    try { docFolder = doc.filePath; } catch (e) { docFolder = null; }
    if (!docFolder) { alert("Save the document first, so the PDFs have somewhere to go."); return; }

    var present = [], missing = [];
    for (var i = 0; i < REGION_LAYERS.length; i++) {
        if (doc.layers.itemByName(REGION_LAYERS[i]).isValid) { present.push(REGION_LAYERS[i]); }
        else { missing.push(REGION_LAYERS[i]); }
    }
    if (!present.length) {
        alert("None of these layers exist in this document: " + REGION_LAYERS.join(", ") +
              "\n\nEdit REGION_LAYERS at the top of the script to match the layer names.");
        return;
    }

    var problems = blockers(doc);
    if (problems.length) {
        var list = problems.slice(0, 10).join("\n") + (problems.length > 10 ? "\n... and " + (problems.length - 10) + " more" : "");
        if (!confirm("These problems will be in the exported PDFs:\n\n" + list + "\n\nExport anyway?", true, "Batch Export Regions")) { return; }
    }

    var preset = app.pdfExportPresets.itemByName(PDF_PRESET);
    var presetNote = "";
    if (!preset.isValid) {
        preset = app.pdfExportPresets[0];
        presetNote = "Preset \"" + PDF_PRESET + "\" was not found; used \"" + preset.name + "\" instead.";
    }

    var outFolder = new Folder(docFolder + "/" + OUTPUT_FOLDER_NAME);
    if (!outFolder.exists && !outFolder.create()) { alert("Could not create the folder:\n" + outFolder.fsName); return; }

    // Remember how everything was, so it can be put back.
    var before = [];
    for (i = 0; i < REGION_LAYERS.length; i++) {
        var lyr = doc.layers.itemByName(REGION_LAYERS[i]);
        if (lyr.isValid) { before.push({ layer: lyr, visible: lyr.visible }); }
    }
    var dieline = doc.layers.itemByName(DIELINE_LAYER);
    var dielineWasPrintable = dieline.isValid ? dieline.printable : null;
    var oldBleed = app.pdfExportPreferences.useDocumentBleedWithPDF;
    var oldRange = app.pdfExportPreferences.pageRange;
    var oldInteraction = app.scriptPreferences.userInteractionLevel;

    var base = doc.name.replace(/\.indd$/i, "");
    var log = [];
    if (presetNote) { log.push(presetNote); }
    if (missing.length) { log.push("Skipped (no such layer): " + missing.join(", ")); }
    if (!dieline.isValid) { log.push("No layer named \"" + DIELINE_LAYER + "\": check the dieline is not in the PDFs."); }

    try {
        app.scriptPreferences.userInteractionLevel = UserInteractionLevels.NEVER_INTERACT;
        app.pdfExportPreferences.useDocumentBleedWithPDF = true;
        app.pdfExportPreferences.pageRange = PageRange.ALL_PAGES;
        if (dieline.isValid) { dieline.printable = false; }

        for (i = 0; i < present.length; i++) {
            for (var j = 0; j < before.length; j++) { before[j].layer.visible = (before[j].layer.name == present[i]); }
            var overset = oversetWithLayer(doc, present[i]);
            var file = new File(outFolder + "/" + base + "_" + present[i] + ".pdf");
            try {
                doc.exportFile(ExportFormat.PDF_TYPE, file, false, preset);
                log.push("Exported " + file.name + (overset.length ? "  ** overset text on " + overset.join(", ") + " **" : ""));
            } catch (err) {
                log.push("FAILED " + file.name + ": " + err.message);
            }
        }
    } finally {
        for (i = 0; i < before.length; i++) { before[i].layer.visible = before[i].visible; }
        if (dieline.isValid && dielineWasPrintable !== null) { dieline.printable = dielineWasPrintable; }
        app.pdfExportPreferences.useDocumentBleedWithPDF = oldBleed;
        app.pdfExportPreferences.pageRange = oldRange;
        app.scriptPreferences.userInteractionLevel = oldInteraction;
    }

    var logFile = new File(outFolder + "/" + base + "_export_log.txt");
    logFile.encoding = "UTF-8";
    if (logFile.open("w")) {
        logFile.writeln("Batch Export Regions - " + doc.name + " - " + (new Date()).toString());
        for (i = 0; i < log.length; i++) { logFile.writeln(log[i]); }
        logFile.close();
    }
    alert("Batch Export Regions\n\n" + log.join("\n") + "\n\nFolder:\n" + outFolder.fsName +
          "\n\nNext: run these PDFs through the artwork checker before release.");
}

if (typeof app !== "undefined" && app.documents) { mainExport(); }

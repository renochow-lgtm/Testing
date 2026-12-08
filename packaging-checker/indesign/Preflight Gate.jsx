/*
  Preflight Gate.jsx
  Checks the open InDesign document before export and lists what would go wrong
  at the printer. It changes nothing in the document.

  Checks: overset text, missing or out-of-date links, missing fonts, images under
  300 ppi, document bleed, and that the dieline layer will not print.

  Run: Window > Utilities > Scripts, then double-click this script.
*/

// ---- settings: edit to match the template --------------------------------
var DIELINE_LAYER = "Dieline - Do Not Print";
var MIN_PPI = 300;
var MIN_BLEED_MM = 3;
// --------------------------------------------------------------------------

function pageOf(item) {
    // The page an item sits on, or "pasteboard".
    try {
        if (item.parentPage && item.parentPage.isValid) { return "page " + item.parentPage.name; }
    } catch (e) {}
    return "pasteboard";
}

function runPreflight(doc) {
    var issues = [];
    var i, j;

    for (i = 0; i < doc.stories.length; i++) {
        var story = doc.stories[i];
        if (story.overflows) {
            var frames = story.textContainers;
            var where = frames.length ? pageOf(frames[frames.length - 1]) : "unknown page";
            var words = String(story.contents).replace(/[\r\n]+/g, " ").substr(0, 50);
            issues.push("OVERSET TEXT on " + where + ": \"" + words + "...\"");
        }
    }

    for (i = 0; i < doc.links.length; i++) {
        var link = doc.links[i];
        if (link.status == LinkStatus.LINK_MISSING) {
            issues.push("MISSING LINK: " + link.name + " (" + pageOf(link.parent.parent) + ")");
        } else if (link.status == LinkStatus.LINK_OUT_OF_DATE) {
            issues.push("LINK OUT OF DATE: " + link.name + " (" + pageOf(link.parent.parent) + ")");
        }
    }

    for (i = 0; i < doc.fonts.length; i++) {
        var font = doc.fonts[i];
        if (font.status != FontStatus.INSTALLED) {
            issues.push("FONT NOT AVAILABLE: " + font.name);
        }
    }

    var graphics = doc.allGraphics;
    for (i = 0; i < graphics.length; i++) {
        var ppi = null;
        try { ppi = graphics[i].effectivePpi; } catch (e) { ppi = null; }   // vector art has none
        if (ppi && ppi.length) {
            var lowest = Math.min(ppi[0], ppi[1]);
            if (lowest < MIN_PPI) {
                var name = "embedded image";
                try { name = graphics[i].itemLink.name; } catch (e2) {}
                issues.push("LOW RESOLUTION: " + name + " is " + Math.round(lowest) + " ppi (" + pageOf(graphics[i].parent) + ")");
            }
        }
    }

    var prefs = doc.documentPreferences;
    var oldUnits = app.scriptPreferences.measurementUnit;
    app.scriptPreferences.measurementUnit = MeasurementUnits.MILLIMETERS;
    try {
        var bleeds = [prefs.documentBleedTopOffset, prefs.documentBleedBottomOffset,
                      prefs.documentBleedInsideOrLeftOffset, prefs.documentBleedOutsideOrRightOffset];
        var smallest = Math.min(bleeds[0], bleeds[1], bleeds[2], bleeds[3]);
        if (smallest < MIN_BLEED_MM - 0.01) {
            issues.push("BLEED: document bleed is " + (Math.round(smallest * 10) / 10) + " mm; " + MIN_BLEED_MM + " mm needed");
        }
    } finally {
        app.scriptPreferences.measurementUnit = oldUnits;
    }

    var dieline = doc.layers.itemByName(DIELINE_LAYER);
    if (!dieline.isValid) {
        issues.push("DIELINE: no layer named \"" + DIELINE_LAYER + "\". Check the name at the top of this script.");
    } else if (dieline.printable) {
        issues.push("DIELINE: layer \"" + DIELINE_LAYER + "\" is set to print. Untick Print Layer in Layer Options.");
    }

    return issues;
}

function writeReport(doc, issues, title) {
    // Saves the list beside the document. Returns the file, or null if unsaved.
    var folder = null;
    try { folder = doc.filePath; } catch (e) { return null; }
    var file = new File(folder + "/" + doc.name.replace(/\.indd$/i, "") + "_preflight.txt");
    file.encoding = "UTF-8";
    if (!file.open("w")) { return null; }
    file.writeln(title + " - " + doc.name + " - " + (new Date()).toString());
    file.writeln("");
    if (!issues.length) { file.writeln("No problems found."); }
    for (var i = 0; i < issues.length; i++) { file.writeln((i + 1) + ". " + issues[i]); }
    file.close();
    return file;
}

function mainPreflight() {
    if (!app.documents.length) { alert("Open a document first."); return; }
    var doc = app.activeDocument;
    var issues = runPreflight(doc);
    var file = writeReport(doc, issues, "Preflight Gate");
    if (!issues.length) {
        alert("Preflight Gate: no problems found.\n\nThis does not replace the artwork checker or sign-off.");
        return;
    }
    var shown = issues.slice(0, 12).join("\n");
    if (issues.length > 12) { shown += "\n... and " + (issues.length - 12) + " more"; }
    alert("Preflight Gate: " + issues.length + " problem(s)\n\n" + shown + (file ? "\n\nFull list saved to:\n" + file.fsName : ""));
}

if (typeof app !== "undefined" && app.documents && typeof RUN_AS_LIBRARY === "undefined") { mainPreflight(); }

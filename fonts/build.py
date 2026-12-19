"""Builds the app's two font files from the families' own sources (werkflow-planning#988).

Why two files for three families: a cold start may load two fonts and 56,932 bytes
(lib/testing/lab-count-references.json). Barlow Condensed is needed for figures only, so its
digits ride in the heading file as alternates behind the OpenType feature `ss20`, which the
`figure` role switches on (components/ui/figure.ts). The characters stay digits for copying,
searching and screen readers.

- text.woff2: Inter, weights 400 to 700, in the shapes the signed-off design renders show: Inter's
  defaults, with the double-storey a and the standard digits, its tabular figures, and its hint
  program, without which browsers round its widths differently from those renders. The cut keeps
  the source's own top at 900: cut at 700, the weight deltas are re-encoded and round off by a
  font unit at 600, which makes semibold text up to 2 px wider than the renders at 12 px. The app
  asks for 700 at most (app/layout.tsx).
- heading.woff2: IBM Plex Sans 600 with Barlow Condensed Bold's figures behind `ss20`, and a
  one-instruction hint program in place of Plex's 6 KB of hints (see `mark_hinted`).

The character set is LATIN below: German, every other European language in Latin script, Turkish,
Vietnamese, and the signs the app's own text uses. lib/conventions/font-characters.test.ts fails
on a sign in our copy that a file lacks. The internal names are our own, because "Plex" is a
reserved name under its licence.

Run in an empty environment (python3 -m venv; pip install fonttools==4.69.1 brotli==1.2.1):
python fonts/build.py <folder>. The folder receives the sources on the first run.
"""

import hashlib
import io
import sys
import urllib.request
from pathlib import Path

from fontTools import subset
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.tables import ttProgram
from fontTools.varLib import instancer

GOOGLE_FONTS = "https://raw.githubusercontent.com/google/fonts/main/ofl/"
SOURCES = {
    "inter/Inter%5Bopsz,wght%5D.ttf": "29160a80ff49ddcab2c97711247e08b1fab27a484a329ce8b813d820dc559031",
    "ibmplexsans/IBMPlexSans%5Bwdth,wght%5D.ttf": "3b031aa4216174205bd8471f88a49b91f093169e9e87bd5262242bc5967fe2e3",
    "barlowcondensed/BarlowCondensed-Bold.ttf": "e476562ec9c1e16cf16475895b511f08c804f438cc9a9f80a44ea50a0eeb5b65",
}


def span(first, last):
    return set(range(first, last + 1))


LATIN = (
    span(0x20, 0x7E)
    | span(0xA0, 0x17F)
    | span(0x218, 0x21B)
    | {0x1A0, 0x1A1, 0x1AF, 0x1B0, 0x2BC, 0x1E9E}
    | span(0x1EA0, 0x1EF9)
    | span(0x2010, 0x2015)
    | span(0x2018, 0x201E)
    | set(map(ord, "  †•…‰′″‹›€™←↑→↓↔−≈≠≤≥Σ✓✗⌘⇧"))
)
# Signs that stand in running text only; no heading carries them.
TEXT_ONLY = set(map(ord, "†•‰′″←↑↓↔≈≠≤≥Σ⌘⇧"))
# Numbers, their signs, and the words that stand with them: Std., Min., h, Uhr, jetzt, (g|G)anztägig.
FIGURES = "0123456789:,.+-–—−%/€· \u00a0StdMminhjezUrGagä"


def source(folder, name):
    path = folder / name.split("/")[1]
    if not path.exists():
        urllib.request.urlretrieve(GOOGLE_FONTS + name, path)
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != SOURCES[name]:
        raise SystemExit(f"{name} is not the source these files were built from.")
    return TTFont(io.BytesIO(data), recalcTimestamp=False)


def cut(font, characters, features, hinting=False):
    """Keeps the characters and the named features, without hints unless asked."""
    options = subset.Options()
    options.layout_features = features
    options.hinting = hinting
    options.notdef_outline = True
    options.drop_tables += ["STAT"]
    worker = subset.Subsetter(options)
    worker.populate(unicodes=characters)
    worker.subset(font)
    data = io.BytesIO()
    font.save(data)
    data.seek(0)
    return TTFont(data, recalcTimestamp=False)


def alternates(font, feature):
    """The one-to-one glyph swaps of a feature."""
    table = font["GSUB"].table
    swaps = {}
    for record in table.FeatureList.FeatureRecord:
        if record.FeatureTag != feature:
            continue
        for index in record.Feature.LookupListIndex:
            for step in table.LookupList.Lookup[index].SubTable:
                swaps.update(getattr(getattr(step, "ExtSubTable", step), "mapping", {}))
    return swaps


def set_default_shapes(font, features):
    """Points the characters at a feature's shapes, so no stylesheet has to switch it on."""
    for feature in features:
        swaps = alternates(font, feature)
        for table in font["cmap"].tables:
            table.cmap = {code: swaps.get(glyph, glyph) for code, glyph in table.cmap.items()}


def mark_hinted(font):
    """Gives an unhinted font a hint program that does nothing.

    FreeType, which draws text in Chromium on Linux and Android, hands a TrueType font without any
    hint program to its autohinter, and the autohinter shifts glyph edges: "Wärme pumpe" at 17 px.
    With a program present it keeps the outlines' own widths, as the signed-off design renders do.
    """
    prep = newTable("prep")
    prep.program = ttProgram.Program()
    prep.program.fromAssembly(["SVTCA[0]"])
    font["prep"] = prep


def rename(font, family):
    name = font["name"]
    name.names = []
    for identifier, text in (
        (0, "Built by WerkFlow from fonts under the SIL Open Font License; see the OFL files beside it."),
        (1, family),
        (2, "Regular"),
        (4, family),
        (6, family.replace(" ", "")),
        (13, "SIL Open Font License, Version 1.1"),
        (14, "https://openfontlicense.org"),
    ):
        name.setName(text, identifier, 3, 1, 0x409)


def write(font, path):
    font.flavor = "woff2"
    font.save(path)
    print(path, path.stat().st_size)


def text_font(folder):
    inter = source(folder, "inter/Inter%5Bopsz,wght%5D.ttf")
    inter = cut(inter, LATIN, ["kern", "tnum"], hinting=True)
    inter = instancer.instantiateVariableFont(inter, {"opsz": 14, "wght": (400, 900)})
    rename(inter, "WerkFlow Text")
    return inter


def heading_font(folder):
    plex = cut(source(folder, "ibmplexsans/IBMPlexSans%5Bwdth,wght%5D.ttf"), LATIN - TEXT_ONLY, ["kern"])
    plex = instancer.instantiateVariableFont(plex, {"wdth": 100, "wght": 600})
    barlow = source(folder, "barlowcondensed/BarlowCondensed-Bold.ttf")
    set_default_shapes(barlow, ["tnum"])
    barlow = cut(barlow, set(map(ord, FIGURES)), [])
    if plex["head"].unitsPerEm != barlow["head"].unitsPerEm:
        raise SystemExit("The two families no longer share one grid.")

    shapes, figures = plex.getBestCmap(), barlow.getBestCmap()
    swaps = {}
    for character in FIGURES:
        glyph, drawn = shapes[ord(character)], figures[ord(character)]
        swaps[glyph] = f"{glyph}.figure"
        outline = DecomposingRecordingPen(barlow.getGlyphSet())
        barlow.getGlyphSet()[drawn].draw(outline)
        pen = TTGlyphPen(None)
        outline.replay(pen)
        plex["glyf"][swaps[glyph]] = pen.glyph()
        plex["hmtx"][swaps[glyph]] = barlow["hmtx"][drawn]
    plex.setGlyphOrder(list(dict.fromkeys([*plex.getGlyphOrder(), *swaps.values()])))
    if "GSUB" in plex:
        del plex["GSUB"]
    rules = "\n".join(f"  sub {plain} by {figure};" for plain, figure in swaps.items())
    addOpenTypeFeaturesFromString(plex, f"feature ss20 {{\n{rules}\n}} ss20;", tables=["GSUB"])
    mark_hinted(plex)
    rename(plex, "WerkFlow Heading")
    return plex


def main():
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    here = Path(__file__).parent
    write(text_font(folder), here / "text.woff2")
    write(heading_font(folder), here / "heading.woff2")


if __name__ == "__main__":
    main()

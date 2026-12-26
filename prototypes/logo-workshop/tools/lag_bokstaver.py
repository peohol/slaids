"""Lager js/identity/glyphs.mjs: bokstavene i produktnavnet som omriss, fra åpne skrifter.

Verkstedet laster ingen skrifter for logoen, og eksporterte filer trenger dem heller
ikke. Kjør på nytt når en skrift legges til:

    pip install fonttools brotli uharfbuzz skia-pathops
    npm pack @fontsource-variable/<skrift>      # pakk ut til <mappe>/<skrift>/package
    python3 tools/lag_bokstaver.py <mappe> > js/identity/glyphs.mjs

Versalhøyden er alltid 1000 og grunnlinjen y = 0, så skriftene kan byttes direkte.
Plasseringen har med skriftens egen kerning.
"""

import io
import json
import sys
from pathlib import Path

import uharfbuzz as hb
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

WORDS = ["Slaids", "slaids"]
# Tre vekter per skrift: lettere, standard og tyngre.
FONTS = {
    "inter": [500, 600, 700],
    "plus-jakarta-sans": [500, 600, 700],
    "schibsted-grotesk": [500, 600, 700],
    "instrument-sans": [500, 600, 700],
    "archivo": [500, 600, 700],
    "outfit": [400, 500, 600],
    "sora": [400, 600, 700],
    "bricolage-grotesque": [500, 600, 800],
    "unbounded": [400, 500, 700],
    "fraunces": [500, 600, 700],
}


def outlines(source, weight):
    font = instancer.instantiateVariableFont(
        TTFont(source), {"wght": weight}, overlap=instancer.OverlapMode.REMOVE
    )
    font.flavor = None
    glyphs = font.getGlyphSet()
    cmap = font.getBestCmap()
    capital = BoundsPen(glyphs)
    glyphs[cmap[ord("H")]].draw(capital)
    scale = 1000 / capital.bounds[3]

    def path(character):
        pen = SVGPathPen(glyphs, ntos=lambda v: str(round(v)))
        glyphs[cmap[ord(character)]].draw(TransformPen(pen, (scale, 0, 0, -scale, 0, 0)))
        return pen.getCommands()

    data = io.BytesIO()
    font.save(data)
    shaper = hb.Font(hb.Face(data.getvalue()))

    def positions(word):
        buffer = hb.Buffer()
        buffer.add_str(word)
        buffer.guess_segment_properties()
        hb.shape(shaper, buffer, {"kern": True, "liga": False})
        x, found = 0, []
        for place in buffer.glyph_positions:
            found.append(round((x + place.x_offset) * scale))
            x += place.x_advance
        return found

    return {
        "glyphs": {c: path(c) for c in dict.fromkeys("".join(WORDS))},
        "words": {word: positions(word) for word in WORDS},
    }


root = Path(sys.argv[1])
print("// Generert av tools/lag_bokstaver.py. Skal ikke redigeres for hånd.")
print("// Alle skriftene har SIL Open Font License 1.1, som tillater bruk i logoer.")
print("export const outlines = {")
for name, weights in FONTS.items():
    source = root / name / "package" / "files" / f"{name}-latin-wght-normal.woff2"
    print(f"  {json.dumps(name)}: [")
    for weight in weights:
        print(f"    {json.dumps(outlines(source, weight), separators=(',', ':'))},")
    print("  ],")
print("}")

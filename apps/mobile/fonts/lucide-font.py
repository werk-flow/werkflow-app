# Makes lucide-Regular.ttf: Lucide's icon font with the web app's line width, 1.75 instead of 2.
# Names, code points and metrics are Lucide's; only the outlines are drawn again from its SVG files.
#
# For a new Lucide version, unpack lucide-static of the web's lucide-react version, then:
#   python3 -m venv venv && venv/bin/pip install picosvg==0.23.0 fonttools==4.69.1 skia-pathops==0.9.2
#   venv/bin/python lucide-font.py <package folder> lucide-Regular.ttf
import pathlib
import sys
from concurrent.futures import ProcessPoolExecutor
from fontTools.ttLib import TTFont
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path
from picosvg.svg import SVG
from picosvg.svg_types import SVGPath
from picosvg.svg_transform import Affine2D
from picosvg.svg_pathops import union
src, out = pathlib.Path(sys.argv[1]), sys.argv[2]
S = 1000 / 24  # The font's units for one unit of a drawing.

Z = 100  # Skia strokes curves in the drawing's own unit, so a 24-unit drawing needs the zoom.

def outline(name):
    svg = SVG.parse(str(src / 'icons' / f'{name}.svg'))
    if svg.svg_root.get('stroke-width') != '2' or 'transform' in svg.tostring(): return name, None, 'unexpected drawing'
    svg.svg_root.set('stroke-width', '1.75')
    svg = svg.apply_style_attributes()
    paths = []
    for shape in svg.shapes():
        path = shape.as_path().apply_transform(Affine2D(Z, 0, 0, Z, 0, 0))
        path.stroke_width, path.stroke, path.stroke_linecap, path.stroke_linejoin, path.stroke_miterlimit = 1.75 * Z, 'black', 'round', 'round', 4
        paths.append(SVGPath.from_commands(path.stroke_commands(0.1)))
        if shape.fill not in ('none', '', None) and shape.as_path().fill != 'none': paths.append(path)
    return name, [SVGPath.from_commands(union([p.as_cmd_seq() for p in paths], ['nonzero'] * len(paths))).d], None

def main():
    font = TTFont(src / 'font' / 'lucide.ttf', recalcTimestamp=False)
    names = sorted(set(font.getBestCmap().values()))
    have = [n for n in names if (src / 'icons' / f'{n}.svg').exists()]
    if len(have) != len(names): sys.exit(f'No drawing for {set(names) - set(have)}')
    with ProcessPoolExecutor(3) as pool: results = list(pool.map(outline, have, chunksize=40))
    for name, paths, problem in results:
        if problem: sys.exit(f'{name}: {problem}')
        pen = TTGlyphPen(None)
        for d in paths: parse_path(d, TransformPen(Cu2QuPen(pen, 0.3), (S / Z, 0, 0, -S / Z, 0, 1000)))
        glyph = pen.glyph(); font['glyf'][name] = glyph; glyph.recalcBounds(font['glyf'])
        font['hmtx'][name] = (1000, glyph.xMin)
    font.save(out)

if __name__ == '__main__':
    main()

"""Build company/location roof marks for every canonical object map.

Only the retained Market/Ozon vector sources are reproduced as logos. Other
marks are outlined company names, identified as typography in map metadata.

Every object gets several marks cut tight to the ink, so the name can fill the
roof: with the city (one-line name, or the name stacked by words) and the name
alone (one line or stacked). js/clay-holo.js picks the mark with the largest
name letters; it drops the city only when the name would be too small to read.
The marks list is written into data/clay/*.json (warehouses[*].roofMarks).
Run: python -X utf8 tools/build_roof_branding.py [object-id ...]
"""
from copy import deepcopy
from pathlib import Path
import json
import xml.etree.ElementTree as ET
import sys

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
import build_clay as C

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'assets/img/warehouse-roof'
DATA = ROOT / 'data/clay'
NS = 'http://www.w3.org/2000/svg'
ET.register_namespace('', NS)

FONTS = [TTFont(ROOT / 'assets/fonts' / ('IBMPlexMono-500-' + subset + '.woff2'))
         for subset in ('cyrillic', 'latin')]
CAP = 0.698            # IBM Plex Mono cap height, em
NAME = 200             # name font size; the rest of the layout is relative to its cap height
CITY = 0.6             # city font size relative to the name
LINE_GAP = 0.42        # between name lines, in name cap heights
CITY_GAP = 0.6         # between the name and the city
PAD = 0.12             # empty margin around the ink; the roof keeps its own margins (js/clay-holo.js)
LONG = 1024            # raster size of the long side of every mark


def element(name, attributes=None, parent=None):
    node = ET.Element(f'{{{NS}}}{name}', attributes or {})
    if parent is not None:
        parent.append(node)
    return node


def outline(text, font_size):
    """Return local font outlines, advance width and ink bounds, with a Latin fallback."""
    paths, advance, ink = [], 0, None
    for character in text:
        font = next((font for font in FONTS if ord(character) in font.getBestCmap()), None)
        if font is None:
            raise ValueError(f'No local outline for {character!r}')
        glyphs = font.getGlyphSet()
        glyph = glyphs[font.getBestCmap()[ord(character)]]
        scale = font_size / font['head'].unitsPerEm
        transform = (scale, 0, 0, -scale, advance, 0)
        pen, bounds = SVGPathPen(glyphs), BoundsPen(glyphs)
        glyph.draw(TransformPen(pen, transform)); glyph.draw(TransformPen(bounds, transform))
        paths.append(pen.getCommands())
        if bounds.bounds:
            ink = bounds.bounds if ink is None else (min(ink[0], bounds.bounds[0]), min(ink[1], bounds.bounds[1]),
                                                       max(ink[2], bounds.bounds[2]), max(ink[3], bounds.bounds[3]))
        advance += glyph.width * scale
    return ''.join(paths), advance, ink


def words(brand):
    """The name stacked by words; a hyphen stays at the end of its line."""
    parts = brand.upper().replace('-', '- ').split()
    if len(parts) < 2:
        return None
    split = min(range(1, len(parts)), key=lambda i: abs(len(' '.join(parts[:i])) - len(' '.join(parts[i:]))))
    return [' '.join(parts[:split]).replace('- ', '-'), ' '.join(parts[split:]).replace('- ', '-')]


def text_rows(lines, size):
    rows = []
    for text in lines:
        path, _, ink = outline(text, size)
        rows.append({'kind': 'path', 'd': path, 'ink': ink, 'cap': CAP * size})
    return rows


def logo_row(source, cap):
    """Published logo as one row; its height counts as the name letter height."""
    logo = ET.parse(ROOT / source).getroot()
    _, _, width, height = map(float, logo.attrib['viewBox'].split())
    scale = cap / height
    return {'kind': 'logo', 'node': logo, 'scale': scale, 'ink': (0, -height * scale, width * scale, 0), 'cap': cap}


def compose(rows, gaps):
    """Stack rows tight to their ink. Returns the SVG body, its size and the name letter height."""
    pad = PAD * CAP * NAME
    width = max(row['ink'][2] - row['ink'][0] for row in rows) + 2 * pad
    y, placed = pad, []
    for row, gap in zip(rows, [0] + gaps):
        y += gap
        top = y - row['ink'][1]          # ink top sits at y; ink[1] is negative (above the baseline)
        placed.append((row, (width - (row['ink'][2] - row['ink'][0])) / 2 - row['ink'][0], top))
        y = top + row['ink'][3]
    return placed, width, y + pad


def build(key, variant):
    metadata = C.roof_metadata(key, marks=False)
    brand, location = metadata['roofBrand'], metadata['roofLocation']
    cap, logo = CAP * NAME, metadata['roofIdentityKind'] == 'published-logo'
    if logo:
        if variant not in ('full', 'name'):
            return None
        rows = [logo_row(metadata['roofLogoSource'], cap * 1.25)]
    else:
        lines = [brand.upper()] if variant in ('full', 'name') else words(brand)
        if lines is None:
            return None
        rows = text_rows(lines, NAME)
    name_rows = len(rows)
    if variant in ('full', 'stack'):
        rows += text_rows([location.upper()], NAME * CITY)
    gaps = [LINE_GAP * cap] * (name_rows - 1) + ([CITY_GAP * cap] if len(rows) > name_rows else [])
    placed, width, height = compose(rows, gaps)
    width, height = round(width, 3), round(height, 3)   # aspect равен отношению сторон viewBox
    scale = LONG / max(width, height)
    svg = element('svg', {'width': f'{width * scale:.1f}', 'height': f'{height * scale:.1f}', 'viewBox': f'0 0 {width:.3f} {height:.3f}'})
    element('title', parent=svg).text = brand + ' · ' + location
    element('desc', parent=svg).text = metadata['roofIdentityNote']
    for row, x, y in placed:
        if row['kind'] == 'logo':
            group = element('g', {'transform': f'translate({x:.3f} {y + row["ink"][1]:.3f}) scale({row["scale"]:.8f})'}, svg)
            for child in row['node']:
                group.append(deepcopy(child))
            # Keep the retained logo paths. Published guides permit a white wordmark.
            group.find(f'{{{NS}}}path').set('fill', '#fff')
        else:
            element('path', {'d': row['d']}, element('g', {'fill': '#fff', 'transform': f'translate({x:.3f} {y:.3f})'}, svg))
    file = key + {'full': '', 'stack': '-compact', 'name': '-name', 'name-stack': '-name-stack'}[variant] + '.svg'
    OUT.mkdir(parents=True, exist_ok=True)
    ET.ElementTree(svg).write(OUT / file, encoding='utf-8', xml_declaration=True)
    return {'file': file, 'aspect': width / height, 'name': round((cap * 1.25 if logo else cap) / height, 6),
            'city': variant in ('full', 'stack'), 'stack': variant in ('stack', 'name-stack')}


def roof_marks(key):
    return [mark for mark in (build(key, variant) for variant in ('full', 'stack', 'name', 'name-stack')) if mark]


def update_data(marks):
    """Write the marks into every map that shows these warehouses (Sofyino maps carry both companies)."""
    for path in sorted(DATA.glob('*.json')):
        data = json.loads(path.read_text(encoding='utf-8'))
        changed = False
        for key, record in data.get('warehouses', {}).items():
            if key in marks:
                record.update(C.roof_metadata(key, marks=False), **C.roof_assets(marks[key]))
                changed = True
        if changed:
            path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


if __name__ == '__main__':
    marks = {}
    for key in (sys.argv[1:] or C.objects()):
        marks[key] = roof_marks(key)
        for mark in marks[key]:
            print(f'{mark["file"]}: aspect {mark["aspect"]:.2f}, name {mark["name"]:.2f}, city {mark["city"]}')
    update_data(marks)

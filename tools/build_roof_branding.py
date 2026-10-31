"""Build company/location roof marks for every canonical object map.

Only the retained Market/Ozon vector sources are reproduced as logos. Other
marks are outlined company names, identified as typography in map metadata.
Run: python -X utf8 tools/build_roof_branding.py [object-id ...]
"""
from copy import deepcopy
from pathlib import Path
import xml.etree.ElementTree as ET
import sys

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
import build_clay as C

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'assets/img/warehouse-roof'
NS = 'http://www.w3.org/2000/svg'
ET.register_namespace('', NS)


def element(name, attributes=None, parent=None):
    node = ET.Element(f'{{{NS}}}{name}', attributes or {})
    if parent is not None:
        parent.append(node)
    return node


FONTS = [TTFont(ROOT / 'assets/fonts' / ('IBMPlexMono-500-' + subset + '.woff2'))
         for subset in ('cyrillic', 'latin')]


def outline(text, font_size):
    """Return local font outlines and advance width, with a Latin fallback."""
    paths, advance = [], 0
    for character in text:
        font = next((font for font in FONTS if ord(character) in font.getBestCmap()), None)
        if font is None:
            raise ValueError(f'No local outline for {character!r}')
        glyphs = font.getGlyphSet()
        glyph = glyphs[font.getBestCmap()[ord(character)]]
        scale = font_size / font['head'].unitsPerEm
        pen = SVGPathPen(glyphs)
        glyph.draw(TransformPen(pen, (scale, 0, 0, -scale, advance, 0)))
        paths.append(pen.getCommands())
        advance += glyph.width * scale
    return ''.join(paths), advance


def outlined_line(svg, text, baseline, font_size, max_width=940):
    path, width = outline(text, font_size)
    if width > max_width:
        path, width = outline(text, font_size * max_width / width)
    group = element('g', {'fill': '#fff', 'transform': f'translate({(1024-width)/2:.5f} {baseline})'}, svg)
    element('path', {'d': path}, group)


def brand_lines(brand):
    brand = brand.upper()
    if len(brand) <= 19:
        return [brand]
    words = brand.replace('-', '- ').split()
    if len(words) == 1:
        return [brand]
    split = min(range(1, len(words)), key=lambda i: abs(len(' '.join(words[:i])) - len(' '.join(words[i:]))))
    return [' '.join(words[:split]).replace('- ', '-'), ' '.join(words[split:]).replace('- ', '-')]


def build(key, compact=False):
    metadata = C.roof_metadata(key)
    brand, location = metadata['roofBrand'], metadata['roofLocation']
    canvas_height = 768 if compact else 326
    svg = element('svg', {'width': '1024', 'height': str(canvas_height), 'viewBox': f'0 0 1024 {canvas_height}'})
    element('title', parent=svg).text = brand + ' · ' + location
    element('desc', parent=svg).text = metadata['roofIdentityNote']
    if metadata['roofIdentityKind'] == 'published-logo':
        logo = ET.parse(ROOT / metadata['roofLogoSource']).getroot()
        _, _, width, height = map(float, logo.attrib['viewBox'].split())
        fit = min((940 if compact else 780) / width, (150 if compact else 126) / height)
        group = element('g', {'transform': f'translate({(1024-width*fit)/2:.5f} {170 if compact else 18}) scale({fit:.8f})'}, svg)
        for child in logo:
            group.append(deepcopy(child))
        # Keep the retained logo paths. Published guides permit a white wordmark.
        group.find(f'{{{NS}}}path').set('fill', '#fff')
        outlined_line(svg, location.upper(), 567 if compact else 281, 220 if compact else 105)
    else:
        lines = brand_lines(brand)
        if compact:
            baselines = [340] if len(lines) == 1 else [255, 410]
            for text, baseline in zip(lines, baselines):
                outlined_line(svg, text, baseline, 190)
            outlined_line(svg, location.upper(), 615, 145)
        else:
            baselines = [145] if len(lines) == 1 else [95, 188]
            for text, baseline in zip(lines, baselines):
                outlined_line(svg, text, baseline, 136 if len(lines) == 1 else 110)
            outlined_line(svg, location.upper(), 281, 105)
    OUT.mkdir(parents=True, exist_ok=True)
    destination = OUT / metadata['roofAssetCompact' if compact else 'roofAsset']
    ET.ElementTree(svg).write(destination, encoding='utf-8', xml_declaration=True)
    return destination


if __name__ == '__main__':
    for key in (sys.argv[1:] or C.objects()):
        for compact in (False, True):
            destination = build(key, compact)
            print(f'{destination.relative_to(ROOT)}: {destination.stat().st_size} bytes')

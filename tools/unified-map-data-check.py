"""Check all active canonical maps, retained source geometry and roof identities.

This is a source/data check. It does not assert tenant ownership or live visual acceptance.
Run: python -X utf8 tools/unified-map-data-check.py
"""
import hashlib
import json
from pathlib import Path
import xml.etree.ElementTree as ET

import build_clay as C

ROOT = Path(__file__).resolve().parents[1]
NS = '{http://www.w3.org/2000/svg}'


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def geometry_core(data):
    return {
        'b': [{key: building.get(key) for key in ('p', 'h', 'wh', 'host')} for building in data['b']],
        **{key: data[key] for key in ('roads', 'green', 'water', 'route', 'size', 'far', 'fit', 'cx', 'cy', 'mode')},
    }


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')).hexdigest()


def check_roof(record, key):
    assert record['roofBrand'] and record['roofLocation'], f'{key}: company and short location'
    assert record['roofIdentityKind'] in ('published-logo', 'typographic-identity'), f'{key}: explicit roof identity kind'
    if record['roofIdentityKind'] == 'published-logo':
        source = ROOT / record['roofLogoSource']
        published_hashes = {
            'market-logo.svg': '0b7d3825142ffa0ef97a9c71e621949ed5167ad545c35ef785431b1c747ab38c',
            'ozon-logo.svg': 'd86e26045c77de1ac749cb314194d7d6f79c807945607ab6fe81801a5e37cc67',
        }
        assert source.name in published_hashes and hashlib.sha256(source.read_bytes()).hexdigest() == published_hashes[source.name], f'{key}: published logo source is unchanged'
    else:
        assert record['roofIdentityNote'], f'{key}: typography provenance is described'
    for file_key, aspect_key in (('roofAsset', 'roofAspect'), ('roofAssetCompact', 'roofCompactAspect')):
        filename = record[file_key]
        assert filename == Path(filename).name and filename.endswith('.svg'), f'{key}: local canonical roof asset'
        svg = ET.parse(ROOT / 'assets/img/warehouse-roof' / filename).getroot()
        _, _, width, height = map(float, svg.attrib['viewBox'].split())
        assert abs(record[aspect_key] - width / height) < 1e-9, f'{key}: actual SVG aspect'
        assert svg.find(NS + 'title').text == record['roofBrand'] + ' · ' + record['roofLocation'], f'{key}: roof title names company/location'
        assert svg.findall('.//' + NS + 'path'), f'{key}: outlined geometry'
        assert not any(svg.iter(NS + 'text')) and not any(svg.iter(NS + 'image')), f'{key}: no live font or raster dependency'


def main():
    objects = C.objects()
    baseline = read(ROOT / 'tools/unified-map-baseline.json')['objects']
    assert len(objects) == 22 and set(objects) == set(baseline), 'the 22 active catalog objects are covered'
    for key in objects:
        data = read(ROOT / 'data/clay' / (key + '.json'))
        assert data.get('selectedWarehouse') == key, f'{key}: explicit selected warehouse identity'
        assert key in data.get('warehouses', {}), f'{key}: selected warehouse registry entry'
        assert len(data.get('origin', [])) == 2, f'{key}: retained projection origin'
        warehouse_buildings = [b for b in data['b'] if b.get('wh')]
        assert len(warehouse_buildings) == baseline[key]['warehouseBuildings'], f'{key}: warehouse set is unchanged'
        assert digest(geometry_core(data)) == baseline[key]['geometrySha256'], f'{key}: source polygons, heights, roads and camera remain unchanged'
        for building in warehouse_buildings:
            identity = building.get('warehouseId')
            assert identity in data['warehouses'], f'{key}: every selected building has a registered warehouse identity'
            record = data['warehouses'][identity]
            assert record['id'] == identity and record['sources'], f'{key}: identity/source metadata'
            assert 'building footprint' in record['selectionScope'].lower(), f'{key}: source selection scope'
            assert 'ownership' not in record and 'owner' not in record, f'{key}: no invented ownership claim'
            if 'osmId' in building:
                assert building['osmId'] in record['osmIds'], f'{key}: source OSM building remains assigned to its own identity'
            else:
                assert building.get('sourceFootprintId') in record.get('manualFootprintIds', []), f'{key}: retained manual footprint source'
        assert any(b['warehouseId'] == key for b in warehouse_buildings), f'{key}: selected identity has a footprint'
        for identity, record in data['warehouses'].items():
            check_roof(record, identity)
    assert not list((ROOT / 'data/clay').glob('holo-*.json')), 'experimental map aliases are absent from the serving directory'
    print('PASS 22/22 canonical maps: explicit warehouse identity, unchanged source geometry, source IDs and outlined company/location roof assets')


if __name__ == '__main__':
    main()

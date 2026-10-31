"""Canonical-map regression checks for the separately verified Sofyino sectors."""
import json
import hashlib
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXPECTED = {
    "ym-sofyino": {
        "file": "ym-sofyino.json", "osm": 1038876315,
        "geo": [55.49682088167529, 38.16341481834217],
        "name": "Яндекс Маркет Софьино-2",
        "address": "Московская обл., Раменский муниципальный округ, квартал 4/218, стр. 2/1",
        "buildingLabel": "корпус 2.1", "osmAddress": "квартал 4/218, дом 2/1",
        "coreSha256": "4e5a9f2b20a7c6941605cb4b3b0182f79c70eccf78723abfc6c28a4971ad18a1",
    },
    "ozon-sofyino": {
        "file": "ozon-sofyino.json", "osm": 1376993826,
        "geo": [55.495859, 38.164505],
        "name": "ОЗОН Софьино", "address": "квартал 4/218, корпус 2/1",
        "coreSha256": "4e5a9f2b20a7c6941605cb4b3b0182f79c70eccf78723abfc6c28a4971ad18a1"
    }
}


def point_in_ring(point, ring):
    x, y = point
    inside = False
    for i, a in enumerate(ring):
        b = ring[i - 1]
        if (a[1] > y) != (b[1] > y) and x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]:
            inside = not inside
    return inside


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def main():
    outputs = {key: read(ROOT / "data" / "clay" / spec["file"]) for key, spec in EXPECTED.items()}
    ids = set()
    for key, spec in EXPECTED.items():
        data = outputs[key]
        assert data["selectedWarehouse"] == key, f"{key}: selected warehouse metadata"
        assert data["to"] == spec["name"], f"{key}: selected label"
        assert data["origin"] and len(data["origin"]) == 2, f"{key}: map conversion origin"
        assert set(data["warehouses"]) == set(EXPECTED), f"{key}: complete warehouse registry"
        record = data["warehouses"][key]
        assert record["id"] == key and record["name"] == spec["name"]
        assert record["address"] == spec["address"]
        if key == "ym-sofyino":
            assert record["buildingLabel"] == spec["buildingLabel"]
            assert record["osmAddress"] == spec["osmAddress"]
            assert "https://yandex.ru/maps/-/CCUHN-dQ0D" in record["sources"]
            assert "https://www.yandex.ru/support/marketplace/ru/storage/storages" in record["sources"]
            assert "https://career-pro.yandex.ru/ramenskoe/vacancy/131448067" in record["sources"]
        if key == "ozon-sofyino":
            assert record["osmAddress"] == "квартал 4/218, дом 2", "OSM address is retained separately from postal address"
        assert record["osmIds"] == [spec["osm"]]
        assert record["geo"] == spec["geo"]
        assert record["sources"] and all(url.startswith("https://") for url in record["sources"])
        assert "building footprint" in record["selectionScope"].lower()
        assert "entire" in record["selectionScope"].lower() or "whole" in record["selectionScope"].lower()
        assert "owner" not in record and "ownership" not in record

        pin = data["pin"]
        geo = record["geo"]
        lat0, lon0 = data["origin"]
        projected = [(geo[1] - lon0) * math.cos(math.radians(lat0)) * 111320,
                     (geo[0] - lat0) * 110540]
        assert abs(pin[0] - projected[0]) <= 0.11 and abs(pin[1] - projected[1]) <= 0.11, f"{key}: pin converts through origin"
        wh = [b for b in data["b"] if b.get("wh")]
        assert len(wh) == 2, f"{key}: two original adjoining building polygons remain separate"
        for building in wh:
            assert building.get("warehouseId") in EXPECTED
            assert building.get("osmId") in (1038876315, 1376993826)
            ids.add(building["warehouseId"])
        selected = [b for b in wh if b["warehouseId"] == key]
        assert len(selected) == 1 and selected[0]["osmId"] == spec["osm"], f"{key}: correct source polygon keeps its sector id"
        assert point_in_ring(pin, selected[0]["p"]), f"{key}: selected pin lies inside its own mapped polygon"
        assert not any(point_in_ring(pin, b["p"]) for b in wh if b["warehouseId"] != key), f"{key}: pin is outside the adjoining warehouse polygon"

        core = {"b": [{k: b.get(k) for k in ("p", "h", "wh", "host")} for b in data["b"]],
                **{field: data[field] for field in ("roads", "green", "water", "route", "size", "far", "fit", "cx", "cy", "mode")}}
        canonical = json.dumps(core, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
        assert hashlib.sha256(canonical).hexdigest() == spec["coreSha256"], f"{key}: frozen pre-change map geometry/camera baseline"
    assert ids == set(EXPECTED), "the two OSM building sectors stay distinct"
    print("PASS separate selected warehouses, converted pins, source IDs, in-sector hits and unchanged map geometry")


if __name__ == "__main__":
    main()

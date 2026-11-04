'use strict';
// Real Three.js geometry and tenant fixtures; image delivery and WebGL draws are controlled.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const base = path.join(__dirname, '..');
const OWNERS = { 'ym-sofyino': 1038876315, 'ozon-sofyino': 1376993826 };

function brands(scene) {
  const result = [];
  scene.traverse(node => {
    const texture = node.material && node.material.uniforms && node.material.uniforms.uMap;
    if (node.isMesh && texture && texture.value && texture.value.image &&
        /warehouse-roof\/(?:ym|ozon)-sofyino(?:-[a-z-]+)?\.svg/.test(texture.value.image.src)) result.push(node);
  });
  return result;
}
function brandId(mesh) {
  return /\/ym-sofyino[-.]/.test(mesh.material.uniforms.uMap.value.image.src) ? 'ym-sofyino' : 'ozon-sofyino';
}
function fixture(kind, options = {}) {
  const images = [], tracked = [], captures = [];
  const context = vm.createContext({ console, URL, Float32Array, Uint16Array, Uint32Array, Math, Number, Object, Array });
  context.window = context; context.self = context;
  context.matchMedia = () => ({ matches: Boolean(options.reduce) });
  context.document = { documentElement: {}, currentScript: { src: 'https://example.test/js/clay-holo.js' }, createElement: () => ({ style: {} }) };
  context.Image = class MockImage {
    constructor() { this.onload = null; this.onerror = null; this.width = 1024; this.height = 326; images.push(this); }
    set src(value) {
      this._src = value;
      const file = path.posix.basename(new URL(value).pathname);
      const svg = fs.readFileSync(path.join(base, 'assets/img/warehouse-roof', file), 'utf8');
      this.width = Number(svg.match(/\bwidth="([0-9.]+)"/)[1]);
      this.height = Number(svg.match(/\bheight="([0-9.]+)"/)[1]);
    }
    get src() { return this._src; }
  };
  vm.runInContext(fs.readFileSync(path.join(base, 'assets/vendor/three.min.js'), 'utf8'), context);
  const T = context.THREE, scene = new T.Scene(), camera = new T.PerspectiveCamera(22, 1, 1, 5000);
  const renderer = {
    target: null,
    capabilities: { getMaxAnisotropy: () => 16 },
    setRenderTarget(target) { this.target = target; },
    getRenderTarget() { return this.target; },
    render(renderScene) {
      if (renderScene !== scene) return;
      captures.push(brands(scene).map(mesh => ({ mesh, visible: mesh.visible, material: mesh.material,
        texture: mesh.material.uniforms.uMap.value })));
    }
  };
  vm.runInContext(fs.readFileSync(path.join(base, 'js/clay-holo.js'), 'utf8'), context);
  const holo = context.AS.ClayHolo(T, renderer);
  const data = JSON.parse(fs.readFileSync(path.join(base, `data/clay/${kind}-sofyino.json`), 'utf8'));
  data.roads = [];
  if (options.selected) data.selectedWarehouse = options.selected;
  if (options.renameNames) {
    data.to = 'Unrelated destination name';
    for (const info of Object.values(data.warehouses)) info.name = 'Unrelated registry display name';
  }
  let invalidations = 0;
  const resources = {
    ground: new T.Texture(),
    track(resource) { tracked.push(resource); return resource; },
    geometry(resource) { return resource; },
    invalidate() { invalidations++; }
  };
  const prepared = { size: data.size, far: data.far, maquette: { halfX: 550, halfZ: 520, depth: 32, warehouseScale: 1, buildingScale: 1 }, maquetteRoads: [],
    buildings: { block: new T.BoxGeometry(2, 2, 2), host: new T.BoxGeometry(3, 2, 2) } };
  holo.build(scene, prepared, data, resources);
  return { T, scene, camera, renderer, captures, holo, data, images, tracked, resources, prepared,
    get invalidations() { return invalidations; } };
}
function assertNear(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 1e-5, `${message}: ${actual} != ${expected}`);
}
function inside(point, polygon) {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a[1] > point[1]) !== (b[1] > point[1]) &&
        point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) result = !result;
  }
  return result;
}
function roofMeshes(h) {
  return h.scene.children.filter(node => node.isMesh && node.geometry.type === 'ExtrudeGeometry');
}
function meshForBuilding(h, building) {
  const xs = building.p.map(p => p[0]), zs = building.p.map(p => -p[1]);
  return roofMeshes(h).find(mesh => {
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    return Math.abs(box.min.x - Math.min(...xs)) < 1e-3 && Math.abs(box.max.x - Math.max(...xs)) < 1e-3 &&
      Math.abs(box.min.z - Math.min(...zs)) < 1e-3 && Math.abs(box.max.z - Math.max(...zs)) < 1e-3;
  });
}
function checkSelection(h, selected) {
  const roofs = h.data.b.filter(b => b.wh), targets = h.holo.warehouseTargets();
  const owned = roofs.filter(b => b.warehouseId === selected);
  assert.equal(targets.length, owned.length, 'hover targets contain only selected tenant sectors');
  for (const b of roofs) {
    const mesh = meshForBuilding(h, b);
    assert.ok(mesh, `rendered mesh matches OSM footprint ${b.osmId}`);
    assert.equal(targets.includes(mesh), b.warehouseId === selected, `hover ownership ${b.osmId}`);
    assert.equal(mesh.material.uniforms.uGain.value, b.warehouseId === selected ? 1 : 0, `pulse ownership ${b.osmId}`);
  }
  const activeEdges = h.scene.children.filter(node => node.isLine && node.material.uniforms &&
    node.material.uniforms.uGain && node.material.uniforms.uGain.value > 0);
  assert.equal(activeEdges.length, 1, 'one tenant outline receives the pulse');
}
function loadBoth(h) {
  assert.equal(h.images.length, 2, 'both tenants load a logo, independently of selection');
  assert.deepEqual(h.images.map(i => i.src.match(/\/(ym|ozon)-sofyino(?:-[a-z-]+)?\.svg/)[1]).sort(), ['ozon', 'ym']);
  assert.equal(brands(h.scene).length, 0, 'pending images add no roof meshes');
  h.holo.render(0, h.scene, h.camera);
  assert.deepEqual(h.captures, [[], []], 'pending main and glow renders contain no labels');
  h.images[1].onload();
  assert.equal(brands(h.scene).length, 1, 'one finished image adds its label immediately');
  assert.equal(h.invalidations, 1, 'first image invalidates');
  h.images[0].onload();
  assert.equal(brands(h.scene).length, 2, 'reverse completion order preserves both labels');
  assert.equal(h.invalidations, 2, 'each successful image invalidates for reduced-motion redraw');
}
function checkBrand(h, mesh) {
  const id = brandId(mesh), owned = h.data.b.filter(b => b.wh && b.warehouseId === id);
  const other = h.data.b.filter(b => b.wh && b.warehouseId !== id);
  assert.equal(owned.length, 1, `${id} has its verified single OSM sector`);
  assert.equal(Number(owned[0].osmId), OWNERS[id], `${id} uses its verified physical sector`);
  assert.equal(mesh.geometry.type, 'PlaneGeometry');
  assert.ok(h.tracked.includes(mesh.geometry), 'plane geometry is tracked');
  assert.ok(!h.tracked.includes(mesh.material), 'renderer owns the persistent roof material slot');
  const texture = mesh.material.uniforms.uMap.value;
  assert.ok(texture.isTexture && h.images.includes(texture.image), 'texture uses one of the loaded images');
  assert.ok(!h.tracked.includes(texture), 'renderer owns the bounded cached roof texture');
  assert.equal(texture.colorSpace, h.T.SRGBColorSpace);
  assert.equal(mesh.material.transparent, true);
  assert.equal(mesh.material.depthWrite, false);
  assert.equal(mesh.material.depthTest, true);
  assertNear(mesh.position.y, Math.max(3, owned[0].h) + 0.22, 'brand stays immediately above its own roof');
  assert.ok(!h.holo.warehouseTargets().includes(mesh), 'branding is excluded from warehouse hover targets');
  const normal = new h.T.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion);
  assertNear(normal.x, 0, 'plane normal x'); assertNear(normal.y, 1, 'normal faces up'); assertNear(normal.z, 0, 'plane normal z');
  mesh.geometry.computeBoundingBox(); mesh.updateMatrixWorld(true);
  const box = mesh.geometry.boundingBox, width = box.max.x - box.min.x, height = box.max.y - box.min.y;
  // марку выбирает clay-holo.js из roofMarks (tools/build_roof_branding.py): поля у всех марок как у прежней compact
  const mark = mesh.userData.roofMark, compact = true;
  assert.ok(h.data.warehouses[id].roofMarks.some(m => m.file === mark.file && texture.image.src.includes('/' + mark.file)), 'brand uses one of its own roof marks');
  const ratio = mark.aspect;
  assertNear(width / height, ratio, 'plane preserves the source layout ratio');
  assert.ok(Math.abs((width / height) / (texture.image.width / texture.image.height) - 1) < 0.001,
    'plane agrees with the actual SVG dimensions without stretching');
  assert.ok(width > 0 && height > 0 && width <= 440 && height <= 440 / ratio,
    'brand respects its source layout envelope');
  const axis = new h.T.Vector3(1, 0, 0).applyQuaternion(mesh.quaternion);
  const cross = new h.T.Vector3(0, 1, 0).applyQuaternion(mesh.quaternion);
  const projected = owned.flatMap(b => b.p.map(p => ({ u: p[0] * axis.x - p[1] * axis.z,
    v: p[0] * cross.x - p[1] * cross.z })));
  const span = Math.max(...projected.map(p => p.u)) - Math.min(...projected.map(p => p.u));
  const crossSpan = Math.max(...projected.map(p => p.v)) - Math.min(...projected.map(p => p.v));
  assert.ok(width <= span * (compact ? 0.88 : 0.78) + 1e-5, 'brand keeps longitudinal margins inside its sector');
  assert.ok(height <= crossSpan * 0.78 + 1e-5, 'brand keeps transverse margins inside its sector');
  const ownPolygons = owned.map(b => b.p.map(p => [p[0], -p[1]]));
  const otherPolygons = other.map(b => b.p.map(p => [p[0], -p[1]]));
  // Check the owner polygon, not merely the connected-roof union.
  for (const fx of [0, 0.25, 0.5, 0.75, 1]) for (const fy of [0, 0.5, 1]) {
    const p = new h.T.Vector3(box.min.x + fx * width, box.min.y + fy * height, 0).applyMatrix4(mesh.matrixWorld);
    assert.ok(ownPolygons.some(poly => inside([p.x, p.z], poly)), `${id} label sample fits its owned sector: ${p.x},${p.z}`);
    assert.ok(!otherPolygons.some(poly => inside([p.x, p.z], poly)), `${id} label never covers the other tenant`);
  }
}
function brandTransforms(h) {
  return Object.fromEntries(brands(h.scene).map(mesh => [brandId(mesh), [...mesh.position.toArray(), ...mesh.quaternion.toArray(),
    mesh.geometry.parameters.width, mesh.geometry.parameters.height]]));
}

for (const kind of ['ozon', 'ym']) {
  const h = fixture(kind), selected = `${kind}-sofyino`;
  assert.equal(h.data.selectedWarehouse, selected, 'JSON explicitly selects its tenant');
  assert.deepEqual(Object.keys(h.data.warehouses).sort(), Object.keys(OWNERS).sort(), 'both tenant identities are present');
  for (const [id, osmId] of Object.entries(OWNERS)) {
    assert.ok(h.data.warehouses[id].osmIds.map(Number).includes(osmId), `${id} registry owns verified OSM sector`);
  }
  assert.equal(roofMeshes(h).length, 2, 'both adjacent physical sectors remain rendered');
  checkSelection(h, selected);
  loadBoth(h);
  for (const mesh of brands(h.scene)) checkBrand(h, mesh);
  const axes = brands(h.scene).map(mesh => new h.T.Vector3(1, 0, 0).applyQuaternion(mesh.quaternion));
  assertNear(axes[0].dot(axes[1]), 1, 'both printed logos share the physical roof long-axis orientation');
  h.holo.render(16, h.scene, h.camera);
  const [main, glow] = h.captures.slice(-2);
  assert.equal(main.length, 2); assert.equal(glow.length, 2);
  for (const item of main) {
    assert.equal(item.visible, true, 'both logos are visible in the main pass');
    const masked = glow.find(x => x.mesh === item.mesh);
    assert.equal(masked.visible, false, 'each logo is hidden from the glow source');
    assert.equal(item.mesh.visible, true, 'visibility is restored after glow');
    assert.equal(item.mesh.material, item.material, 'material is restored after glow');
    assert.equal(item.mesh.material.uniforms.uMap.value, item.texture, 'texture is preserved after glow');
  }
  // Keep D.pin and D.to unchanged: the explicit selected ID must override both.
  const opposite = kind === 'ym' ? 'ozon-sofyino' : 'ym-sofyino';
  const switched = fixture(kind, { selected: opposite });
  checkSelection(switched, opposite); loadBoth(switched);
  assert.deepEqual(brandTransforms(switched), brandTransforms(h), 'changing selected tenant never moves or swaps either logo');
  const renamed = fixture(kind, { renameNames: true });
  checkSelection(renamed, selected); loadBoth(renamed);
  assert.deepEqual(brandTransforms(renamed), brandTransforms(h), 'renaming destination and tenant display names cannot move or swap verified brands');

  const cancelled = fixture(kind), pending = cancelled.images.map(image => ({ image, callback: image.onload }));
  assert.equal(pending.length, 2, 'two pending loads are cancellable');
  const trackedBeforeClear = cancelled.tracked.length;
  cancelled.holo.clear();
  for (const { image, callback } of pending) {
    assert.equal(image.onload, null); assert.equal(image.onerror, null); callback();
  }
  assert.equal(brands(cancelled.scene).length, 0, 'both late completions after clear are ignored');
  assert.equal(cancelled.tracked.length, trackedBeforeClear, 'late completions allocate no GPU resources');
  assert.equal(cancelled.invalidations, 0, 'late completions do not invalidate');

  const rebuilt = fixture(kind), stale = rebuilt.images.map(image => image.onload), replacement = new rebuilt.T.Scene();
  rebuilt.holo.build(replacement, rebuilt.prepared, rebuilt.data, rebuilt.resources);
  const trackedAfterBuild = rebuilt.tracked.length;
  for (const callback of stale) callback();
  assert.equal(brands(rebuilt.scene).length, 0, 'rebuild invalidates old scene callbacks');
  assert.equal(rebuilt.tracked.length, trackedAfterBuild, 'stale rebuild callbacks allocate nothing');
  for (const image of rebuilt.images.slice(2)) image.onload();
  assert.equal(brands(replacement).length, 2, 'new build still loads both logos');

  const partial = fixture(kind);
  partial.images[0].onerror(); partial.images[1].onload();
  assert.equal(brands(partial.scene).length, 1, 'one image failure does not cancel the other tenant');
  assert.equal(partial.invalidations, 1);
  assert.equal(partial.images[0].onload, null); assert.equal(partial.images[0].onerror, null);

  const reduced = fixture(kind, { reduce: true }); loadBoth(reduced);
  assert.equal(reduced.invalidations, 2, 'both labels request redraw under reduced motion');
  assert.ok(roofMeshes(reduced).every(mesh => mesh.material.uniforms.uGain.value === 0), 'reduced motion disables every pulse');

  const missing = fixture(kind);
  delete missing.data.selectedWarehouse;
  assert.throws(() => missing.holo.build(new missing.T.Scene(), missing.prepared, missing.data, missing.resources), /No mapped roof/, 'unidentified data cannot select a company by its display name');

}
console.log('PASS two roof brands fit their own verified sectors; explicit selection, glow isolation, resources, async lifecycle and explicit identity validation');

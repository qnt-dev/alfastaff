'use strict';
// Real Three.js resources: verify ownership/reuse without simulating GPU timings.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
function fixture(reduce = false) {
  const images = [], textures = [], materials = [], targets = [], basics = [], planes = [];
  const c = vm.createContext({ console, URL, Float32Array, Uint16Array, Uint32Array, Math });
  c.window = c; c.matchMedia = () => ({ matches: reduce });
  c.Image = class { constructor() { this.onload = null; this.onerror = null; images.push(this); } set src(v) { this._src = v; } get src() { return this._src; } };
  vm.runInContext(fs.readFileSync(path.join(root, 'assets/vendor/three.min.js'), 'utf8'), c);
  const T = c.THREE;
  function observe(resource, records) {
    const record = { resource, disposals: 0 }; records.push(record);
    resource.addEventListener('dispose', () => { record.disposals++; });
  }
  const Texture = T.Texture, Material = T.ShaderMaterial, Target = T.WebGLRenderTarget;
  const Basic = T.MeshBasicMaterial, Plane = T.PlaneGeometry;
  T.Texture = class extends Texture { constructor(image) { super(image); if (image instanceof c.Image) observe(this, textures); } };
  T.ShaderMaterial = class extends Material { constructor(...args) { super(...args); observe(this, materials); } };
  T.WebGLRenderTarget = class extends Target { constructor(...args) { super(...args); observe(this, targets); } };
  T.MeshBasicMaterial = class extends Basic { constructor(...args) { super(...args); observe(this, basics); } };
  T.PlaneGeometry = class extends Plane { constructor(...args) { super(...args); observe(this, planes); } };
  vm.runInContext(fs.readFileSync(path.join(root, 'js/clay-holo.js'), 'utf8'), c);
  const renderer = { capabilities: { getMaxAnisotropy: () => 8 }, getPixelRatio: () => 1,
    target: null, getRenderTarget() { return this.target; }, setRenderTarget(t) { this.target = t; }, render() {} };
  const city = c.AS.ClayHolo(T, renderer);
  let scene, local = [], invalidations = 0;
  function clear() { city.clear(); local.forEach(x => x.dispose()); local = []; }
  function build(id) {
    clear(); scene = new T.Scene(); invalidations = 0;
    const data = JSON.parse(fs.readFileSync(path.join(root, 'data/clay', id + '.json'), 'utf8')); data.roads = [];
    const resources = { ground: new Texture(), track: x => (local.push(x), x), geometry: x => x,
      invalidate: () => { invalidations++; } };
    city.build(scene, { size: data.size, far: data.far, buildings: {}, maquette: { halfX: 550, halfZ: 520, depth: 32, warehouseScale: 1, buildingScale: 1 }, maquetteRoads: [] }, data, resources);
    return data;
  }
  function complete() { for (const image of images.slice()) if (image.onload) image.onload(); }
  function marks() { return scene.children.filter(x => x.name === 'warehouse-roof-brand'); }
  function record(texture) { return textures.find(x => x.resource === texture); }
  return { T, city, images, textures, materials, targets, basics, planes, build, clear, complete, marks, record,
    get scene() { return scene; }, get local() { return local; }, get invalidations() { return invalidations; } };
}
const h = fixture();
h.build('ym-tarny'); h.complete();
const first = { solid: h.city.warehouseTargets()[0].material,
  edge: h.scene.children.find(x => x.name === 'warehouse-perimeter').material,
  mark: h.marks()[0].material, texture: h.marks()[0].material.uniforms.uMap.value };
assert.ok(h.local.every(x => !x.isMaterial && !x.isTexture), 'scene tracking owns geometry, never persistent materials or cached roof textures');
h.build('fm-chekhov'); h.complete();
const secondTexture = h.marks()[0].material.uniforms.uMap.value;
assert.equal(h.city.warehouseTargets()[0].material, first.solid, 'solid material slot survives A to B');
assert.equal(h.scene.children.find(x => x.name === 'warehouse-perimeter').material, first.edge, 'outline material slot survives A to B');
assert.equal(h.marks()[0].material, first.mark, 'roof material slot survives A to B');
const imageCount = h.images.length;
h.build('ym-tarny');
assert.equal(h.images.length, imageCount, 'warm A to B to A creates no third image');
assert.equal(h.marks().length, 1, 'warm cached brand attaches immediately');
assert.equal(h.marks()[0].material.uniforms.uMap.value, first.texture, 'warm revisit reuses the identical GPU texture');
assert.equal(h.invalidations, 1, 'cache hit requests a reduced-motion-safe redraw');
assert.ok(h.materials.every(x => x.disposals === 0), 'switching never disposes program-owning pooled materials');
for (const id of ['starodvorskie', 'major', 'wurth']) { h.build(id); h.complete(); }
assert.equal(h.record(secondTexture).disposals, 1, 'LRU evicts B after A was refreshed');
assert.equal(h.record(first.texture).disposals, 0, 'recently used A survived the first LRU eviction');
assert.equal(h.textures.filter(x => !x.disposals).length, 4, 'exactly four inactive/current roof textures are retained');

h.build('ym-sofyino'); h.complete();
assert.equal(h.marks().length, 2, 'two roof assets can coexist under the same cache limit');
for (const mesh of h.marks()) assert.equal(h.record(mesh.material.uniforms.uMap.value).disposals, 0, 'current tenant texture cannot be evicted');
assert.ok(h.textures.filter(x => !x.disposals).length <= 4, 'current textures remain inside the four-entry cache');
const catalog = vm.createContext({}); catalog.window = catalog;
vm.runInContext(fs.readFileSync(path.join(root, 'js/objects.js'), 'utf8'), catalog);
const ids = Array.from(catalog.window.AS.OBJECTS, x => x.id);
for (const id of ids) { h.build(id); h.complete(); assert.ok(h.textures.filter(x => !x.disposals).length <= 4, id + ' stays cache bounded'); }
const peakMaterials = h.materials.length;
for (const id of ids) { h.build(id); h.complete(); }
assert.equal(h.materials.length, peakMaterials, 'a second complete catalog cycle cannot grow material pools');
assert.ok(h.materials.every(x => x.disposals === 0), 'pooled programs survive the entire catalog cycle');
assert.ok(h.basics.every(x => x.disposals === 0), 'black-mask and pin materials also survive switches');
h.clear();
assert.ok(h.materials.every(x => !x.resource.uniforms.uMap || x.resource.uniforms.uMap.value === null), 'clear releases pooled material texture references');
assert.ok(h.textures.filter(x => !x.disposals).length <= 4, 'clear retains only the bounded warm texture cache');
assert.equal(typeof h.city.dispose, 'function', 'city exposes final owner disposal');
h.city.dispose();
assert.ok(h.materials.every(x => x.disposals === 1), 'final disposal releases every shader material exactly once');
assert.ok(h.textures.every(x => x.disposals === 1), 'final disposal releases every cached texture exactly once');
assert.ok(h.targets.every(x => x.disposals === 1), 'final disposal releases every post render target exactly once');
assert.ok(h.basics.every(x => x.disposals === 1), 'final disposal releases persistent basic materials');
assert.equal(h.planes[0].disposals, 1, 'final disposal releases the fullscreen quad geometry');
h.city.dispose();
assert.ok(h.materials.every(x => x.disposals === 1) && h.targets.every(x => x.disposals === 1), 'final disposal is idempotent');

const stale = fixture(); stale.build('ym-sofyino');
const late = stale.images.map(x => x.onload); stale.city.dispose();
for (const callback of late) callback();
assert.equal(stale.textures.length, 0, 'late images after final disposal allocate no textures');
assert.equal(stale.marks().length, 0, 'late images after final disposal attach no logo');
const failed = fixture(true); failed.build('ym-sofyino');
failed.images[0].onerror(); failed.images[1].onload();
assert.equal(failed.marks().length, 1, 'one image failure does not discard its independent neighbor');
assert.equal(failed.invalidations, 1, 'successful reduced-motion image requests a redraw');
failed.build('ym-sofyino'); failed.complete();
assert.equal(failed.marks().length, 2, 'failed assets are retried; successful assets are reused');
failed.clear(); failed.city.dispose(); stale.clear();
console.log('PASS bounded material pools and four-texture LRU; A-B-A reuse, active protection, stale/error images, reduced motion and final disposal');

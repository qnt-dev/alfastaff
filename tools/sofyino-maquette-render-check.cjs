'use strict';
// Real Three.js geometry/material lifecycle. Draw calls are observed at the GPU boundary.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');

function fixture(reduce = false) {
  const c = vm.createContext({ console, URL, Float32Array, Uint16Array, Uint32Array, Math });
  c.window = c; c.matchMedia = () => ({ matches: reduce });
  const images = [];
  c.Image = class {
    constructor() { images.push(this); }
    set src(value) { this._src = value; }
    get src() { return this._src; }
  };
  vm.runInContext(fs.readFileSync(path.join(root, 'assets/vendor/three.min.js'), 'utf8'), c);
  const T = c.THREE, materials = [], allocations = [], targets = [], draws = [];
  const ShaderMaterial = T.ShaderMaterial, Mesh = T.Mesh, RenderTarget = T.WebGLRenderTarget;
  T.ShaderMaterial = class extends ShaderMaterial {
    constructor(...args) {
      super(...args); const record = { material: this, disposals: 0 }; materials.push(record);
      this.addEventListener('dispose', () => record.disposals++);
    }
  };
  T.Mesh = class extends Mesh { constructor(...args) { super(...args); allocations.push(this); } };
  T.WebGLRenderTarget = class extends RenderTarget { constructor(...args) { super(...args); targets.push(this); } };
  let scene, target = null;
  const captures = [];
  const renderer = { getPixelRatio: () => 1, getRenderTarget: () => target,
    setRenderTarget: value => { target = value; }, render(value) {
      draws.push(value === scene ? 'scene' : 'post');
      if (value === scene) captures.push(scene.children.map(node => ({ node, visible: node.visible, material: node.material })));
    } };
  vm.runInContext(fs.readFileSync(path.join(root, 'js/clay-holo.js'), 'utf8'), c);
  const holo = c.AS.ClayHolo(T, renderer), tracked = [];
  const resources = { ground: new T.Texture(), track: g => (tracked.push(g), g), geometry: g => g };
  function build(id, maquette = true) {
    holo.clear(); scene = new T.Scene(); captures.length = 0;
    const data = JSON.parse(fs.readFileSync(path.join(root, 'data/clay', id + '.json'), 'utf8'));
    // An out-of-bounds source road would immediately expose accidental D.roads use.
    data.roads = [{ w: 20, p: [[1800, 1800], [2200, 2200]] }];
    const prepared = { size: data.size, far: data.far, buildings: { block: new T.BoxGeometry(4, 4, 4) } };
    if (maquette) {
      prepared.maquette = { halfX: 550, halfZ: 520, depth: 32, warehouseScale: 5, buildingScale: 1.8 };
      prepared.maquetteRoads = [{ w: 20, p: [[-450, 120], [450, 120]] }];
    }
    const snapshot = JSON.stringify(data);
    holo.build(scene, prepared, data, resources);
    for (const image of images) if (image.onload) image.onload();
    assert.equal(JSON.stringify(data), snapshot, 'renderer does not mutate canonical source data');
    return { scene, prepared, data, target: holo.warehouseTargets()[0],
      edge: scene.children.find(node => node.name === 'warehouse-perimeter' && node.userData.warehouseId === data.selectedWarehouse),
      ground: scene.children.find(node => /ground$/.test(node.name)),
      slabs: scene.children.filter(node => /maquette-slab/.test(node.name)),
      marks: scene.children.find(node => node.name === 'sofyino-maquette-corner-marks'),
      shadow: scene.children.find(node => node.name === 'sofyino-maquette-contact-shadow'),
      floor: scene.children.find(node => node.name === 'sofyino-maquette-support-floor'),
      points: scene.children.find(node => node.isPoints) };
  }
  return { T, holo, build, captures, materials, tracked, allocations, targets, draws, context: c };
}

function checkHeights(h, result, scale) {
  const source = result.data.b.find(b => b.wh && b.warehouseId === result.data.selectedWarehouse);
  const height = Math.max(3, source.h) * scale;
  result.target.geometry.computeBoundingBox();
  assert.ok(Math.abs(result.target.geometry.boundingBox.max.y - height) < 1e-4, 'warehouse body has intended visual height');
  const ys = Array.from(result.edge.geometry.attributes.position.array).filter((_, i) => i % 3 === 1);
  assert.ok(Math.abs(Math.max(...ys) - height - 0.12) < 1e-4, 'closed perimeter reaches the full scaled wall height');
  assert.equal(Math.min(...ys), 0, 'perimeter verticals still begin on the ground');
  for (const mark of result.scene.children.filter(node => node.name === 'warehouse-roof-brand')) {
    const b = result.data.b.find(b => b.wh && b.warehouseId === mark.userData.warehouseId);
    assert.ok(Math.abs(mark.position.y - (Math.max(3, b.h) * scale + 0.22)) < 1e-4,
      'branding keeps its unscaled 0.22 offset immediately above the rendered roof');
  }
  const box = new h.T.Box3().setFromObject(result.target), center = box.getCenter(new h.T.Vector3());
  const ray = new h.T.Raycaster(new h.T.Vector3(center.x, height + 100, center.z), new h.T.Vector3(0, -1, 0));
  const hits = ray.intersectObject(result.target);
  assert.ok(hits.length && Math.abs(hits[0].point.y - height) < 1e-4, 'hover ray hits the same scaled visible roof');
}

const h = fixture(), first = h.build('ym-sofyino');
checkHeights(h, first, 5);
assert.equal(first.slabs.length, 3);
assert.equal(first.ground.geometry.parameters.width, 1100);
assert.equal(first.ground.geometry.parameters.height, 1040);
assert.equal(first.ground.material.transparent, false);
assert.equal(first.ground.material.depthWrite, true);
const markPosition = first.marks.geometry.attributes.position;
assert.equal(markPosition.count, 48, 'all four L marks merge into one sixteen-triangle drawable');
for (let corner = 0; corner < 4; corner++) {
  const sx = corner < 2 ? -1 : 1, sz = corner % 2 ? 1 : -1;
  const xs = [], zs = [];
  for (let i = corner * 12; i < (corner + 1) * 12; i++) {
    assert.ok(Math.abs(markPosition.getY(i) - 0.12) < 1e-6, 'all marks share the top surface');
    xs.push(markPosition.getX(i)); zs.push(markPosition.getZ(i));
  }
  assert.ok(xs.includes(sx * 550) && zs.includes(sz * 520), 'each mark reaches its actual physical corner');
  assert.equal(Math.max(...xs) - Math.min(...xs), 36, 'mark arm follows the original X edge');
  assert.equal(Math.max(...zs) - Math.min(...zs), 36, 'mark arm follows the original Z edge');
}
assert.equal(first.marks.material.depthTest, true);
assert.equal(first.marks.material.depthWrite, false);
assert.equal(first.marks.material.polygonOffset, true, 'top markings cannot fight the terrain depth');
assert.ok(first.marks.material.polygonOffsetFactor < 0 && first.marks.material.polygonOffsetUnits < 0);
assert.ok(Math.max(...first.marks.material.uniforms.uColor.value.toArray()) < 0.55, 'muted markings stay below scene bloom extraction');
assert.equal(first.shadow.position.y, -34, 'shadow stays below the complete 32-unit base');
assert.equal(first.shadow.material.transparent, true);
assert.equal(first.shadow.material.blending, h.T.NormalBlending, 'black shadow composites naturally instead of adding light');
assert.equal(first.shadow.material.depthWrite, false);
assert.equal(first.shadow.material.uniforms.uFeather.value, 40);
assert.equal(first.shadow.material.uniforms.uOpacity.value, 0.3);
assert.equal(first.shadow.geometry.parameters.width / 2 - first.shadow.material.uniforms.uHalf.value.x, 40,
  'procedural feather reaches zero exactly at the shadow plane boundary');
assert.equal(first.floor, undefined, 'rejected support floor is absent from Sofyino');
for (const node of [first.marks, first.shadow]) {
  assert.ok(h.tracked.includes(node.geometry), 'scene owns hybrid detail geometries');
  assert.ok(!h.holo.warehouseTargets().includes(node), 'hybrid details are never warehouse hover targets');
  assert.ok(!node.material.uniforms.uBase && !node.material.uniforms.uGain && !node.material.uniforms.uBloomOnly,
    'hybrid details are neither blue emitters nor glow-depth stand-ins');
}
for (const node of [first.ground, ...first.slabs]) {
  assert.ok(h.tracked.includes(node.geometry), 'scene owns finite ground and slab geometries');
  assert.equal(node.userData.maquetteOccluder, true);
}
for (const slab of first.slabs) {
  slab.geometry.computeBoundingBox();
  assert.ok(slab.position.y + slab.geometry.boundingBox.max.y < 0, 'all strata stay below terrain');
}
assert.equal(first.target.material.uniforms.uFlashCol.value.getHexString(), '1677ff', 'pulse stays exact neon blue');
const edgeShader = first.edge.material.fragmentShader;
const lid = first.slabs[0].geometry, lidNormals = lid.attributes.normal;
assert.ok(Array.from(lid.index.array).every(index => lidNormals.getY(index) < 0.9),
  'terrain is the only upper lid: nearly coplanar box faces cannot cause ground stripes');
const allocated = h.allocations.length;
h.holo.resize(640, 480);
h.holo.render(0, first.scene, new h.T.PerspectiveCamera());
h.holo.render(500, first.scene, new h.T.PerspectiveCamera());
assert.equal(h.allocations.length, allocated, 'frames allocate no meshes');
assert.equal(h.targets.length, 9, 'hybrid details add no framebuffer targets');
assert.equal(h.draws.length, 24, 'two frames retain the original twelve-draw post graph');
for (const node of [first.marks, first.shadow]) {
  assert.equal(h.captures[0].find(c => c.node === node).visible, true, 'hybrid detail participates in the main scene');
  assert.equal(h.captures[1].find(c => c.node === node).visible, false, 'hybrid detail is hidden in isolated blue glow');
  assert.equal(node.visible, true, 'hybrid visibility is restored after glow');
}
for (const node of [first.ground, ...first.slabs]) {
  const main = h.captures[0].find(c => c.node === node), glow = h.captures[1].find(c => c.node === node);
  assert.ok(main.visible && glow.visible, 'slabs and opaque ground remain in both depth buffers');
  assert.ok(glow.material.isMeshBasicMaterial && glow.material.color.getHex() === 0, 'ground/slabs use black depth occlusion during glow');
  assert.equal(node.material, main.material, 'original matte material restored after glow');
}
for (let i = 0; i < first.points.geometry.attributes.position.count; i++) {
  const p = first.points.geometry.attributes.position;
  assert.ok(Math.abs(p.getX(i)) <= 450 && Math.abs(p.getZ(i)) <= 120, 'traffic uses only prepared finite road segments');
}
const old = h.build('ym-tarny', false);
checkHeights(h, old, 1);
assert.equal(old.slabs.length, 0);
assert.equal(old.marks, undefined); assert.equal(old.shadow, undefined);
assert.equal(old.floor, undefined, 'ordinary maps receive no support surface');
assert.equal(old.ground.material.transparent, true);
assert.equal(old.ground.geometry.parameters.width, 2 * old.prepared.far);
assert.ok(old.target.material.fragmentShader.includes('0.18 + 0.82 * lam'), 'original matte shader is unchanged');
assert.notEqual(old.target.material, first.target.material, 'original pool is separate from maquette pool');
assert.equal(old.edge.material.fragmentShader, edgeShader, 'perimeter shader is unchanged across styles');
const again = h.build('ozon-sofyino');
checkHeights(h, again, 5);
assert.equal(again.marks.material, first.marks.material, 'revisit reuses one persistent mark material');
assert.equal(again.shadow.material, first.shadow.material, 'revisit reuses one persistent shadow material');
assert.equal(again.floor, undefined, 'other Sofyino tenant also has no rejected support floor');
assert.equal(again.target.material.fragmentShader, first.target.material.fragmentShader);
const peak = h.materials.length;
for (let i = 0; i < 3; i++) { h.build('ym-tarny', false); assert.equal(h.build('ym-sofyino').floor, undefined, 'support floor cannot return after scene rebuild'); }
assert.equal(h.materials.length, peak, 'repeated switches reuse bounded material pools');
// макет задаёт clay-map.js для каждой карты: его данные делают макетом любой объект, не только Софьино
const other = h.build('ym-tarny', true);
checkHeights(h, other, 5);
assert.equal(other.slabs.length, 3, 'maquette metadata gives any object its layered plate');
assert.ok(other.marks && other.shadow, 'any maquette has corner marks and a contact shadow');
assert.equal(other.floor, undefined, 'no rejected support floor on any maquette');
h.holo.dispose(); h.holo.dispose();
assert.ok(h.materials.every(r => r.disposals === 1), 'all reusable materials disposed exactly once');

const quiet = fixture(true), still = quiet.build('ym-sofyino');
const p0 = Array.from(still.points.geometry.attributes.position.array);
quiet.holo.render(100, still.scene, new quiet.T.PerspectiveCamera());
quiet.holo.render(900, still.scene, new quiet.T.PerspectiveCamera());
assert.deepEqual(Array.from(still.points.geometry.attributes.position.array), p0, 'reduced motion keeps the complete traffic still');
assert.equal(still.target.material.uniforms.uGain.value, 0);
assert.equal(still.edge.material.uniforms.uGain.value, 0);
quiet.holo.dispose();

async function checkPreparation() {
  const worker = fixture(), c = worker.context, canvases = [];
  c.OffscreenCanvas = class {
    constructor(width, height) {
      this.width = width; this.height = height; this.paths = []; canvases.push(this);
      let active;
      const paint = { beginPath: () => { active = []; this.paths.push(active); },
        moveTo: (x, y) => active.push([x, y]), lineTo: (x, y) => active.push([x, y]) };
      this.paint = new Proxy(paint, { get: (o, k) => k in o ? o[k] : () => {} });
    }
    getContext() { return this.paint; }
  };
  c.createImageBitmap = async canvas => ({ width: canvas.width, height: canvas.height, close() {} });
  vm.runInContext(fs.readFileSync(path.join(root, 'js/clay-prepare.js'), 'utf8'), c);
  const data = { size: 300, far: 600, fit: 200, pin: [0, 0], roads: [], green: [],
    selectedWarehouse: 'ym-sofyino', b: [
      { host: true, h: 8.1, p: [[-80,-60],[80,-60],[80,60],[-80,60]] },
      { wh: true, warehouseId: 'ym-sofyino', h: 3, p: [[100,100],[160,100],[160,160],[100,160]] }
    ] };
  const snapshot = JSON.stringify(data), config = { frame: [600, 600], camera: { tilt: 48, yaw: -0.55 },
    maquette: { halfX: 550, halfZ: 520, depth: 32, warehouseScale: 5, buildingScale: 1.8 } };
  const scaled = await c.AS.prepareClay(data, config);
  const ys = Array.from(scaled.buildings.host.position).filter((_, i) => i % 3 === 1);
  assert.ok(Math.abs(Math.max(...ys) - 14.58) < 1e-4, 'background geometry reaches base height times 1.8');
  assert.equal(scaled.pinHeight, 15);
  assert.equal(scaled.pinAt[1], 15);
  const shadow = canvases.find(canvas => canvas.width === 512), firstShadowPoint = shadow.paths[1][0];
  assert.ok(Math.abs(firstShadowPoint[0] - (256 + (100 + 15 * 0.55) * 512 / 1200)) < 1e-8,
    'baked warehouse shadow uses the same rendered height');
  assert.equal(JSON.stringify(data), snapshot, 'worker preparation never changes source heights or footprints');
  const plain = await c.AS.prepareClay(data, { frame: [600, 600] });
  const plainY = Array.from(plain.buildings.host.position).filter((_, i) => i % 3 === 1);
  assert.ok(Math.abs(Math.max(...plainY) - 8.1) < 1e-4, 'ordinary background geometry retains original height');
  assert.equal(plain.pinHeight, 3);
  // макет задаёт clay-map.js для каждой карты: с его данными подготовка масштабирует любой объект
  data.selectedWarehouse = 'ym-tarny'; data.b[1].warehouseId = 'ym-tarny';
  const other = await c.AS.prepareClay(data, config);
  assert.ok(other.maquette, 'maquette metadata prepares any object as a maquette');
  assert.equal(other.pinHeight, 15);
  worker.holo.dispose();
}
checkPreparation().then(() => {
  console.log('PASS no rejected support floor, physical marks/contact, unchanged post graph, glow exclusion, scaled bodies/perimeter/brands/rays, immutable sources, ordinary reset, resource reuse/disposal and reduced motion');
}).catch(error => { console.error(error); process.exitCode = 1; });

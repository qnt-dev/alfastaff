'use strict';
// Real Three.js scene graph, geometry and materials; only WebGL render calls are observed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const base = path.join(__dirname, '..');

function fixture(throwOnGlow, initialRatio = 1) {
  const context = vm.createContext({ console, Float32Array, Uint16Array, Uint32Array, Math, Number, Object, Array });
  context.window = context;
  context.matchMedia = () => ({ matches: false });
  vm.runInContext(fs.readFileSync(path.join(base, 'assets/vendor/three.min.js'), 'utf8'), context);
  const T = context.THREE, scene = new T.Scene(), camera = new T.PerspectiveCamera(45, 1, 0.1, 1000);
  const renders = [], postBlurs = [];
  const renderer = {
    target: null,
    getRenderTarget() { return this.target; },
    setRenderTarget(target) { this.target = target; },
    pixelRatio: initialRatio,
    getPixelRatio() { return this.pixelRatio; },
    render(renderScene) {
      if (renderScene !== scene) { const d=renderScene.children[0]?.material?.uniforms?.d; if(d)postBlurs.push(d.value.toArray()); return; }
      const snapshot = [];
      scene.traverse(node => {
        if (!node.isMesh && !node.isLine && !node.isPoints) return;
        snapshot.push({ node, visible: node.visible, material: node.material,
          bloom: node.material && node.material.uniforms && node.material.uniforms.uBloomOnly && node.material.uniforms.uBloomOnly.value,
          gain: node.material && node.material.uniforms && node.material.uniforms.uGain && node.material.uniforms.uGain.value });
      });
      renders.push({ items: snapshot, target: this.target });
      if (throwOnGlow && renders.length === 2) throw new Error('fixture glow render failure');
    }
  };
  vm.runInContext(fs.readFileSync(path.join(base, 'js/clay-holo.js'), 'utf8'), context);
  const holo = context.AS.ClayHolo(T, renderer);
  const blockGeo = new T.BoxGeometry(2, 2, 2), hostGeo = new T.BoxGeometry(3, 2, 2);
  const data = { selectedWarehouse:'selected', warehouses:{selected:{name:'Selected warehouse'},other:{name:'Other warehouse'}}, pin: [2, 1], roads: [{ w: 8, p: [[-30, 0], [30, 0]] }], b: [
    { warehouseId:'selected', wh: true, h: 6, p: [[0, 0], [4, 0], [4, 2], [0, 2]] },
    { warehouseId:'selected', wh: true, h: 6, p: [[4, 0], [8, 0], [8, 2], [4, 2]] },
    { warehouseId:'other', wh: true, h: 6, p: [[12, 0], [16, 0], [16, 2], [12, 2]] }
  ] };
  const prepared = { size: 100, far: 200, buildings: { block: blockGeo, host: hostGeo },
    maquette: { halfX: 60, halfZ: 60, depth: 10, warehouseScale: 1, buildingScale: 1 }, maquetteRoads: data.roads };
  const resources = { ground: new T.Texture(), track: value => value, geometry: value => value };
  holo.build(scene, prepared, data, resources);
  holo.resize(400 * initialRatio, 200 * initialRatio);
  const warehouses = scene.children.filter(node => node.isMesh && node.geometry.type === 'ExtrudeGeometry');
  const targets = holo.warehouseTargets();
  assert.equal(warehouses.length, 3, 'fixture creates three real warehouse meshes');
  assert.equal(targets.length, 2, 'hover targets cover every original mesh in the selected physical component');
  assert.equal(targets[0], warehouses[0], 'pin-selected warehouse remains the sole hover target');
  assert.equal(targets[1], warehouses[1], 'the connected adjoining roof is also a hover target');
  return { T, scene, camera, renderer, renders, holo, warehouses, blockGeo, hostGeo, postBlurs };
}

function checkGlowCapture(h) {
  assert.equal(h.renders.length, 2, 'main scene and isolated glow scene are rendered');
  const [mainRender, glowRender] = h.renders, main = mainRender.items, glow = glowRender.items;
  assert.equal(glowRender.target.width, 100, 'glow source uses one quarter of the main width');
  assert.equal(glowRender.target.height, 50, 'glow source uses one quarter of the main height');
  const mainOf = node => main.find(item => item.node === node);
  const glowOf = node => glow.find(item => item.node === node);
  const block = h.scene.children.find(node => node.isMesh && node.geometry === h.blockGeo);
  const host = h.scene.children.find(node => node.isMesh && node.geometry === h.hostGeo);
  for (const node of [block, host]) {
    const a = mainOf(node), b = glowOf(node);
    assert.ok(a && b, 'block and host are present in both scene renders');
    assert.equal(a.material.isShaderMaterial, true, 'main render keeps the building shader material');
    assert.notEqual(a.material, b.material, 'glow pass temporarily replaces building material');
    assert.equal(a.material.transparent, false, 'building main material is opaque');
    assert.equal(a.material.depthWrite, true, 'building main material writes depth');
    assert.equal(b.material.isMeshBasicMaterial, true, 'glow render substitutes a real black material');
    assert.equal(b.material.color.getHex(), 0, 'non-emitting building is black in glow render');
    assert.equal(b.material.transparent, false, 'black occluder is opaque');
    assert.equal(b.material.depthWrite, true, 'black occluder writes depth');
  }
  for (const node of h.warehouses.slice(0, 2)) {
    const a = mainOf(node), b = glowOf(node);
    assert.equal(a.gain, 1, 'both connected roofs share active component gain');
    assert.equal(b.bloom, 1, 'both connected roofs emit during glow render');
    assert.equal(b.material, a.material, 'emitter keeps its warehouse material');
    assert.equal(b.material.transparent, false, 'warehouse glow material is opaque');
  }
  const neighbor = glowOf(h.warehouses[2]);
  assert.equal(mainOf(h.warehouses[2]).bloom, 0, 'disconnected warehouse does not emit');
  assert.equal(neighbor.material.isMeshBasicMaterial, true, 'disconnected warehouse remains a black depth occluder');
  assert.equal(neighbor.material.depthWrite, true, 'disconnected warehouse writes occlusion depth');
  const traffic = glow.filter(item => item.node.isPoints || (item.node.isLine && !item.node.material.uniforms?.uBloomOnly));
  assert.ok(traffic.length >= 2, 'fixture creates moving heads and tails');
  assert.ok(traffic.every(item => item.visible === false), 'moving cars and tails are hidden in glow pass');
  const ground = glow.find(item => item.node.name === 'maquette-ground');
  assert.ok(ground && ground.visible === true, 'maquette ground stays in the glow pass');
  assert.ok(ground.material.isMeshBasicMaterial && ground.material.color.getHex() === 0, 'maquette ground is a black depth occluder for glow');
}

function checkRestored(h) {
  for (const item of h.renders[0].items) {
    assert.equal(item.node.visible, item.visible, 'node visibility is restored to main render state');
    assert.equal(item.node.material, item.material, 'node material is restored to main render state');
    if (item.material && item.material.uniforms?.uBloomOnly) {
      assert.equal(item.material.uniforms.uBloomOnly.value, 0, 'uBloomOnly is reset after glow render');
    }
  }
  for (const node of h.warehouses) {
    assert.equal(node.material.transparent, false, 'warehouse stays opaque after glow render');
    assert.equal(node.material.depthWrite, true, 'warehouse depth writing is restored');
  }
}

const normal = fixture(false);
normal.holo.render(0, normal.scene, normal.camera);
checkGlowCapture(normal);
checkRestored(normal);

const throwing = fixture(true);
assert.throws(() => throwing.holo.render(0, throwing.scene, throwing.camera), /fixture glow render failure/);
assert.equal(throwing.renders.length, 2, 'throw occurs inside glow scene render');
assert.notEqual(throwing.renderer.target, throwing.renders[1].target, 'failed glow restores the previous render target');
assert.equal(throwing.renderer.target.width, 100, 'previous post target is retained after failure');
checkRestored(throwing);
for(const initialRatio of [1,1.5]) {
  const h=fixture(false,initialRatio);
  h.holo.render(0,h.scene,h.camera); const reference=h.postBlurs.slice();h.postBlurs.length=0;
  h.renderer.pixelRatio=.75;h.holo.resize(300,150);h.holo.render(16,h.scene,h.camera);
  assert.equal(h.postBlurs.length,reference.length,'adaptive resolution keeps the same blur pass graph');
  assert.ok(Math.abs(h.postBlurs[0][0]-reference[0][0])<1e-6,'main halo sample radius stays fixed in CSS coordinates');
  h.postBlurs.forEach((d,i)=>d.forEach((v,k)=>{if(reference[i][k])assert.ok(Math.abs(v/reference[i][k]-1)<.06,'all halo scales stay within one low-resolution texel');}));
}
console.log('PASS glow-only render, connected emission, opaque occlusion, hover isolation, traffic hiding and success/error restoration');

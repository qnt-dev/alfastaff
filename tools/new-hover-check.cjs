'use strict';
// Real Three.js geometry/rays/cameras. WebGL and worker messaging are the only mocked boundaries.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const base = path.join(__dirname, '..');

function element() {
  const listeners = {}, classes = new Set(), children = [];
  const styleWrites = [], style = new Proxy({}, { set(target, key, value) { styleWrites.push([key, value]); target[key] = value; return true; } });
  return { style, styleWrites, hidden: false, textContent: '', value: '', clientWidth: 300, clientHeight: 465, offsetLeft: 0, offsetTop: 0, children, listeners, attributes: {},
    classList: { add: value => classes.add(value), remove: value => classes.delete(value), contains: value => classes.has(value), toggle: (value, on) => on ? classes.add(value) : classes.delete(value) },
    setAttribute(name, value) { this.attributes[name] = value; },
    appendChild(child) { children.push(child); this.firstChild = children[0]; },
    insertBefore(child) { children.unshift(child); this.firstChild = children[0]; }, remove() {},
    addEventListener(name, callback) { (listeners[name] = listeners[name] || []).push(callback); },
    emit(name, values = {}) { for (const callback of listeners[name] || []) callback(Object.assign({ pointerType: 'mouse', buttons: 0, clientX: 150, clientY: 230, preventDefault() {} }, values)); },
    getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; }, contains(target) { return children.includes(target); }
  };
}

async function checkPanel() {
  const catalog = vm.createContext({ window: {} }); catalog.AS = catalog.window.AS = {};
  vm.runInContext(fs.readFileSync(path.join(base, 'js/objects.js'), 'utf8'), catalog);
  const objects = catalog.AS.OBJECTS.filter(o => o.geo);
  assert.equal(objects.length, 22, 'site catalog fixture is current');
  async function harness(withWebGL, width = 300, options = {}) {
    let now = 0, ready = false, frames = [], texts = [], styles = [], picks = 0, boxes = [], dots = [], constructors = 0, observe;
    const loads = [], sizes = [], lifecycle = [];
    const paint = new Proxy({ globalAlpha: 1, measureText: text => ({ width: text.length * 7.2 }), createRadialGradient: () => ({ addColorStop() {} }), fillText: text => texts.push(text), fillRect: (...args) => { if (paint.fillStyle === '#fff') boxes.push(args); }, arc: (...args) => dots.push(args) }, {
      get: (target, key) => key in target ? target[key] : () => {}, set: (target, key, value) => { styles.push(value); target[key] = value; return true; }
    });
    const canvas = Object.assign(element(), { clientWidth: width, getContext: () => paint }), root = Object.assign(element(), { clientWidth: width }), idx = element();
    root.hidden = !!options.hidden; root.cssDisplay = options.cssDisplay || 'block';
    root.getClientRects = () => root.hidden || root.cssDisplay === 'none' ? [] : [root.getBoundingClientRect()];
    root.querySelector = selector => selector === 'canvas' ? canvas : selector === '[data-geo-idx]' ? idx : null;
    const api = { bleed: () => ({ x: 0, t: 0, b: 0 }), resize(w, h) { sizes.push([w, h]); lifecycle.push('resize'); }, has: () => true, load: async id => { loads.push(id); lifecycle.push('load'); if (options.failSofyino && /sofyino$/.test(id)) { ready = false; return null; } ready = true; return { to: 'obsolete to', from: 'obsolete host', line: 'obsolete route' }; }, render() {}, points: () => ({ wh: [width / 2, 200], host: [100, 80], away: [200, 90], plate: /^(ym|ozon)-sofyino$/.test(loads.at(-1)) ? (options.invalidPlate ? [NaN, 0, 300, 400] : [-60, 35, width + 70, 390]) : null }), isReady: () => ready, pickWarehouse: () => { picks++; return true; }, quality: () => ({ fps: 60 }), pointer() {} };
    const AS = { OBJECTS: objects, ClayMap: () => { constructors++; if (!withWebGL) throw new Error('WebGL disabled'); root.firstChild.appendChild(element()); return api; } };
    const context = vm.createContext({ AS, console: { warn() {} }, Set, performance: { now: () => now }, requestAnimationFrame: callback => frames.push(callback),
      getComputedStyle: () => ({ width: root.clientWidth + 'px', display: root.cssDisplay, fontSize: '16px', getPropertyValue: () => 'monospace' }) });
    context.window = context; context.matchMedia = () => ({ matches: false }); context.addEventListener = () => {};
    if (options.observer) context.IntersectionObserver = class { constructor(callback) { observe = callback; } observe() {} };
    context.document = { documentElement: {}, hidden: false, createElement: name => name === 'canvas' ? Object.assign(element(), { getContext: () => paint }) : element(), addEventListener() {} };
    vm.runInContext(fs.readFileSync(path.join(base, 'js/geo-panel.js'), 'utf8'), context);
    const panel = AS.HeroGeo(root, { regionalOnly: !!options.regionalOnly });
    async function tick(count = 30) { for (let i = 0; i < count; i++) { now += 50; const pending = frames; frames = []; pending.forEach(callback => callback(now)); await Promise.resolve(); } }
    await tick();
    return { canvas, root, panel, tick, texts: () => texts, boxes, dots, styles, loads, sizes, lifecycle, constructors: () => constructors,
      intersect: visible => observe([{ isIntersecting: visible }]), reset: () => { texts = []; }, pickCount: () => picks };
  }
  const h = await harness(true);
  h.reset(); h.canvas.emit('pointermove'); await h.tick();
  assert.ok(h.texts().includes(objects[0].short.toUpperCase()), 'default site object shows current catalog name on hover');
  assert.ok(!h.texts().some(text => /obsolete|ЗАСЕЛЕНИЕ/.test(text)), '3D does not show legacy host/route text');
  h.canvas.emit('pointerleave'); h.reset(); await h.tick(1);
  assert.ok(!h.texts().includes(objects[0].short.toUpperCase()), 'pointer leave clears callout');
  h.panel.show(objects.length - 1); await h.tick(); h.reset(); h.canvas.emit('pointermove'); await h.tick();
  assert.ok(h.texts().includes(objects.at(-1).short.toUpperCase()), 'last catalog object uses same hover without a theme gate');
  const count = h.pickCount(); h.canvas.emit('pointermove', { clientX: 2 });
  assert.equal(h.pickCount(), count + 1, 'every 3D map is an unframed maquette: no clipped finder margin');
  h.canvas.emit('pointerleave'); h.canvas.emit('pointerdown', { pointerType: 'touch', pointerId: 7 }); h.canvas.emit('pointerup', { pointerType: 'touch', pointerId: 7 }); h.reset(); await h.tick();
  assert.ok(h.texts().includes(objects.at(-1).short.toUpperCase()), 'touch tap toggles selected callout');
  h.panel.resize(); h.reset(); await h.tick();
  assert.ok(!h.texts().includes(objects.at(-1).short.toUpperCase()), 'resize clears stale callout');
  for (const id of ['ym-sofyino', 'ozon-sofyino']) {
    h.panel.show(objects.findIndex(object => object.id === id)); await h.tick();
    assert.equal(h.root.firstChild.style.clipPath, 'none', id + ': finder cannot cut off the maquette');
    assert.equal(h.root.firstChild.style.pointerEvents, 'none', 'transparent overscan cannot intercept the neighbouring sphere');
    const before = h.pickCount(); h.canvas.emit('pointermove', { clientX: 2 });
    assert.equal(h.pickCount(), before + 1, 'visible maquette is not rejected by the old finder margin');
    assert.ok(!h.root.children.some(child => /plate-finder|plate-corner/.test(child.className || '')), 'physical base marks need no external DOM frame');
    const corners = h.styles.filter(value => value === 'rgba(255,255,255,.55)').length;
    await h.tick(2);
    assert.equal(h.styles.filter(value => value === 'rgba(255,255,255,.55)').length, corners, 'Sofyino draws no legacy canvas finder');
  }
  h.panel.show(objects.length - 1); await h.tick();
  assert.equal(h.root.firstChild.style.clipPath, 'none', 'every object map is an unframed maquette');
  assert.ok(!h.root.children.some(child => /plate-finder|plate-corner/.test(child.className || '')), 'no external frame survives object switches');
  const failedPlate = await harness(true, 300, { failSofyino: true });
  failedPlate.panel.show(objects.findIndex(object => object.id === 'ym-sofyino')); await failedPlate.tick();
  assert.ok(!failedPlate.root.children.some(child => child.className === 'hero-geo__plate-finder' && !child.hidden), 'failed Sofyino preparation leaves no stale plate corners');
  const finderCSS = fs.readFileSync(path.join(base, 'css/style-company.css'), 'utf8');
  assert.ok(!finderCSS.includes('.hero-geo__plate-finder'), 'retired external finder styles are removed');
  const flat = await harness(false);
  assert.ok(flat.texts().includes(objects[0].short.toUpperCase()), 'WebGL failure draws regional object label');
  assert.ok(flat.styles.some(value => String(value).startsWith('rgba(196,23,24,')), 'regional fallback keeps red accent');
  const longest = objects.reduce((best, o, index) => o.short.length > objects[best].short.length ? index : best, 0);
  for (const width of [280, 320, 640]) {
    const h = await harness(true, width); h.panel.show(longest); await h.tick(); h.canvas.emit('pointermove'); await h.tick();
    assert.ok(h.boxes.length, width + 'px site shows callout');
    assert.ok(h.boxes.every(box => box[0] >= 10 && box[0] + box[2] <= width - 10 + 1e-6), width + 'px site keeps full-name box within frame');
    assert.ok(h.dots.some(dot => dot[0] === width / 2 && dot[1] === Math.round(width * .1) + 200), width + 'px site dot stays on actual roof anchor');
  }
  const hidden = await harness(true, 280, { hidden: true, observer: true });
  assert.equal(hidden.constructors(), 0, 'initial hidden panel allocates no WebGL renderer');
  assert.equal(hidden.loads.length, 0, 'initial hidden panel starts no load or worker preparation');
  hidden.panel.show(21); hidden.root.clientWidth = 320; hidden.intersect(true); await hidden.tick();
  assert.equal(hidden.constructors(), 0, 'intersection cannot activate the hidden attribute');
  hidden.root.hidden = false; hidden.root.cssDisplay = 'none'; await hidden.tick();
  assert.equal(hidden.constructors(), 0, 'CSS display:none panel allocates no renderer');
  hidden.root.cssDisplay = 'block'; hidden.intersect(false); await hidden.tick();
  assert.equal(hidden.constructors(), 0, 'offscreen panel allocates no renderer');
  hidden.intersect(true); await hidden.tick();
  assert.equal(hidden.constructors(), 1, 'first visible frame activates exactly once');
  assert.deepEqual(hidden.loads, [objects[21].id], 'reveal loads the actual latest selected object');
  assert.deepEqual(hidden.sizes[0], [320, 464], 'first load uses current frame width and height');
  assert.ok(hidden.lifecycle.indexOf('resize') >= 0 && hidden.lifecycle.indexOf('resize') < hidden.lifecycle.indexOf('load'), 'reveal resizes synchronously before loading');
  hidden.root.hidden = true; hidden.panel.show(20); await hidden.tick();
  assert.equal(hidden.loads.length, 1, 'already active hidden panel starts no new load');
  hidden.root.hidden = false; await hidden.tick();
  assert.equal(hidden.constructors(), 1, 'reveal reuses the existing renderer');
  assert.equal(hidden.loads.at(-1), objects[20].id, 'existing renderer loads the object selected while hidden');
  const failing = await harness(false, 280, { hidden: true });
  assert.equal(failing.constructors(), 0); failing.root.hidden = false; await failing.tick();
  assert.equal(failing.constructors(), 1, 'WebGL failure is attempted only on first visibility');
  failing.root.hidden = true; await failing.tick(); failing.root.hidden = false; await failing.tick();
  assert.equal(failing.constructors(), 1, 'WebGL failure does not retry on later frames or reveal');
  assert.ok(failing.texts().includes(objects[0].short.toUpperCase()), 'constructor failure retains regional fallback');
  const regional = await harness(true, 300, { regionalOnly: true });
  assert.equal(regional.constructors(), 0, 'regionalOnly mode never creates a renderer');
  assert.equal(regional.loads.length, 0, 'regionalOnly mode never starts worker preparation');
}

async function checkPreview() {
  const html = fs.readFileSync(path.join(base, 'tools/map-preview.html'), 'utf8');
  const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
  const ids = ['frame', 'label', 'status', 'object', 'count', 'site', 'clay', 'regional', 'help'];
  async function harness(withWebGL, search, width = 300) {
    const els = Object.fromEntries(ids.map(id => [id, element()])), copy = element();
    els.frame.clientWidth = width; els.regional.hidden = true; els.label.hidden = true; els.label.querySelector = selector => selector === '.copy' ? copy : element();
    copy.getBoundingClientRect = () => ({ width: Math.min(copy.textContent.length * 9.6 + 8, parseFloat(copy.style.maxWidth) || Infinity), height: 24 });
    let selected = '', flatIndex = -1, href = '', frames = [];
    const api = { isReady: () => true, load: async id => { selected = id; return {}; }, resize() {}, pointer() {}, quality: () => ({ fps: 60 }), render() {}, points: () => ({ wh: [width / 2, 200] }), pickWarehouse: () => true };
    const context = vm.createContext({ console, URL, URLSearchParams, encodeURIComponent, location: { search }, history: { replaceState: (a, b, value) => { href = value; } }, requestAnimationFrame: callback => frames.push(callback),
      ResizeObserver: class { observe() {} }, IntersectionObserver: class { observe() {} }, document: { currentScript: { src: 'https://example.test/js/clay-map.js' }, getElementById: id => els[id], createElement: () => element(), addEventListener() {} } });
    context.window = context; context.AS = {};
    vm.runInContext(fs.readFileSync(path.join(base, 'js/objects.js'), 'utf8'), context);
    // Read actual canonical IDs declared by the loader without creating WebGL.
    vm.runInContext(fs.readFileSync(path.join(base, 'js/clay-map.js'), 'utf8'), context);
    context.AS.ClayMap = () => { if (!withWebGL) throw new Error('No WebGL'); return api; };
    context.AS.HeroGeo = (root, options) => { assert.equal(options.regionalOnly, true); return { resize() {}, show: index => { flatIndex = index; } }; };
    vm.runInContext(code, context); await Promise.resolve();
    return { els, objects: context.AS.OBJECTS, selected: () => selected, flatIndex: () => flatIndex, href: () => href, copy, step: () => { const pending = frames; frames = []; pending.forEach(callback => callback(100)); } };
  }
  const h = await harness(true, '?clayid=invalid-id');
  assert.equal(h.els.object.children.length, 22, 'preview exposes every active object');
  assert.deepEqual(h.els.object.children.map(option => option.textContent), Array.from(h.objects, object => object.short), 'preview uses current catalog short names in catalog order');
  assert.equal(h.selected(), h.objects[0].id, 'invalid deep link falls back to first active object');
  for (const object of h.objects) { h.els.object.value = object.id; h.els.object.emit('change'); await Promise.resolve(); assert.equal(h.selected(), object.id); assert.equal(h.copy.textContent, object.short); assert.ok(h.href().endsWith('?clayid=' + object.id)); }
  const flat = await harness(false, '?clayid=' + h.objects.at(-1).id);
  assert.equal(flat.els.regional.hidden, false, 'preview shows regional fallback without WebGL');
  assert.equal(flat.flatIndex(), 21, 'fallback honors deep linked object');
  flat.els.object.value = flat.objects[0].id; flat.els.object.emit('change');
  assert.equal(flat.flatIndex(), 0, 'fallback picker remains functional');
  for (const width of [280, 320, 640]) {
    const p = await harness(true, '?clayid=major', width); p.els.frame.emit('keydown', { key: 'Enter' }); p.step();
    const left = parseFloat(p.els.label.style.left) + parseFloat(p.copy.style.left);
    assert.ok(left >= 8 && left + p.copy.getBoundingClientRect().width <= width - 8 + 1e-6, width + 'px preview keeps full-name box within frame');
    assert.equal(p.els.label.style.left, width / 2 + 'px', width + 'px preview dot remains on roof x');
    assert.equal(p.els.label.style.top, '200px', width + 'px preview dot remains on roof y');
  }
}

async function run() {
  const paint = new Proxy({ filter: '' }, { get: (o, k) => k in o ? o[k] : () => {} });
  const rect = { left: 37, top: 61, width: 880, height: 1120, right: 917, bottom: 1181 };
  const context = vm.createContext({ console, URL, setTimeout, clearTimeout, performance, Float32Array, Uint16Array, Uint32Array });
  context.window = context; context.self = context;
  context.matchMedia = () => ({ matches: false });
  context.getComputedStyle = () => ({ getPropertyValue: () => '' });
  context.document = { documentElement: {}, currentScript: { src: 'https://example.test/js/clay-map.js' }, createElement: () => ({ style: {}, getBoundingClientRect: () => rect }) };
  context.OffscreenCanvas = class { getContext() { return paint; } };
  context.createImageBitmap = async () => ({ close() {} });
  function load(file) { vm.runInContext(fs.readFileSync(path.join(base, file), 'utf8'), context); }
  load('assets/vendor/three.min.js');
  const T = context.THREE;
  const cameras = [], OriginalCamera = T.PerspectiveCamera;
  T.PerspectiveCamera = class extends OriginalCamera { constructor(...args) { super(...args); cameras.push(this); } };
  let ratio = 1, rayCalls = 0, rayHits = [];
  const originalIntersect = T.Raycaster.prototype.intersectObjects;
  T.Raycaster.prototype.intersectObjects = function (targets, recursive) {
    rayCalls++;
    const hits = originalIntersect.call(this, targets, recursive);
    rayHits.push(hits);
    return hits;
  };
  T.WebGLRenderer = class {
    constructor() { this.shadowMap = {}; this.target = null; }
    setPixelRatio(value) { ratio = value; } getPixelRatio() { return ratio; }
    setRenderTarget(target) { this.target = target; } getRenderTarget() { return this.target; }
    setSize() {} setClearColor() {} render() {}
  };
  load('js/clay-prepare.js');
  const data = { size: 350, far: 700, fit: 300, mode: 'solo', green: [], roads: [], selectedWarehouse: 'main', warehouses: { main: { name: 'Main' }, other: { name: 'Other' } },
    b: [
      { wh: true, warehouseId: 'main', h: 12, p: [[-45,-25],[45,-25],[45,25],[-45,25]] },
      { wh: true, warehouseId: 'main', h: 12, p: [[45,-25],[135,-25],[135,25],[45,25]] },
      { wh: true, warehouseId: 'other', h: 12, p: [[155,-25],[245,-25],[245,25],[155,25]] },
      { wh: true, warehouseId: 'other', h: 12, p: [[-135,-25],[-45,-25],[-45,25],[-135,25]] }
    ], route: [], pin: [0,0] };
  context.fetch = async () => ({ ok: true, json: async () => data });
  context.Worker = class {
    terminate() {}
    postMessage(message) { Promise.resolve().then(async () => this.onmessage({ data: { id: message.id, prepared: await context.AS.prepareClay(message.data, message.config) } })); }
  };
  load('js/clay-holo.js'); load('js/clay-map.js');
  const map = context.AS.ClayMap({ appendChild() {}, clientWidth: 440, clientHeight: 560 });
  map.resize(360, 500);
  assert.equal(map.pickWarehouse(400,400), false, 'no target before load');
  assert.ok(await map.load('ym-sofyino'));
  assert.equal(map.isReady(), true);
  map.render(0);
  const camera = cameras[cameras.length - 1];
  const roofProjection = new T.Vector3(0,12 * 5,0).project(camera), anchor = map.points().wh;   // макет Софьино: склад ×5
  const bleed = map.bleed(360, 500);
  assert.ok(Math.abs(anchor[0] - ((roofProjection.x + 1) / 2 * (360 + 2 * bleed.x) - bleed.x)) < 1e-5, 'callout x attaches at warehouse pin');
  assert.ok(Math.abs(anchor[1] - ((1 - roofProjection.y) / 2 * (500 + bleed.t + bleed.b) - bleed.t)) < 1e-5, 'callout y attaches at actual roof, without elevated floating pin');
  function screen(x, y, z) {
    const p = new T.Vector3(x,y,z).project(camera);
    return [rect.left + (p.x + 1) / 2 * rect.width, rect.top + (1 - p.y) / 2 * rect.height];
  }
  assert.equal(map.pickWarehouse(...screen(0,12,0)), true, 'selected roof uses actual canvas rect, bleed, and CSS scale');
  assert.equal(map.pickWarehouse(...screen(80,12,0)), true, 'adjoining roof part resolves to the same physical warehouse');
  assert.equal(map.pickWarehouse(...screen(80,6,25)), true, 'front wall of adjoining part resolves to the same physical warehouse');
  const wallHits = rayHits[rayHits.length - 1];
  assert.ok(wallHits.some(hit => Math.abs(hit.point.x - 80) < 1e-4 && Math.abs(hit.point.y - 6) < 1e-4 && Math.abs(hit.point.z - 25) < 1e-4), 'ray intersects the adjoining part wall, not only its roof');
  assert.equal(map.pickWarehouse(...screen(200,12,0)), false, 'isolated warehouse must not show selected name');
  assert.equal(map.pickWarehouse(...screen(-90,12,0)), false, 'adjoining other company must not show selected name');
  assert.equal(map.pickWarehouse(...screen(-160,0,100)), false, 'ground is not a warehouse target');
  assert.equal(map.pickWarehouse(rect.left - 1, rect.top), false, 'outside canvas');
  const before = rayCalls;
  for (let now = 17; now < 200; now += 17) map.render(now);
  assert.equal(rayCalls, before, 'render loop performs no picking');
  for (const id of context.AS.CLAY_IDS) {
    assert.ok(await map.load(id), id + ' loads the sole renderer');
    assert.equal(map.isReady(), true, id + ' has a ready scene');
    map.render(0);
    assert.equal(map.pickWarehouse(...screen(0,12,0)), true, id + ' supports selected warehouse hover');
  }
  await checkPanel();
  await checkPreview();
  console.log('PASS connected roof/wall hover, other-company exclusion, canvas transforms, event-only rays, every map ID, site callout/fallback and catalog preview integration');
}
run().catch(error => { console.error(error); process.exitCode = 1; });

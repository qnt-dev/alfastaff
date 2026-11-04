'use strict';
// Geometry and cameras are real Three.js. Canvas/WebGL/Worker are environment
// boundaries: paint operations are inert, worker messages run the real preparer.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const base = path.join(__dirname, '..');
function harness(options = {}) {
  const cameras = [], messages = [], renders = [], requests = [], workers = [], bitmaps = [], canvases = [], paints = [], resizes = [], cityResizes = [], builds = [];
  const disposals = new Map();
  function watch(resource) {
    if (!disposals.has(resource)) { disposals.set(resource, 0); resource.addEventListener('dispose', () => disposals.set(resource, disposals.get(resource) + 1)); }
    return resource;
  }
  const listeners = {}, intersections = [];
  let maxLiveBitmaps = 0;
  const paint = new Proxy({ getImageData: () => ({ data: [] }) }, { get: (o, k) => k in o ? o[k] : (...args) => paints.push({ operation: k, args }) });
  const ctx = vm.createContext({ console, URL, setTimeout, clearTimeout, performance, Float32Array, Uint16Array, Uint32Array });
  ctx.window = ctx; ctx.self = ctx; ctx.devicePixelRatio = 3;
  ctx.navigator = options.lowEnd ? { deviceMemory: 4 } : {};
  ctx.matchMedia = () => ({ matches: !!options.reduce });
  ctx.getComputedStyle = () => ({ getPropertyValue: () => '' });
  ctx.document = { hidden: false, documentElement: {}, currentScript: { src: 'https://example.test/js/clay-map.js' },
    addEventListener: (name, callback) => (listeners[name] || (listeners[name] = [])).push(callback), createElement: () => ({ style: {} }) };
  ctx.IntersectionObserver = class { constructor(callback) { intersections.push(callback); } observe() {} };
  ctx.OffscreenCanvas = class { constructor(width, height) { canvases.push([width, height]); } getContext() { return paint; } };
  ctx.createImageBitmap = async () => {
    const bitmap = { closed: false, closes: 0, close() { this.closed = true; this.closes++; } }; bitmaps.push(bitmap);
    maxLiveBitmaps = Math.max(maxLiveBitmaps, bitmaps.filter(value => !value.closed).length); return bitmap;
  };
  vm.runInContext(fs.readFileSync(path.join(base, 'assets/vendor/three.min.js'), 'utf8'), ctx);
  const T = ctx.THREE;
  const Camera = T.PerspectiveCamera;
  T.PerspectiveCamera = class extends Camera { constructor(...args) { super(...args); cameras.push(this); } };
  let ratio = 1;
  T.WebGLRenderer = class {
    constructor() { this.shadowMap = {}; }
    setPixelRatio(v) { ratio = v; } getPixelRatio() { return ratio; }
    setSize(width, height) { resizes.push([width, height, ratio]); } setClearColor() {} render() { renders.push('ordinary'); }
  };
  vm.runInContext(fs.readFileSync(path.join(base, 'js/clay-prepare.js'), 'utf8'), ctx);
  const data = { size: 120, far: 300, fit: 110, mode: 'walk', green: [], roads: [],
    selectedWarehouse: 'fixture', warehouses: { fixture: { company: 'Fixture', location: 'Fixture City', roofAsset: 'fixture.svg', aspect: 4 } },
    b: [{ wh: true, warehouseId: 'fixture', h: 12, p: [[-40,-20],[40,-20],[40,20],[-40,20]] }], route: [[-80,0],[0,0]], pin: [0,0] };
  if (options.maquetteFixture) {
    data.selectedWarehouse = 'ym-sofyino'; data.warehouses['ym-sofyino'] = data.warehouses.fixture;
    data.b[0].warehouseId = 'ym-sofyino';
  }
  if (options.backgrounds) data.b.push(
    { h: 8, p: [[-20,-10],[-10,-10],[-10,0],[-20,0]] },
    { host: true, h: 7, p: [[50,-10],[60,-10],[60,0],[50,0]] });
  ctx.fetch = async url => { requests.push(url); return { ok: true, json: async () => data }; };
  ctx.Worker = class {
    constructor(url) { this.url = url; workers.push(this); }
    terminate() { this.terminated = true; }
    postMessage(message) {
      messages.push(message);
      const deliver = async () => {
        if (options.failWorker) return this.onmessage({ data: { id: message.id, error: 'fixture failure' } });
        try { const prepared = await ctx.AS.prepareClay(message.data, message.config); this.onmessage({ data: { id: message.id, prepared } }); }
        catch (err) { this.onmessage({ data: { id: message.id, error: err.message } }); }
      };
      if (options.manualWorker) this.deliver = deliver;
      else Promise.resolve().then(deliver);
    }
  };
  ctx.AS.ClayHolo = options.noRenderer ? undefined : () => ({ clear() {}, resize(width, height) { cityResizes.push([width, height]); },
    build(scene, prepared, district, resources) {
      const background = {};
      Object.keys(prepared.buildings).forEach(name => { background[name] = watch(resources.geometry(prepared.buildings[name])); });
      const ground = watch(resources.ground), local = watch(resources.track(new T.BufferGeometry()));
      builds.push({ ground, background, local, bitmap: prepared.ground });
      if (typeof options.failBuild === 'function' ? options.failBuild(builds.length) : options.failBuild) throw Error('fixture build failure');
    },
    render(now) { renders.push(now); } });
  vm.runInContext(fs.readFileSync(path.join(base, 'js/clay-map.js'), 'utf8'), ctx);
  const map = ctx.AS.ClayMap({ appendChild() {}, clientWidth: 360, clientHeight: 500 }, options.mapOptions);
  map.resize(360, 500);
  return { map, ctx, cameras, messages, renders, data, requests, workers, bitmaps, canvases, paints, resizes, cityResizes, builds, disposals,
    visibility(hidden) { ctx.document.hidden = hidden; (listeners.visibilitychange || []).forEach(callback => callback()); },
    intersection(isIntersecting) { intersections.forEach(callback => callback([{ isIntersecting }])); }, maxLiveBitmaps: () => maxLiveBitmaps };
}
async function run() {
  const failures = [];
  async function check(name, fn) { try { await fn(); console.log('PASS', name); } catch (err) { failures.push(name + ': ' + err.message); console.error('FAIL', name, err.message); } }
  await check('default renderer covers every active catalog object with canonical data', async () => {
    const h = harness();
    vm.runInContext(fs.readFileSync(path.join(base, 'js/objects.js'), 'utf8'), h.ctx);
    const ids = Array.from(h.ctx.AS.OBJECTS, object => object.id);
    assert.equal(ids.length, 22);
    assert.deepEqual(Array.from(h.ctx.AS.CLAY_IDS).sort(), ids.slice().sort());
    assert.equal(h.map.isReady?.(), false);
    for (const id of ids) {
      assert.ok(h.map.has(id), id);
      assert.equal(await h.map.load(id), h.data, id);
      assert.equal(h.map.isReady?.(), true, id);
      h.map.render(100);
    }
    assert.equal(h.renders.filter(value => typeof value === 'number').length, 22);
    assert.deepEqual(h.requests, ids.map(id => 'data/clay/' + id + '.json?v=20261103-marks2'));
    assert.ok(h.workers.every(worker => worker.url.endsWith('clay-worker.js?v=20261104-plate1')));
    assert.ok(h.messages.every(message => !message.config.theme && !message.config.frameHex));
  });
  await check('preparation emits a packed maquette mask without route meshes', async () => {
    const h = harness(); await h.map.load('fm-chekhov');
    const p = await h.ctx.AS.prepareClay(h.data, h.messages[0].config);
    assert.equal(p.routes, undefined); assert.equal(p.buildings.wh, undefined);
    assert.ok(p.maquette, 'every object map is a maquette');
    assert.ok(p.hostAt); assert.equal(p.pinAt[0], 0); assert.ok(p.pinAt[1] >= 15, 'warehouse is at least 15 m tall'); assert.ok(Math.abs(p.pinAt[2]) < 1e-9);
    assert.ok(h.canvases.some(dimensions => dimensions[0] === 2048 && dimensions[1] === 2048));
    assert.ok(h.paints.some(paint => paint.operation === 'drawImage'), 'static contact mask is baked in the worker');
  });
  await check('default camera matches worker visibility camera at 48 degrees', async () => {
    const h = harness(); await h.map.load('fm-chekhov'); h.map.render(0);
    const a = h.cameras[0], b = h.cameras[1];
    assert.ok(a.position.angleTo(b.position) < 1e-7);
    const tilt = Math.acos(b.position.y / b.position.length()) * 180 / Math.PI;
    assert.ok(Math.abs(tilt - 48) < 1e-7);
  });
  await check('every object uses the finite maquette and matching worker/live camera', async () => {
    const h = harness();
    for (const id of Array.from(h.ctx.AS.CLAY_IDS)) {
      await h.map.load(id); h.map.render(0);
      const config = h.messages.at(-1).config;
      assert.ok(config.maquette, id);
      assert.equal(config.camera.tilt, 48, id);
      assert.equal(config.camera.yaw, -0.55, id);
      const workerCamera = h.cameras.at(-2), liveCamera = h.cameras.at(-1);
      assert.ok(workerCamera.position.distanceTo(liveCamera.position) < 1e-5, id);
    }
  });
  await check('maquette crops buildings and traffic without mutating source district', async () => {
    const h = harness({ maquetteFixture: true });
    h.data.roads = [{w: 8, p: [[-1000, 0], [1000, 0]]}, {w: 8, p: [[700, -100], [700, 100]]}];
    h.data.b.push({h: 8, p: [[600, 0], [610, 0], [610, 10], [600, 10]]});
    const source = JSON.stringify(h.data);
    await h.map.load('ym-sofyino');
    const prepared = await h.ctx.AS.prepareClay(h.data, h.messages[0].config);
    assert.equal(JSON.stringify(h.data), source);
    assert.equal(prepared.maquette.halfX, 550); assert.equal(prepared.maquette.halfZ, 520);
    assert.equal(prepared.maquetteRoads.length, 1, 'fully off-base roads are excluded');
    assert.deepEqual(Array.from(prepared.maquetteRoads[0].p, point => Array.from(point)), [[-546, 0], [546, 0]]);
    assert.equal(Object.keys(prepared.buildings).length, 0, 'off-base background buildings cannot float outside');
    assert.ok(h.paints.some(paint => paint.operation === 'drawImage'), 'static contact mask is baked in the worker');
  });
  await check('Sofyino warehouses occupy the portrait frame instead of becoming a miniature', async () => {
    for (const id of ['ym-sofyino', 'ozon-sofyino']) {
      const h = harness({ reduce: true });
      Object.assign(h.data, JSON.parse(fs.readFileSync(path.join(base, 'data/clay', id + '.json'), 'utf8')));
      await h.map.load(id); h.map.render(0);
      const cam = h.cameras.at(-1), xs = [], ys = [], width = 360, height = 500;
      const bleed = h.map.bleed(width, height), bx = bleed.x, by = bleed.t;
      for (const building of h.data.b.filter(b => b.wh)) for (const point of building.p) {
        const p = new h.ctx.THREE.Vector3(point[0], Math.max(3, building.h) * 5, -point[1]).project(cam);
        xs.push((p.x + 1) / 2 * (width + 2 * bx) - bx);
        ys.push((1 - p.y) / 2 * (height + 2 * by) - by);
      }
      const span = Math.max(...xs) - Math.min(...xs);
      assert.ok(span >= width * 0.5, id + ': warehouse roofs must use at least half the frame width; actual ' + (span / width).toFixed(2));
      assert.ok(Math.min(...xs) > 7 && Math.max(...xs) < width - 7, 'both company perimeters remain inside the frame');
      assert.ok(Math.min(...ys) > 7 && Math.max(...ys) < height - 26, 'both warehouse roofs remain vertically visible');
      // Finder corners are decorative: the real buffer must contain the full
      // base, including its widened lower strata, throughout pointer movement.
      for (const pointer of [[0,0], [-1,-1], [-1,1], [1,-1], [1,1]]) {
        h.map.pointer(...pointer); h.map.render(100);
        for (const x of [-554.5, 554.5]) for (const z of [-524.5, 524.5]) for (const y of [-32,0]) {
          const point = new h.ctx.THREE.Vector3(x,y,z).project(cam);
          assert.ok(Math.abs(point.x) < 0.99 && Math.abs(point.y) < 0.99, id + ': full slab stays inside the expanded rendering buffer');
        }
      }
    }
  });
  await check('worker failure disables the logical object and resolves null', async () => {
    const h = harness({ failWorker: true }); assert.equal(await h.map.load('ym-sofyino'), null); assert.equal(h.map.has('ym-sofyino'), false);
  });
  await check('complete Sofyino slab respects page/sphere space throughout pointer tilt', async () => {
    for (const limit of [1.1, 1.3]) {
      const h = harness({ reduce: true });
      Object.assign(h.data, JSON.parse(fs.readFileSync(path.join(base, 'data/clay/ym-sofyino.json'), 'utf8')));
      h.map.resize(360, 500, { maquetteHorizontalLimit: limit });
      await h.map.load('ym-sofyino');
      const cam = h.cameras.at(-1), bleed = h.map.bleed(360, 500);
      for (const pointer of [[0,0], [-1,-1], [-1,1], [1,-1], [1,1]]) {
        h.map.pointer(...pointer); h.map.render(100);
        for (const x of [-554.5,554.5]) for (const z of [-524.5,524.5]) for (const y of [-32,50]) {
          const point = new h.ctx.THREE.Vector3(x,y,z).project(cam);
          const logicalX = (point.x + 1) / 2 * (360 + 2 * bleed.x) - bleed.x;
          assert.ok(Math.abs(logicalX / 180 - 1) <= limit + 1e-5, 'full volume stays clear of page edge and sphere');
        }
      }
    }
  });
  await check('Sofyino comparison changes only base yaw at an identical physical scale', async () => {
    for (const id of ['ym-sofyino', 'ozon-sofyino']) {
      const views = ['current', 'level'].map(view => harness({ reduce: true, mapOptions: { maquetteView: view } }));
      for (const h of views) {
        Object.assign(h.data, JSON.parse(fs.readFileSync(path.join(base, 'data/clay', id + '.json'), 'utf8')));
        h.map.resize(496, 413, { maquetteHorizontalLimit: 0.94 });
        await h.map.load(id); h.map.render(100);
        const bounds = h.map.points().plate;
        assert.ok(bounds && bounds.length === 4 && Array.from(bounds).every(Number.isFinite), 'projected full-base bounds are exposed to the finder');
        assert.ok(bounds[0] >= 12 && bounds[2] <= 484 && bounds[1] >= 12 && bounds[3] <= 401, 'full base and close corners fit the review area: '+JSON.stringify(bounds));
      }
      const [a, b] = views.map(h => h.cameras.at(-1));
      assert.ok(Math.abs(a.position.length() - b.position.length()) < 1e-7, 'camera distance remains equal');
      assert.equal(a.fov, b.fov); assert.equal(a.aspect, b.aspect);
      const [ca, cb] = views.map(h => h.messages.at(-1).config.camera);
      assert.equal(ca.fit, cb.fit); assert.equal(ca.tilt, cb.tilt);
      assert.equal(ca.yaw, -0.55); assert.equal(cb.yaw, 0);
      const T = views[1].ctx.THREE;
      const left = new T.Vector3(-554.5,-32,524.5).project(b), right = new T.Vector3(554.5,-32,524.5).project(b);
      assert.ok(Math.abs(left.y-right.y) < 1e-9, 'level view aligns the base edge, not an individual roof');
    }
    const other = harness({ mapOptions: { maquetteView: 'level' } });
    await other.map.load('fm-chekhov'); other.map.render(0);
    assert.equal(other.messages.at(-1).config.camera.yaw, 0, 'review option applies to every maquette');
    assert.ok(other.map.points().plate, 'every maquette exposes its plate bounds');
  });
  await check('build failure resolves null and enables fallback', async () => {
    const h = harness({ failBuild: true }); assert.equal(await h.map.load('ym-sofyino'), null); assert.equal(h.map.has('ym-sofyino'), false);
  });
  await check('legacy theme arguments cannot select another renderer', async () => {
    for (const theme of ['light', 'dark', 'holo']) {
      const h = harness({ mapOptions: { theme } }); await h.map.load('ym-sofyino'); h.map.render(0);
      assert.deepEqual(h.renders, [0]);
      assert.equal(h.requests[0], 'data/clay/ym-sofyino.json?v=20261103-marks2');
    }
  });
  await check('missing city renderer exposes the regional fallback', async () => {
    const h = harness({ noRenderer: true });
    assert.equal(h.map.has('ym-sofyino'), false); assert.equal(await h.map.load('ym-sofyino'), null);
    assert.equal(h.map.isReady?.(), false); assert.equal(h.requests.length, 0);
  });
  await check('prepared resources are reused and evicted bitmaps are closed', async () => {
    const h = harness();
    for (const id of ['ym-sofyino', 'fm-chekhov', 'wurth', 'major']) assert.ok(await h.map.load(id));
    assert.equal(h.bitmaps.filter(bitmap => !bitmap.closed).length, 3);
    assert.equal(h.maxLiveBitmaps(), 4, 'three cached bitmaps plus the newly prepared transferable before eviction');
    assert.equal(h.bitmaps[0].closed, true);
    const count = h.messages.length;
    assert.ok(await h.map.load('major')); assert.equal(h.messages.length, count);
    assert.ok(await h.map.load('ym-sofyino')); assert.equal(h.messages.length, count + 1);
    assert.equal(h.requests.length, 4, 'raw data is reused when prepared resources were evicted');
  });
  await check('warm A–B–A reuses uploaded road texture and background buffers', async () => {
    const h = harness({ backgrounds: true, maquetteFixture: true });
    assert.ok(await h.map.load('ym-sofyino'));
    const first = h.builds[0], textureVersion = first.ground.version, sourceVersion = first.ground.source.version;
    assert.ok(textureVersion > 0);
    assert.ok(await h.map.load('fm-chekhov')); assert.ok(await h.map.load('ym-sofyino'));
    assert.equal(first.ground.colorSpace, h.ctx.THREE.NoColorSpace, 'packed maquette masks are linear data');
    assert.equal(h.builds[1].ground.colorSpace, h.ctx.THREE.NoColorSpace, 'every map uses the packed linear mask');
    const revisit = h.builds[2];
    assert.equal(revisit.ground, first.ground); assert.equal(revisit.ground.version, textureVersion); assert.equal(revisit.ground.source.version, sourceVersion);
    for (const name of ['block', 'host']) {
      assert.ok(first.background[name]); assert.equal(revisit.background[name], first.background[name]);
      assert.equal(h.disposals.get(first.background[name]), 0);
    }
    assert.equal(h.disposals.get(first.ground), 0); assert.equal(h.disposals.get(first.local), 1);
    assert.notEqual(revisit.local, first.local); assert.equal(first.bitmap.closes, 0); assert.equal(h.messages.length, 2);
  });
  await check('GPU bundle eviction disposes texture and backgrounds once with their bitmap', async () => {
    const h = harness({ backgrounds: true });
    for (const id of ['ym-sofyino', 'fm-chekhov', 'wurth', 'major']) assert.ok(await h.map.load(id));
    const evicted = h.builds[0];
    assert.equal(h.disposals.get(evicted.ground), 1); assert.equal(evicted.bitmap.closes, 1);
    for (const resource of Object.values(evicted.background)) assert.equal(h.disposals.get(resource), 1);
    for (const retained of h.builds.slice(1)) {
      assert.equal(h.disposals.get(retained.ground), 0); assert.equal(retained.bitmap.closes, 0);
    }
    assert.ok(await h.map.load('ym-sofyino')); assert.notEqual(h.builds[4].ground, evicted.ground);
    assert.equal(h.disposals.get(evicted.ground), 1); assert.equal(evicted.bitmap.closes, 1);
    assert.equal(h.builds.filter(build => h.disposals.get(build.ground) === 0).length, 3);
  });
  await check('failed scene releases its complete GPU bundle and preserves another cached map', async () => {
    const h = harness({ backgrounds: true, failBuild: count => count === 2 });
    assert.ok(await h.map.load('ym-sofyino')); const first = h.builds[0];
    assert.equal(await h.map.load('fm-chekhov'), null); const failed = h.builds[1];
    assert.equal(h.disposals.get(failed.ground), 1); assert.equal(failed.bitmap.closes, 1); assert.equal(h.disposals.get(failed.local), 1);
    for (const resource of Object.values(failed.background)) assert.equal(h.disposals.get(resource), 1);
    assert.equal(h.map.has('fm-chekhov'), false); assert.ok(await h.map.load('ym-sofyino'));
    assert.equal(h.builds[2].ground, first.ground); assert.equal(h.disposals.get(first.ground), 0);
    assert.equal(h.bitmaps.filter(bitmap => !bitmap.closed).length, 1);
  });
  await check('resize preparation churn protects the active cached GPU bundle', async () => {
    const h = harness({ backgrounds: true, manualWorker: true });
    const firstLoad = h.map.load('ym-sofyino'); await new Promise(resolve => setImmediate(resolve));
    await h.workers[0].deliver(); assert.ok(await firstLoad); const first = h.builds[0];
    const nextLoad = h.map.load('fm-chekhov'); await new Promise(resolve => setImmediate(resolve));
    const nativeBitmap = h.ctx.createImageBitmap; let sizeChanges = 0;
    h.ctx.createImageBitmap = async (...args) => {
      const bitmap = await nativeBitmap(...args);
      if (sizeChanges < 3) h.map.resize(370 + sizeChanges++ * 10, 500);
      return bitmap;
    };
    for (let i = 0; i < 4; i++) { await h.workers[0].deliver(); await new Promise(resolve => setImmediate(resolve)); }
    assert.ok(await nextLoad); assert.equal(h.disposals.get(first.ground), 0); assert.equal(first.bitmap.closes, 0);
    assert.ok(h.bitmaps.filter(bitmap => !bitmap.closed).length <= 3);
    h.map.resize(360, 500); assert.ok(await h.map.load('ym-sofyino'));
    assert.equal(h.builds[2].ground, first.ground); assert.equal(h.messages.length, 5);
  });
  await check('superseded worker replies are discarded and their bitmaps are closed', async () => {
    const h = harness({ manualWorker: true });
    const oldLoad = h.map.load('ym-sofyino'); await new Promise(resolve => setImmediate(resolve));
    const oldWorker = h.workers[0];
    const latest = h.map.load('fm-chekhov'); assert.equal(await oldLoad, null);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(oldWorker.terminated, true);
    await oldWorker.deliver(); assert.equal(h.bitmaps[0].closes, 1); assert.equal(h.map.isReady(), false); assert.equal(h.builds.length, 0);
    await h.workers[1].deliver(); assert.equal(await latest, h.data); assert.equal(h.map.isReady(), true);
  });
  await check('late network data cannot replace the selected district', async () => {
    const h = harness(); let release;
    const held = new Promise(resolve => { release = resolve; });
    h.ctx.fetch = url => url.includes('/ym-sofyino.json') ? held : Promise.resolve({ ok: true, json: async () => h.data });
    const oldLoad = h.map.load('ym-sofyino');
    assert.ok(await h.map.load('fm-chekhov')); h.map.render(0);
    const points = JSON.stringify(h.map.points());
    release({ ok: true, json: async () => ({ ...h.data, pin: [80, 0] }) });
    assert.equal(await oldLoad, null); h.map.render(100);
    assert.equal(JSON.stringify(h.map.points()), points); assert.equal(h.map.isReady(), true);
  });
  await check('resize during preparation commits only the current frame', async () => {
    const h = harness({ manualWorker: true });
    const loaded = h.map.load('ym-sofyino'); await new Promise(resolve => setImmediate(resolve));
    const firstReply = h.workers[0].deliver;
    h.map.resize(300, 390); await firstReply(); await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(Array.from(h.messages[1].config.frame), [300, 390]); assert.equal(h.map.isReady(), false);
    await h.workers[0].deliver(); assert.ok(await loaded); assert.equal(h.map.isReady(), true);
  });
  await check('preparation preserves warehouse identity and uses the selected roof height', async () => {
    const h = harness();
    h.data.b.push({ wh: true, warehouseId: 'neighbor', h: 40, p: [[50,0],[60,0],[60,10],[50,10]] });
    h.data.b.push({ host: true, h: 7, p: [[-60,0],[-50,0],[-50,10],[-60,10]] });
    const before = JSON.stringify(h.data);
    const prepared = await h.ctx.AS.prepareClay(h.data, { id: 'ym-sofyino', frame: [360, 500], maquette: { halfX: 200, halfZ: 200, depth: 20, warehouseScale: 1, buildingScale: 1 } });
    assert.equal(prepared.pinHeight, 12); assert.ok(prepared.buildings.host.position.length > 0);
    await assert.rejects(h.ctx.AS.prepareClay(h.data, { id: 'ym-sofyino', frame: [360, 500] }), /needs a maquette/, 'no preparation without a maquette');
    assert.equal(JSON.stringify(h.data), before);
  });
  await check('worker transfers each immutable geometry buffer once with the road bitmap', async () => {
    const h = harness(); const imports = []; let reply, transfer;
    h.data.b.push({ host: true, h: 7, p: [[-60,0],[-50,0],[-50,10],[-60,10]] });
    h.ctx.location = { href: 'https://example.test/js/clay-worker.js?v=20261029-perf1', search: '?v=20261029-perf1' };
    h.ctx.importScripts = (...urls) => imports.push(...urls);
    h.ctx.postMessage = (message, resources) => { reply = message; transfer = resources; };
    vm.runInContext(fs.readFileSync(path.join(base, 'js/clay-worker.js'), 'utf8'), h.ctx);
    await h.ctx.onmessage({ data: { id: 7, data: h.data, config: { id: 'ym-sofyino', frame: [360, 500], maquette: { halfX: 200, halfZ: 200, depth: 20, warehouseScale: 1, buildingScale: 1 } } } });
    assert.equal(reply.id, 7); assert.equal(reply.error, undefined);
    assert.equal(transfer[0], reply.prepared.ground); assert.equal(new Set(transfer).size, transfer.length);
    assert.equal(transfer.length, 3, 'bitmap plus host position and normal buffers');
    assert.ok(imports.every(url => url.endsWith('?v=20261029-perf1')));
  });
  await check('city renderer bounds pixel count and adapts sustained slow frames', async () => {
    const h = harness(); await h.map.load('ym-sofyino'); h.map.resize(2000, 1600);
    assert.ok(h.map.quality().scale <= 1.5); assert.ok(2440 * 1792 * h.map.quality().scale ** 2 <= 2200000);
    h.map.resize(360, 500);
    for (let t = 0; t < 7000; t += 60) h.map.render(t);
    assert.equal(h.map.quality().fps, 30); assert.ok(h.map.quality().scale <= 1);
  });
  await check('low-end devices start at capped DPR and 30fps', async () => {
    const h = harness({ lowEnd: true }); await h.map.load('ym-sofyino');
    assert.equal(h.map.quality().scale, 1); assert.equal(h.map.quality().fps, 30);
  });
  await check('sustained visible 1–10fps cadence reduces rendering cost', async () => {
    for (const interval of [100, 200, 500, 1000]) {
      const h = harness(); await h.map.load('ym-sofyino');
      const initialScale = h.map.quality().scale;
      for (let t = 0; t <= 10000; t += interval) h.map.render(t);
      assert.equal(h.map.quality().fps, 30, interval + 'ms cadence');
      assert.ok(h.map.quality().scale < initialScale, interval + 'ms cadence must lower pixel count');
    }
  });
  await check('low-end 5fps cadence can lower resolution below its initial DPR1', async () => {
    const h = harness({ lowEnd: true }); await h.map.load('ym-sofyino');
    for (let t = 0; t <= 10000; t += 200) h.map.render(t);
    assert.ok(h.map.quality().scale < 1); assert.equal(h.map.quality().fps, 30);
  });
  await check('one long foreground gap discards partial slow samples without lowering quality', async () => {
    const h = harness(); await h.map.load('ym-sofyino');
    for (let t = 0; t <= 600; t += 60) h.map.render(t);
    const initial = JSON.stringify(h.map.quality());
    h.map.render(20000);
    for (let t = 20016; t < 24000; t += 16) h.map.render(t);
    assert.equal(JSON.stringify(h.map.quality()), initial);
  });
  await check('hidden and offscreen intervals do not render or pollute resumed samples', async () => {
    for (const activity of ['visibility', 'intersection']) {
      const h = harness(); await h.map.load('ym-sofyino');
      for (let t = 0; t <= 4000; t += 1000) h.map.render(t);
      const initial = JSON.stringify(h.map.quality()), draws = h.renders.length;
      h[activity](activity === 'visibility');
      for (let t = 5000; t <= 19000; t += 1000) h.map.render(t);
      assert.equal(h.renders.length, draws, activity + ' must suspend rendering');
      h[activity](activity !== 'visibility'); h.map.render(20000);
      for (let t = 20016; t < 24000; t += 16) h.map.render(t);
      assert.equal(JSON.stringify(h.map.quality()), initial, activity + ' resume must start a fresh sample window');
    }
  });
  await check('adaptation reaches a resolution floor without repeated resize or new prepared buffers', async () => {
    const h = harness(); await h.map.load('ym-sofyino');
    const before = h.resizes.length;
    for (let t = 0; t <= 60000; t += 250) h.map.render(t);
    assert.ok(h.map.quality().scale >= 0.75 && h.map.quality().scale < 1);
    assert.ok(h.resizes.length - before <= 3, 'only three DPR steps from1.5 to0.75');
    const count = h.resizes.length;
    for (let t = 60250; t <= 120000; t += 250) h.map.render(t);
    assert.equal(h.resizes.length, count); assert.equal(h.messages.length, 1); assert.equal(h.bitmaps.length, 1);
  });
  await check('identical resize calls reuse canvas and post buffers', async () => {
    const h = harness(); await h.map.load('ym-sofyino'); h.map.render(0);
    const bleed = h.map.bleed(360, 500);
    assert.deepEqual(h.cityResizes, [[Math.round((360 + 2 * bleed.x) * 1.5), Math.round((500 + bleed.t + bleed.b) * 1.5)]], 'a newly constructed city initializes its1x1 post targets');
    const camera = h.cameras[h.cameras.length - 1], updateProjection = camera.updateProjectionMatrix;
    let projectionChanges = 0;
    camera.updateProjectionMatrix = function () { projectionChanges++; return updateProjection.apply(this, arguments); };
    const outputCount = h.resizes.length, cityCount = h.cityResizes.length;
    for (let i = 0; i < 20; i++) h.map.resize(360, 500);
    assert.equal(h.resizes.length, outputCount); assert.equal(h.cityResizes.length, cityCount); assert.equal(h.messages.length, 1);
    assert.equal(projectionChanges, 0);
    h.map.resize(380, 500);
    assert.equal(h.resizes.length, outputCount + 1); assert.equal(h.cityResizes.length, cityCount + 1); assert.equal(projectionChanges, 1);
  });
  await check('30fps cadence is not classified as slowness', async () => {
    const h = harness(); await h.map.load('ym-sofyino');
    for (let t = 0; t < 1300; t += 60) h.map.render(t);
    const scale = h.map.quality().scale;
    assert.ok(scale > 1, 'fixture must have room to detect another incorrect quality drop');
    assert.equal(h.map.quality().fps, 30);
    for (let t = 1300; t < 8000; t += 1000 / 30) h.map.render(t);
    assert.equal(h.map.quality().scale, scale);
  });
  await check('reduced motion redraws only when pose/size/scene changes', async () => {
    const h = harness({ reduce: true }); await h.map.load('ym-sofyino');
    h.map.render(0); h.map.render(100); h.map.render(200); assert.equal(h.renders.length, 1);
    h.map.pointer(1, 0); h.map.render(300); assert.equal(h.renders.length, 2);
    h.map.render(400); assert.equal(h.renders.length, 2);
    h.map.resize(380,500); h.map.render(500); assert.equal(h.renders.length, 3);
  });
  await check('sparse reduced-motion pointer redraws cannot lower quality', async () => {
    const h = harness({ reduce: true }); await h.map.load('ym-sofyino');
    const initial = JSON.stringify(h.map.quality());
    for (let t = 0; t <= 20000; t += 500) { h.map.pointer(t % 1000 ? 1 : -1, 0); h.map.render(t); }
    assert.equal(JSON.stringify(h.map.quality()), initial);
  });
  await check('panel shows flat map after null/rejected clay preparation', async () => {
    for (const reject of [false, true]) {
      const labels = [], frames = [];
      const noop = () => {};
      const paint = new Proxy({ measureText: s => ({ width: s.length * 6 }), fillText: s => labels.push(s), createRadialGradient: () => ({ addColorStop: noop }) }, { get: (o,k) => k in o ? o[k] : noop });
      const cv = { style: {}, offsetLeft: 0, offsetTop: 0, getContext: () => paint, setAttribute: noop, addEventListener: noop, getBoundingClientRect: () => ({ width: 300 }) };
      const root = { hidden: false, querySelector: s => s === 'canvas' ? cv : s.includes('idx') ? {} : null, getAttribute: () => 'holo', insertBefore: noop };
      const ctx = vm.createContext({ console, performance, setTimeout, requestAnimationFrame: fn => frames.push(fn), location: { search: '' } });
      ctx.window = ctx; ctx.matchMedia = () => ({ matches: true }); ctx.addEventListener = noop;
      ctx.getComputedStyle = () => ({ width: '300', fontSize: '16', getPropertyValue: () => '' });
      ctx.document = { documentElement: {}, hidden: false, createElement: tag => tag === 'canvas' ? cv : ({ style: {}, firstChild: { style: {} }, setAttribute: noop }) };
      ctx.AS = { OBJECTS: [{ id: 'ym-sofyino', geo: [55,37], short: 'Fixture', region: 'Москва и МО' }],
        ClayMap: () => ({ has: () => true, load: () => reject ? Promise.reject(Error('fixture reject')) : Promise.resolve(null), resize: noop, bleed: () => ({ x: 0, t: 0, b: 0 }), quality: () => ({ fps: 60 }) }) };
      vm.runInContext(fs.readFileSync(path.join(base, 'js/geo-panel.js'), 'utf8'), ctx);
      ctx.AS.HeroGeo(root);
      const start = performance.now();
      frames.shift()(start + 100); await new Promise(resolve => setImmediate(resolve)); frames.shift()(start + 200);
      assert.ok(labels.some(s => s.startsWith('РАДИУС')), reject ? 'rejected load must show flat map' : 'null load must show flat map');
    }
  });
  if (failures.length) { console.error(failures.join('\n')); process.exitCode = 1; }
}
run().catch(err => { console.error(err); process.exitCode = 1; });

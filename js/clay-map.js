/* Альфа-Стафф · единая красная 3D-карта объектов. AS.ClayHolo строит и рисует
   город, worker готовит геометрию окружения и прозрачную маску дорог.
   Данные: data/clay/<id>.json. Панель управляет кадрами через render(). */
(function () {
  'use strict';
  var AS = window.AS = window.AS || {};
  AS.CLAY_IDS = ['ym-tarny', 'fm-chekhov', 'starodvorskie', 'sviyazhsk', 'ym-sofyino', 'ozon-sofyino', 'ym-kuvekino', 'returns-domodedovo', 'fm-stupino', 'major', 'lemana-south', 'lemana-north', 'lemana-zelenograd', 'forum-auto', 'splat', 'art-pak', 'lemana-nn', 'ym-kazan', 'fm-kazan', 'fm-tolbino', 'fm-elektrougli', 'wurth'];
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var BLEED = { x: 0.11, t: 0.06, b: 0.06 };
  var workerURL = new URL('clay-worker.js?v=20261029-perf1', document.currentScript.src).href;

  AS.ClayMap = function (el) {
    var T = window.THREE; if (!T) return null;
    var city = null;
    var cv = document.createElement('canvas'); cv.className = 'clay__cv'; el.appendChild(cv);
    var renderer = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, premultipliedAlpha: true });
    var nav = window.navigator || {}, lowEnd = (window.innerWidth && window.innerWidth < 640) || (nav.deviceMemory && nav.deviceMemory <= 4) || (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4);
    var qualityScale = Math.min(lowEnd ? 1 : 1.5, window.devicePixelRatio || 1), qualityFps = lowEnd ? 30 : 60;
    var qualityFloor = Math.min(0.75, qualityScale);
    var lastRender = null, qualityStart = null, qualitySlow = 0, qualityFrames = 0, qualityLong = false, redraw = true;
    var activeCamera = { tilt: 51, yaw: -0.18 };
    renderer.setPixelRatio(qualityScale);
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = false;
    renderer.outputColorSpace = T.SRGBColorSpace;
    var cache = {}, D = null, scene = null, cam = null, warehouseAt = null, hostAt = null, awayAt = null, disposables = [];
    // Three entries own their prepared bitmaps and reusable background GPU assets.
    // Warehouse meshes, traffic and roof planes remain local to the visible scene.
    var preparedCache = new Map(), activeKey = '', revision = 0, pending = null;
    var worker = null, job = null, serial = 0, resizeTimer = 0, wantedId = '', unavailable = new Set();
    var canPrepare = typeof AS.ClayHolo === 'function' && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function';
    var tx = 0, ty = 0, mx = 0, my = 0, fw = 0, fh = 0, idNow = '';
    var warehouseRay = new T.Raycaster(), warehousePointer = new T.Vector2();
    var outputWidth = 0, outputHeight = 0, outputScale = 0, cityWidth = 0, cityHeight = 0, projectionCamera = null, inView = true;

    function resetSampling() { lastRender = qualityStart = null; qualitySlow = qualityFrames = 0; qualityLong = false; }
    if (document.addEventListener) document.addEventListener('visibilitychange', resetSampling);
    if (typeof window.IntersectionObserver === 'function') {
      var visibilityObserver = new window.IntersectionObserver(function (entries) {
        var visible = entries[entries.length - 1].isIntersecting;
        if (visible !== inView) { inView = visible; resetSampling(); if (visible) redraw = true; }
      });
      visibilityObserver.observe(el);
    }

    function bleed(w, h) { return { x: Math.round(w * BLEED.x), t: Math.round(h * BLEED.t), b: Math.round(h * BLEED.b) }; }
    function frame() {
      if (fw) return [fw, fh];
      if (el.clientWidth) return [el.clientWidth / (1 + 2 * BLEED.x), el.clientHeight / (1 + BLEED.t + BLEED.b)];
      return [1, 0.9];
    }
    function size() { var f = frame(), b = bleed(f[0], f[1]); return [f[0] + 2 * b.x, f[1] + b.t + b.b]; }
    function resize(w, h) {
      var changed = w && h && (w !== fw || h !== fh);
      if (w && h) { fw = w; fh = h; }
      if (changed && D && !pending) {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () { if (!pending) load(idNow); }, 120);
      }
      var f = frame(), b = bleed(f[0], f[1]), s = size();
      var scale = Math.min(qualityScale, Math.sqrt(2200000 / Math.max(1, s[0] * s[1])));
      var outputChanged = s[0] !== outputWidth || s[1] !== outputHeight || scale !== outputScale;
      if (renderer.getPixelRatio() !== scale) renderer.setPixelRatio(scale);
      if (outputChanged) {
        renderer.setSize(s[0], s[1], false); outputWidth = s[0]; outputHeight = s[1]; outputScale = scale;
      }
      var cw = Math.max(1, Math.round(s[0] * scale)), ch = Math.max(1, Math.round(s[1] * scale));
      var cityChanged = city && (cw !== cityWidth || ch !== cityHeight);
      if (cityChanged) { city.resize(cw, ch); cityWidth = cw; cityHeight = ch; }
      if (cam && (cam !== projectionCamera || changed || outputChanged)) {
        cam.aspect = f[0] / f[1]; cam.setViewOffset(f[0], f[1], -b.x, -b.t, s[0], s[1]); projectionCamera = cam;
      }
      if (changed || outputChanged || cityChanged) redraw = true;
    }
    function pose(c, ax, ay) {
      var f = frame(), asp = Math.min(1, f[0] / f[1]);
      var fit = D.fit || D.size * 0.92, dist = fit / asp / Math.tan(T.MathUtils.degToRad(11)) * 0.98;
      var tilt = T.MathUtils.degToRad(activeCamera.tilt + ay * 3), yaw = activeCamera.yaw + ax * 0.06;
      c.position.set(Math.sin(yaw) * Math.sin(tilt) * dist, Math.cos(tilt) * dist, Math.cos(yaw) * Math.sin(tilt) * dist);
      c.lookAt(0, 0, 0); c.updateMatrixWorld();
    }
    function track(x) { disposables.push(x); return x; }
    function clear() {
      disposables.forEach(function (d) { d.dispose(); }); disposables = [];
      scene = cam = warehouseAt = hostAt = awayAt = projectionCamera = null;
      if (city) city.clear();
    }
    function geometry(spec) {
      var g = new T.BufferGeometry();
      try {
        ['position', 'normal', 'uv', 'color'].forEach(function (name) {
          if (spec[name]) g.setAttribute(name, new T.BufferAttribute(spec[name], name === 'uv' ? 2 : name === 'color' ? 4 : 3));
        });
        if (spec.index) g.setIndex(new T.BufferAttribute(spec.index, 1));
        g.computeBoundingSphere(); return g;
      } catch (error) { g.dispose(); throw error; }
    }
    function release(prepared) { if (prepared && prepared.ground) prepared.ground.close(); }
    function releaseEntry(entry) {
      if (!entry || entry.released) return;
      entry.released = true;
      if (entry.groundTexture) entry.groundTexture.dispose();
      entry.backgrounds.forEach(function (g) { g.dispose(); }); entry.backgrounds.clear();
      release(entry.prepared);
    }
    function remember(key, prepared) {
      var entry = preparedCache.get(key) || { prepared: prepared, groundTexture: null, backgrounds: new Map(), released: false };
      preparedCache.delete(key); preparedCache.set(key, entry);
      while (preparedCache.size > 3) {
        var oldest = Array.from(preparedCache.keys()).find(function (k) { return k !== activeKey && k !== key; });
        if (oldest == null) break;
        var evicted = preparedCache.get(oldest); preparedCache.delete(oldest); releaseEntry(evicted);
      }
      return entry;
    }
    function backgroundResources(entry) {
      if (!entry.groundTexture) {
        var ground = entry.groundTexture = new T.Texture(entry.prepared.ground);
        // The worker bakes bitmap upload orientation. Upload this texture once.
        ground.flipY = false; ground.colorSpace = T.SRGBColorSpace; ground.anisotropy = 8; ground.needsUpdate = true;
        Object.keys(entry.prepared.buildings).forEach(function (name) {
          var spec = entry.prepared.buildings[name]; entry.backgrounds.set(spec, geometry(spec));
        });
      }
      return { ground: entry.groundTexture, geometry: function (spec) {
        var background = entry.backgrounds.get(spec);
        if (!background) throw new Error('Missing prepared background geometry');
        return background;
      }, track: track, invalidate: function () { redraw = true; } };
    }
    function cancelJob() {
      if (!job) return;
      var old = job; job = null;
      clearTimeout(old.timeout);
      if (worker) { worker.terminate(); worker = null; }
      old.resolve(null);
    }
    function prepare(data, config) {
      if (!canPrepare) return Promise.resolve(null);
      return new Promise(function (resolve) {
        var token = ++serial;
        function fail() {
          if (!job || job.id !== token) return;
          canPrepare = false; cancelJob();
        }
        try {
          if (!worker) worker = new Worker(workerURL);
          job = { id: token, resolve: resolve, timeout: setTimeout(fail, 20000) };
          worker.onmessage = function (event) {
            var reply = event.data;
            if (!job || reply.id !== job.id) { release(reply.prepared); return; }
            var current = job; job = null; clearTimeout(current.timeout);
            current.resolve(reply.prepared || null);
          };
          worker.onerror = function (event) { event.preventDefault(); fail(); };
          worker.onmessageerror = fail;
          worker.postMessage({ id: token, data: data, config: config });
        } catch (error) {
          canPrepare = false;
          if (job) cancelJob(); else resolve(null);
        }
      });
    }
    function configFor(id) { return { id: id, frame: frame(), camera: { tilt: 51, yaw: -0.18 } }; }
    function configKey(config) { return JSON.stringify(config); }
    function build(entry, config) {
      clear();
      activeCamera = config.camera; redraw = true; resetSampling();
      scene = new T.Scene();
      var prepared = entry.prepared, resources = backgroundResources(entry);
      city = city || AS.ClayHolo(T, renderer);
      city.build(scene, prepared, D, resources);
      if (prepared.hostAt) hostAt = new T.Vector3().fromArray(prepared.hostAt);
      if (prepared.awayAt) awayAt = new T.Vector3().fromArray(prepared.awayAt);
      var height = prepared.pinHeight, targets = city.warehouseTargets ? city.warehouseTargets() : [];
      if (targets.length) height = Math.max.apply(null, targets.map(function (target) {
        if (!target.geometry.boundingBox) target.geometry.computeBoundingBox();
        return target.geometry.boundingBox.max.y;
      }));
      // Callout anchor only: no marker, sphere, stem or route geometry is drawn.
      warehouseAt = new T.Object3D(); warehouseAt.visible = false;
      warehouseAt.position.set(prepared.pinAt[0], height, prepared.pinAt[2]); scene.add(warehouseAt);
      var s = size(); cam = new T.PerspectiveCamera(22, s[0] / s[1], 1, prepared.size * 20);
      resize();
    }
    function load(id) {
      var initialKey = configKey(configFor(id));
      if (pending && pending.key === initialKey) return pending.promise;
      var ticket = ++revision;
      cancelJob(); pending = null; wantedId = id;
      if (!canPrepare || unavailable.has(id) || AS.CLAY_IDS.indexOf(id) < 0) return Promise.resolve(null);
      var request = { key: initialKey, promise: null }; pending = request;
      request.promise = (async function () {
        try {
          var dataPromise = cache[id] || (cache[id] = fetch('data/clay/' + id + '.json?v=20261029-perf1')
            .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }));
          var data = await dataPromise;
          if (ticket !== revision) return null;
          if (!data) { delete cache[id]; unavailable.add(id); return null; }
          // A resize during preparation must not commit resources for the old frame.
          while (ticket === revision) {
            var config = configFor(id), key = configKey(config);
            var entry = preparedCache.get(key), prepared = entry ? entry.prepared : await prepare(data, config);
            if (ticket !== revision) { if (prepared && (!entry || preparedCache.get(key) !== entry)) release(prepared); return null; }
            if (!prepared) { unavailable.add(id); return null; }
            entry = remember(key, prepared);
            if (configKey(configFor(id)) !== key) continue;
            if (activeKey !== key) { D = data; idNow = id; build(entry, config); activeKey = key; }
            return data;
          }
          return null;
        } catch (error) {
          if (ticket === revision) {
            unavailable.add(id); activeKey = ''; clear();
            if (entry && preparedCache.get(key) === entry) { preparedCache.delete(key); releaseEntry(entry); }
            if (window.console && console.warn) console.warn('Альфа-Стафф: квартал недоступен —', error && error.message || error);
          }
          return null;
        } finally { if (pending === request) pending = null; }
      })();
      return request.promise;
    }
    function toPx(v) {
      var s = size(), f = frame(), b = bleed(f[0], f[1]), p = v.clone().project(cam);
      return [(p.x + 1) / 2 * s[0] - b.x, (1 - p.y) / 2 * s[1] - b.t];
    }
    function render(now) {
      if (document.hidden || !inView) { resetSampling(); return; }
      if (!scene || (reduce && !redraw)) return;
      if (!reduce && lastRender !== null) {
        var elapsed = now - lastRender;
        // One long gap can be a resume. Start a fresh window, then count further
        // slow frames even below5fps; healthy30fps uses the selected cadence.
        if (!(elapsed > 0) || !Number.isFinite(elapsed)) {
          qualityStart = now; qualitySlow = qualityFrames = 0; qualityLong = false;
        } else if (elapsed >= 200 && !qualityLong) {
          qualityStart = now; qualitySlow = qualityFrames = 0; qualityLong = true;
        } else {
          if (qualityStart === null) qualityStart = lastRender;
          qualityFrames++;
          if (elapsed > 1000 / qualityFps * 1.45) qualitySlow++;
          if (now - qualityStart >= 1200 && qualityFrames >= 4) {
            if (qualitySlow / qualityFrames > 0.65) {
              qualityFps = 30;
              var nextScale = Math.max(qualityFloor, qualityScale - 0.25);
              if (nextScale < qualityScale) { qualityScale = nextScale; resize(); }
            }
            qualityStart = now; qualitySlow = qualityFrames = 0; qualityLong = false;
          }
        }
      }
      mx = reduce ? tx : mx + (tx - mx) * 0.05;
      my = reduce ? ty : my + (ty - my) * 0.05;
      pose(cam, mx, my);
      city.render(now, scene, cam);
      lastRender = now; redraw = false;
    }
    return {
      has: function (id) { return canPrepare && !unavailable.has(id) && AS.CLAY_IDS.indexOf(id) >= 0; },
      load: load, render: render,
      isReady: function () { return !!scene && idNow === wantedId && !unavailable.has(wantedId); },
      // Hit test the selected roof on the displayed canvas, including bleed and CSS scale.
      pickWarehouse: function (clientX, clientY) {
        if (!scene || !cam || lastRender === null || !city || !city.warehouseTargets) return false;
        var targets = city.warehouseTargets(), rect = cv.getBoundingClientRect();
        if (!targets.length || !rect.width || !rect.height || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return false;
        warehousePointer.set((clientX - rect.left) / rect.width * 2 - 1, 1 - (clientY - rect.top) / rect.height * 2);
        scene.updateMatrixWorld(true); warehouseRay.setFromCamera(warehousePointer, cam);
        return warehouseRay.intersectObjects(targets, false).length > 0;
      },
      quality: function () { return { scale: renderer.getPixelRatio(), samples: scene ? 2 : 0, fps: qualityFps }; },
      points: function () {
        if (!scene || !warehouseAt) return null;
        return { wh: toPx(warehouseAt.position), host: hostAt ? toPx(hostAt) : null, away: awayAt ? toPx(awayAt) : null };
      },
      pointer: function (nx, ny) { if (tx !== nx || ty !== ny) redraw = true; tx = nx; ty = ny; },
      bleed: bleed, resize: resize
    };
  };
})();

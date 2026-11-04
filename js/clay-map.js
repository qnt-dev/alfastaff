/* Альфа-Стафф · единая красная 3D-карта объектов. AS.ClayHolo строит и рисует
   город, worker готовит геометрию окружения и прозрачную маску дорог.
   Данные: data/clay/<id>.json. Панель управляет кадрами через render(). */
(function () {
  'use strict';
  var AS = window.AS = window.AS || {};
  AS.CLAY_IDS = ['ym-tarny', 'fm-chekhov', 'starodvorskie', 'sviyazhsk', 'ym-sofyino', 'ozon-sofyino', 'ym-kuvekino', 'returns-domodedovo', 'fm-stupino', 'major', 'lemana-south', 'lemana-north', 'lemana-zelenograd', 'forum-auto', 'splat', 'art-pak', 'lemana-nn', 'ym-kazan', 'fm-kazan', 'fm-tolbino', 'fm-elektrougli', 'wurth'];
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Каждая карта — макет квартала на плите, как Софьино; здания и плита выступают за кадр на эти доли
  var BLEED = { x: 0.32, t: 0.1, b: 0.1 };
  var MAQUETTE_YAW = -0.55, MAQUETTE_TILT = 48;   // ракурс макета, рад и градусы
  // Поворачиваем квартал так, чтобы выбранный склад лежал на экране горизонтально: надпись на крыше идёт вдоль склада
  // и при этом ровно, без перекоса перспективы. Данных вокруг хватает на любой угол (дома — в квадрате ±2 размера
  // квартала, плите макета нужно 1,13); плита и свет не поворачиваются, меняется только то, что видно по краям.
  // Угол поворота данных (x, y), рад, в пределах ±90°; 0 — у склада нет оси
  function levelTurn(data, yaw) {
    var axis = AS.ClayHolo && AS.ClayHolo.roofAxis ? AS.ClayHolo.roofAxis(data) : null;
    if (!axis) return 0;
    var turn = yaw - Math.atan2(-axis[1], axis[0]);   // ось на земле (x, z) — в данных (x, −z); горизонталь экрана — угол yaw
    turn -= Math.PI * Math.round(turn / Math.PI);
    return Math.round(turn * 1e4) / 1e4;
  }
  // копия квартала, повёрнутая на turn; подписи, адреса и геоточки не меняются
  function turnedData(data, turn) {
    var c = Math.cos(turn), s = Math.sin(turn);
    function point(p) { return [p[0] * c - p[1] * s, p[0] * s + p[1] * c]; }
    function line(list) { return (list || []).map(point); }
    return Object.assign({}, data, {
      b: data.b.map(function (b) { return Object.assign({}, b, { p: line(b.p) }); }),
      roads: (data.roads || []).map(function (r) { return Object.assign({}, r, { p: line(r.p) }); }),
      green: (data.green || []).map(line), water: (data.water || []).map(line),
      route: line(data.route), pin: data.pin ? point(data.pin) : data.pin
    });
  }
  var workerURL = new URL('clay-worker.js?v=20261103-tie-all1', document.currentScript.src).href;

  AS.ClayMap = function (el, options) {
    options = options || {};
    var T = window.THREE; if (!T) return null;
    var city = null;
    var cv = document.createElement('canvas'); cv.className = 'clay__cv'; el.appendChild(cv);
    var renderer = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, premultipliedAlpha: true });
    var nav = window.navigator || {}, lowEnd = (window.innerWidth && window.innerWidth < 640) || (nav.deviceMemory && nav.deviceMemory <= 4) || (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4);
    var qualityScale = Math.min(lowEnd ? 1 : 1.5, window.devicePixelRatio || 1), qualityFps = lowEnd ? 30 : 60;
    var qualityFloor = Math.min(0.75, qualityScale);
    var lastRender = null, qualityStart = null, qualitySlow = 0, qualityFrames = 0, qualityLong = false, redraw = true;
    var activeCamera = { tilt: MAQUETTE_TILT, yaw: MAQUETTE_YAW };
    renderer.setPixelRatio(qualityScale);
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = false;
    renderer.outputColorSpace = T.SRGBColorSpace;
    var cache = {}, sizes = {}, turns = {}, turned = {}, D = null, scene = null, cam = null, warehouseAt = null, hostAt = null, awayAt = null, disposables = [];
    // Three entries own their prepared bitmaps and reusable background GPU assets.
    // Warehouse meshes, traffic and roof planes remain local to the visible scene.
    var preparedCache = new Map(), activeKey = '', revision = 0, pending = null;
    var worker = null, job = null, serial = 0, resizeTimer = 0, wantedId = '', unavailable = new Set();
    var canPrepare = typeof AS.ClayHolo === 'function' && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function';
    var tx = 0, ty = 0, mx = 0, my = 0, fw = 0, fh = 0, idNow = '';
    var warehouseRay = new T.Raycaster(), warehousePointer = new T.Vector2();
    var outputWidth = 0, outputHeight = 0, outputScale = 0, cityWidth = 0, cityHeight = 0, projectionCamera = null, inView = true, maquetteHorizontalLimit = 1.55;
    var plateWorld = null, plateProjection = new T.Vector3(), plateRect = [0, 0, 0, 0];

    function resetSampling() { lastRender = qualityStart = null; qualitySlow = qualityFrames = 0; qualityLong = false; }
    if (document.addEventListener) document.addEventListener('visibilitychange', resetSampling);
    if (typeof window.IntersectionObserver === 'function') {
      var visibilityObserver = new window.IntersectionObserver(function (entries) {
        var visible = entries[entries.length - 1].isIntersecting;
        if (visible !== inView) { inView = visible; resetSampling(); if (visible) redraw = true; }
      });
      visibilityObserver.observe(el);
    }

    function bleed(w, h) {
      return { x: Math.round(w * BLEED.x), t: Math.round(h * BLEED.t), b: Math.round(h * BLEED.b) };
    }
    function frame() {
      if (fw) return [fw, fh];
      if (el.clientWidth) return [el.clientWidth / (1 + 2 * BLEED.x), el.clientHeight / (1 + BLEED.t + BLEED.b)];
      return [1, 0.9];
    }
    function size() { var f = frame(), b = bleed(f[0], f[1]); return [f[0] + 2 * b.x, f[1] + b.t + b.b]; }
    function resize(w, h, layout) {
      var nextLimit = layout && Number.isFinite(layout.maquetteHorizontalLimit) ? Math.max(0.9, Math.min(1.55, layout.maquetteHorizontalLimit)) : maquetteHorizontalLimit;
      var changed = (w && h && (w !== fw || h !== fh)) || Math.abs(nextLimit - maquetteHorizontalLimit) > 0.001;
      maquetteHorizontalLimit = nextLimit;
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
      var fit = activeCamera.fit || D.fit || D.size * 0.92, dist = fit / asp / Math.tan(T.MathUtils.degToRad(11)) * 0.98;
      var tilt = T.MathUtils.degToRad(activeCamera.tilt + ay * 3), yaw = activeCamera.yaw + ax * 0.06;
      c.position.set(Math.sin(yaw) * Math.sin(tilt) * dist, Math.cos(tilt) * dist, Math.cos(yaw) * Math.sin(tilt) * dist);
      c.lookAt(0, 0, 0); c.updateMatrixWorld();
    }
    function track(x) { disposables.push(x); return x; }
    function clear() {
      disposables.forEach(function (d) { d.dispose(); }); disposables = [];
      scene = cam = warehouseAt = hostAt = awayAt = projectionCamera = null; plateWorld = null;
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
        ground.flipY = false; ground.colorSpace = entry.prepared.maquette ? T.NoColorSpace : T.SRGBColorSpace;
        ground.anisotropy = 8; ground.needsUpdate = true;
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
    function configFor(id) {
      var config = { id: id, frame: frame() };
      // Софьино — эталон. Остальные: квадратная плита на 0,8 размера квартала, толщина и запас по высоте —
      // в той же пропорции; склад не ниже 15 м (в данных бывает 3 м), остальное ×1,8, как у Софьино
      var sofyino = /^(ym|ozon)-sofyino$/.test(id), half = Math.round(0.8 * (sizes[id] || 500));
      var hx = sofyino ? 550 : half, hz = sofyino ? 520 : half, slab = sofyino ? 32 : Math.max(18, Math.round(32 * half / 550)), top = 50 * hx / 550;
      config.maquette = sofyino ? { halfX: 550, halfZ: 520, depth: 32, warehouseScale: 5, buildingScale: 1.8 }
        : { halfX: hx, halfZ: hz, depth: slab, warehouseHeight: 15, buildingScale: 1.8 };
      if (!sofyino && turns[id]) config.turn = turns[id];   // квартал повёрнут (turnedData); Софьино — эталон, как есть
      var aspect = config.frame[0] / config.frame[1], referenceYaw = MAQUETTE_YAW, yaw = options.maquetteView === 'level' ? 0 : referenceYaw, tilt = MAQUETTE_TILT;
      // Fit both review angles together. Only yaw changes; distance/FOV/tilt
      // remain identical, so the straighter view cannot secretly zoom in.
      var width = hx * Math.cos(referenceYaw) + hz * Math.abs(Math.sin(referenceYaw));
      var height = (hx * Math.abs(Math.sin(referenceYaw)) + hz * Math.cos(referenceYaw)) * Math.cos(tilt * Math.PI / 180) + slab;
      // Focus on the warehouses. Fitting every slab corner into the portrait
      // finder made the buildings miniature; peripheral terrain can bleed out.
      var fit = Math.max(width / Math.max(1, aspect), height * Math.min(1, aspect)) * 1.12 / 1.55;
      // Bound the complete slab against the host's available space, including
      // pointer tilt. This avoids replacing the finder crop with a page-edge crop.
      var tan = Math.tan(11 * Math.PI / 180), requiredDistance = 0;
      [referenceYaw, 0].forEach(function (fitYaw) { [-1, 1].forEach(function (px) { [-1, 1].forEach(function (py) {
        var a = fitYaw + px * 0.06, t = (tilt + py * 3) * Math.PI / 180;
        [-hx - 4.5, hx + 4.5].forEach(function (x) { [-hz - 4.5, hz + 4.5].forEach(function (z) { [-slab, top].forEach(function (y) {
          var horizontal = x * Math.cos(a) - z * Math.sin(a);
          var vertical = -x * Math.sin(a) * Math.cos(t) + y * Math.sin(t) - z * Math.cos(a) * Math.cos(t);
          var depth = x * Math.sin(a) * Math.sin(t) + y * Math.cos(t) + z * Math.cos(a) * Math.sin(t);
          requiredDistance = Math.max(requiredDistance, depth + Math.abs(horizontal) / (tan * aspect * maquetteHorizontalLimit), depth + Math.abs(vertical) / (tan * 1.16));
        }); }); });
      }); }); });
      fit = Math.max(fit, requiredDistance * Math.min(1, aspect) * tan / 0.98);
      config.camera = { tilt: tilt, yaw: yaw, fit: fit };
      return config;
    }
    function configKey(config) { return JSON.stringify(config); }
    function build(entry, config) {
      clear();
      activeCamera = config.camera; redraw = true; resetSampling();
      scene = new T.Scene();
      var prepared = entry.prepared, resources = backgroundResources(entry);
      resources.yaw = config.camera.yaw;   // надписи на крышах поворачиваются к камере (clay-holo.js)
      // масштаб у склада, px кадра на метр (как в pose): по нему clay-holo.js решает, читается ли город на крыше
      var f = frame(), asp = Math.min(1, f[0] / f[1]);
      resources.pxPerMeter = f[1] * asp / (2 * (config.camera.fit || D.fit || D.size * 0.92) * 0.98);
      resources.frameHeight = f[1]; resources.tilt = config.camera.tilt; resources.mapSize = D.size;   // вывеска на маленькой крыше (clay-holo.js)
      city = city || AS.ClayHolo(T, renderer);
      city.build(scene, prepared, D, resources);
      if (prepared.maquette) {
        var model = prepared.maquette; plateWorld = [];
        [-model.halfX - 4.5, model.halfX + 4.5].forEach(function (x) {
          [-model.halfZ - 4.5, model.halfZ + 4.5].forEach(function (z) {
            [-(model.depth || 32), 0].forEach(function (y) { plateWorld.push(new T.Vector3(x, y, z)); });
          });
        });
      }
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
          var dataPromise = cache[id] || (cache[id] = fetch('data/clay/' + id + '.json?v=20261103-marks2')
            .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }));
          var data = await dataPromise;
          if (ticket !== revision) return null;
          if (!data) { delete cache[id]; unavailable.add(id); return null; }
          sizes[id] = data.size;   // размер плиты макета (configFor)
          if (!(id in turns)) turns[id] = levelTurn(data, MAQUETTE_YAW);
          // A resize during preparation must not commit resources for the old frame.
          while (ticket === revision) {
            var config = configFor(id), key = configKey(config);
            var turnKey = id + ' ' + config.turn, view = config.turn ? (turned[turnKey] || (turned[turnKey] = turnedData(data, config.turn))) : data;
            var entry = preparedCache.get(key), prepared = entry ? entry.prepared : await prepare(view, config);
            if (ticket !== revision) { if (prepared && (!entry || preparedCache.get(key) !== entry)) release(prepared); return null; }
            if (!prepared) { unavailable.add(id); return null; }
            entry = remember(key, prepared);
            if (configKey(configFor(id)) !== key) continue;
            if (activeKey !== key) { D = view; idNow = id; build(entry, config); activeKey = key; }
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
    function plateBounds() {
      if (!plateWorld || !cam) return null;
      var s = size(), f = frame(), b = bleed(f[0], f[1]);
      plateRect[0] = plateRect[1] = Infinity; plateRect[2] = plateRect[3] = -Infinity;
      for (var i = 0; i < plateWorld.length; i++) {
        plateProjection.copy(plateWorld[i]).project(cam);
        var x = (plateProjection.x + 1) / 2 * s[0] - b.x, y = (1 - plateProjection.y) / 2 * s[1] - b.t;
        plateRect[0] = Math.min(plateRect[0], x); plateRect[1] = Math.min(plateRect[1], y);
        plateRect[2] = Math.max(plateRect[2], x); plateRect[3] = Math.max(plateRect[3], y);
      }
      return plateRect;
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
        return { wh: toPx(warehouseAt.position), host: hostAt ? toPx(hostAt) : null, away: awayAt ? toPx(awayAt) : null, plate: plateBounds() };
      },
      pointer: function (nx, ny) {
        nx = Math.max(-1, Math.min(1, nx)); ny = Math.max(-1, Math.min(1, ny));
        if (tx !== nx || ty !== ny) redraw = true; tx = nx; ty = ny;
      },
      bleed: bleed, resize: resize
    };
  };
})();

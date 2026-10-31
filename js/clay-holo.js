/* Альфа-Стафф · единый рендер карт объектов.
   Матовые красные здания, потоки огоньков по дорогам и неоновый импульс по
   замкнутому контуру выбранного склада. Фон прозрачен. Свечение строится
   в трёх уменьшенных буферах; reduced-motion отключает движение и вспышки.
   Геометрия и идентификаторы складов поступают из канонических data/clay/<id>.json. */
(function () {
  'use strict';
  var AS = window.AS = window.AS || {};
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var scriptURL = typeof document !== 'undefined' && document.currentScript && document.currentScript.src;
  var roofAssetRoot = scriptURL ? new URL('../assets/img/warehouse-roof/', scriptURL).href : 'assets/img/warehouse-roof/';
  // Footprint coordinates are world x/z. Height never participates in sweep progress.
  function sweepFrame(points) {
    var axis = [1, 0], longest = 0;
    points.forEach(function (a, i) {
      var b = points[(i + 1) % points.length], dx = b[0] - a[0], dz = a[1] - b[1], len = Math.hypot(dx, dz);
      if (len > longest) { longest = len; axis = [dx / len, dz / len]; }
    });
    if (axis[0] < 0 || (Math.abs(axis[0]) < 1e-8 && axis[1] < 0)) axis = [-axis[0], -axis[1]];
    var min = Infinity, max = -Infinity, cmin = Infinity, cmax = -Infinity;
    points.forEach(function (p) {
      var u = p[0] * axis[0] - p[1] * axis[1], v = -p[0] * axis[1] - p[1] * axis[0];
      min = Math.min(min, u); max = Math.max(max, u); cmin = Math.min(cmin, v); cmax = Math.max(cmax, v);
    });
    if (!points.length) min = max = cmin = cmax = 0;
    var mid = (min + max) / 2, cross = (cmin + cmax) / 2;
    return { axis: axis, min: min, span: Math.max(1, max - min), width: Math.max(1, cmax - cmin),
      center: [axis[0] * mid - axis[1] * cross, axis[1] * mid + axis[0] * cross] };
  }
  function sharedEdge(a, b, tolerance) {
    var tol = Number.isFinite(tolerance) ? Math.max(0, tolerance) : 0.01;
    function close(p, q) { return Math.hypot(p[0] - q[0], p[1] - q[1]) <= tol; }
    for (var i = 0; i < a.length; i++) {
      var a0 = a[i], a1 = a[(i + 1) % a.length];
      for (var j = 0; j < b.length; j++) {
        var b0 = b[j], b1 = b[(j + 1) % b.length];
        if ((close(a0, b1) && close(a1, b0)) || (close(a0, b0) && close(a1, b1))) return true;
      }
    }
    return false;
  }
  function connectedComponent(polygons, start, tolerance) {
    var seen = Object.create(null), queue = [start];
    if (!polygons[start]) return [];
    seen[start] = true;
    for (var q = 0; q < queue.length; q++) {
      var current = queue[q];
      for (var i = 0; i < polygons.length; i++) {
        if (!seen[i] && sharedEdge(polygons[current].p, polygons[i].p, tolerance)) {
          seen[i] = true; queue.push(i);
        }
      }
    }
    return queue;
  }
  function componentFrame(polygons) {
    var points = [], keys = Object.create(null);
    polygons.forEach(function (b) { b.p.forEach(function (p) {
      var key = p[0] + ',' + p[1];
      if (!keys[key]) { keys[key] = true; points.push(p); }
    }); });
    if (points.length < 2) return sweepFrame(points);
    var mx = 0, mz = 0;
    points.forEach(function (p) { mx += p[0] / points.length; mz += -p[1] / points.length; });
    var xx = 0, zz = 0, xz = 0;
    points.forEach(function (p) {
      var x = p[0] - mx, z = -p[1] - mz;
      xx += x * x / points.length; zz += z * z / points.length; xz += x * z / points.length;
    });
    var angle = Math.atan2(2 * xz, xx - zz) * 0.5, axis = [Math.cos(angle), Math.sin(angle)];
    if (axis[0] < 0 || (Math.abs(axis[0]) < 1e-8 && axis[1] < 0)) axis = [-axis[0], -axis[1]];
    var min = Infinity, max = -Infinity, cmin = Infinity, cmax = -Infinity;
    points.forEach(function (p) {
      var x = p[0], z = -p[1], u = x * axis[0] + z * axis[1], v = -x * axis[1] + z * axis[0];
      min = Math.min(min, u); max = Math.max(max, u); cmin = Math.min(cmin, v); cmax = Math.max(cmax, v);
    });
    var mid = (min + max) / 2, cross = (cmin + cmax) / 2;
    return { axis: axis, min: min, span: Math.max(1, max - min), width: Math.max(1, cmax - cmin),
      center: [axis[0] * mid - axis[1] * cross, axis[1] * mid + axis[0] * cross] };
  }
  // Adjacent roof sectors can belong to different warehouses. Keep the common
  // building direction, but fit each mark and pulse to its verified sector.
  function sectorFrame(polygons, axis) {
    var min = Infinity, max = -Infinity, cmin = Infinity, cmax = -Infinity;
    polygons.forEach(function (b) { b.p.forEach(function (p) {
      var u = p[0] * axis[0] - p[1] * axis[1], v = -p[0] * axis[1] - p[1] * axis[0];
      min = Math.min(min, u); max = Math.max(max, u); cmin = Math.min(cmin, v); cmax = Math.max(cmax, v);
    }); });
    var mid = (min + max) / 2, cross = (cmin + cmax) / 2;
    return { axis: axis, min: min, span: Math.max(1, max - min), width: Math.max(1, cmax - cmin),
      center: [axis[0] * mid - axis[1] * cross, axis[1] * mid + axis[0] * cross] };
  }
  // Reference principle: squared spatial phase and cyan final quarter.
  // Fit less than one spatial cycle so one wave crosses the entire connected roof
  // before it restarts. The matte body stays opaque; alpha below documents the source ramp.
  function sampleSweep(position, time, ao) {
    var s = Math.max(0, Math.min(1, Number.isFinite(position) ? position : 0));
    var coord = 0.05 + 0.20 * s, raw = coord * coord * 10 - (Number.isFinite(time) ? time : 0);
    var phase = raw - Math.floor(raw), gate = Math.max(0, Math.min(1, (phase - 0.75) / 0.25));
    return { phase: phase, energy: gate * gate * (3 - 2 * gate),
      alpha: 0.5 + phase * (Number.isFinite(ao) ? Math.max(0, Math.min(1, ao)) : 0.5) };
  }
  var Q = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  var V_WORLD = 'varying vec3 vN; varying vec3 vWN; varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;'
    + ' vN = normalMatrix * normal; vWN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }';
  var SCAN = 'uniform vec2 uAxis; uniform float uMin; uniform float uSpan; uniform float uTime; uniform float uGain;'
    + ' float pulsePhase(vec3 p){ float s = clamp((dot(p.xz, uAxis) - uMin) / uSpan, 0.0, 1.0);'
    + ' float coord = 0.05 + 0.20 * s; return fract(coord * coord * 10.0 - uTime); }'
    + ' float pulseEnergy(float phase){ return uGain * smoothstep(0.75, 1.0, phase); }';
  // Matte surfaces receive a restrained cold response. They never become area emitters:
  // a bright filled roof reads as a white screen instead of the reference's thin structure.
  var F_SOLID = 'uniform vec3 uBase; uniform vec3 uTop; uniform vec3 uFlashCol; uniform float uBloomOnly; varying vec3 vWN; varying vec3 vW;' + SCAN
    + ' void main(){ vec3 n = normalize(vWN); float lam = max(dot(n, normalize(vec3(-0.4, 0.85, 0.35))), 0.0);'
    + '  vec3 c = mix(uBase, uTop, 0.18 + 0.82 * lam);'
    + '  float phase = pulsePhase(vW), distance = abs(phase - 0.92);'
    + '  float response = uGain * (1.0 - smoothstep(0.04, 0.2, min(distance, 1.0 - distance)));'
    + '  vec3 reflected = uFlashCol * response * (0.008 + 0.012 * max(n.y, 0.0));'
    + '  gl_FragColor = vec4(mix(c + reflected, vec3(0.0), uBloomOnly), 1.0); }';
  // земля: прозрачная, добавочный свет (фон панели не темнеет); сетка 22 м и след дорог — едва заметные: в линейном цвете
  // доли процента — на экране после перевода в sRGB это уже заметная линия
  var V_GROUND = 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
  var F_GROUND = 'uniform sampler2D uRoads; uniform float uFar; uniform vec3 uColor; varying vec3 vW;'
    + ' void main(){ float road = texture2D(uRoads, vec2(vW.x, -vW.z) / (2.0 * uFar) + 0.5).a;'
    + '  vec2 g = vW.xz / 22.0, f = abs(fract(g - 0.5) - 0.5) / fwidth(g); float grid = 1.0 - min(min(f.x, f.y), 1.0);'
    + '  gl_FragColor = vec4(uColor, road * 0.006 + grid * 0.0035); }';
  // Каркас сохраняет красную основу и добавляет насыщенный голубой свет.
  var V_LINE = 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
  var F_LINE = 'uniform vec3 uColor; uniform vec3 uFlashCol; uniform float uOpacity; uniform float uBloomOnly; varying vec3 vW;' + SCAN
    + ' void main(){ float phase = pulsePhase(vW), energy = pulseEnergy(phase);'
    + ' gl_FragColor = vec4(uColor * (1.0 - uBloomOnly) + uFlashCol * energy * 1.8, uOpacity); }';
  // огоньки: точка и короткий хвост-штрих
  var V_DOT = 'attribute vec3 aColor; attribute float aSize; uniform float uPx; varying vec3 vC;'
    + ' void main(){ vC = aColor; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uPx; }';
  var F_DOT = 'varying vec3 vC; void main(){ float r = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vC, 1.0 - smoothstep(0.1, 0.5, r)); }';
  var V_TAIL = 'attribute vec3 aColor; attribute float aFade; varying vec3 vC; varying float vA;'
    + ' void main(){ vC = aColor; vA = aFade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
  var F_TAIL = 'varying vec3 vC; varying float vA; void main(){ gl_FragColor = vec4(vC, vA * 0.85); }';
  var V_ROOF = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
  // Printed roof branding stays below the scene bloom threshold and never joins the pulse source.
  var F_ROOF = 'uniform sampler2D uMap; varying vec2 vUv; void main(){ vec4 mark = texture2D(uMap, vUv);'
    + ' if(mark.a < 0.01) discard; gl_FragColor = vec4(mark.rgb * 0.55, mark.a); }';

  function polygonArea(points) {
    var area = 0;
    points.forEach(function (p, i) { var q = points[(i + 1) % points.length]; area += p[0] * q[1] - q[0] * p[1]; });
    return Math.abs(area) / 2;
  }
  // A roof mark must fit the actual polygon, including concave notches.
  function roofPlacement(members, ratio, compact, axis) {
    var roof = members.slice().sort(function (a, b) { return polygonArea(b.p) - polygonArea(a.p); })[0];
    if (!roof || !roof.p || roof.p.length < 3 || !(ratio > 0)) return null;
    var f = axis ? sectorFrame([roof], axis) : sweepFrame(roof.p), ax = f.axis[0], az = f.axis[1];
    var polygon = roof.p.map(function (p) { return [p[0] * ax - p[1] * az, -p[0] * az - p[1] * ax]; });
    var us = polygon.map(function (p) { return p[0]; }), vs = polygon.map(function (p) { return p[1]; });
    var u0 = Math.min.apply(null, us), u1 = Math.max.apply(null, us), v0 = Math.min.apply(null, vs), v1 = Math.max.apply(null, vs);
    function inside(x, y) {
      var yes = false;
      for (var i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        var a = polygon[j], b = polygon[i], dx = b[0] - a[0], dy = b[1] - a[1];
        var cross = (x - a[0]) * dy - (y - a[1]) * dx;
        if (Math.abs(cross) < 1e-5 && x >= Math.min(a[0], b[0]) - 1e-5 && x <= Math.max(a[0], b[0]) + 1e-5 && y >= Math.min(a[1], b[1]) - 1e-5 && y <= Math.max(a[1], b[1]) + 1e-5) return true;
        if ((a[1] > y) !== (b[1] > y) && x < dx * (y - a[1]) / dy + a[0]) yes = !yes;
      }
      return yes;
    }
    function fits(u, v, width) {
      var hw = width / 2, hh = width / ratio / 2;
      if (![[-hw,-hh],[-hw,hh],[hw,-hh],[hw,hh]].every(function (p) { return inside(u + p[0], v + p[1]); })) return false;
      // Any boundary entering the rectangle reveals a concave cutout missed by corners.
      for (var i = 0; i < polygon.length; i++) {
        var a = polygon[i], b = polygon[(i + 1) % polygon.length], low = 0, high = 1;
        var delta = [b[0] - a[0], b[1] - a[1]], lo = [u - hw + 1e-6, v - hh + 1e-6], hi = [u + hw - 1e-6, v + hh - 1e-6];
        for (var k = 0; k < 2; k++) {
          if (Math.abs(delta[k]) < 1e-10) { if (a[k] < lo[k] || a[k] > hi[k]) { high = -1; break; } }
          else { var t0 = (lo[k] - a[k]) / delta[k], t1 = (hi[k] - a[k]) / delta[k]; low = Math.max(low, Math.min(t0, t1)); high = Math.min(high, Math.max(t0, t1)); }
        }
        if (low <= high) return false;
      }
      return true;
    }
    var limit = Math.min(440, f.span * (compact ? 0.88 : 0.78), f.width * 0.68 * ratio), best = null;
    // Start at the centre; a small fixed grid handles L-shaped factory roofs.
    var centers = [[(u0 + u1) / 2, (v0 + v1) / 2]];
    for (var i = 1; i < 6; i++) for (var j = 1; j < 6; j++) centers.push([u0 + (u1 - u0) * i / 6, v0 + (v1 - v0) * j / 6]);
    centers.forEach(function (c) {
      if (!inside(c[0], c[1])) return;
      var low = 0, high = limit;
      for (var n = 0; n < 20; n++) { var mid = (low + high) / 2; if (fits(c[0], c[1], mid)) low = mid; else high = mid; }
      if (!best || low > best.width + 1e-4) best = { width: low, axis: f.axis, center: [ax * c[0] - az * c[1], az * c[0] + ax * c[1]], height: Math.max(3, roof.h) + 0.22 };
    });
    return best && best.width > 0.5 ? best : null;
  }
  AS.ClayHolo = function (T, renderer) {
    // Adaptive resolution must not enlarge the agreed halo in CSS pixels.
    var blurReferenceRatio = renderer.getPixelRatio ? renderer.getPixelRatio() : 1;
    if (!(blurReferenceRatio > 0)) blurReferenceRatio = 1;
    var add = { transparent: true, depthWrite: false, blending: T.AdditiveBlending };
    function col(hex, k) { return new T.Color(hex).multiplyScalar(k || 1); }
    var time = { value: 0 }, gain = { value: reduce ? 0 : 1 }, flashCol = { value: col('#1677ff') }, warehouseTargets = [];
    function scanUniforms() { return { uAxis: { value: new T.Vector2(1, 0) }, uMin: { value: 0 }, uSpan: { value: 1 }, uTime: time, uGain: { value: 0 } }; }
    function solid(base, top) { return new T.ShaderMaterial({ vertexShader: V_WORLD, fragmentShader: F_SOLID,
      uniforms: Object.assign(scanUniforms(), { uBase: { value: col(base) }, uTop: { value: col(top) }, uFlashCol: flashCol, uBloomOnly: { value: 0 } }) }); }
    var M = {
      block: solid('#260911', '#8a2940'),
      host: solid('#3c0f18', '#a4394c'),
      wh: solid('#530c10', '#bc181e'),
      whEdge: new T.ShaderMaterial(Object.assign({ vertexShader: V_LINE, fragmentShader: F_LINE,
        uniforms: Object.assign(scanUniforms(), { uColor: { value: col('#d83d52', 0.5) }, uFlashCol: flashCol, uOpacity: { value: 0.85 }, uBloomOnly: { value: 0 } }) }, add)),
      ground: new T.ShaderMaterial({ vertexShader: V_GROUND, fragmentShader: F_GROUND, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
        uniforms: { uRoads: { value: null }, uFar: { value: 1 }, uColor: { value: col('#ff5a64') } } }),
      dot: new T.ShaderMaterial(Object.assign({ vertexShader: V_DOT, fragmentShader: F_DOT, uniforms: { uPx: { value: 1 } } }, add)),
      tail: new T.ShaderMaterial(Object.assign({ vertexShader: V_TAIL, fragmentShader: F_TAIL }, add)),
      roof: new T.ShaderMaterial({ vertexShader: V_ROOF, fragmentShader: F_ROOF,
        uniforms: { uMap: { value: null } }, transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })
    };
    var pinMat = new T.MeshBasicMaterial({ color: '#ffffff' });
    // Scene owners track geometry. This renderer owns reusable materials and a
    // four-entry GPU texture LRU, so a map switch cannot destroy warm programs.
    var solidPool = [], edgePool = [], roofPool = [], roofSlot = 0, disposed = false;
    var roofTextures = new Map(), activeRoofFiles = new Set(), ROOF_CACHE_LIMIT = 4;
    function pooled(pool, index, template) {
      return pool[index] || (pool[index] = template.clone());
    }
    function cachedRoofTexture(file) {
      var texture = roofTextures.get(file);
      if (texture) { roofTextures.delete(file); roofTextures.set(file, texture); }
      return texture;
    }
    function trimRoofTextures() {
      while (roofTextures.size > ROOF_CACHE_LIMIT) {
        var oldest = Array.from(roofTextures.keys()).find(function (file) { return !activeRoofFiles.has(file); });
        if (oldest === undefined) break;
        roofTextures.get(oldest).dispose(); roofTextures.delete(oldest);
      }
    }
    var roofImages = [], roofEpoch = 0;
    function cancelRoofBrand() {
      roofEpoch++;
      roofImages.forEach(function (image) { image.onload = image.onerror = null; }); roofImages = [];
      activeRoofFiles.clear(); roofSlot = 0;
      solidPool.concat(edgePool, roofPool).forEach(function (material) {
        if (material.uniforms.uGain) material.uniforms.uGain = { value: 0 };
        if (material.uniforms.uBloomOnly) material.uniforms.uBloomOnly.value = 0;
        if (material.uniforms.uMap) material.uniforms.uMap.value = null;
      });
    }
    function addRoofBrand(scene, component, D, o) {
      var identity = component && component.warehouseId, info = identity && D.warehouses && D.warehouses[identity];
      if (!info || !info.roofAsset || !window.Image) return;
      var roof = component.members.slice().sort(function (a, b) { return polygonArea(b.p) - polygonArea(a.p); })[0];
      var bounds = sectorFrame([roof], component.frame.axis), compact = Boolean(info.roofAssetCompact && bounds.span < bounds.width * 1.5);
      var file = compact ? info.roofAssetCompact : info.roofAsset;
      var ratio = compact ? info.roofCompactAspect : info.roofAspect;
      var placement = roofPlacement(component.members, Number(ratio), compact, component.frame.axis);
      if (!placement) return;
      var slot = roofSlot++; activeRoofFiles.add(file);
      function attach(texture) {
        var f = placement, width = f.width, height = f.height;
        var material = pooled(roofPool, slot, M.roof); material.uniforms.uMap.value = texture;
        var mesh = new T.Mesh(o.track(new T.PlaneGeometry(width, width / ratio)), material);
        mesh.name = 'warehouse-roof-brand'; mesh.userData.warehouseId = identity;
        mesh.position.set(f.center[0], height, f.center[1]);
        var basis = new T.Matrix4().makeBasis(new T.Vector3(f.axis[0], 0, f.axis[1]),
          new T.Vector3(f.axis[1], 0, -f.axis[0]), new T.Vector3(0, 1, 0));
        mesh.quaternion.setFromRotationMatrix(basis); mesh.renderOrder = 1; scene.add(mesh);
        glowNodes = null;
        if (o.invalidate) o.invalidate();
      }
      var cached = cachedRoofTexture(file);
      if (cached) { attach(cached); return; }
      var epoch = roofEpoch, image = new window.Image(); roofImages.push(image);
      image.onload = function () {
        var index = roofImages.indexOf(image);
        if (disposed || epoch !== roofEpoch || index < 0) return;
        roofImages.splice(index, 1); image.onload = image.onerror = null;
        var texture = cachedRoofTexture(file);
        if (!texture) {
          texture = new T.Texture(image); texture.colorSpace = T.SRGBColorSpace;
          texture.anisotropy = Math.min(8, renderer.capabilities ? renderer.capabilities.getMaxAnisotropy() : 1); texture.needsUpdate = true;
          if (renderer.capabilities && renderer.capabilities.isWebGL2 === false) { texture.generateMipmaps = false; texture.minFilter = T.LinearFilter; }
          roofTextures.set(file, texture); trimRoofTextures();
        }
        attach(texture);
      };
      image.onerror = function () { var index = roofImages.indexOf(image); if (index >= 0) roofImages.splice(index, 1); image.onload = image.onerror = null; };
      image.src = roofAssetRoot + file + '?v=20261029-perf1';
    }

    // Traffic keeps its original high-threshold post. Cyan glow has a separate,
    // depth-tested quarter-size source so it cannot turn the street points into halos.
    var rt = new T.WebGLRenderTarget(1, 1, { samples: 2 });
    var trafficA = new T.WebGLRenderTarget(1, 1), trafficB = new T.WebGLRenderTarget(1, 1);
    var glowNodes = null, black = new T.MeshBasicMaterial({ color: 0, depthWrite: true });
    var levels = [4, 8, 16].map(function (divisor) { return { divisor: divisor, width: 1, height: 1,
      a: new T.WebGLRenderTarget(1, 1), b: new T.WebGLRenderTarget(1, 1) }; });
    var qcam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new T.Mesh(new T.PlaneGeometry(2, 2)), qs = new T.Scene(); qs.add(quad);
    quad.frustumCulled = false;
    var post = { depthTest: false, depthWrite: false, blending: T.NoBlending };
    var bright = new T.ShaderMaterial(Object.assign({ vertexShader: Q, uniforms: { t: { value: null } },
      fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main(){ vec3 c = texture2D(t, vUv).rgb;'
        + ' gl_FragColor = vec4(max(c - 0.55, 0.0) * 1.6, 1.0); }' }, post));
    var blur = new T.ShaderMaterial(Object.assign({ vertexShader: Q, uniforms: { t: { value: null }, d: { value: new T.Vector2() } },
      fragmentShader: 'uniform sampler2D t; uniform vec2 d; varying vec2 vUv; void main(){'
        + ' vec3 c = texture2D(t, vUv).rgb * 0.227027;'
        + ' c += (texture2D(t, vUv + d * 1.3846).rgb + texture2D(t, vUv - d * 1.3846).rgb) * 0.316216;'
        + ' c += (texture2D(t, vUv + d * 3.2308).rgb + texture2D(t, vUv - d * 3.2308).rgb) * 0.070270;'
        + ' gl_FragColor = vec4(c, 1.0); }' }, post));
    var comp = new T.ShaderMaterial(Object.assign({ vertexShader: Q, uniforms: { s: { value: null }, traffic: { value: null }, b0: { value: null }, b1: { value: null }, b2: { value: null } },
      fragmentShader: 'uniform sampler2D s; uniform sampler2D traffic; uniform sampler2D b0; uniform sampler2D b1; uniform sampler2D b2; varying vec2 vUv;'
        + ' vec3 srgb(vec3 c){ c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }'
        + ' void main(){ vec4 c = texture2D(s, vUv); float luma = dot(c.rgb, vec3(0.299, 0.587, 0.114));'
        + '  vec3 glow = (texture2D(b0, vUv).rgb * 0.24 + texture2D(b1, vUv).rgb * 0.32 + texture2D(b2, vUv).rgb * 0.36) * max(0.0, 1.0 - luma);'
        + '  vec3 rgb = c.rgb + texture2D(traffic, vUv).rgb + glow;'
        + '  float a = clamp(max(c.a, max(rgb.r, max(rgb.g, rgb.b))), 0.0, 1.0);'
        + '  gl_FragColor = vec4(srgb(rgb), a); }' }, post));
    function pass(mat, target) { quad.material = mat; renderer.setRenderTarget(target); renderer.render(qs, qcam); }
    function blurInto(source, a, b, width, height) {
      var ratio = renderer.getPixelRatio ? renderer.getPixelRatio() : blurReferenceRatio;
      var scale = ratio / blurReferenceRatio;
      blur.uniforms.t.value = source; blur.uniforms.d.value.set(scale / width, 0); pass(blur, b);
      blur.uniforms.t.value = b.texture; blur.uniforms.d.value.set(0, scale / height); pass(blur, a);
    }
    function renderGlow(scene, cam) {
      var previousTarget = renderer.getRenderTarget();
      if (!glowNodes) {
        glowNodes = [];
        scene.traverse(function (node) {
          if (!node.isMesh && !node.isLine && !node.isPoints) return;
          var mat = node.material, u = mat && mat.uniforms;
          var emits = u && u.uBloomOnly && u.uGain && u.uGain.value > 0;
          glowNodes.push({ node: node, material: mat, visible: node.visible, emits: emits,
            occludes: node.isMesh && u && u.uBase });
        });
      }
      try {
        glowNodes.forEach(function (item) {
          item.visible = item.node.visible;
          if (item.emits) item.material.uniforms.uBloomOnly.value = 1;
          else if (item.occludes) item.node.material = black;
          else item.node.visible = false;
        });
        renderer.setRenderTarget(levels[0].a); renderer.render(scene, cam);
      } finally {
        glowNodes.forEach(function (item) {
          item.node.visible = item.visible; item.node.material = item.material;
          if (item.emits) item.material.uniforms.uBloomOnly.value = 0;
        });
        renderer.setRenderTarget(previousTarget);
      }
    }

    // ---------- огоньки: пунктирные потоки по дорогам (от проездов и шире) ----------
    var cars = null;
    function road(r) {
      var p = r.p.map(function (q) { return [q[0], -q[1]]; }), c = [0];
      for (var i = 1; i < p.length; i++) c.push(c[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
      return { p: p, c: c, len: c[c.length - 1], w: r.w };
    }
    function at(R, s, out) {
      var c = R.c, lo = 0, hi = c.length - 1; s = Math.max(0, Math.min(R.len, s));
      while (hi - lo > 1) { var m = (lo + hi) >> 1; if (c[m] <= s) lo = m; else hi = m; }
      var a = R.p[lo], b = R.p[hi], k = (s - c[lo]) / ((c[hi] - c[lo]) || 1);
      out[0] = a[0] + (b[0] - a[0]) * k; out[1] = a[1] + (b[1] - a[1]) * k;
    }
    // Restore the original balanced red/pink/white flow and compact point heads.
    var PALETTE = [['#ff2a2b', 0.42, 1.2], ['#ff8a9a', 0.3, 1], ['#fff1f1', 0.28, 0.75]];
    function makeCars(scene, D, S, track) {
      var roads = (D.roads || []).filter(function (r) { return r.w >= 5; }).map(road).filter(function (R) {
        return R.len > 30 && R.p.some(function (q) { return Math.abs(q[0]) < S * 1.5 && Math.abs(q[1]) < S * 1.5; });
      });
      if (!roads.length) return null;
      var wsum = 0, cum = roads.map(function (R) { wsum += R.len * Math.pow(R.w, 1.2); return wsum; });
      var N = Math.min(900, Math.max(200, Math.round(wsum / 260))), list = [];
      var pos = new Float32Array(N * 3), cl = new Float32Array(N * 3), siz = new Float32Array(N);
      var tpos = new Float32Array(N * 6), tcol = new Float32Array(N * 6), tfade = new Float32Array(N * 2);
      var pal = PALETTE.map(function (p) { return [col(p[0], p[2]), p[1]]; });
      for (var i = 0; i < N; i++) {
        var x = Math.random() * wsum, ri = 0; while (cum[ri] < x) ri++;
        var R = roads[ri], u = Math.random(), c = pal[0][0];
        for (var k = 0, acc = 0; k < pal.length; k++) { acc += pal[k][1]; if (u <= acc) { c = pal[k][0]; break; } }
        list.push({ R: R, s: Math.random() * R.len, v: (5 + R.w * 0.7) * (0.6 + Math.random() * 0.8), d: Math.random() < 0.5 ? 1 : -1, l: 4 + Math.random() * 6 });
        cl.set([c.r, c.g, c.b], i * 3); tcol.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6);
        siz[i] = 1.8 + Math.random() * 1.4; tfade[i * 2] = 1; tfade[i * 2 + 1] = 0;
      }
      var g = track(new T.BufferGeometry());
      g.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
      g.setAttribute('aColor', new T.BufferAttribute(cl, 3)); g.setAttribute('aSize', new T.BufferAttribute(siz, 1));
      var tg = track(new T.BufferGeometry());
      tg.setAttribute('position', new T.BufferAttribute(tpos, 3).setUsage(T.DynamicDrawUsage));
      tg.setAttribute('aColor', new T.BufferAttribute(tcol, 3)); tg.setAttribute('aFade', new T.BufferAttribute(tfade, 1));
      var pts = new T.Points(g, M.dot), tails = new T.LineSegments(tg, M.tail);
      pts.frustumCulled = tails.frustumCulled = false;
      scene.add(tails); scene.add(pts);
      return { list: list, pos: pos, tpos: tpos, g: g, tg: tg };
    }
    var h0 = [0, 0], h1 = [0, 0], last = 0;
    function moveCars(dt) {
      var L = cars.list;
      for (var i = 0; i < L.length; i++) {
        var c = L[i]; c.s += c.v * c.d * dt;
        if (c.s > c.R.len) c.s -= c.R.len; else if (c.s < 0) c.s += c.R.len;
        at(c.R, c.s, h0); at(c.R, c.s - c.d * c.l, h1);
        cars.pos[i * 3] = h0[0]; cars.pos[i * 3 + 1] = 1.4; cars.pos[i * 3 + 2] = h0[1];
        var j = i * 6;
        cars.tpos[j] = h0[0]; cars.tpos[j + 1] = 1.4; cars.tpos[j + 2] = h0[1];
        cars.tpos[j + 3] = h1[0]; cars.tpos[j + 4] = 1.4; cars.tpos[j + 5] = h1[1];
      }
      cars.g.attributes.position.needsUpdate = true; cars.tg.attributes.position.needsUpdate = true;
    }

    // каркас склада — из контуров: вертикальные углы и контур крыши
    function frame(list, track) {
      var segments = [], verticals = Object.create(null);
      function line(a, b, y) { segments.push(a[0], y, -a[1], b[0], y, -b[1]); }
      list.forEach(function (b) {
        var h = Math.max(3, b.h) + 0.12, P = b.p;
        for (var i = 0; i < P.length; i++) {
          var a = P[i], c = P[(i + 1) % P.length];
          var key = a[0] + ',' + a[1] + ',' + h;
          if (!verticals[key]) { verticals[key] = true; segments.push(a[0], 0, -a[1], a[0], h, -a[1]); }
          var interior = list.some(function (other) { return other !== b && sharedEdge([a, c], other.p, 0.01); });
          if (!interior) line(a, c, h);
        }
      });
      var g = track(new T.BufferGeometry()); g.setAttribute('position', new T.BufferAttribute(new Float32Array(segments), 3));
      return g;
    }

    return {
      pinMat: pinMat,
      warehouseTargets: function () { return warehouseTargets; },
      build: function (scene, prepared, D, o) {
        if (disposed) throw new Error('ClayHolo has been disposed');
        cancelRoofBrand();
        glowNodes = null;
        warehouseTargets = [];
        var S = prepared.size, F = prepared.far;
        M.ground.uniforms.uRoads.value = o.ground; M.ground.uniforms.uFar.value = F;
        var ground = new T.Mesh(o.track(new T.PlaneGeometry(2 * F, 2 * F)), M.ground);
        ground.rotation.x = -Math.PI / 2; ground.renderOrder = -2; scene.add(ground);
        ['block', 'host'].forEach(function (name) {
          if (prepared.buildings[name]) scene.add(new T.Mesh(o.geometry(prepared.buildings[name]), M[name]));
        });
        var whs = (D.b || []).filter(function (b) { return b.wh; });
        if (!D.selectedWarehouse || !D.warehouses || !D.warehouses[D.selectedWarehouse] || !whs.some(function (b) { return b.warehouseId === D.selectedWarehouse; })) {
          throw new Error('No mapped roof for selected warehouse ' + (D.selectedWarehouse || ''));
        }
        var components = [], componentFor = new Array(whs.length), visited = Object.create(null);
        whs.forEach(function (b, i) {
          if (visited[i]) return;
          var physical = connectedComponent(whs, i, 0.01), buildingFrame = componentFrame(physical.map(function (j) { return whs[j]; })), owners = Object.create(null);
          physical.forEach(function (j) { var id = whs[j].warehouseId || ''; (owners[id] || (owners[id] = [])).push(j); visited[j] = true; });
          Object.keys(owners).forEach(function (id) {
            var indices = owners[id], members = indices.map(function (j) { return whs[j]; });
            var component = { warehouseId: id, indices: indices, members: members, frame: sectorFrame(members, buildingFrame.axis) };
            indices.forEach(function (j) { componentFor[j] = component; }); components.push(component);
          });
        });
        function assignFrame(f, lit, index) {
          var mat = pooled(edgePool, index, M.whEdge);
          mat.uniforms.uAxis.value.set(f.axis[0], f.axis[1]); mat.uniforms.uMin.value = f.min; mat.uniforms.uSpan.value = f.span;
          mat.uniforms.uTime = time; mat.uniforms.uGain = lit ? gain : { value: 0 }; return mat;
        }
        whs.forEach(function (b, i) {
          var component = componentFor[i], f = component.frame, sh = new T.Shape();
          b.p.forEach(function (p, k) { if (k) sh.lineTo(p[0], p[1]); else sh.moveTo(p[0], p[1]); });
          var h = Math.max(3, b.h);
          var geo = o.track(new T.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 1 }));
          geo.rotateX(-Math.PI / 2);
          function assign(mat) {
            mat.uniforms.uAxis.value.set(f.axis[0], f.axis[1]); mat.uniforms.uMin.value = f.min; mat.uniforms.uSpan.value = f.span;
            mat.uniforms.uTime = time; mat.uniforms.uGain = component.warehouseId === D.selectedWarehouse ? gain : { value: 0 }; return mat;
          }
          var material = assign(pooled(solidPool, i, M.wh)); material.transparent = false;
          var mesh = new T.Mesh(geo, material); mesh.userData.warehouseId = b.warehouseId || ''; scene.add(mesh);
          if (component.warehouseId === D.selectedWarehouse) warehouseTargets.push(mesh);
        });
        components.forEach(function (component, index) {
          var edge = new T.LineSegments(frame(component.members, o.track), assignFrame(component.frame, component.warehouseId === D.selectedWarehouse, index));
          edge.name = 'warehouse-perimeter'; edge.userData.warehouseId = component.warehouseId; scene.add(edge);
        });
        var brandComponents = Object.create(null);
        components.forEach(function (component) {
          var id = component.warehouseId, previous = brandComponents[id];
          if (!id || !D.warehouses[id]) return;
          var area = Math.max.apply(null, component.members.map(function (b) { return polygonArea(b.p); }));
          if (!previous || area > previous.area) brandComponents[id] = { area: area, component: component };
        });
        Object.keys(brandComponents).forEach(function (id) { addRoofBrand(scene, brandComponents[id].component, D, o); });
        cars = makeCars(scene, D, S, o.track);
        last = 0;
        if (cars) moveCars(0);
      },
      render: function (now, scene, cam) {
        if (disposed) return;
        var t = now / 1000, dt = last ? Math.min(0.05, t - last) : 0; last = t;
        if (!reduce) {
          if (cars) moveCars(dt);
          time.value = t % 1;
        }
        renderer.setRenderTarget(rt); renderer.render(scene, cam);
        bright.uniforms.t.value = rt.texture; pass(bright, trafficA);
        blurInto(trafficA.texture, trafficA, trafficB, levels[0].width, levels[0].height);
        renderGlow(scene, cam);
        levels.forEach(function (level, i) {
          blurInto(i ? levels[i - 1].a.texture : level.a.texture, level.a, level.b, level.width, level.height);
          comp.uniforms['b' + i].value = level.a.texture;
        });
        comp.uniforms.s.value = rt.texture; comp.uniforms.traffic.value = trafficA.texture; pass(comp, null);
      },
      // w × h — размер буфера холста в пикселях устройства
      resize: function (w, h) {
        if (disposed) return;
        w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
        rt.setSize(w, h);
        trafficA.setSize(Math.max(1, Math.ceil(w / 4)), Math.max(1, Math.ceil(h / 4)));
        trafficB.setSize(Math.max(1, Math.ceil(w / 4)), Math.max(1, Math.ceil(h / 4)));
        levels.forEach(function (level) {
          level.width = Math.max(1, Math.ceil(w / level.divisor)); level.height = Math.max(1, Math.ceil(h / level.divisor));
          level.a.setSize(level.width, level.height); level.b.setSize(level.width, level.height);
        });
        M.dot.uniforms.uPx.value = renderer.getPixelRatio();
      },
      clear: function () { cancelRoofBrand(); cars = null; warehouseTargets = []; glowNodes = null; },
      dispose: function () {
        if (disposed) return;
        disposed = true; cancelRoofBrand(); cars = null; warehouseTargets = []; glowNodes = null;
        roofTextures.forEach(function (texture) { texture.dispose(); }); roofTextures.clear();
        solidPool.concat(edgePool, roofPool).forEach(function (material) { material.dispose(); });
        solidPool = []; edgePool = []; roofPool = [];
        Object.keys(M).forEach(function (key) { M[key].dispose(); });
        M.ground.uniforms.uRoads.value = null;
        pinMat.dispose(); black.dispose(); bright.dispose(); blur.dispose(); comp.dispose();
        rt.dispose(); trafficA.dispose(); trafficB.dispose();
        levels.forEach(function (level) { level.a.dispose(); level.b.dispose(); });
        quad.geometry.dispose(); qs.remove(quad);
      }
    };
  };
  AS.ClayHolo.sweepFrame = sweepFrame;
  AS.ClayHolo.componentFrame = componentFrame;
  AS.ClayHolo.connectedComponent = connectedComponent;
  AS.ClayHolo.sampleSweep = sampleSweep;
  AS.ClayHolo.roofPlacement = roofPlacement;
})();

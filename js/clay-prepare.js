/* Worker preparation for the red city map: background geometry and road mask.
   AS.ClayHolo builds warehouse roofs directly from their verified identities. */
(function (root) {
  'use strict';
  var AS = root.AS = root.AS || {};
  var BLEED = { x: 0.11, t: 0.06, b: 0.06 };

  // Clip traffic paths before creating particles: no road can float off the slab.
  function clipRoads(roads, model) {
    var result = [], x = model.halfX - 4, y = model.halfZ - 4;
    (roads || []).forEach(function (road) {
      var run = [];
      function flush() { if (run.length > 1) result.push({ w: road.w, p: run }); run = []; }
      for (var i = 1; i < road.p.length; i++) {
        var a = road.p[i - 1], b = road.p[i], dx = b[0] - a[0], dy = b[1] - a[1], t0 = 0, t1 = 1;
        var p = [-dx, dx, -dy, dy], q = [a[0] + x, x - a[0], a[1] + y, y - a[1]], valid = true;
        for (var j = 0; j < 4; j++) {
          if (p[j] === 0) { if (q[j] < 0) valid = false; }
          else if (p[j] < 0) t0 = Math.max(t0, q[j] / p[j]);
          else t1 = Math.min(t1, q[j] / p[j]);
        }
        if (!valid || t0 > t1) { flush(); continue; }
        var start = [a[0] + dx * t0, a[1] + dy * t0], end = [a[0] + dx * t1, a[1] + dy * t1];
        if (run.length && Math.hypot(run[run.length - 1][0] - start[0], run[run.length - 1][1] - start[1]) > 0.01) flush();
        if (!run.length) run.push(start);
        run.push(end);
        if (t1 < 1) flush();
      }
      flush();
    });
    return result;
  }

  AS.prepareClay = async function (D, config) {
    var T = root.THREE;
    if (!T || typeof root.OffscreenCanvas !== 'function' || typeof root.createImageBitmap !== 'function') {
      throw new Error('Clay preparation requires Three.js, OffscreenCanvas and ImageBitmap');
    }
    var S = D.size, F = D.far || S * 2, f = config.frame;
    // Макет задаёт главный поток (clay-map.js configFor) — только для объектов, у которых он включён
    var model = config.maquette ? Object.assign({}, config.maquette) : null;
    if (model && !(model.warehouseScale > 0)) {   // склад не ниже warehouseHeight, но не меньше общего масштаба домов
      var tallest = Math.max.apply(null, D.b.filter(function (b) { return b.wh; }).map(function (b) { return Math.max(3, b.h); }).concat([3]));
      model.warehouseScale = Math.max(model.buildingScale || 1, (model.warehouseHeight || 15) / tallest);
    }
    function viewHeight(b) {
      var scale = model && (b.wh ? model.warehouseScale : model.buildingScale);
      return Math.max(3, b.h) * (Number.isFinite(scale) && scale > 0 ? scale : 1);
    }
    var rest = new T.PerspectiveCamera(22, f[0] / f[1], 1, S * 20);
    var asp = Math.min(1, f[0] / f[1]);
    var camera = config.camera || { tilt: 51, yaw: -0.18 };
    var fit = camera.fit || D.fit || S * 0.92, dist = fit / asp / Math.tan(T.MathUtils.degToRad(11)) * 0.98;
    var tilt = T.MathUtils.degToRad(camera.tilt), yaw = camera.yaw;
    rest.position.set(Math.sin(yaw) * Math.sin(tilt) * dist, Math.cos(tilt) * dist, Math.cos(yaw) * Math.sin(tilt) * dist);
    rest.lookAt(0, 0, 0); rest.updateMatrixWorld();
    function ndc(x, y, z) { var v = new T.Vector3(x, y, z).project(rest); return [v.x, -v.y]; }
    var margin = 0.09, UX = 1 + 2 * BLEED.x - margin, VT = -(1 + 2 * BLEED.t - margin), VB = 1 + 2 * BLEED.b - margin;
    // Frame-dependent projected centers/radii never mutate cached source data.
    var keep = D.b.filter(function (b) {
      if (b.wh) return false;
      if (model) return b.p.every(function (p) { return Math.abs(p[0]) < model.halfX - 2 && Math.abs(p[1]) < model.halfZ - 2; });
      if (b.host) return true;
      var h = Math.max(3, b.h), cx = 0, cy = 0, n = 0, fits = true, projected = [];
      b.p.forEach(function (p) {
        [0, h].forEach(function (y) {
          var q = ndc(p[0], y, -p[1]); projected.push(q); cx += q[0]; cy += q[1]; n++;
          if (Math.abs(q[0]) > UX || q[1] < VT || q[1] > VB) fits = false;
        });
      });
      if (!fits) return false;
      cx /= n; cy /= n;
      var radius = Math.max.apply(null, projected.map(function (q) { return Math.hypot(q[0] - cx, q[1] - cy); }));
      var distance = Math.pow(Math.pow(Math.abs(cx), 4) + Math.pow(Math.abs(cy), 4), 0.25);
      return radius >= 0.018 || distance <= 0.4;
    });

    // The ground shader consumes alpha only: transparent background, white roads.
    var N = 2048, texture = new root.OffscreenCanvas(N, N), g = texture.getContext('2d');
    if (!g) throw new Error('Clay preparation requires Canvas2D');
    var k = N / (2 * F);
    function pixel(p) { return [N / 2 + p[0] * k, N / 2 - p[1] * k]; }
    g.clearRect(0, 0, N, N);
    if (model) {
      // Packed single texture: roads R, existing vegetation G, contact shadows B.
      // These static layers are prepared once in the worker, never every frame.
      g.fillStyle = '#000000'; g.fillRect(0, 0, N, N); g.globalCompositeOperation = 'lighter';
      g.fillStyle = '#00ff00';
      (D.green || []).forEach(function (polygon) {
        g.beginPath(); polygon.forEach(function (p, i) { var q = pixel(p); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); });
        g.closePath(); g.fill();
      });
      var shadowSize = 512, shadowCanvas = new root.OffscreenCanvas(shadowSize, shadowSize), shadow = shadowCanvas.getContext('2d');
      if (!shadow) throw new Error('Clay contact mask requires Canvas2D');
      var shadowScale = shadowSize / (2 * F);
      shadow.fillStyle = 'rgba(0,0,255,0.55)'; shadow.shadowColor = '#0000ff'; shadow.shadowBlur = 2.5;
      shadow.shadowOffsetX = 2; shadow.shadowOffsetY = 2;
      keep.concat(D.b.filter(function (b) { return b.wh; })).forEach(function (b) {
        var reach = Math.min(48, viewHeight(b) * 0.55);
        shadow.beginPath(); b.p.forEach(function (p, i) {
          var px = shadowSize / 2 + (p[0] + reach) * shadowScale, py = shadowSize / 2 - (p[1] - reach) * shadowScale;
          if (i) shadow.lineTo(px, py); else shadow.moveTo(px, py);
        }); shadow.closePath(); shadow.fill();
      });
      g.drawImage(shadowCanvas, 0, 0, N, N);
    }
    g.strokeStyle = model ? '#ff0000' : '#ffffff'; g.lineCap = g.lineJoin = 'round';
    (D.roads || []).forEach(function (road) {
      g.lineWidth = road.w * k; g.beginPath();
      road.p.forEach(function (p, i) { var q = pixel(p); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); });
      g.stroke();
    });

    var groups = { block: [], host: [] }, buildings = {};
    keep.forEach(function (b) {
      var shape = new T.Shape();
      b.p.forEach(function (p, i) { if (i) shape.lineTo(p[0], p[1]); else shape.moveTo(p[0], p[1]); });
      var h = viewHeight(b), bevel = Math.min(1.2, h * 0.15);
      var geometry = new T.ExtrudeGeometry(shape, { depth: h - bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 2, curveSegments: 2 });
      geometry.rotateX(-Math.PI / 2); groups[b.host ? 'host' : 'block'].push(geometry);
    });
    Object.keys(groups).forEach(function (name) {
      var list = groups[name]; if (!list.length) return;
      var n = 0; list.forEach(function (geometry) { n += geometry.attributes.position.count; });
      var position = new Float32Array(n * 3), normal = new Float32Array(n * 3), offset = 0;
      list.forEach(function (geometry) {
        position.set(geometry.attributes.position.array, offset * 3); normal.set(geometry.attributes.normal.array, offset * 3);
        offset += geometry.attributes.position.count; geometry.dispose();
      });
      buildings[name] = { position: position, normal: normal };
    });
    // Retain housing callout coordinates for the panel API without drawing routes.
    var points = (D.route || []).map(function (p) { return new T.Vector3(p[0], 1.8, -p[1]); });
    var hostAt = null, awayAt = null;
    if (points.length > 1) {
      if (D.mode === 'drive') {
        var curve = new T.CatmullRomCurve3(points, false, 'centripetal', 0.2), segments = Math.max(120, points.length * 8);
        for (var i = 0; i <= segments; i++) {
          var point = curve.getPointAt(i / segments), q = ndc(point.x, 0, point.z);
          if (Math.abs(q[0]) < 0.86 && Math.abs(q[1]) < 0.86) {
            var away = curve.getPointAt(Math.min(1, (i + segments * 0.04) / segments)); awayAt = [away.x, 2, away.z]; break;
          }
        }
      } else hostAt = [points[0].x, 2, points[0].z];
    }
    var anchor = D.pin ? new T.Vector3(D.pin[0], 0, -D.pin[1]) : points[points.length - 1];
    if (!anchor) throw new Error('Clay district has neither a warehouse anchor nor a route endpoint');
    var selected = D.b.filter(function (b) { return b.wh && (!D.selectedWarehouse || b.warehouseId === D.selectedWarehouse); });
    var height = Math.max.apply(null, selected.map(function (b) { return model ? viewHeight(b) : b.h; }).concat([3]));
    // ImageBitmap upload ignores Texture.flipY; bake the orientation into pixels.
    var ground = await root.createImageBitmap(texture, { imageOrientation: 'flipY', premultiplyAlpha: 'none' });
    return { size: S, far: F, fit: fit, ground: ground, buildings: buildings,
      maquette: model, maquetteRoads: model ? clipRoads(D.roads, model) : null,
      hostAt: hostAt, awayAt: awayAt, pinAt: [anchor.x, height, anchor.z], pinHeight: height };
  };
})(typeof self !== 'undefined' ? self : window);

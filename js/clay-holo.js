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
  // The local Sofyino study changes only matte illumination. The same blue
  // reflection, sweep equations and separate perimeter source remain intact.
  var F_MAQUETTE_SOLID = F_SOLID.replace(
    'float lam = max(dot(n, normalize(vec3(-0.4, 0.85, 0.35))), 0.0);',
    'float lam = max(dot(n, normalize(vec3(-0.65, 0.8, -0.45))), 0.0);'
  ).replace('vec3 c = mix(uBase, uTop, 0.18 + 0.82 * lam);',
    'vec3 c = mix(uBase, uTop, 0.035 + 0.965 * pow(lam, 1.35));');
  // земля: прозрачная, добавочный свет (фон панели не темнеет); сетка 22 м и след дорог — едва заметные: в линейном цвете
  // доли процента — на экране после перевода в sRGB это уже заметная линия
  var V_GROUND = 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
  var F_GROUND = 'uniform sampler2D uRoads; uniform float uFar; uniform vec3 uColor; varying vec3 vW;'
    + ' void main(){ float road = texture2D(uRoads, vec2(vW.x, -vW.z) / (2.0 * uFar) + 0.5).a;'
    + '  vec2 g = vW.xz / 22.0, f = abs(fract(g - 0.5) - 0.5) / fwidth(g); float grid = 1.0 - min(min(f.x, f.y), 1.0);'
    + '  gl_FragColor = vec4(uColor, road * 0.006 + grid * 0.0035); }';
  // One existing texture carries roads, vegetation and static footprint contact.
  // This opaque finite surface needs no grid, shadow map or additional pass.
  var F_MAQUETTE_GROUND = 'uniform sampler2D uRoads; uniform float uFar; uniform vec2 uHalf; varying vec3 vW;'
    + ' void main(){ vec3 mask = texture2D(uRoads, vec2(vW.x, -vW.z) / (2.0 * uFar) + 0.5).rgb;'
    + '  vec3 land = vec3(0.028, 0.014, 0.016), green = vec3(0.018, 0.009, 0.012), road = vec3(0.100, 0.040, 0.043);'
    + '  vec3 c = mix(mix(land, green, mask.g), road, mask.r);'
    + '  float light = clamp(0.92 - 0.10 * vW.x / uHalf.x - 0.08 * vW.z / uHalf.y, 0.72, 1.10);'
    + '  c *= light * (1.0 - 0.76 * mask.b);'
    + '  gl_FragColor = vec4(c, 1.0); }';
  var F_MAQUETTE_MARK = 'uniform vec3 uColor; void main(){ gl_FragColor = vec4(uColor, 1.0); }';
  // Связка со сферой (js/hero-tie.js). Дома — матовый объём; плита макета — тёмное стекло,
  // как тело сферы, с красным отсветом по краю. Сфера светит на макет слева: грани к ней и земля ближе к ней получают
  // красный свет, к дальнему краю он гаснет. Раз в цикл точка объекта на сфере вспыхивает, и от неё по земле, дорогам,
  // стенам и краю плиты катится красная волна; когда она доходит до склада, по нему идёт его волна (AS.heroTie)
  // волна: uWave = (радиус фронта, мягкость фронта, длина шлейфа, яркость), центр uWaveC — точка сферы на плоскости
  // земли; на гранях свет сильнее у земли и на стенах, повёрнутых к сфере
  var TIE_WAVE = ' uniform vec2 uWaveC; uniform vec4 uWave; uniform vec3 uWaveCol;'
    + ' float tieWave(vec3 p){ float d = length(p.xz - uWaveC) - uWave.x;'
    + '  return uWave.w * (d > 0.0 ? exp(-d * d / (uWave.y * uWave.y)) : exp(d / uWave.z)); }'
    + ' float tieLit(vec3 p, vec3 n){ vec2 to = normalize(uWaveC - p.xz);'
    + '  return tieWave(p) * (0.35 + 0.65 * max(dot(n.xz, to), 0.0)) * mix(1.0, 0.4, clamp(p.y / 60.0, 0.0, 1.0)); }';
  // свет сферы: доля экрана слева (tieSide) и грани, повёрнутые к сфере (tieFace, нормаль в координатах камеры)
  var TIE_SIDE = ' float tieSide(float k){ return pow(1.0 - clamp(gl_FragCoord.x / uResX, 0.0, 1.0), k); }'
    + ' float tieFace(vec3 nv){ return max(dot(nv, normalize(vec3(-1.0, 0.2, 0.35))), 0.0); }';
  var V_TIE = 'varying vec3 vN; varying vec3 vV; varying vec3 vW; varying vec3 vWN; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;'
    + ' vec4 v = viewMatrix * w; vV = v.xyz; vN = normalize(normalMatrix * normal); vWN = normalize(mat3(modelMatrix) * normal);'
    + ' gl_Position = projectionMatrix * v; }';
  var F_TIE_GLASS = 'uniform vec3 uBase; uniform vec3 uTop; uniform vec3 uRim; uniform vec3 uSphere; uniform float uResX;'
    + ' varying vec3 vN; varying vec3 vV; varying vec3 vW; varying vec3 vWN;' + TIE_WAVE + TIE_SIDE
    + ' void main(){ vec3 n = normalize(vN), v = normalize(-vV);'
    + '  vec3 c = mix(uBase, uTop, 0.1 + 0.9 * pow(max(dot(n, normalize(vec3(0.25, 0.9, 0.35))), 0.0), 1.4));'
    + '  float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0), side = tieSide(2.4);'
    + '  gl_FragColor = vec4(c + uRim * rim * (0.35 + 0.65 * side) + uSphere * tieFace(n) * side + uWaveCol * tieLit(vW, normalize(vWN)), 1.0); }';
  var F_TIE_SOLID = F_MAQUETTE_SOLID.replace('varying vec3 vWN; varying vec3 vW;',
    'varying vec3 vWN; varying vec3 vW; varying vec3 vN; uniform vec3 uSphere; uniform float uResX;' + TIE_WAVE + TIE_SIDE)
    .replace('  gl_FragColor = vec4(mix(c + reflected, vec3(0.0), uBloomOnly), 1.0); }',
      '  c += uSphere * tieFace(normalize(vN)) * tieSide(2.4) + uWaveCol * tieLit(vW, n);'
      + '  gl_FragColor = vec4(mix(c + reflected, vec3(0.0), uBloomOnly), 1.0); }');
  var F_TIE_GROUND = F_MAQUETTE_GROUND.replace('uniform vec2 uHalf;', 'uniform vec2 uHalf; uniform vec3 uSphere; uniform float uResX;' + TIE_WAVE + TIE_SIDE)
    .replace('  gl_FragColor = vec4(c, 1.0); }', '  vec3 lit = uSphere * 0.12 * tieSide(3.2) + uWaveCol * tieWave(vW) * (0.22 + 0.78 * mask.r);'
      + '  gl_FragColor = vec4(c * 0.8 + lit * (1.0 - 0.6 * mask.b), 1.0); }');
  var F_MAQUETTE_SHADOW = 'uniform vec2 uHalf; uniform float uFeather; uniform float uOpacity; varying vec3 vW;'
    + ' void main(){ vec2 outside = max(abs(vW.xz) - uHalf, 0.0);'
    + '  float alpha = uOpacity * (1.0 - smoothstep(0.0, uFeather, length(outside)));'
    + '  gl_FragColor = vec4(0.0, 0.0, 0.0, alpha); }';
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
  // Объёмные буквы вывески: стопка копий марки от задней (aLayer 0) к передней (1) — бока букв, тёмно-красные, светлее
  // к лицу. Лицо — сама марка отдельной плоскостью (F_SIGN_FACE), ярче порога свечения сцены (0,55): буквы мягко светятся
  var V_SIGN = 'attribute float aLayer; varying vec2 vUv; varying float vL;'
    + ' void main(){ vUv = uv; vL = aLayer; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
  var F_SIGN = 'uniform sampler2D uMap; uniform vec3 uBack; uniform vec3 uSide; varying vec2 vUv; varying float vL;'
    + ' void main(){ if (texture2D(uMap, vUv).a < 0.5) discard; gl_FragColor = vec4(mix(uBack, uSide, vL * vL), 1.0); }';
  var F_SIGN_FACE = 'uniform sampler2D uMap; uniform float uFace; varying vec2 vUv; void main(){ vec4 mark = texture2D(uMap, vUv);'
    + ' if (mark.a < 0.01) discard; gl_FragColor = vec4(mark.rgb * uFace, mark.a); }';

  // надпись на крыше: высота заглавных букв названия на экране, ниже которой город убираем (CSS px), и сжатие
  // букв по высоте из-за наклона камеры (cos ~48–51°)
  var ROOF_LETTER_PX = 9, ROOF_FORESHORTEN = 0.65;
  // вывеска на крыше: если даже одно название на крыше ниже ROOF_SIGN_BELOW размера квартала (D.size), оно стоит над
  // крышей вертикальной вывеской к камере. Доля квартала, а не px: набор таких крыш не зависит от окна и режима —
  // сейчас это Свияжск, Стародворские, FM Казань, Маркет в Софьино, Форум-Авто, Арт-Пак, Ступино и Сплат
  // (0,014–0,050; на крыше у них буквы 5 px и мельче при кадре 485 px); следующая, Лемана Нижний Новгород, — 0,059.
  // Высота заглавных букв вывески — ROOF_SIGN_LETTERS высоты кадра (8,5 px при кадре 485 px), логотип выше в ROOF_SIGN_LOGO раз
  var ROOF_SIGN_BELOW = 0.053, ROOF_SIGN_LETTERS = 0.0175, ROOF_SIGN_LOGO = 1.2, ROOF_SIGN_WIDTH = 0.5;
  // печать на крыше без перекоса: вдоль склада — если он наклонён на экране не больше ROOF_LEVEL_DEG градусов; иначе прямо
  // по экрану, если буквы так не мельче ROOF_LEVEL_MIN размера квартала; иначе объёмные буквы
  var ROOF_LEVEL_DEG = 20, ROOF_LEVEL_MIN = 0.06;
  // совсем маленькая крыша (название на ней ниже ROOF_GROUND_BELOW квартала, сейчас Свияжск и Стародворские): название
  // печатается на земле перед складом, если там нет зданий; высота заглавных букв — ROOF_GROUND_LETTERS кадра
  var ROOF_GROUND_BELOW = 0.025, ROOF_GROUND_LETTERS = 0.0175;
  function polygonArea(points) {
    var area = 0;
    points.forEach(function (p, i) { var q = points[(i + 1) % points.length]; area += p[0] * q[1] - q[0] * p[1]; });
    return Math.abs(area) / 2;
  }
  // A roof mark must fit the actual polygon, including concave notches. A tight mark (roofMarks, cut to its ink)
  // keeps its margins on the roof: 6% of the length and 11% of the width at each side.
  function roofPlacement(members, ratio, tight, axis) {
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
    var limit = Math.min(440, f.span * (tight ? 0.88 : 0.78), f.width * (tight ? 0.78 : 0.68) * ratio), best = null;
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
  // Physically connected warehouse polygons share one direction; every owner gets its own sector of it.
  function warehouseComponents(whs) {
    var components = [], componentFor = new Array(whs.length), visited = Object.create(null);
    whs.forEach(function (b, i) {
      if (visited[i]) return;
      var physical = connectedComponent(whs, i, 0.01), buildingFrame = componentFrame(physical.map(function (j) { return whs[j]; })), owners = Object.create(null);
      physical.forEach(function (j) { var id = whs[j].warehouseId || ''; (owners[id] || (owners[id] = [])).push(j); visited[j] = true; });
      Object.keys(owners).forEach(function (id) {
        var indices = owners[id], members = indices.map(function (j) { return whs[j]; });
        var component = { warehouseId: id, indices: indices, members: members, frame: sectorFrame(members, buildingFrame.axis),
          building: physical.map(function (j) { return whs[j]; }) };
        indices.forEach(function (j) { componentFor[j] = component; }); components.push(component);
      });
    });
    return { list: components, of: componentFor };
  }
  // Направление стен крыши: длинная сторона описанного прямоугольника наименьшей площади (он всегда лежит вдоль одной
  // из сторон многоугольника), (x, z) на земле. У неровного корпуса главная ось точек уходит от стен на градусы —
  // надпись по ней идёт наискось к стенам и хуже помещается
  function wallAxis(polygons) {
    var best = null, points = [];
    polygons.forEach(function (polygon) { points.push.apply(points, polygon.p); });
    polygons.forEach(function (polygon) { polygon.p.forEach(function (a, i) {
      var b = polygon.p[(i + 1) % polygon.p.length], dx = b[0] - a[0], dz = a[1] - b[1], length = Math.hypot(dx, dz);
      if (length < 1e-6) return;
      dx /= length; dz /= length;
      var u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      points.forEach(function (q) {
        var u = q[0] * dx - q[1] * dz, v = -q[0] * dz - q[1] * dx;
        u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
      });
      var area = (u1 - u0) * (v1 - v0);
      if (!best || area < best.area - 1e-6) best = { area: area, axis: u1 - u0 >= v1 - v0 ? [dx, dz] : [-dz, dx] };
    }); });
    if (!best) return null;
    return best.axis[0] < 0 || (Math.abs(best.axis[0]) < 1e-8 && best.axis[1] < 0) ? [-best.axis[0], -best.axis[1]] : best.axis;
  }
  // направление надписи: стены всего физического здания (части одного здания у соседних складов печатаются в одну сторону)
  function labelAxis(component) {
    return wallAxis(component.building || component.members) || component.frame.axis;
  }
  // One roof mark per warehouse: on its component with the largest polygon.
  function brandComponents(components, D) {
    var brands = Object.create(null);
    components.forEach(function (component) {
      var id = component.warehouseId, previous = brands[id];
      if (!id || !D.warehouses[id]) return;
      var area = Math.max.apply(null, component.members.map(function (b) { return polygonArea(b.p); }));
      if (!previous || area > previous.area) brands[id] = { area: area, component: component };
    });
    return brands;
  }
  AS.ClayHolo = function (T, renderer) {
    // Adaptive resolution must not enlarge the agreed halo in CSS pixels.
    var blurReferenceRatio = renderer.getPixelRatio ? renderer.getPixelRatio() : 1;
    if (!(blurReferenceRatio > 0)) blurReferenceRatio = 1;
    var add = { transparent: true, depthWrite: false, blending: T.AdditiveBlending };
    function col(hex, k) { return new T.Color(hex).multiplyScalar(k || 1); }
    var time = { value: 0 }, gain = { value: reduce ? 0 : 1 }, flashCol = { value: col('#1677ff') }, warehouseTargets = [];
    function scanUniforms() { return { uAxis: { value: new T.Vector2(1, 0) }, uMin: { value: 0 }, uSpan: { value: 1 }, uTime: time, uGain: { value: 0 } }; }
    function solid(base, top, shader) { return new T.ShaderMaterial({ vertexShader: V_WORLD, fragmentShader: shader || F_SOLID,
      uniforms: Object.assign(scanUniforms(), { uBase: { value: col(base) }, uTop: { value: col(top) }, uFlashCol: flashCol, uBloomOnly: { value: 0 } }) }); }
    // связка со сферой: общие значения света сферы и волны — у плиты, земли, домов и складов макета
    var sphereBase = col('#ff1f2e', 0.32), sphereLight = { value: sphereBase.clone() }, resX = { value: 1 };
    var tieU = { uSphere: sphereLight, uResX: resX, uWaveC: { value: new T.Vector2() }, uWave: { value: new T.Vector4(0, 1, 1, 0) },
      uWaveCol: { value: col('#ff2433', 0.5) } };
    function tieGlass(base, top) { return new T.ShaderMaterial({ vertexShader: V_TIE, fragmentShader: F_TIE_GLASS,
      uniforms: Object.assign({ uBase: { value: col(base) }, uTop: { value: col(top) }, uRim: { value: col('#ff2f45', 0.32) } }, tieU) }); }
    function tieSolid(base, top) { var m = solid(base, top, F_TIE_SOLID); Object.assign(m.uniforms, tieU); return m; }
    var M = {
      block: solid('#260911', '#8a2940'),
      host: solid('#3c0f18', '#a4394c'),
      wh: solid('#530c10', '#bc181e'),
      maquetteBlock: tieSolid('#26080c', '#b83b42'),
      maquetteHost: tieSolid('#320a0e', '#ca4248'),
      maquetteWh: tieSolid('#3d080b', '#e6262a'),
      maquetteSlab: tieGlass('#090607', '#22151a'),
      maquetteMiddle: tieGlass('#070505', '#1a1014'),
      maquetteFoot: tieGlass('#080506', '#1d1216'),
      maquetteGround: new T.ShaderMaterial({ vertexShader: V_GROUND, fragmentShader: F_TIE_GROUND,
        uniforms: Object.assign({ uRoads: { value: null }, uFar: { value: 1 }, uHalf: { value: new T.Vector2(1, 1) } }, tieU) }),
      maquetteMark: new T.ShaderMaterial({ vertexShader: V_GROUND, fragmentShader: F_MAQUETTE_MARK,
        uniforms: { uColor: { value: new T.Color().setRGB(0.28, 0.27, 0.25) } },
        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
      maquetteShadow: new T.ShaderMaterial({ vertexShader: V_GROUND, fragmentShader: F_MAQUETTE_SHADOW,
        uniforms: { uHalf: { value: new T.Vector2(1, 1) }, uFeather: { value: 40 }, uOpacity: { value: 0.3 } },
        transparent: true, depthWrite: false, blending: T.NormalBlending }),
      whEdge: new T.ShaderMaterial(Object.assign({ vertexShader: V_LINE, fragmentShader: F_LINE,
        uniforms: Object.assign(scanUniforms(), { uColor: { value: col('#d83d52', 0.5) }, uFlashCol: flashCol, uOpacity: { value: 0.85 }, uBloomOnly: { value: 0 } }) }, add)),
      ground: new T.ShaderMaterial({ vertexShader: V_GROUND, fragmentShader: F_GROUND, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
        uniforms: { uRoads: { value: null }, uFar: { value: 1 }, uColor: { value: col('#ff5a64') } } }),
      dot: new T.ShaderMaterial(Object.assign({ vertexShader: V_DOT, fragmentShader: F_DOT, uniforms: { uPx: { value: 1 } } }, add)),
      tail: new T.ShaderMaterial(Object.assign({ vertexShader: V_TAIL, fragmentShader: F_TAIL }, add)),
      signLetters: new T.ShaderMaterial({ vertexShader: V_SIGN, fragmentShader: F_SIGN,
        uniforms: { uMap: { value: null }, uBack: { value: col('#7d0d13') }, uSide: { value: col('#d01a21') } } }),
      signFace: new T.ShaderMaterial({ vertexShader: V_ROOF, fragmentShader: F_SIGN_FACE, uniforms: { uMap: { value: null }, uFace: { value: 0.7 } },
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }),
      roof: new T.ShaderMaterial({ vertexShader: V_ROOF, fragmentShader: F_ROOF,
        uniforms: { uMap: { value: null } }, transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })
    };
    var pinMat = new T.MeshBasicMaterial({ color: '#ffffff' });
    // Scene owners track geometry. This renderer owns reusable materials and a
    // four-entry GPU texture LRU, so a map switch cannot destroy warm programs.
    var solidPool = [], maquetteSolidPool = [], edgePool = [], roofPool = [], signPool = [], signFacePool = [], roofSlot = 0, disposed = false;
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
      solidPool.concat(maquetteSolidPool, edgePool, roofPool, signPool, signFacePool).forEach(function (material) {
        if (material.uniforms.uGain) material.uniforms.uGain = { value: 0 };
        if (material.uniforms.uBloomOnly) material.uniforms.uBloomOnly.value = 0;
        if (material.uniforms.uMap) material.uniforms.uMap.value = null;
      });
    }
    // Марка на крыше (tools/build_roof_branding.py): название с городом или только название, в строку или по словам.
    // Берём ту, где буквы названия крупнее. Город остаётся, пока буквы названия с ним не мельче ROOF_LETTER_PX
    // на экране; иначе — только название, крупно. Старые данные без roofMarks: прежние wide/compact
    function roofMark(component, info, owned, D, o) {
      var marks = info.roofMarks;
      if (!marks) {
        var roof = component.members.slice().sort(function (a, b) { return polygonArea(b.p) - polygonArea(a.p); })[0];
        var bounds = sectorFrame([roof], component.frame.axis), compact = Boolean(info.roofAssetCompact && bounds.span < bounds.width * 1.5);
        var legacy = { file: compact ? info.roofAssetCompact : info.roofAsset, aspect: Number(compact ? info.roofCompactAspect : info.roofAspect) };
        var placement = roofPlacement(component.members, legacy.aspect, compact, component.frame.axis);
        return placement ? { mark: legacy, placement: placement } : null;
      }
      var yaw = Number.isFinite(o.yaw) ? o.yaw : 0, tilt = (Number.isFinite(o.tilt) ? o.tilt : 50) * Math.PI / 180;
      // лучшая марка с городом и без него при строке вдоль axis
      function fit(axis) {
        var best = { city: null, name: null };
        marks.forEach(function (mark) {
          var placement = roofPlacement(component.members, mark.aspect, true, axis);
          if (!placement) return;
          var letters = placement.width / mark.aspect * mark.name, kind = mark.city ? 'city' : 'name';
          if (!best[kind] || letters > best[kind].letters) best[kind] = { mark: mark, placement: placement, letters: letters };
        });
        best.top = best.name || best.city;
        best.share = best.top && o.mapSize > 0 ? best.top.letters / o.mapSize : 0;
        return best;
      }
      // наклон строки вдоль склада на экране, градусы от горизонтали (0…90)
      var axis = labelAxis(component), right = axis[0] * Math.cos(yaw) - axis[1] * Math.sin(yaw);
      var up = (-axis[0] * Math.sin(yaw) - axis[1] * Math.cos(yaw)) * Math.cos(tilt);
      var slant = Math.atan2(Math.abs(up), Math.abs(right)) * 180 / Math.PI;
      var along = fit(axis), level = slant > ROOF_LEVEL_DEG ? fit([Math.cos(yaw), -Math.sin(yaw)]) : null;
      var px = Number.isFinite(o.pxPerMeter) ? o.pxPerMeter * ROOF_FORESHORTEN : 0, frameHeight = Number(o.frameHeight) || 0;
      // Склад лежит на экране почти горизонтально — печать вдоль него. Иначе перспектива скашивает буквы: печать прямо
      // по экрану, если она крупная, а если нет — объёмные буквы. Маленькая крыша — тоже объёмные буквы
      var best = !level ? along : level.share >= ROOF_LEVEL_MIN ? level : null;
      if (px && frameHeight && o.mapSize > 0 && (!best || best.share < ROOF_GROUND_BELOW)) {
        var ground = groundMark(component, owned, D, marks.filter(function (mark) { return !mark.city; }), axis, px, frameHeight, yaw, o);
        if (ground) return ground;
      }
      if (px && frameHeight && o.mapSize > 0 && (!best || best.share < ROOF_SIGN_BELOW)) {
        // вывеска: только название, в одну строку, как буквы на крыше завода; по словам — если строка шире
        // ROOF_SIGN_WIDTH высоты кадра
        var names = marks.filter(function (mark) { return !mark.city; }), letters = signLetters(info, frameHeight);
        var sign = names.filter(function (mark) { return !mark.stack && letters / mark.name * mark.aspect <= ROOF_SIGN_WIDTH * frameHeight; })[0]
          || names.sort(function (a, b) { return a.aspect / a.name - b.aspect / b.name; })[0];
        if (sign) return { mark: sign, sign: true };
      }
      best = best || along;
      if (best.city && (!px || !best.name || best.city.letters * px >= ROOF_LETTER_PX || best.city.letters >= best.name.letters)) return best.city;
      return best.top;
    }
    // Название на земле перед складом: строка вдоль стен, отступ от ближнего к камере края склада. Не годится, если
    // на этом месте есть здания или оно выходит за плиту макета (за кадр карты в рамке)
    function groundMark(component, owned, D, names, axis, px, frameHeight, yaw, o) {
      var letters = ROOF_GROUND_LETTERS * frameHeight / px, tx = Math.sin(yaw), tz = Math.cos(yaw), reach = 0;   // м; t — к камере
      var cx = component.frame.center[0], cz = component.frame.center[1];
      (owned || component.members).forEach(function (roof) { roof.p.forEach(function (a, i) {
        var b = roof.p[(i + 1) % roof.p.length], ex = b[0] - a[0], ez = a[1] - b[1], det = tx * -ez + tz * ex;
        if (Math.abs(det) < 1e-9) return;
        var dx = a[0] - cx, dz = -a[1] - cz, t = (dx * -ez + dz * ex) / det, u = (tx * dz - tz * dx) / det;
        if (t > 0 && u >= 0 && u <= 1) reach = Math.max(reach, t);
      }); });
      var across = Math.abs(axis[1] * tx - axis[0] * tz) || 1, limit = o.groundBounds;   // поперёк строки на столько уходит шаг к камере
      // сначала в одну строку, потом по словам — что поместится
      var order = names.slice().sort(function (a, b) { return (a.stack - b.stack) || (a.aspect / a.name - b.aspect / b.name); });
      for (var k = 0; k < order.length; k++) {
        var found = groundPlace(order[k]);
        if (found) return found;
      }
      return null;
      function groundPlace(mark) {
        var h = letters / mark.name, w = h * mark.aspect;
        // прямоугольник строки с запасом: u — вдоль, v — поперёк
        var hu = w / 2 + 0.2 * h, hv = h / 2 + 0.2 * h;
        // ближайшее к складу свободное место: шаг к камере на полвысоты строки, на каждом шаге строка может сдвинуться
        // вдоль себя, чтобы не выйти за край плиты
        for (var step = 0; step < 12; step++) {
          var shift = reach + (0.35 * h + h / 2 + step * 0.5 * h) / across;
          for (var j = 0; j < 7; j++) {
            var slide = [0, -0.1, 0.1, -0.2, 0.2, -0.3, 0.3][j] * w, x = cx + tx * shift + axis[0] * slide, z = cz + tz * shift + axis[1] * slide;
            var corners = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].map(function (c) { return [x + c[0] * axis[0] + c[1] * axis[1], z + c[0] * axis[1] - c[1] * axis[0]]; });
            if (limit && corners.some(function (c) { return Math.abs(c[0]) > limit[0] || Math.abs(c[1]) > limit[1]; })) continue;
            var blocked = (D.b || []).some(function (b) {
              return b.p.some(function (q) {
                var dx = q[0] - x, dz = -q[1] - z;
                return Math.abs(dx * axis[0] + dz * axis[1]) < hu && Math.abs(dx * axis[1] - dz * axis[0]) < hv;
              });
            });
            if (!blocked) return { mark: mark, placement: { width: w, center: [x, z], height: 0.35, axis: axis }, ground: true };
          }
        }
        return null;
      }
    }
    // высота заглавных букв вывески, px кадра
    function signLetters(info, frameHeight) {
      return ROOF_SIGN_LETTERS * frameHeight * (info.roofIdentityKind === 'published-logo' ? ROOF_SIGN_LOGO : 1);
    }
    // Вывеска — объёмные буквы на крыше склада, как у настоящего завода: стоят лицом к камере,
    // у дальнего от камеры края склада (всех его корпусов, owned), чтобы не закрывать сам склад и не пересекаться с ним
    function roofSign(scene, component, info, mark, sides, faceMaterial, top, owned, o) {
      var tilt = (Number.isFinite(o.tilt) ? o.tilt : 50) * Math.PI / 180, yaw = Number.isFinite(o.yaw) ? o.yaw : 0;
      var letters = signLetters(info, o.frameHeight) / (o.pxPerMeter * Math.sin(tilt));
      var logo = info.roofIdentityKind === 'published-logo';   // у логотипа тонкие детали: объём мельче, чтобы не смазать их
      var h = letters / mark.name, w = h * mark.aspect, depth = (logo ? 0.1 : 0.3) * h, margin = 0.12 * mark.name * h, LAYERS = 24;
      var roofTop = top;   // выше всех корпусов склада: башни элеватора не закрывают буквы
      var cx = component.frame.center[0], cz = component.frame.center[1], fx = -Math.sin(yaw), fz = -Math.cos(yaw), reach = 0;
      (owned || component.members).forEach(function (roof) { roof.p.forEach(function (a, i) {
        // где луч от центра в сторону от камеры выходит из корпусов склада (на земле z = −y)
        var b = roof.p[(i + 1) % roof.p.length], ex = b[0] - a[0], ez = a[1] - b[1], det = fx * -ez + fz * ex;
        if (Math.abs(det) < 1e-9) return;
        var dx = a[0] - cx, dz = -a[1] - cz, t = (dx * -ez + dz * ex) / det, u = (fx * dz - fz * dx) / det;
        if (t > 0 && u >= 0 && u <= 1) reach = Math.max(reach, t);
      }); });
      var group = new T.Group(); group.name = 'warehouse-roof-sign'; group.userData.warehouseId = component.warehouseId;
      // низ букв (без поля марки margin) стоит на крыше
      reach = Math.max(0, reach - depth);   // объём букв заканчивается на краю склада
      group.position.set(cx + fx * reach, roofTop + h / 2 - margin, cz + fz * reach);
      group.rotation.y = yaw;   // лицевая сторона (+z) смотрит туда, где камера: (sin yaw, ·, cos yaw)
      // стопка копий марки по глубине, сзади вперёд, перед самой передней — зазор до лица
      var position = [], uv = [], layer = [], index = [];
      for (var i = 0; i < LAYERS; i++) {
        var t = i / (LAYERS - 1), z = -depth * (1 - 0.94 * t), first = position.length / 3;
        position.push(-w / 2, -h / 2, z, w / 2, -h / 2, z, w / 2, h / 2, z, -w / 2, h / 2, z);
        uv.push(0, 0, 1, 0, 1, 1, 0, 1); layer.push(t, t, t, t);
        index.push(first, first + 1, first + 2, first, first + 2, first + 3);
      }
      var geometry = o.track(new T.BufferGeometry());
      geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3));
      geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      geometry.setAttribute('aLayer', new T.Float32BufferAttribute(layer, 1));
      geometry.setIndex(index);
      group.add(new T.Mesh(geometry, sides));
      var face = new T.Mesh(o.track(new T.PlaneGeometry(w, h)), faceMaterial);
      face.name = 'warehouse-roof-brand'; face.userData.warehouseId = component.warehouseId; face.userData.roofMark = mark;
      face.renderOrder = 1; group.add(face);
      scene.add(group);
    }
    function addRoofBrand(scene, component, D, top, owned, o) {
      var identity = component && component.warehouseId, info = identity && D.warehouses && D.warehouses[identity];
      if (!info || !info.roofAsset || !window.Image) return;
      var choice = roofMark(component, info, owned, D, o);
      if (!choice) return;
      var file = choice.mark.file, ratio = choice.mark.aspect, placement = choice.placement;
      var slot = roofSlot++; activeRoofFiles.add(file);
      function attach(texture) {
        if (choice.sign) {
          var sides = pooled(signPool, slot, M.signLetters), face = pooled(signFacePool, slot, M.signFace);
          sides.uniforms.uMap.value = face.uniforms.uMap.value = texture;
          roofSign(scene, component, info, choice.mark, sides, face, top, owned, o);
          glowNodes = null;
          if (o.invalidate) o.invalidate();
          return;
        }
        var material = pooled(roofPool, slot, M.roof); material.uniforms.uMap.value = texture;
        var f = placement, width = f.width, height = f.height;
        var mesh = new T.Mesh(o.track(new T.PlaneGeometry(width, width / ratio)), material);
        mesh.name = 'warehouse-roof-brand'; mesh.userData.warehouseId = identity; mesh.userData.roofMark = choice.mark;
        mesh.position.set(f.center[0], height, f.center[1]);
        // Ось склада не знает, откуда смотрит камера: надпись читается слева направо, если строка идёт
        // к правому краю кадра (правый край — (cos yaw, −sin yaw) на земле), иначе поворачиваем её на 180°
        var yaw = Number.isFinite(o.yaw) ? o.yaw : 0, ax = f.axis[0], az = f.axis[1];
        if (ax * Math.cos(yaw) - az * Math.sin(yaw) < 0) { ax = -ax; az = -az; }
        var basis = new T.Matrix4().makeBasis(new T.Vector3(ax, 0, az),
          new T.Vector3(az, 0, -ax), new T.Vector3(0, 1, 0));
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
      image.src = roofAssetRoot + file + '?v=20261103-marks2';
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
            occludes: node.isMesh && ((u && u.uBase) || node.userData.maquetteOccluder) });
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
    // связка со сферой: волна идёт из точки объекта на сфере, опущенной лучом камеры на плоскость земли.
    // Слишком далёкую точку подтягиваем к складу; центр фиксируем в начале цикла — сфера за цикл поворачивается мало
    var WAVE_DELAY = 0.3, WAVE_CROSS = 1.7, WAVE_HEAD = 22, WAVE_TAIL = 170, SWEEP = 1;   // с, с, м, м, с
    var tie = { ray: new T.Raycaster(), ndc: new T.Vector2(), hit: new T.Vector3(), plane: new T.Plane(new T.Vector3(0, 1, 0), 0),
      plate: null, wh: null, n: null, ok: false };
    function tieAim(cam, src) {
      var r = renderer.domElement.getBoundingClientRect(), p = tie.plate, w = tie.wh;
      if (!r.width || !r.height) return false;
      tie.ndc.set((src.x - r.left) / r.width * 2 - 1, 1 - (src.y - r.top) / r.height * 2);
      tie.ray.setFromCamera(tie.ndc, cam);
      var hit = tie.ray.ray.intersectPlane(tie.plane, tie.hit), d = tie.ray.ray.direction, reach = 1.35 * Math.hypot(p[0], p[1]);
      var dx = hit ? hit.x - w[0] : d.x, dz = hit ? hit.z - w[1] : d.z, len = Math.hypot(dx, dz) || 1, rw = hit ? Math.min(len, reach) : reach;
      var cx = w[0] + dx / len * rw, cz = w[1] + dz / len * rw, far = 0;
      var nx = Math.max(-p[0], Math.min(p[0], cx)), nz = Math.max(-p[1], Math.min(p[1], cz));
      [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sz) { far = Math.max(far, Math.hypot(sx * p[0] - cx, sz * p[1] - cz)); }); });
      tie.r0 = Math.hypot(cx - nx, cz - nz) - 3 * WAVE_HEAD; tie.rw = rw; tie.r1 = far + WAVE_HEAD; tie.v = (tie.r1 - tie.r0) / WAVE_CROSS;
      tieU.uWaveC.value.set(cx, cz);
      return true;
    }
    // время цикла — из js/hero-tie.js: вспышка точки на сфере и свет сферы на плите, затем волна, затем волна по складу
    function tieUpdate(t, cam) {
      var api = AS.heroTie, src = tie.plate && tie.wh && api && api.source();
      if (!src) { tieU.uWave.value.w = 0; sphereLight.value.copy(sphereBase); tie.n = null; return null; }
      var cy = api.cycle(t), c = cy.c;
      if (cy.n !== tie.n) { tie.n = cy.n; tie.ok = tieAim(cam, src); }
      var flash = c < api.FLASH ? Math.pow(Math.sin(Math.PI * c / api.FLASH), 2) : 0;
      sphereLight.value.copy(sphereBase).multiplyScalar(1 + 1.4 * flash);
      if (!tie.ok) { tieU.uWave.value.w = 0; return { phase: 0, gain: 0 }; }
      var front = tie.r0 + tie.v * Math.max(0, c - WAVE_DELAY), k = (front - tie.r0) / (tie.r1 - tie.r0);
      var q = Math.max(0, Math.min(1, (k - 0.6) / 0.4));
      tieU.uWave.value.set(front, WAVE_HEAD, WAVE_TAIL, c < WAVE_DELAY || k >= 1 ? 0 : Math.min(1, (c - WAVE_DELAY) / 0.2) * (1 - q * q * (3 - 2 * q)));
      var s = (c - WAVE_DELAY - (tie.rw - tie.r0) / tie.v) / SWEEP;
      return s >= 0 && s <= 1 ? { phase: s, gain: 1 } : { phase: 0, gain: 0 };
    }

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
        var maquette = prepared.maquette || null;   // макет включает clay-map.js у всех карт
        tie.plate = maquette ? [maquette.halfX, maquette.halfZ] : null; tie.wh = null; tie.n = null; AS.tieTarget = false;
        M.ground.uniforms.uRoads.value = null; M.maquetteGround.uniforms.uRoads.value = null;
        var groundMaterial = maquette ? M.maquetteGround : M.ground;
        groundMaterial.uniforms.uRoads.value = o.ground; groundMaterial.uniforms.uFar.value = F;
        if (maquette) groundMaterial.uniforms.uHalf.value.set(maquette.halfX, maquette.halfZ);
        var ground = new T.Mesh(o.track(new T.PlaneGeometry(maquette ? 2 * maquette.halfX : 2 * F, maquette ? 2 * maquette.halfZ : 2 * F)), groundMaterial);
        ground.name = maquette ? 'sofyino-maquette-ground' : 'clay-ground';
        if (maquette) {
          ground.userData.maquetteOccluder = true;
          var depth = maquette.depth || 20;
          // Four short marks belong to the physical plate. One flat buffer
          // follows its world edges; no screen-aligned or interactive frame.
          var markVertices = [], arm = 36, markWidth = 3.5;
          function markQuad(x0, z0, x1, z1) {
            var loX = Math.min(x0, x1), hiX = Math.max(x0, x1), loZ = Math.min(z0, z1), hiZ = Math.max(z0, z1);
            markVertices.push(loX, 0.12, loZ, loX, 0.12, hiZ, hiX, 0.12, hiZ,
              loX, 0.12, loZ, hiX, 0.12, hiZ, hiX, 0.12, loZ);
          }
          [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sz) {
            var x = sx * maquette.halfX, z = sz * maquette.halfZ;
            markQuad(x, z, x - sx * arm, z - sz * markWidth);
            markQuad(x, z - sz * markWidth, x - sx * markWidth, z - sz * arm);
          }); });
          var markGeometry = o.track(new T.BufferGeometry());
          markGeometry.setAttribute('position', new T.BufferAttribute(new Float32Array(markVertices), 3));
          var marks = new T.Mesh(markGeometry, M.maquetteMark); marks.name = 'sofyino-maquette-corner-marks';
          marks.renderOrder = 2; scene.add(marks);
          // Transparent black composites with the page; the smooth distance
          // falloff reaches zero before the quad edge, avoiding a hard sheet.
          var feather = M.maquetteShadow.uniforms.uFeather.value;
          M.maquetteShadow.uniforms.uHalf.value.set(maquette.halfX + 4.5, maquette.halfZ + 4.5);
          var shadow = new T.Mesh(o.track(new T.PlaneGeometry(2 * (maquette.halfX + 4.5 + feather), 2 * (maquette.halfZ + 4.5 + feather))), M.maquetteShadow);
          shadow.name = 'sofyino-maquette-contact-shadow'; shadow.rotation.x = -Math.PI / 2;
          shadow.position.y = -depth - 2; shadow.renderOrder = -3; scene.add(shadow);
          // Narrow dark reveals separate the three physical strata. Restrained
          // widening makes their matte top ledges readable without neon outlines.
          [
            { height: depth * 0.42, inset: 0, top: -0.04, material: M.maquetteSlab },
            { height: depth * 0.25, inset: 2.2, top: -depth * 0.47, material: M.maquetteMiddle },
            { height: depth * 0.25, inset: 4.5, top: -depth * 0.75, material: M.maquetteFoot }
          ].forEach(function (layer, index) {
            var slabGeometry = new T.BoxGeometry(2 * (maquette.halfX + layer.inset), layer.height, 2 * (maquette.halfZ + layer.inset));
            if (index === 0) {
              // Terrain is the lid. A second almost-coplanar box lid produces
              // depth-buffer stripes at the district camera distance.
              var indices = [], source = slabGeometry.index.array, normals = slabGeometry.attributes.normal;
              for (var j = 0; j < source.length; j += 3) {
                if (normals.getY(source[j]) > 0.9) continue;
                indices.push(source[j], source[j + 1], source[j + 2]);
              }
              slabGeometry.setIndex(indices); slabGeometry.clearGroups();
            }
            var slab = new T.Mesh(o.track(slabGeometry), layer.material);
            slab.name = 'sofyino-maquette-slab-' + (index + 1); slab.userData.maquetteOccluder = true;
            slab.position.y = layer.top - layer.height / 2; scene.add(slab);
          });
        }
        ground.rotation.x = -Math.PI / 2; ground.renderOrder = -2; scene.add(ground);
        ['block', 'host'].forEach(function (name) {
          var material = maquette ? M[name === 'block' ? 'maquetteBlock' : 'maquetteHost'] : M[name];
          if (prepared.buildings[name]) scene.add(new T.Mesh(o.geometry(prepared.buildings[name]), material));
        });
        var warehouseScale = maquette && Number.isFinite(maquette.warehouseScale) && maquette.warehouseScale > 0 ? maquette.warehouseScale : 1;
        // View-only copies keep body, perimeter, branding and hover geometry at
        // one height without changing canonical buildings or shared footprints.
        var whs = (D.b || []).filter(function (b) { return b.wh; }).map(function (b) {
          return maquette ? Object.assign({}, b, { h: Math.max(3, b.h) * warehouseScale }) : b;
        });
        if (!D.selectedWarehouse || !D.warehouses || !D.warehouses[D.selectedWarehouse] || !whs.some(function (b) { return b.warehouseId === D.selectedWarehouse; })) {
          throw new Error('No mapped roof for selected warehouse ' + (D.selectedWarehouse || ''));
        }
        var grouped = warehouseComponents(whs), components = grouped.list, componentFor = grouped.of;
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
            mat.uniforms.uTime = time; mat.uniforms.uGain = component.warehouseId === D.selectedWarehouse ? gain : { value: 0 };
            if (maquette) Object.assign(mat.uniforms, tieU);   // копия из пула: вернуть общие значения волны
            return mat;
          }
          var material = assign(pooled(maquette ? maquetteSolidPool : solidPool, i, maquette ? M.maquetteWh : M.wh)); material.transparent = false;
          var mesh = new T.Mesh(geo, material); mesh.userData.warehouseId = b.warehouseId || ''; scene.add(mesh);
          if (component.warehouseId === D.selectedWarehouse) warehouseTargets.push(mesh);
        });
        if (tie.plate && warehouseTargets.length) {   // склад для волны: центр выбранного склада на земле
          var whBox = new T.Box3();
          warehouseTargets.forEach(function (mesh) { mesh.geometry.computeBoundingBox(); whBox.union(mesh.geometry.boundingBox); });
          tie.wh = [(whBox.min.x + whBox.max.x) / 2, (whBox.min.z + whBox.max.z) / 2]; AS.tieTarget = true;
        }
        components.forEach(function (component, index) {
          var edge = new T.LineSegments(frame(component.members, o.track), assignFrame(component.frame, component.warehouseId === D.selectedWarehouse, index));
          edge.name = 'warehouse-perimeter'; edge.userData.warehouseId = component.warehouseId; scene.add(edge);
        });
        var brands = brandComponents(components, D);
        // край, за который не выходит надпись на земле: плита макета, у карты в рамке — середина кадра
        o.groundBounds = maquette ? [maquette.halfX - 8, maquette.halfZ - 8] : [S * 0.7, S * 0.7];
        var tops = Object.create(null), owned = Object.create(null);   // высота и корпуса склада — для вывески
        whs.forEach(function (b) {
          tops[b.warehouseId] = Math.max(tops[b.warehouseId] || 0, Math.max(3, b.h));
          (owned[b.warehouseId] || (owned[b.warehouseId] = [])).push(b);
        });
        Object.keys(brands).forEach(function (id) { addRoofBrand(scene, brands[id].component, D, tops[id], owned[id], o); });
        cars = makeCars(scene, maquette ? { roads: prepared.maquetteRoads || [] } : D, S, o.track);
        last = 0;
        if (cars) moveCars(0);
      },
      render: function (now, scene, cam) {
        if (disposed) return;
        var t = now / 1000, dt = last ? Math.min(0.05, t - last) : 0; last = t;
        if (!reduce) {
          if (cars) moveCars(dt);
          // связка со сферой: волна по складу — когда до него дошла волна от сферы, иначе — раз в секунду
          var sweep = tieUpdate(t, cam);
          if (sweep) { time.value = sweep.phase; gain.value = sweep.gain; } else { time.value = t % 1; gain.value = 1; }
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
        rt.setSize(w, h); resX.value = w;
        trafficA.setSize(Math.max(1, Math.ceil(w / 4)), Math.max(1, Math.ceil(h / 4)));
        trafficB.setSize(Math.max(1, Math.ceil(w / 4)), Math.max(1, Math.ceil(h / 4)));
        levels.forEach(function (level) {
          level.width = Math.max(1, Math.ceil(w / level.divisor)); level.height = Math.max(1, Math.ceil(h / level.divisor));
          level.a.setSize(level.width, level.height); level.b.setSize(level.width, level.height);
        });
        M.dot.uniforms.uPx.value = renderer.getPixelRatio();
      },
      clear: function () {
        cancelRoofBrand(); cars = null; warehouseTargets = []; glowNodes = null;
        tie.plate = tie.wh = null; AS.tieTarget = false;
        M.ground.uniforms.uRoads.value = null; M.maquetteGround.uniforms.uRoads.value = null;
      },
      dispose: function () {
        if (disposed) return;
        disposed = true; cancelRoofBrand(); cars = null; warehouseTargets = []; glowNodes = null;
        roofTextures.forEach(function (texture) { texture.dispose(); }); roofTextures.clear();
        solidPool.concat(maquetteSolidPool, edgePool, roofPool, signPool, signFacePool).forEach(function (material) { material.dispose(); });
        solidPool = []; maquetteSolidPool = []; edgePool = []; roofPool = []; signPool = []; signFacePool = [];
        Object.keys(M).forEach(function (key) { M[key].dispose(); });
        M.ground.uniforms.uRoads.value = null;
        M.maquetteGround.uniforms.uRoads.value = null;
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
  // направление надписи на крыше выбранного склада, (x, z) на земле; null — надписи нет (clay-map.js: поворот макета)
  AS.ClayHolo.roofAxis = function (D) {
    if (!D || !D.warehouses || !D.warehouses[D.selectedWarehouse]) return null;
    var brand = brandComponents(warehouseComponents((D.b || []).filter(function (b) { return b.wh; })).list, D)[D.selectedWarehouse];
    return brand ? labelAxis(brand.component) : null;
  };
})();

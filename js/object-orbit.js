/* Work conditions and the circular 3D model for the hero sphere card. */
(function () {
  'use strict';
  var T = window.THREE, AS = window.AS;
  if (!AS || !AS.OBJECTS || !AS.OBJECTS.length) return;
  var sphereEl = document.querySelector('[data-sphere="hero"]');
  if (!sphereEl) return;
  var site = new URL('../', document.currentScript.src);
  var roofAssets = new URL('assets/img/warehouse-roof/', site);
  var card = sphereEl.querySelector('.sphere-card');
  var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduced = mq.matches, object = null, api = null;
  var state = 'card', turn = 0, rotating = !reduced, drag = null;
  var rotationSpeed = .07;
  var lastFrame = 0, lastMain = 0, lastShadow = 0, disposed = false;
  var transition = null, animations = [], serial = 0, lastFocus = null, pendingCalculation = false;
  var previousOverflow = '', background = [], sphereWasVisible = true, sphereWasPaused = false, lenisWasStopped = false;
  var mainResources = [], sharedSweep = { value: -10 }, sweepFrom = -5, sweepTo = 1;
  var modelProgress = 0, bigRenderer, bigScene, bigCamera;
  var buildingsRoot, mainSize = [0, 0], dirty = true;
  var markerOrigin = null, markerSurface = null, markerRim = null;
  var roofAnchors = null, hud = null;
  var mapRadius = 0;
  var dataRequest = null, prefetched = false, openingData = null, noWebGL = !T || !AS.ObjectOrbitScene;

  // Открытие в два этапа. 1: красный диск вылетает с точки сферы и ложится плоской картой под 34°, без перспективы.
  // 2: все здания сразу растут из земли, камера проходит ещё 100°, круг увеличивается, у плиты появляется толщина.
  var VIEW = {
    distance: 22,
    elevation: 34 * Math.PI / 180,
    // Камера у всех объектов приходит в одну точку, поэтому свет одинаковый. Под неё поворачивается сам макет:
    // надпись на крыше читается слева направо и чуть наклонена (lean), чтобы были видны две стены склада.
    home: 182 * Math.PI / 180,
    lean: -8,
    leans: { 'ym-tarny': 8 },   // свой наклон в градусах: здесь высокие дома закрывали угол выреза
    tiltSpin: 38 * Math.PI / 180,
    orbit: 100 * Math.PI / 180,
    zoomFrom: 1 / 1.2,
    flat: .02,
    riseAt: 400, riseFor: 2000, rise: bezier(.25, .8, .25, 1),
    orbitFor: 2400, zoomAt: 300, zoomFor: 2600, move: bezier(.65, 0, .35, 1),
    end: 2900, hudAt: 2100,
    swing: 8 * Math.PI / 180, swingPeriod: 15,
    size: .78,          // круг на экране относительно обычного обзора (от 1050 px ширины)
    // вырез как у сферы на первом экране (heroLayout в main.js): тот же видимый зазор,
    // та же глубина относительно высоты и острые углы у края карточки
    gap: 11.7,
    notch: .314,
    text: 34,           // от текста карточки до края выреза
    labels: 175         // ширина подписей справа
  };
  var view = null;
  function bezier(x1, y1, x2, y2) {
    function at(a, b, t) { var u = 1 - t; return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t; }
    return function (x) {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      var low = 0, high = 1, t = x;
      for (var i = 0; i < 22; i++) { if (at(x1, x2, t) < x) low = t; else high = t; t = (low + high) / 2; }
      return at(y1, y2, t);
    };
  }

  // Keep the fields consumed by Sphere.renderCard; only their presentation changes.
  card.classList.add('orbit-card', 'orbit-card--compact');
  var body = card.querySelector('.sc-body'), top = body.querySelector('.sc-top');
  var stats = body.querySelector('.sc-stats'), jobs = body.querySelector('.sc-line');
  var hostel = body.querySelectorAll('.sc-line')[1];
  hostel.hidden = true;
  // Белая часть: крупно ставка за смену, строка фактов, должности и ссылка «Условия и склад в 3D» с вращающимся кубиком. Мини-макета здесь нет с 03.12.
  var row = document.createElement('div'); row.className = 'orbit-card__row';
  var summary = document.createElement('div'); summary.hidden = true; summary.appendChild(stats); summary.appendChild(jobs);
  row.appendChild(summary); top.after(row);
  var details = document.createElement('div'); details.className = 'orbit-card__details'; row.appendChild(details);
  var key = document.createElement('div'); key.className = 'orbit-card__key';
  key.innerHTML = '<p class="orbit-card__rate"><b></b><span></span></p><p class="orbit-card__facts"></p>';
  var keyRate = key.querySelector('.orbit-card__rate b'), keyRateNote = key.querySelector('.orbit-card__rate span'), keyFacts = key.querySelector('.orbit-card__facts');
  // Кубик у ссылки «Условия и склад в 3D»: изометрический, без перспективы. Видимые грани с лёгкой тенью
  // (светлее сверху), задние рёбра бледные. Кубик поворачивается на четверть оборота и стоит 2,4 с; после
  // четверти оборота он выглядит как прежде, поэтому шаги идут без скачка. При наведении поворот сразу.
  function cubeIcon(host) {
    var NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 20 20'); svg.setAttribute('class', 'orbit-cube'); svg.setAttribute('aria-hidden', 'true');
    var V = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
    var F = [[0, 3, 2, 1, [0, 0, -1]], [4, 5, 6, 7, [0, 0, 1]], [0, 4, 7, 3, [-1, 0, 0]], [1, 2, 6, 5, [1, 0, 0]], [3, 7, 6, 2, [0, 1, 0]], [0, 1, 5, 4, [0, -1, 0]]];
    var faces = F.map(function () { var el = document.createElementNS(NS, 'polygon'); svg.appendChild(el); return el; });
    var tilt = 30 * Math.PI / 180, ca = Math.cos(tilt), sa = Math.sin(tilt), size = 5.2, light = [-.45, .8, .4];
    function turn3(v, c, sn) { var x = v[0] * c + v[2] * sn, z = -v[0] * sn + v[2] * c; return [x, v[1] * ca - z * sa, v[1] * sa + z * ca]; }
    function pose(theta) {
      var c = Math.cos(theta), sn = Math.sin(theta);
      var P = V.map(function (v) { var r = turn3(v, c, sn); return (10 + size * r[0]).toFixed(2) + ',' + (10 - size * r[1]).toFixed(2); });
      F.map(function (f) {
        var n = turn3(f[4], c, sn), lit = Math.max(0, n[0] * light[0] + n[1] * light[1] + n[2] * light[2]);
        return { f: f, front: n[2] > 1e-4, shade: .06 + .2 * (1 - lit) };
      }).sort(function (a, b) { return a.front - b.front; }).forEach(function (o, k) {
        var el = faces[k];
        el.setAttribute('points', [P[o.f[0]], P[o.f[1]], P[o.f[2]], P[o.f[3]]].join(' '));
        el.setAttribute('class', o.front ? 'is-front' : 'is-back');
        el.style.fillOpacity = o.front ? o.shade.toFixed(3) : 0;
      });
    }
    var base = Math.PI / 4, TURN = 950, REST = 2400, timer = 0, busy = false, seen = true;
    pose(base);
    if (reduced) return svg;
    function ease(x) { return x < .5 ? 4 * x * x * x : 1 - Math.pow(2 - 2 * x, 3) / 2; }
    function spin() {
      clearTimeout(timer); busy = true;
      var start = performance.now();
      requestAnimationFrame(function frame(now) {
        var k = Math.min(1, Math.max(0, (now - start) / TURN));
        pose(base + Math.PI / 2 * ease(k));
        if (k < 1) requestAnimationFrame(frame); else { pose(base); busy = false; rest(); }
      });
    }
    function rest() { timer = setTimeout(function () { if (seen && !document.hidden) spin(); else rest(); }, REST); }
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { seen = e[0].isIntersecting; }).observe(host);
    host.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse' && !busy) spin(); });
    rest();
    return svg;
  }
  var openButton = document.createElement('button'); openButton.type = 'button'; openButton.className = 'orbit-card__open';
  openButton.setAttribute('aria-haspopup', 'dialog');
  openButton.innerHTML = '<span class="orbit-model-entry__caption"><span class="orbit-model-entry__text">Условия и склад в 3D</span><i aria-hidden="true"></i></span>';
  openButton.firstChild.prepend(cubeIcon(openButton));
  var previewRoles = document.createElement('ul'); previewRoles.className = 'orbit-card__roles';
  previewRoles.setAttribute('aria-label', 'Должности');
  details.append(key, previewRoles, openButton);
  ['pointerdown', 'pointerup'].forEach(function (type) { openButton.addEventListener(type, function (event) { event.stopPropagation(); }); });
  openButton.addEventListener('click', function (event) { event.preventDefault(); event.stopPropagation(); open(); });

  var overlay = document.createElement('section'); overlay.className = 'orbit-overlay'; overlay.hidden = true;
  overlay.innerHTML = '<div class="orbit-shade"></div><div class="orbit-dialog" data-lenis-prevent role="dialog" aria-modal="true" aria-labelledby="orbit-title" tabindex="-1">'
    + '<span class="orbit-back">ОБЪЕКТ НА СФЕРЕ <span aria-hidden="true">/</span> ОБЪЕКТ И УСЛОВИЯ</span>'
    + '<button class="orbit-close" type="button" aria-label="Закрыть 3D-обзор"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4 4 12 12M16 4 4 16"/></svg></button>'
    + '<div class="orbit-layout"><aside class="orbit-info">'
    + '<div class="orbit-info__brand"><img alt=""><span></span></div>'
    + '<h2 id="orbit-title"></h2><p class="orbit-info__address"></p>'
    + '<div class="orbit-info__directions-wrap"><button type="button" class="orbit-info__more orbit-info__directions">Как добраться <span aria-hidden="true">↗</span></button></div>'
    + '<div class="orbit-info__conditions">'
    + '<div class="orbit-info__rate"><strong></strong><span>за смену</span></div>'
    + '<div class="orbit-info__shift-summary"><div class="orbit-shift-dial"><strong></strong><span>смена</span></div>'
    + '<dl class="orbit-info__shift-hours"></dl><p class="orbit-info__shift-note" hidden>Время начала и конца смены уточнит менеджер</p></div>'
    + '<dl class="orbit-info__facts"></dl></div>'
    + '<dl class="orbit-info__jobs"><dt>Должности</dt><dd><ul class="orbit-info__roles"></ul></dd></dl>'
    + '<button type="button" class="orbit-info__calculate" aria-haspopup="dialog">Калькулятор <span aria-hidden="true">↗</span></button>'
    + '<a class="orbit-info__more orbit-info__details-link">Все условия объекта <span aria-hidden="true">↗</span></a></aside>'
    + '<div class="orbit-scene-area"><div class="orbit-scene" tabindex="0" role="img"></div>'
    + '<div class="orbit-controls"><button type="button" data-orbit-left aria-label="Повернуть макет влево">←</button><button type="button" data-orbit-pause aria-label="Остановить вращение" aria-pressed="false">Ⅱ</button><button type="button" data-orbit-right aria-label="Повернуть макет вправо">→</button><span class="orbit-controls__hint">Потяните, чтобы осмотреть</span></div>'
    + '<p class="orbit-scene__note">Контуры OpenStreetMap. Дороги стилизованы, высота зданий увеличена.</p></div></div></div>';
  document.body.appendChild(overlay);
  var dialog = overlay.querySelector('.orbit-dialog'), shade = overlay.querySelector('.orbit-shade');
  var sceneEl = overlay.querySelector('.orbit-scene'), info = overlay.querySelector('.orbit-info');
  var sceneArea = sceneEl.parentElement;
  var controls = overlay.querySelector('.orbit-controls');
  var sceneNote = overlay.querySelector('.orbit-scene__note');
  var closeButton = overlay.querySelector('.orbit-close'), pauseButton = overlay.querySelector('[data-orbit-pause]');
  var directionsButton = info.querySelector('.orbit-info__directions');
  var mapsMenu = AS.MapsMenu && AS.MapsMenu(directionsButton, { object: function () { return object; } });
  if (!mapsMenu) directionsButton.disabled = true;

  var rolePaths = {
    'ВВШ': '<path d="M3 16v-4h4V6h5l4 7v5h-4m-7 0H3m7-6h5m3-7v13h4"/><circle cx="7" cy="18" r="2"/><circle cx="14" cy="18" r="2"/>',
    'Комплектовщик': '<path d="m4 8 8-4 8 4v9l-8 4-8-4zm0 0 8 4 8-4m-8 4v9M8 6l8 4v4"/>',
    'Упаковщик': '<path d="M4 10h16v10H4zm0 0 2-6h12l2 6m-10 0V4m4 6V4m-4 11h4"/>',
    'Сортировщик': '<path d="M4 5h6v5H4zm10 0h6v5h-6zM4 14h6v5H4zm10 0h6v5h-6z"/>',
    'Грузчик': '<path d="M4 4h3v13h12M9 6h7v9H9zm10 11v3h-5"/><circle cx="8" cy="19" r="2"/>'
  };
  function roleItem(job, name) {
    var item = document.createElement('li');
    var icon = rolePaths[job] || '<path d="M7 7V5h10v2M4 8h16v11H4zm0 5h16m-9-1h2v3h-2z"/>';
    item.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + icon + '</svg>';
    item.append(document.createTextNode(name));
    return item;
  }
  function compactRole(job) { return job === 'ВВШ' ? 'Водитель штабелёра' : job; }
  function minimumTerm() {
    return 'от ' + object.minShifts + ' ' + AS.plural(object.minShifts, 'смены', 'смен', 'смен');
  }
  function renderInformation(meta) {
    var brand = info.querySelector('.orbit-info__brand');
    var brandImage = brand.querySelector('img'), brandName = brand.querySelector('span');
    var title = meta && meta.roofLocation || object.short;
    var company = meta && meta.roofBrand || '';
    var logo = meta && meta.roofLogoSource;
    brand.hidden = !company;
    brandImage.hidden = !logo;
    brandName.hidden = !!logo;
    if (logo) brandImage.src = new URL(logo, site).href;
    else brandImage.removeAttribute('src');
    brandImage.alt = company;
    brandName.textContent = company;
    info.querySelector('#orbit-title').textContent = title;
    sceneEl.setAttribute('aria-label', 'Круглый 3D-макет. ' + object.short + '. Стрелки влево и вправо поворачивают макет. Вахта ' + minimumTerm() + '.');
    info.querySelector('.orbit-info__address').textContent = meta && meta.address || object.address || object.location;
    sceneNote.textContent = meta && meta.geometrySource === 'existing-project-manual-footprint'
      ? 'Контуры по карте и спутниковому снимку. Дороги стилизованы, высота зданий увеличена. Деревья и фуры условные.'
      : 'Контуры OpenStreetMap. Дороги стилизованы, высота зданий увеличена. Деревья и фуры условные.';
    info.querySelector('.orbit-info__details-link').href = new URL('objects.html#obj=' + encodeURIComponent(object.id), site).href;
    info.querySelector('.orbit-info__rate strong').textContent = object.rateCard || object.rate + ' ₽';
    var dial = info.querySelector('.orbit-shift-dial');
    var duration = dial.querySelector('strong');
    duration.textContent = object.shift.replace(/\s+час(?:а|ов)?$/i, ' ч');
    duration.classList.toggle('is-long', duration.textContent.length > 5);
    var hours = info.querySelector('.orbit-info__shift-hours');
    var shiftFull = object.shiftFull || '';
    var schedule = shiftFull.match(/(?:\b\d\/\d)(?:\s+или\s+\d\/\d)*/);
    var times = Array.from(shiftFull.matchAll(/(\d{2}:\d{2})\s*[–—-]\s*(\d{2}:\d{2})/g));
    var mealBreak = shiftFull.match(/(\d+)\s*ч\s*\+\s*(\d+)\s*ч\s+на обед/i);
    var shiftSummary = dial.parentElement;
    hours.replaceChildren();
    shiftSummary.querySelector('.orbit-info__shift-note').hidden = !!times.length;
    shiftSummary.dataset.times = times.length ? 'known' : 'unknown';
    shiftSummary.style.removeProperty('--shift-work-arc');
    times.forEach(function (time, index) {
      var night = time[2] <= time[1];
      var item = appendFact(hours, night ? 'Ночная' : 'Дневная', time[1] + '–' + time[2]);
      item.className = night || index === 1 ? 'is-secondary' : '';
      if (night) item.classList.add('is-night');
    });
    if (times.length === 1 && hours.firstElementChild.classList.contains('is-night')) shiftSummary.dataset.times = 'night';
    else if (times.length && !hours.querySelector('.is-night')) shiftSummary.dataset.times = 'day';
    else if (!times.length && mealBreak) {
      shiftSummary.dataset.times = 'break';
      var work = Number(mealBreak[1]), lunch = Number(mealBreak[2]);
      if (work + lunch > 0) shiftSummary.style.setProperty('--shift-work-arc', (360 * work / (work + lunch)) + 'deg');
      appendFact(hours, 'Работа', mealBreak[1] + ' ч');
      appendFact(hours, 'Перерыв на обед', mealBreak[2] + ' ч').classList.add('is-secondary');
    }
    hours.hidden = !hours.childElementCount;
    var facts = info.querySelector('.orbit-info__facts'); facts.replaceChildren();
    if (schedule) appendFact(facts, 'График', schedule[0]);
    appendFact(facts, 'Питание', object.meals.join(', '));
    if (object.hostel) appendFact(facts, 'Проживание', 'Хостел');
    if (!bigScene) appendFact(facts, 'Вахта', minimumTerm());
    var roles = info.querySelector('.orbit-info__roles'); roles.replaceChildren();
    object.jobs.forEach(function (job, index) {
      var name = object.jobsFull && object.jobsFull[index];
      roles.append(roleItem(job, name || job));
    });
    if (mapsMenu) mapsMenu.sync();
  }

  function appendFact(list, label, value) {
    var item = document.createElement('div');
    var term = document.createElement('dt'), description = document.createElement('dd');
    term.textContent = label;
    description.textContent = value;
    item.append(term, description);
    list.append(item);
    return item;
  }

  function useResources(list, loaded) {
    function track(resource) { list.push(resource); return resource; }
    return {geometry:track,material:track,texture:track,sweep:sharedSweep,loaded:loaded};
  }
  function release(list, scene) {
    list.splice(0).forEach(function (resource) { resource.dispose(); });
    if (scene) scene.traverse(function (node) { if (node.shadow) node.shadow.dispose(); });
  }
  function renderer(el, big) {
    var r = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    r.setPixelRatio(Math.min(devicePixelRatio || 1, big ? 1.5 : 2)); r.outputColorSpace = T.SRGBColorSpace;
    r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.0; r.setClearColor(0, 0);
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = true;
    el.appendChild(r.domElement); r.domElement.setAttribute('aria-hidden', 'true'); return r;
  }
  function select(index) {
    var next = AS.OBJECTS[index];
    if (!next || next === object || state !== 'card') return;
    object = next;
    openingData = null;
    dataRequest = null;
    prefetched = false;
    release(mainResources, bigScene); bigScene = null; buildingsRoot = null; markerSurface = null; markerRim = null; roofAnchors = null; view = null;
    renderKey();
    openButton.setAttribute('aria-label', 'Условия и склад в 3D — ' + object.short);
    previewRoles.replaceChildren();
    object.jobs.slice(0, 2).forEach(function (job) {
      previewRoles.append(roleItem(job, compactRole(job)));
    });
    if (object.jobs.length > 2) {
      var more = document.createElement('li');
      more.className = 'orbit-card__roles-more';
      more.textContent = 'И ещё ' + (object.jobs.length - 2);
      previewRoles.append(more);
    }
  }
  // Число не отрывается от соседнего числа и от «₽».
  function noBreak(text) { return text.replace(/(\d) (?=\d)/g, '$1\u00a0').replace(/ ₽/g, '\u00a0₽'); }
  function renderKey() {
    if (object.rateLines && object.rateLines.length) {   // «М 4 200 ₽ / Ж 3 800 ₽»: крупно меньшая, мелко большая
      var lines = object.rateLines.map(function (line) { var text = line.replace(/\s+/g, ' ').trim(); return { text: text, value: +text.replace(/\D/g, '') }; });
      var low = Math.min.apply(null, lines.map(function (line) { return line.value; }));
      var high = lines.filter(function (line) { return line.value > low; })[0];
      keyRate.textContent = noBreak('от ' + String(low).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₽');
      keyRateNote.textContent = 'за смену' + (high ? ' · ' + noBreak(high.text.replace(/^М /, 'мужчинам ').replace(/^Ж /, 'женщинам ')) : '');
    } else {
      keyRate.textContent = noBreak(object.rateCard || (object.rate + ' ₽'));
      keyRateNote.textContent = 'за смену';
    }
    var parts = [], shift = String(object.shift || '').replace(/\s+/g, ' ').trim().replace(/(\d) (?=\S+$)/, '$1\u00a0');
    if (shift) parts.push('смена ' + shift);
    var meals = (object.meals || []).join(', ').trim().replace(/ · /g, ', ');   // точка в строке — только разделитель
    if (meals) parts.push(/^нет$/i.test(meals) ? 'без питания' : /^\d/.test(meals) ? 'питание ' + meals : meals.charAt(0).toLowerCase() + meals.slice(1));
    if (object.hostel && !/уточняйте/i.test(object.hostel)) parts.push('хостел');
    // перенос только после «·»: каждая часть с точкой — неразрывный кусок
    keyFacts.replaceChildren();
    parts.forEach(function (text, i) {
      var part = document.createElement('span');
      part.textContent = text + (i < parts.length - 1 ? '\u00a0·' : '');
      if (i) keyFacts.append(' ');
      keyFacts.append(part);
    });
  }
  function loadData() {
    if (!dataRequest) {
      var id = object.id;
      dataRequest = fetch(new URL('data/clay/' + encodeURIComponent(id) + '.json', site)).then(function (response) {
        if (!response.ok) return null;
        return response.json();
      }).then(function (data) { return data && data.selectedWarehouse === id ? data : null; }).catch(function () { return null; });
    }
    return dataRequest;
  }
  // Пока карточка открыта, данные и сцену 3D-обзора готовим заранее: окно открывается без задержки.
  function prefetch() {
    prefetched = true;
    var selected = object;
    loadData().then(function (data) {
      if (disposed || selected !== object || state !== 'card') { if (selected === object) prefetched = false; return; }
      if (!data) return;
      var sphere = AS.heroSphere;
      if (!reduced && window.requestIdleCallback && sphere && sphere.prompt && sphere.prompt.mode !== 'autoplay') {
        requestIdleCallback(function () {
          if (disposed || selected !== object || state !== 'card' || openingData) return;
          buildOverview(data);
          compileOverview();
        });
      }
    });
  }
  // Программы видеокарты нужны до полёта: ворота и навесы появляются посреди роста, и сборка на ходу останавливала кадр.
  function compileOverview() {
    if (!bigScene || view.compiled) return;
    view.compiled = true;
    bigRenderer.compile(bigScene, bigCamera);
  }
  function buildOverview(data) {
    if (bigScene || !data || noWebGL) return;
    try {
      if (!bigRenderer) bigRenderer = renderer(sceneEl, true);
      if (!bigCamera) bigCamera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 80);
      var lean = T.MathUtils.degToRad(object.id in VIEW.leans ? VIEW.leans[object.id] : VIEW.lean);
      var study = AS.ObjectOrbitScene(T, useResources(mainResources, function () { dirty = true; }), data, false, roofAssets, lean);
      bigScene = study.scene; buildingsRoot = study.buildings;
      roofAnchors = study.roofAnchors; primaryFootprint = study.primary || null;
      study.root.rotation.y = VIEW.home - lean - study.labelAngle;
      var surface = new T.MeshBasicMaterial({color:'#ff392f',transparent:true,depthTest:false,depthWrite:false,toneMapped:false});
      mainResources.push(surface);
      markerSurface = new T.Mesh(study.floor.geometry, surface);
      markerSurface.position.y = .003;
      markerSurface.rotation.copy(study.floor.rotation);
      markerSurface.visible = false;
      markerSurface.renderOrder = 1;   // красный диск в полёте закрывает здания и надписи на крышах
      study.root.add(markerSurface);
      markerRim = { surface: study.plate.material.color, light: study.plate.material.color.clone(), red: new T.Color('#c51d20') };
      mapRadius = study.radius;
      view = { plate: study.plate, facade: [], age: 0, swing: 0, cut: null, cutKey: '', halfW: 1, halfH: 1, shift: 0, drop: 0, px: 1, x: 0, y: 0 };
      buildingsRoot.traverse(function (node) {
        if (node.userData.facade) { node.material.transparent = true; node.material.forceSinglePass = true; view.facade.push(node); }
      });
      sweepFrom = study.sweep[0]; sweepTo = study.sweep[1];
      sharedSweep.value = sweepFrom - 2;
      dirty = true; bigRenderer.shadowMap.needsUpdate = true;
    } catch (error) {
      release(mainResources, bigScene); bigScene = null; view = null;
      console.warn('Макет объекта ' + object.id + ':', error.message);
    }
  }
  var hudTraceDuration = 420, hudCornersDuration = 160;
  var hudTextStart = hudTraceDuration + hudCornersDuration + 60;
  var hudScrambleHold = 90, hudResolveDuration = 500;
  var hudNoteInterval = hudTextStart + hudScrambleHold + hudResolveDuration + 90;
  var hudBoxObserver = new ResizeObserver(sizeHud);
  function openHud() {
    if (!bigScene || !roofAnchors) return;
    if (openRing()) return;   // у объекта без данных для кольца — прежние три выноски
    var layer = document.createElement('div');
    layer.className = 'orbit-hud';
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML = '<svg class="orbit-hud__lines" aria-hidden="true"></svg>';
    var svg = layer.firstElementChild;
    var facts = [
      { key: 'rate', title: 'Оплата за смену', values: [object.rateCard || object.rate + ' ₽'] },
      { key: 'roles', title: object.jobs.length === 1 ? 'Должность' : 'Должности', values: object.jobs.map(compactRole) },
      { key: 'term', title: 'Вахта', values: [minimumTerm()] }
    ];
    var notes = facts.map(function (fact, index) {
      var trace = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      trace.innerHTML = '<path class="orbit-hud__line" pathLength="1" />'
        + '<g class="orbit-hud__mark"><path d="M-8 -4v-4h4 M4 -8h4v4 M8 4v4H4 M-4 8h-4V4" /><circle r="2" /></g>';
      var box = document.createElement('div');
      box.className = 'orbit-hud__box orbit-hud__box--' + fact.key;
      var copy = document.createElement('div');
      copy.className = 'orbit-hud__copy';
      box.append(copy);
      var values = [fact.title].concat(fact.values).map(function (value, lineIndex) {
        var text = document.createElement(lineIndex === 0 ? 'span' : 'strong');
        if (lineIndex === 0) text.className = 'orbit-hud__title';
        // Size the corners from the final copy throughout the scramble.
        text.dataset.value = value;
        var assembly = document.createElement('span');
        assembly.className = 'orbit-hud__assembly';
        var resolved = document.createTextNode(value);
        var cipher = document.createElement('span');
        cipher.className = 'orbit-hud__cipher';
        assembly.append(resolved, cipher);
        text.append(assembly);
        copy.append(text);
        return { resolved: resolved, cipher: cipher, value: value };
      });
      svg.append(trace); layer.append(box);
      return { box: box, copy: copy, line: trace.firstElementChild, mark: trace.lastElementChild, values: values,
        anchor: roofAnchors[index], delay: hudNoteInterval * index, port: null, geometryRevealed: false, settled: false };
    });
    hud = { layer: layer, svg: svg, notes: notes, projected: new T.Vector3(), started: null };
    sceneEl.append(layer);
    notes.forEach(function (note) { hudBoxObserver.observe(note.box); });
    sizeHud();
  }
  function sizeHud() {
    if (!hud) return;
    if (hud.ring) { sizeRing(); return; }
    hud.svg.setAttribute('viewBox', '0 0 ' + mainSize.join(' '));
    var boxes = hud.notes.map(function (note) { return note.box; });
    boxes.forEach(function (box) { box.removeAttribute('style'); });
    var rx = mapRadius * view.px, ry = rx * Math.sin(VIEW.elevation), middle = mainSize[1] / 2 + view.y, side = view.x + rx * .66;
    function place(box, left, top) {
      box.style.right = box.style.bottom = 'auto';
      box.style.left = Math.max(0, Math.min(left, mainSize[0] - box.offsetWidth)) + 'px';
      box.style.top = Math.max(0, Math.min(top, mainSize[1] - box.offsetHeight)) + 'px';
    }
    if (!view.cut) {   // телефон и планшет
      place(boxes[0], view.x - rx - 35, middle - ry - 34 - boxes[0].offsetHeight);
      place(boxes[1], mainSize[0], middle - ry - 12 - boxes[1].offsetHeight);
      place(boxes[2], mainSize[0], middle + ry * .85 + 24);
    } else {
      place(boxes[0], Math.max(view.cut.extension + 24, view.x - rx * .5), middle - ry - 128);
      place(boxes[1], side, middle - ry - 23 - boxes[1].offsetHeight);   // список должностей растёт вверх, а не на макет
      place(boxes[2], side, middle + ry + 30);
    }
    hud.notes.forEach(function (note) { if (note.geometryRevealed) note.box.style.setProperty('--hud-corners', 1); });
    hud.notes.forEach(function (note, index) {
      var left = index === 0;
      note.port = { x: note.box.offsetLeft + (left ? note.box.offsetWidth : 0),
        y: note.box.offsetTop + note.box.offsetHeight / 2, bottom: note.box.offsetTop + note.box.offsetHeight, side: left ? 1 : -1 };
    });
    dirty = true;
  }
  function projectHudAnchor(anchor) {
    var point = hud.projected.copy(anchor);
    buildingsRoot.localToWorld(point).project(bigCamera);
    point.x = (point.x + 1) * mainSize[0] / 2;
    point.y = (1 - point.y) * mainSize[1] / 2;
    return point;
  }
  function drawHud(now) {
    if (!hud) return;
    if (hud.ring) { drawRing(now); return; }
    if (hud.started === null) hud.started = now;
    var elapsed = reduced ? Infinity : now - hud.started;
    var alphabet = 'АБВГДЕКМНОРСТ', digits = '8062351749';
    hud.notes.forEach(function (note) {
      var p = projectHudAnchor(note.anchor);
      var x = p.x.toFixed(1), y = p.y.toFixed(1);
      var port = note.port;
      if (!port.bend) {
        // Линия выходит из боковой стороны рамки. Если так она задела бы нижний угол, выводим её из этого угла.
        port.bend = [port.x + 15 * port.side, port.y];
        var low = port.bend[0] + (p.x - port.bend[0]) * (port.bottom - port.y) / Math.max(1, p.y - port.y);
        if (port.side > 0 && low < port.x + 10) { port.y = port.bottom; port.bend = [port.x, port.bottom + 14]; }
      }
      note.line.setAttribute('d', 'M' + x + ' ' + y + ' L' + port.bend[0] + ' ' + port.bend[1] + ' L' + port.x + ' ' + port.y);
      note.mark.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
      var age = elapsed - note.delay;
      if (note.settled || age <= 0) return;
      if (!note.geometryRevealed) {
        var traceProgress = Math.min(1, age / hudTraceDuration);
        var corners = T.MathUtils.clamp((age - hudTraceDuration) / hudCornersDuration, 0, 1);
        note.line.style.visibility = 'visible';
        note.line.style.strokeDashoffset = (1 - traceProgress) ** 2;
        note.mark.style.opacity = corners;
        note.box.style.setProperty('--hud-corners', corners);
        note.geometryRevealed = corners === 1;
      }
      if (age < hudTextStart) return;
      age -= hudTextStart;
      note.copy.style.visibility = 'visible';
      var progress = T.MathUtils.clamp((age - hudScrambleHold) / hudResolveDuration, 0, 1);
      var frame = Math.floor(age / 48);
      note.values.forEach(function (item) {
        var revealed = Math.floor(progress * item.value.length);
        item.resolved.data = item.value.slice(0, revealed);
        item.cipher.textContent = item.value.slice(revealed).replace(/[\dа-яё]/gi, function (letter, index) {
          var symbols = /\d/.test(letter) ? digits : alphabet;
          return symbols[((index + revealed) * 7 + frame * 3) % symbols.length];
        });
      });
      note.settled = progress === 1;
    });
  }
  /* ---------- Кольцо и выноска по очереди (проба на Софьино 09.12, с 10.12 на всех объектах) ----------
     Вокруг главного склада на земле — красный контур и пунктир из точек; они поворачиваются вместе с макетом.
     Контур идёт по форме здания: скруглённый прямоугольник вдоль склада, ~14 px от стен (10.12; круг у длинных
     складов выходил на весь макет, и точка линии вставала на газон далеко от стены). «Угол» точки на контуре —
     доля пути по нему (0…2π), как угол у прежнего круга: точка едет по контуру равномерно.
     Рядом — белое окошко с одним значением. К кольцу его ведёт слово (ЗАРПЛАТА, АВАНС…) и тонкий хвост.
     Слово и окошко стоят на месте, за точкой на кольце идёт только хвост — так текст не дрожит при покачивании.
     Значения сменяются сами (3,5–5 с, по длине текста). Наведение на окошко или слово держит значение,
     нажатие показывает следующее, кнопка паузы под макетом останавливает и смену. В окошке — данные,
     которых нет в белой карточке слева: верх ставки, аванс, жильё, дорога, питание, вахта, кто нужен. */
  var RING_GAP = 13;
  var primaryFootprint = null;
  var SVGNS = 'http://www.w3.org/2000/svg';
  function ringFacts(o) {
    var list = [], nb = ' ';
    // короткие слова и числа не остаются в конце строки: «д. Кузнецово», «или 60 смен»
    function glue(t) { for (var k = 0; k < 2; k++) t = t.replace(/(^|[\s(])((?:[а-яё]{1,2}|или|\d+)\.?)\s/gi, '$1$2' + nb); return t; }
    function add(word, value, note) { if (value) list.push({ word: word.toUpperCase(), value: value, note: glue(note || '') }); }
    function smen(n) { return AS.plural ? AS.plural(n, 'смена', 'смены', 'смен') : 'смен'; }
    if (o.rateMax) add('Зарплата', 'до ' + o.rateMax + nb + '₽', o.piece ? 'за смену, сдельно' : 'за смену');
    var adv = /^(.+?₽)\s+(.+)$/.exec(o.advanceText || '');
    if (adv) add('Аванс', adv[1], adv[2]);
    var home = /^([^,]+),\s*(.+)$/.exec(o.housing || '');
    if (home) add('Жильё', home[1], home[2] + (o.hostel ? ' · ' + o.hostel.split(',')[0] : ''));
    var road = (o.transport || '').split(' · ');
    if (road[1]) add('Дорога', road[1], road[0]);
    else if (road[0]) {   // время в таблице не указано: «пешком / до объекта», «транспорт / корпоративный, до объекта»
      var how = road[0].replace(/\s+до объекта$/, ''), kind = /^(\S+)\s+(транспорт)$/.exec(how);
      add('Дорога', kind ? kind[2] : how, (kind ? kind[1] + ', ' : '') + 'до объекта');
    }
    if (o.mealsFull) {   // «обед (ланч-бокс) — бесплатно», «не предоставляется; есть столовая»: в окошке коротко, подробность ниже
      var meal = o.mealsFull, more = [];
      meal = meal.replace(/\s*\(([^)]+)\)/, function (_, x) { more.push(x); return ''; });
      var cut = /^(.+?)[;,]\s*(.+)$/.exec(meal);
      if (cut) { meal = cut[1]; more.push(cut[2]); }
      add('Питание', meal.replace(/\s+—\s+/, ' '), more.join(' · '));
    }
    var terms = o.vakhta || [];
    if (o.minShifts) add('Вахта', 'от ' + o.minShifts + nb + smen(o.minShifts),
      terms.length > 1 ? 'на выбор: ' + terms.slice(0, -1).join(', ') + ' или ' + terms[terms.length - 1] + ' смен' : '');
    var who = /^(.+?),\s*((?:до\s+)?[\d–-]+\s*лет)$/.exec(o.who || '');
    if (who) add('Кто нужен', who[2], who[1]);
    return list;
  }
  function ringDuration(f) { return T.MathUtils.clamp(3000 + 38 * (f.value.length + f.note.length), 3500, 5000); }
  function ringCipher(text, from, frame) {
    return text.slice(from).replace(/[\dа-яёa-z]/gi, function (ch, i) {
      var set = /\d/.test(ch) ? '8062351749' : 'АБВГДЕКМНОРСТ';
      return set[((i + from) * 7 + frame * 3) % set.length];
    });
  }
  // Контур вокруг здания fp (точки [x, z]): прямоугольник по оси здания (сторона, при которой он самый маленький),
  // раздвинутый на m и скруглённый. at(s, o, lim) — точка на доле пути s ∈ [0, 1) и наружу на o, относительно
  // центра: [x, z, nx, nz]; если точка вышла бы за край макета (радиус lim от центра макета), она прижимается к краю.
  function ringContour(fp, m, mapR) {
    var best = null;
    fp.forEach(function (p, i) {
      var q = fp[(i + 1) % fp.length], ex = q[0] - p[0], ez = q[1] - p[1], el = Math.hypot(ex, ez);
      if (el < 1e-6) return;
      var u = [ex / el, ez / el], v = [-u[1], u[0]], b = [Infinity, -Infinity, Infinity, -Infinity];
      fp.forEach(function (r) {
        var a = r[0] * u[0] + r[1] * u[1], w = r[0] * v[0] + r[1] * v[1];
        b[0] = Math.min(b[0], a); b[1] = Math.max(b[1], a); b[2] = Math.min(b[2], w); b[3] = Math.max(b[3], w);
      });
      var area = (b[1] - b[0]) * (b[3] - b[2]);
      if (!best || area < best.area - 1e-9) best = { area: area, u: u, v: v, b: b };
    });
    var u = best.u, v = best.v, b = best.b, mu = (b[0] + b[1]) / 2, mv = (b[2] + b[3]) / 2;
    var center = [u[0] * mu + v[0] * mv, u[1] * mu + v[1] * mv];
    var hw = (b[1] - b[0]) / 2 + m, hh = (b[3] - b[2]) / 2 + m, rc = Math.min(1.6 * m, hw, hh), sa = hw - rc, sc = hh - rc;
    // отрезки по кругу против часовой: правая сторона от середины, углы и стороны; дуга — [центр x, y, угол начала]
    var parts = [[sc, 'l', hw, 0, 0, 1], [rc * Math.PI / 2, 'a', sa, sc, 0], [2 * sa, 'l', sa, hh, -1, 0], [rc * Math.PI / 2, 'a', -sa, sc, Math.PI / 2],
      [2 * sc, 'l', -hw, sc, 0, -1], [rc * Math.PI / 2, 'a', -sa, -sc, Math.PI], [2 * sa, 'l', -sa, -hh, 1, 0], [rc * Math.PI / 2, 'a', sa, -sc, 1.5 * Math.PI],
      [sc, 'l', hw, -sc, 0, 1]];
    var total = parts.reduce(function (t, x) { return t + x[0]; }, 0);
    function at(s, o, lim) {
      var d = s * total, k = 0;
      while (k < parts.length - 1 && d > parts[k][0]) d -= parts[k++][0];
      var g = parts[k], x, y, nx, ny;
      if (g[1] === 'l') { x = g[2] + g[4] * d; y = g[3] + g[5] * d; nx = g[5]; ny = -g[4]; }
      else { var t = g[4] + (rc > 0 ? d / rc : 0); nx = Math.cos(t); ny = Math.sin(t); x = g[2] + rc * nx; y = g[3] + rc * ny; }
      x += nx * o; y += ny * o;
      var wx = u[0] * x + v[0] * y, wz = u[1] * x + v[1] * y, Nx = u[0] * nx + v[0] * ny, Nz = u[1] * nx + v[1] * ny;
      var gx = center[0] + wx, gz = center[1] + wz, gl = Math.hypot(gx, gz);
      if (lim && gl > lim) { wx = gx * lim / gl - center[0]; wz = gz * lim / gl - center[1]; }
      return [wx, wz, Nx, Nz];
    }
    return { center: center, at: at, length: function (o) { return total + 2 * Math.PI * o; } };
  }
  function openRing() {
    var facts = ringFacts(object), fp = primaryFootprint;
    if (!facts.length || !fp || !fp.length) return false;
    var px = view.px, shape = ringContour(fp, 14 / px, mapRadius);
    var disposables = [];
    function keep(x) { disposables.push(x); return x; }
    var red = keep(new T.MeshBasicMaterial({ color: '#ff3346', toneMapped: false, transparent: true, depthWrite: false, side: T.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    var segs = 320, lw = 1 / px, pos = [], index = [];
    for (var i = 0; i <= segs; i++) {   // полоса шириной 2 px вдоль контура; рост — по 6 индексов на отрезок
      var q = shape.at(i / segs, 0, mapRadius - 4 / px);
      pos.push(q[0] - q[2] * lw, 0, q[1] - q[3] * lw, q[0] + q[2] * lw, 0, q[1] + q[3] * lw);
      if (i < segs) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    }
    var ringGeo = keep(new T.BufferGeometry());
    ringGeo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); ringGeo.setIndex(index);
    var ringMesh = new T.Mesh(ringGeo, red); ringMesh.frustumCulled = false;
    // та часть контура, что за зданиями, видна бледно сквозь них: точка линии может встать в любое место контура
    var ghost = keep(red.clone()); ghost.depthFunc = T.GreaterDepth; ghost.opacity = .32;
    var ghostMesh = new T.Mesh(ringGeo, ghost); ghostMesh.frustumCulled = false; ghostMesh.renderOrder = 1;
    ringGeo.setDrawRange(0, 0);
    var M = Math.round(shape.length(10 / px) * px / 8);   // пунктир на 10 px снаружи, точка через 8 px
    var dotGeo = keep(new T.CircleGeometry(1.2 / px, 10)); dotGeo.rotateX(-Math.PI / 2);
    var dots = new T.InstancedMesh(dotGeo, red, M), m4 = new T.Matrix4();
    for (var k = 0; k < M; k++) { var d = shape.at(k / M, 10 / px, mapRadius - 3 / px); m4.makeTranslation(d[0], 0, d[1]); dots.setMatrixAt(k, m4); }
    dots.count = 0; dots.frustumCulled = false;
    var c = shape.center, group = new T.Group(); group.position.set(c[0], .012, c[1]); group.add(ringMesh, ghostMesh, dots);
    buildingsRoot.add(group);
    var samples = [], dirs = [];
    for (var j = 0; j < 144; j++) {
      var e = shape.at(j / 144, 0, mapRadius - 4 / px);
      dirs.push([e[2], e[3]]);
      samples.push(new T.Vector3(c[0] + e[0], .012, c[1] + e[1]));
    }
    var layer = document.createElement('div');
    layer.className = 'orbit-hud orbit-ring';
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML = '<svg class="orbit-hud__lines">'
      + '<g class="orbit-ring__geo"><rect rx="2" /><circle r="2.6" /><text></text></g>'
      + '<path class="orbit-ring__tail" />'
      + '<polygon class="orbit-ring__hit" /><rect class="orbit-ring__plate" rx="2" />'
      + '<text class="orbit-ring__word"><tspan></tspan><tspan class="orbit-ring__cipher"></tspan></text>'
      + '<g class="orbit-ring__dot"><circle class="orbit-ring__halo" r="8" /><circle r="3.4" /></g><circle class="orbit-ring__knob" r="2.5" /></svg>'
      + '<div class="orbit-ring__box"><strong class="orbit-ring__value"><span class="orbit-ring__asm"><span></span><span class="orbit-ring__cipher"></span></span></strong>'
      + '<span class="orbit-ring__note"></span><span class="orbit-ring__bars">' + facts.map(function () { return '<i><b></b></i>'; }).join('') + '</span></div>';
    var svg = layer.firstElementChild, box = layer.querySelector('.orbit-ring__box');
    var word = svg.querySelector('.orbit-ring__word'), hit = svg.querySelector('.orbit-ring__hit'), plate = svg.querySelector('.orbit-ring__plate');
    var geo = svg.querySelector('.orbit-ring__geo');
    if (object.geo) geo.querySelector('text').textContent = object.geo[0].toFixed(4) + '° N   ' + object.geo[1].toFixed(4) + '° E';
    else geo.style.display = 'none';
    hud = { ring: true, layer: layer, svg: svg, box: box, word: word, wordDone: word.firstChild, wordCipher: word.lastChild, hit: hit, plate: plate,
      value: box.querySelector('.orbit-ring__value'), valueDone: box.querySelector('.orbit-ring__asm').firstChild,
      valueCipher: box.querySelector('.orbit-ring__asm').lastChild, note: box.querySelector('.orbit-ring__note'),
      bars: Array.from(box.querySelectorAll('.orbit-ring__bars b')),
      tail: svg.querySelector('.orbit-ring__tail'), dot: svg.querySelector('.orbit-ring__dot'), knob: svg.querySelector('.orbit-ring__knob'), geo: geo,
      group: group, ringGeo: ringGeo, segs: segs, dots: dots, dotCount: M, disposables: disposables,
      center: new T.Vector3(c[0], .012, c[1]), samples: samples, dirs: dirs, screen: samples.map(function () { return [0, 0]; }),
      facts: facts, cur: -1, active: 0, last: null, started: null, switchAt: 0, settled: true, hover: false,
      front: samples.map(function () { return 0; }), side: 1, cap: 9, ls: 2, planned: false, replan: false,
      barX: [], barDY: 0, boxLeft: 0, boxBottom: 0, dotShown: false, growAt: 0,
      shape: shape, G: null, lastAngle: null, moveFor: 650, angle: 0, angleFrom: 0, angleTo: 0, moveAt: -1e9, camDir: [0, 1], P: [0, 0], pt: new T.Vector3(),
      projected: new T.Vector3(), cam: new T.Vector3() };
    function hold(on) { if (hud && hud.ring) hud.hover = on; }
    [box, hit].forEach(function (el) {
      el.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') hold(true); });
      el.addEventListener('pointerleave', function () { hold(false); });
      el.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    });
    box.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!hud || !hud.ring || hud.cur < 0) return;
      var bar = e.target.closest('.orbit-ring__bars i');
      var to = bar ? Array.prototype.indexOf.call(bar.parentNode.children, bar) : hud.cur + 1;
      showFact(to, performance.now());
    });
    sceneEl.append(layer);
    sizeRing();
    if (document.fonts) document.fonts.load('600 12px "JetBrains Mono"').then(function () { if (hud && hud.ring) sizeRing(); });
    return true;
  }
  function projectRing(local, out) {
    var p = hud.projected.copy(local);
    buildingsRoot.localToWorld(p).project(bigCamera);
    out[0] = (p.x + 1) * mainSize[0] / 2; out[1] = (1 - p.y) * mainSize[1] / 2;
    return out;
  }
  // Точки кольца на экране и какой стороной каждая повёрнута к камере (front > 0 — передняя половина кольца).
  function ringScreen() {
    var h = hud, cam = buildingsRoot.worldToLocal(h.cam.copy(bigCamera.position));
    var cx = cam.x - h.center.x, cz = cam.z - h.center.z, cl = Math.hypot(cx, cz) || 1;
    cx /= cl; cz /= cl; h.camDir[0] = cx; h.camDir[1] = cz;
    h.samples.forEach(function (s, i) { projectRing(s, h.screen[i]); h.front[i] = h.dirs[i][0] * cx + h.dirs[i][1] * cz; });
  }
  function ringPoint(angle, out) {
    var h = hud;
    var s = (angle / (2 * Math.PI)) % 1, q = h.shape.at(s < 0 ? s + 1 : s, 0, mapRadius - 4 / view.px);
    h.pt.set(h.center.x + q[0], h.center.y, h.center.z + q[1]);
    return projectRing(h.pt, out);
  }
  // Новое место линии на кольце для значения index — случайная точка кольца по всему кругу (за зданиями кольцо
  // видно бледно). Отбрасываем только точки прямо под полоской этого значения (линия стала бы вертикальной и слово
  // перевернулось бы на ходу), точку на плашке с координатами и слишком короткую для слова линию.
  // Берём точку подальше от нынешней и от прошлой, чтобы линия заметно переезжала и не ходила туда-обратно.
  // Вероятность точки — по длине её участка кольца на экране: иначе места копились бы у левого и правого края овала.
  function pickSpot(index) {
    var h = hud, f = h.facts[index], bar = h.barX[index], x0 = h.boxLeft + bar[0], x1 = x0 + bar[1], y = h.boxBottom - h.barDY;
    var n = h.samples.length, ok = [], far = [];
    for (var i = 0; i < n; i++) {
      var p = h.screen[i];
      if (p[1] - y < 40 || (x0 - 10 - p[0]) * (x1 + 10 - p[0]) <= 0) continue;
      if (h.G && Math.hypot(p[0] - h.G[0], p[1] - h.G[1]) < 30) continue;
      var good = [x0, x1].every(function (x) {
        var ang = Math.atan2(p[1] - y, Math.abs(x - p[0])) * 180 / Math.PI;
        return ang >= 15 && ang <= 86 && Math.hypot(x - p[0], p[1] - y) >= f.len + 2 * RING_GAP + 24;
      });
      if (!good) continue;
      var a = i / n * Math.PI * 2, q = h.screen[(i + 1) % n], spot = { a: a, w: Math.hypot(q[0] - p[0], q[1] - p[1]) };
      var away = function (b) { return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) > .7; };
      ok.push(spot);
      if (away(h.angle) && (h.lastAngle == null || away(h.lastAngle))) far.push(spot);
    }
    var list = far.length ? far : ok;
    if (!list.length) return h.angle;
    var sum = list.reduce(function (t, x) { return t + x.w; }, 0), r = Math.random() * sum;
    for (var j = 0; j < list.length - 1 && r > list[j].w; j++) r -= list[j].w;
    h.lastAngle = h.angle;
    return list[j].a;
  }
  // Окошко стоит над макетом, на тёмном фоне. Линия к кольцу прицеплена к полоскам хода в окошке: её верхний
  // конец едет вместе с красным заполнением слева направо (drawRing). Место окошка подбираем так, чтобы на всём
  // ходу линия шла наискосок (30–70°) и не переходила через вертикаль. Слово стоит в середине линии, в её разрыве.
  function sizeRing() {
    var h = hud, mobile = !view.cut, st = h.box.style;
    h.svg.setAttribute('viewBox', '0 0 ' + mainSize.join(' '));
    var maxW = mobile ? 200 : 236;
    // размер окошка — по самому длинному значению: окошко не прыгает от шага к шагу и не наезжает на макет.
    // Длинное значение в одну строку («не предоставляется») раздвигает окошко шире обычного.
    // Если окошко с длинной подписью не помещается над макетом (телефон, жильё в Свияжске — 4 строки), оно поднялось бы
    // на строку «Объект на сфере»: тогда пробуем окошко шире, до 270 px, — подпись встаёт в 3 строки.
    var rx = mapRadius * view.px, ry = rx * Math.sin(VIEW.elevation), cy = mainSize[1] / 2 + view.y, top = mobile ? -10 : 14;
    var was = [h.value.dataset.value, h.note.textContent, h.note.hidden], cs = getComputedStyle(h.box), valueW = 0;
    st.width = ''; st.maxWidth = 'none';
    h.facts.forEach(function (f) { h.value.dataset.value = f.value; valueW = Math.max(valueW, h.value.scrollWidth); });
    valueW = Math.ceil(valueW + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight));
    var fs = parseFloat(getComputedStyle(h.word).fontSize) || 12.5;
    h.cap = .73 * fs; h.ls = .16 * fs;
    h.facts.forEach(function (f) { h.wordDone.textContent = f.word; h.wordCipher.textContent = ''; f.len = h.word.getComputedTextLength(); });
    if (h.cur >= 0) h.wordDone.textContent = h.facts[h.cur].word;
    var longest = Math.max.apply(null, h.facts.map(function (f) { return f.len; }));
    function rimTop(x) { var u = (x - view.x) / rx; return Math.abs(u) >= 1 ? Infinity : cy - ry * Math.sqrt(1 - u * u); }
    function rimOver(l, r) { return l <= view.x && view.x <= r ? cy - ry : Math.min(rimTop(l), rimTop(r)); }
    var lo = view.cut ? view.cut.extension + 16 : 8, hi = mainSize[0] - 8;   // top: на телефоне окошко может подняться над сценой
    // окошко не заходит на крестик закрытия (на телефоне высокое окошко поднимается к нему)
    var sr = sceneEl.getBoundingClientRect(), xr = closeButton.getBoundingClientRect();
    var X = [xr.left - sr.left - 6, xr.top - sr.top - 6, xr.right - sr.left + 6, xr.bottom - sr.top + 6];
    var Lmin = longest + 2 * RING_GAP + 2 * (mobile ? 16 : 24);
    ringScreen();
    function layout(limit) {
      var boxH = 0, boxW = 0, best = null;
      st.width = ''; st.maxWidth = Math.max(limit, valueW) + 'px';
      h.facts.forEach(function (f) { h.value.dataset.value = f.value; h.note.textContent = f.note; h.note.hidden = !f.note; boxH = Math.max(boxH, h.box.offsetHeight); boxW = Math.max(boxW, h.box.offsetWidth); });
      h.value.dataset.value = was[0] || ''; h.note.textContent = was[1]; h.note.hidden = was[2];
      st.width = boxW + 'px';
      // где полоски хода внутри окошка: x от левого края, середина по высоте — от нижнего края
      h.barX = h.bars.map(function (b) { return [b.parentNode.offsetLeft, b.parentNode.offsetWidth]; });
      var i0 = h.bars[0].parentNode;
      h.barDY = h.box.offsetHeight - (i0.offsetTop + i0.offsetHeight / 2);
      var b0 = h.barX[0][0], b1 = h.barX[h.barX.length - 1][0] + h.barX[h.barX.length - 1][1], bm = (b0 + b1) / 2;
      [1, -1].forEach(function (side) {
        for (var deg = 35; deg <= 75; deg += 5) for (var i = 0; i < h.screen.length; i += 2) {
          // перебираем точки видимой части кольца и наклон линии к середине полосок
          if (h.front[i] < -.25) continue;
          var a = deg * Math.PI / 180, d = [side * Math.cos(a), -Math.sin(a)], P = h.screen[i], L = Lmin, A, left;
          for (;; L += 4) {   // A — середина полосок; удлиняем линию, пока окошко не поднимется над дальним краем круга
            A = [P[0] + d[0] * L, P[1] + d[1] * L];
            left = Math.min(Math.max(A[0] - bm, lo), hi - boxW);
            if (A[1] + h.barDY <= rimOver(left, left + boxW) - 10 || L > 1200) break;
          }
          var pen = 0;
          [left + b0, left + b1].forEach(function (x) {   // наклон линии в начале и в конце хода
            var ang = Math.atan2(P[1] - A[1], Math.abs(x - P[0])) * 180 / Math.PI;
            pen += 3 * (Math.max(0, ang - 70) + Math.max(0, 30 - ang));
          });
          if ((left + b0 - P[0]) * (left + b1 - P[0]) < 0) pen += 400;   // через вертикаль слово перевернулось бы
          var rise = Math.max(0, top - (A[1] + h.barDY - boxH)), over = rise + Math.max(0, lo - left);
          var ow = Math.min(left + boxW, X[2]) - Math.max(left, X[0]), oh = Math.min(A[1] + h.barDY, X[3]) - Math.max(A[1] + h.barDY - boxH, X[1]);
          if (ow > 0 && oh > 0) over += 3 * Math.min(ow, oh);
          var score = 4 * over + pen + .5 * Math.abs(deg - 50) + (side > 0 ? 0 : 4) + .04 * L;
          if (!best || score < best.score) best = { score: score, side: side, A: A, i: i, left: left, rise: rise };
        }
      });
      return best;
    }
    var best = layout(maxW), wide = Math.min(mainSize[0] - 16, 270);
    if (best && best.rise > 0 && wide > maxW) {
      var wider = layout(wide);
      if (wider && wider.rise < best.rise) best = wider; else best = layout(maxW);
    }
    if (best) {
      h.side = best.side; h.boxLeft = best.left; h.boxBottom = best.A[1] + h.barDY;
      h.angle = h.angleFrom = h.angleTo = best.i / h.samples.length * Math.PI * 2; h.moveAt = -1e9;
      st.top = 'auto'; st.right = 'auto';
      st.left = h.boxLeft.toFixed(1) + 'px'; st.bottom = (mainSize[1] - h.boxBottom).toFixed(1) + 'px';
    }
    // координаты — на белой плашке, чтобы читались и на земле, и на крышах
    var gt = h.geo.querySelector('text'), gr = h.geo.querySelector('rect'), gw = gt.getComputedTextLength();
    gt.setAttribute('x', '0'); gt.setAttribute('y', '17.5');
    gr.setAttribute('x', (-gw / 2 - 6).toFixed(1)); gr.setAttribute('y', '8'); gr.setAttribute('width', (gw + 12).toFixed(1)); gr.setAttribute('height', '14');
    dirty = true;
  }
  function showFact(index, now) {
    var h = hud, n = h.facts.length, f, first = h.cur < 0;
    h.cur = ((index % n) + n) % n; h.active = 0; h.switchAt = now; h.settled = false;
    if (first) h.growAt = now;
    else {   // линия переезжает к новому месту по короткой дуге кольца
      var from = h.angle, to = pickSpot(h.cur), d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
      h.angleFrom = from; h.angleTo = from + d; h.moveAt = now;
      h.moveFor = Math.min(1100, 450 + 400 * Math.abs(d) / Math.PI);   // длинная дуга — чуть дольше
    }
    f = h.facts[h.cur];
    h.value.dataset.value = f.value;
    h.note.textContent = f.note; h.note.hidden = !f.note;
    h.box.style.visibility = h.knob.style.visibility = 'visible';
    dirty = true;
  }
  function drawRing(now) {
    var h = hud;
    if (h.started === null) { h.started = now; h.last = now; }
    var t = reduced ? 1e9 : now - h.started;
    // кольцо прочерчивается за 0,7 с, за ним появляется пунктир из точек
    var k = Math.min(1, t / 700), eased = 1 - Math.pow(1 - k, 3);
    h.ringGeo.setDrawRange(0, 6 * Math.round(h.segs * eased));
    h.dots.count = Math.round(h.dotCount * T.MathUtils.clamp((t - 250) / 800, 0, 1));
    if (k < 1 || h.dots.count < h.dotCount) dirty = true;
    // место окошка выбираем, когда камера встала (VIEW.end), и заново — после поворота макета рукой
    if ((!h.planned && view.age >= VIEW.end) || (h.replan && !drag)) { h.planned = true; h.replan = false; sizeRing(); }
    ringScreen();
    var G = null, gx = -Infinity;
    h.screen.forEach(function (p, i) { if (h.front[i] > .2 && p[1] > gx) { gx = p[1]; G = p; } });
    h.G = G;
    if (G) {
      h.geo.setAttribute('transform', 'translate(' + G[0].toFixed(1) + ' ' + G[1].toFixed(1) + ')');
      h.geo.style.opacity = T.MathUtils.clamp((t - 700) / 500, 0, 1);
    }
    if (t < 600 || !h.planned) return;
    if (h.cur < 0) showFact(0, now);
    var dt = now - h.last; h.last = now;
    if (!(h.hover || !rotating || drag || reduced)) h.active += dt;
    var f = h.facts[h.cur], dur = ringDuration(f);
    if (h.active >= dur) { showFact(h.cur + 1, now); f = h.facts[h.cur]; dur = ringDuration(f); }
    h.bars.forEach(function (bar, i) { bar.style.transform = 'scaleX(' + (i < h.cur ? 1 : i > h.cur ? 0 : Math.min(1, h.active / dur)).toFixed(3) + ')'; });
    // точка на кольце: при смене значения едет по дуге к новому месту (0,45–1,1 с)
    var mv = reduced ? 1 : T.MathUtils.clamp((now - h.moveAt) / h.moveFor, 0, 1), me = mv < .5 ? 4 * mv * mv * mv : 1 - Math.pow(2 - 2 * mv, 3) / 2;
    h.angle = h.angleFrom + (h.angleTo - h.angleFrom) * me;
    var P = ringPoint(h.angle, h.P);
    // одна прямая от края красного заполнения полосок до кольца
    var bar = h.barX[h.cur], A = [h.boxLeft + bar[0] + bar[1] * Math.min(1, h.active / dur), h.boxBottom - h.barDY];
    var ux = P[0] - A[0], uy = P[1] - A[1], L = Math.hypot(ux, uy) || 1;
    ux /= L; uy /= L;
    var age = reduced ? 1e9 : now - h.switchAt, frame = Math.floor(age / 48);
    var grow = reduced ? 1 : 1 - Math.pow(1 - T.MathUtils.clamp((now - h.growAt) / 320, 0, 1), 2);   // прочерчивается один раз
    // пока точка едет, слова нет и линия сплошная; слово собирается в середине, когда точка доехала
    var moving = mv < 1, show = moving ? 'hidden' : 'visible';
    if (h.word.style.visibility !== show) h.word.style.visibility = h.plate.style.visibility = show;
    var mid = L / 2, half = moving ? 0 : f.len / 2 + RING_GAP, end = L * grow;
    function at(s) { return (A[0] + ux * s).toFixed(1) + ' ' + (A[1] + uy * s).toFixed(1); }
    h.tail.setAttribute('d', 'M' + at(0) + ' L' + at(Math.max(0, Math.min(end, mid - half))) + (end > mid + half ? ' M' + at(mid + half) + ' L' + at(end) : ''));
    h.dot.setAttribute('transform', 'translate(' + P[0].toFixed(1) + ' ' + P[1].toFixed(1) + ')');
    h.knob.setAttribute('transform', 'translate(' + A[0].toFixed(1) + ' ' + A[1].toFixed(1) + ')');
    if (!h.dotShown && end >= L) { h.dotShown = true; h.dot.style.visibility = 'visible'; }   // точка на кольце — когда линия до неё дошла
    // слово — в середине линии, в разрыве, повёрнуто вдоль неё и читается слева направо. Под словом тёмная
    // плашка цвета фона: на тёмном фоне её не видно, а на крышах и земле слово по-прежнему читается
    var wx = ux, wy = uy;
    if (wx < 0 || (wx === 0 && wy > 0)) { wx = -wx; wy = -wy; }
    var M = [A[0] + ux * mid, A[1] + uy * mid], w2 = f.len / 2 + 6, c2 = h.cap / 2 + 9, pw = (f.len - h.ls) / 2 + 10, ph = h.cap / 2 + 7;
    var wordAt = 'translate(' + M[0].toFixed(1) + ' ' + M[1].toFixed(1) + ') rotate(' + (Math.atan2(wy, wx) * 180 / Math.PI).toFixed(2) + ')';
    h.word.setAttribute('transform', wordAt); h.plate.setAttribute('transform', wordAt);
    h.plate.setAttribute('x', (-pw).toFixed(1)); h.plate.setAttribute('y', (-ph).toFixed(1));
    h.plate.setAttribute('width', (2 * pw).toFixed(1)); h.plate.setAttribute('height', (2 * ph).toFixed(1));
    h.word.setAttribute('x', (h.ls / 2 - f.len / 2).toFixed(1)); h.word.setAttribute('y', (h.cap / 2).toFixed(1));
    h.hit.setAttribute('points', [[-w2, -c2], [w2, -c2], [w2, c2], [-w2, c2]].map(function (q) {
      return (M[0] + wx * q[0] - wy * q[1]).toFixed(1) + ',' + (M[1] + wy * q[0] + wx * q[1]).toFixed(1);
    }).join(' '));
    if (h.settled) return;
    // смена значения: слово и число собираются из случайных знаков, подпись проявляется
    var wp = T.MathUtils.clamp((age - (h.moveAt === h.switchAt ? h.moveFor : 60)) / 420, 0, 1), wn = Math.floor(wp * f.word.length);
    h.wordDone.textContent = f.word.slice(0, wn); h.wordCipher.textContent = ringCipher(f.word, wn, frame);
    var vp = T.MathUtils.clamp((age - 140) / 420, 0, 1), vn = Math.floor(vp * f.value.length);
    h.valueDone.textContent = f.value.slice(0, vn); h.valueCipher.textContent = ringCipher(f.value, vn, frame);
    h.note.style.opacity = T.MathUtils.clamp((age - 260) / 260, 0, 1).toFixed(2);
    h.settled = wp === 1 && vp === 1 && age > 520;
  }
  function removeHud() {
    if (!hud) return;
    if (hud.ring) {
      if (hud.group.parent) hud.group.parent.remove(hud.group);
      if (hud.dots.dispose) hud.dots.dispose(); hud.disposables.forEach(function (x) { x.dispose(); });
    } else hudBoxObserver.disconnect();
    hud.layer.remove(); hud = null;
  }
  function aimCamera(angle, elevation) {
    var orbitRadius = VIEW.distance * Math.cos(elevation);
    bigCamera.position.set(Math.sin(angle) * orbitRadius, .08 + VIEW.distance * Math.sin(elevation), Math.cos(angle) * orbitRadius);
    bigCamera.lookAt(0, .08, 0);
  }
  function resizeMain() {
    var layout = info.parentElement, wide = !!bigScene && window.innerWidth >= 1050;
    dialog.classList.toggle('orbit-dialog--wide', wide);
    layout.style.removeProperty('--scene-width');
    if (!bigScene) return;
    var discRadius = Math.min(.4897 * sceneEl.clientHeight, .4013 * sceneEl.clientWidth) * (wide ? VIEW.size : 1);
    if (wide) {
      // Круг ставим сразу за текстом карточки, сцену сужаем до круга с подписями, чтобы всё окно было по центру.
      var contentRight = info.offsetWidth - parseFloat(getComputedStyle(info).paddingRight);
      var discX = contentRight + VIEW.text + VIEW.gap + discRadius - (sceneArea.offsetLeft - info.offsetLeft);
      var sceneWidth = Math.ceil(discX + Math.max(discRadius + 24, discRadius * .66 + VIEW.labels));
      if (sceneWidth < sceneEl.clientWidth) layout.style.setProperty('--scene-width', sceneWidth + 'px');
    }
    var w = Math.max(1, Math.round(sceneEl.clientWidth)), h = Math.max(1, Math.round(sceneEl.clientHeight));
    if (mainSize[0] !== w || mainSize[1] !== h) {
      mainSize = [w, h]; bigRenderer.setSize(w, h, false);
    }
    dirty = true;
    view.px = discRadius / mapRadius;
    view.x = wide ? discX : w / 2;
    view.y = window.innerWidth <= 760 ? h * .07 : 0;   // на телефоне над кругом нужно место для должностей
    view.halfW = w / 2 / view.px;
    view.halfH = h / 2 / view.px;
    view.drop = view.y / view.px;
    view.shift = (w / 2 - view.x) / view.px;
    bigCamera.top = view.halfH + view.drop; bigCamera.bottom = -view.halfH + view.drop;
    bigCamera.left = -view.halfW + view.shift; bigCamera.right = view.halfW + view.shift;
    bigCamera.zoom = 1;
    bigCamera.updateProjectionMatrix();
    fitPanel(wide, h);
    sizeHud();
  }
  function stopAnimations() { animations.forEach(function (a) { a.cancel(); }); animations = []; }
  function animate(el, frames, options) { var a = el.animate(frames, Object.assign({ fill: 'forwards', easing: 'cubic-bezier(.22,.75,.15,1)' }, options)); animations.push(a); return a; }
  function sourceTransform() {
    var from = sphereEl.getBoundingClientRect(), to = sceneEl.getBoundingClientRect();
    var scale = Math.max(.2, Math.min(.82, from.width / to.width * .78));
    return 'translate3d(' + (from.left + from.width / 2 - to.left - to.width / 2).toFixed(2) + 'px,' + (from.top + from.height / 2 - to.top - to.height / 2).toFixed(2) + 'px,0) scale(' + scale.toFixed(4) + ')';
  }
  function markerTransform() {
    var to = sceneEl.getBoundingClientRect();
    var scale = markerOrigin.diameter / (2 * mapRadius * view.px * VIEW.zoomFrom);
    // в начале полёта с точкой сферы совпадает центр круга, а он не в середине сцены
    var x = markerOrigin.x - to.left - to.width / 2 - (view.x - mainSize[0] / 2) * scale;
    var y = markerOrigin.y - to.top - to.height / 2 - view.y * scale;
    return 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + scale + ')';
  }
  function animateMap(frames, duration) {
    var timing = {duration: duration};
    var markerMotion = markerOrigin && !reduced;
    // With equally spaced x handles this is the same smoothstep as the 3D pose.
    if (markerMotion) timing.easing = 'cubic-bezier(.333333,0,.666667,1)';
    var animation = animate(sceneEl, frames, timing);
    if (markerMotion) transition.clock = animation;
    return animation.finished;
  }
  // Карточка слева от круга: сдвигаем её к центру макета и задаём, насколько она его обхватывает.
  function fitPanel(wide, h) {
    view.cut = null; view.cutKey = '';
    info.classList.toggle('has-map-cutout', wide);
    if (!wide) return;
    // Отступ примечания зависит от ширины карточки. Если строка перенеслась, сцена сдвинулась: считаем ещё раз.
    for (var pass = 0; pass < 3; pass++) {
      var before = sceneArea.offsetHeight;
      placePanel(h);
      if (sceneArea.offsetHeight === before) break;
    }
  }
  function placePanel(h) {
    var faceY = h / 2 + .08 * Math.cos(VIEW.elevation) * view.px, drop = .23 * Math.cos(VIEW.elevation) * view.px;
    info.style.setProperty('--map-face-height', (2 * mapRadius * view.px * Math.sin(VIEW.elevation) + 90).toFixed(1) + 'px');
    info.style.setProperty('--map-panel-shift', '0px');
    // Карточка стоит по центру круга, но не выше строки «Объект на сфере / …».
    var shift = Math.max(sceneEl.offsetTop + faceY + drop / 2 - sceneArea.offsetHeight / 2, 64 - info.offsetTop);
    info.style.setProperty('--map-panel-shift', shift.toFixed(1) + 'px');
    var x = sceneArea.offsetLeft + sceneEl.offsetLeft + view.x - info.offsetLeft;
    var y = sceneArea.offsetTop + sceneEl.offsetTop + h / 2 - info.offsetTop;
    var outline = modelOutline(1, 1, x, y);
    var left = Math.min.apply(null, outline.map(function (p) { return p[0]; }));
    var low = 1, high = x - left;
    for (var i = 0; i < 24; i++) {
      var depth = (low + high) / 2, ends = outlineAt(outline, left + depth);
      if (ends && depth / (ends[1] - ends[0]) < VIEW.notch) low = depth; else high = depth;
    }
    var extension = Math.round(left + low - info.offsetWidth);
    info.style.setProperty('--map-panel-extension', extension + 'px');
    sceneArea.style.setProperty('--map-panel-extension', extension + 'px');
    // Со старой версией стилей карточка рисуется по этим значениям: без них её белый фон пропадал.
    var cutRadius = mapRadius * view.px + VIEW.gap;
    info.style.setProperty('--map-cut-x', x.toFixed(1) + 'px');
    info.style.setProperty('--map-cut-rx', cutRadius.toFixed(1) + 'px');
    info.style.setProperty('--map-cut-ry', (mapRadius * view.px * Math.sin(VIEW.elevation) + VIEW.gap).toFixed(1) + 'px');
    view.cut = {
      right: info.offsetWidth + extension, height: info.offsetHeight, area: sceneArea.offsetHeight,
      x: x, y: y, extension: extension
    };
  }
  // Силуэт макета — верхняя грань, стенка и нижняя грань плиты. Контур отступает от него на VIEW.gap по нормали.
  function modelOutline(zoom, rise, x, y) {
    var k = view.px * zoom, sin = Math.sin(VIEW.elevation), cos = Math.cos(VIEW.elevation);
    var faceY = y + .08 * cos * k;
    var faces = [{ y: faceY, r: mapRadius * k }, { y: faceY + (.01 + .22 * rise) * cos * k, r: (mapRadius - .025 * rise) * k }];
    var points = [], steps = 120;
    for (var i = 0; i <= steps; i++) {
      var angle = -Math.PI / 2 - Math.PI * i / steps, nx = Math.cos(angle), ny = Math.sin(angle), best = null;
      faces.forEach(function (face) {
        var a = face.r, b = face.r * sin, s = Math.sqrt(a * a * nx * nx + b * b * ny * ny), reach = ny * face.y + s;
        if (!best || reach > best.reach) best = { reach: reach, x: x + a * a * nx / s + VIEW.gap * nx, y: face.y + b * b * ny / s + VIEW.gap * ny };
      });
      points.push([best.x, best.y]);
    }
    return points;
  }
  // Где контур пересекает вертикальный край карточки: верх и низ выреза.
  function outlineAt(points, edge) {
    var first = points.findIndex(function (p) { return p[0] < edge; });
    var last = points.length - 1;
    while (last > first && points[last][0] >= edge) last--;
    if (first < 1 || last >= points.length - 1) return null;
    function meet(out, inn) { return out[1] + (inn[1] - out[1]) * (edge - out[0]) / (inn[0] - out[0]); }
    return [meet(points[first - 1], points[first]), meet(points[last + 1], points[last]), first, last];
  }
  function drawCutout(zoom, rise) {
    var cut = view.cut, key = zoom.toFixed(4) + '|' + rise.toFixed(3);
    if (!cut || key === view.cutKey) return;
    view.cutKey = key;
    var points = modelOutline(zoom, rise, cut.x, cut.y), ends = outlineAt(points, cut.right);
    if (!ends) { info.style.removeProperty('--map-cut-path'); return; }
    function f(n) { return n.toFixed(1); }
    var path = 'M-20 -20H' + f(cut.right) + 'V' + f(ends[0]) + 'L'
      + points.slice(ends[2], ends[3] + 1).map(function (p) { return f(p[0]) + ' ' + f(p[1]); }).join('L')
      + 'L' + f(cut.right) + ' ' + f(ends[1]) + 'V' + f(cut.height + 900) + 'H-20Z';
    info.style.setProperty('--map-cut-path', 'path("' + path + '")');
  }
  function poseMap() {
    var fromMarker = markerOrigin && !reduced;
    var age = reduced ? VIEW.end : view.age;
    // При закрытии те же величины возвращаются к плоской карте вместе с полётом диска.
    var back = fromMarker || state === 'closing' || view.folding ? T.MathUtils.smoothstep(modelProgress, .3, 1) : 1;
    var rise = VIEW.rise((age - VIEW.riseAt) / VIEW.riseFor) * (reduced ? 1 : back);
    var zoom = VIEW.move((age - VIEW.zoomAt) / VIEW.zoomFor) * (reduced ? 1 : modelProgress);
    var blend = fromMarker ? T.MathUtils.smootherstep(modelProgress, .04, .95) : 1;

    buildingsRoot.scale.y = Math.max(VIEW.flat, rise);
    // На плоской карте навесы торчали бы зубцами по краю склада: проявляем их по мере роста стен.
    var facade = T.MathUtils.smoothstep(rise, .12, .55);
    view.facade.forEach(function (node) { node.visible = facade > 0; node.material.opacity = facade; });
    view.plate.visible = rise > .004;
    view.plate.scale.y = Math.max(.001, rise);
    view.plate.position.y = -.01 - .11 * rise;
    markerSurface.material.opacity = 1 - blend;
    markerSurface.visible = blend < 1;
    markerRim.surface.lerpColors(markerRim.red, markerRim.light, blend);

    var scale = T.MathUtils.lerp(VIEW.zoomFrom, 1, zoom);
    bigCamera.zoom = scale;
    // центр круга остаётся на месте, пока круг растёт
    bigCamera.left = -view.halfW + view.shift / scale; bigCamera.right = view.halfW + view.shift / scale;
    bigCamera.top = view.halfH + view.drop / scale; bigCamera.bottom = -view.halfH + view.drop / scale;
    bigCamera.updateProjectionMatrix();
    if (state !== 'closing') drawCutout(scale, rise);
    // Разгоняется время покачивания, а не размах: скорость растёт до обычной и не превышает её.
    var start = Math.min(1, view.swing / 1.4), swingTime = start < 1 ? 1.4 * (start * start * start - start * start * start * start / 2) : view.swing - .7;
    var swing = VIEW.swing * Math.sin(swingTime * 2 * Math.PI / VIEW.swingPeriod);
    aimCamera(turn - swing + VIEW.orbit * (1 - VIEW.move(age / VIEW.orbitFor)) + (fromMarker ? VIEW.tiltSpin * (1 - modelProgress) : 0),
      fromMarker ? T.MathUtils.lerp(Math.PI / 2 - .002, VIEW.elevation, modelProgress) : VIEW.elevation);
  }
  function startGrowth() {
    removeHud();
    view.age = reduced ? VIEW.end : 0; view.swing = 0; view.grownAt = null;
    turn = VIEW.home;
    dirty = true; bigRenderer.shadowMap.needsUpdate = true;
  }
  function growing() { return !!view && view.age < VIEW.end; }
  function isolate(on) {
    if (on) { background = Array.from(document.body.children).filter(function (el) { return el !== overlay && !/^(SCRIPT|STYLE|LINK)$/.test(el.tagName); }).map(function (el) { var entry = { el: el, inert: el.inert }; el.inert = true; return entry; }); }
    else { background.forEach(function (entry) { entry.el.inert = entry.inert; }); background = []; }
  }
  function open() {
    if (!object || openingData || state === 'opening' || state === 'overview') return;
    if (state === 'closing') { showOverview(); return; }
    var selected = object;
    var request = loadData(); openingData = request;
    request.then(function (data) {
      if (disposed || openingData !== request || selected !== object) return;
      openingData = null;
      buildOverview(data);
      renderInformation(data && data.warehouses[data.selectedWarehouse]);
      showOverview();
    });
  }
  function showOverview() {
    pendingCalculation = false;
    var reversing = state === 'closing', sceneFrom = reversing ? getComputedStyle(sceneEl).transform : null, sceneAlpha = reversing ? getComputedStyle(sceneEl).opacity : '0';
    var shadeFrom = reversing ? getComputedStyle(shade).opacity : '0', infoFrom = reversing ? getComputedStyle(info).opacity : '0';
    stopAnimations(); var token = ++serial;
    if (!reversing) {
      api = AS.heroSphere;
      markerOrigin = markerSurface && !reduced && api && api.markerInViewport ? api.markerInViewport() : null;
      lastFocus = document.activeElement; previousOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
      document.documentElement.classList.add('orbit-document-lock'); dirty = true;
      if (AS.lenis) { lenisWasStopped = AS.lenis.isStopped; AS.lenis.stop(); }
      if (api) { sphereWasPaused = api.paused; api.setPaused(true); }
      if (api && api.state) { sphereWasVisible = api.state.visible; api.state.visible = false; }
      isolate(true); modelProgress = 0;
      if (bigScene) { startGrowth(); compileOverview(); }
    }
    overlay.hidden = false; state = 'opening'; document.body.classList.add('orbit-showing');
    sceneArea.hidden = !bigScene; dialog.classList.toggle('orbit-dialog--flat', !bigScene);
    dialog.classList.toggle('orbit-dialog--3d', !!bigScene);
    if (!bigScene) info.classList.remove('has-map-cutout');
    resizeMain();
    if (markerOrigin && !reversing) {
      poseMap();
      bigRenderer.render(bigScene, bigCamera);
    }
    var duration = reduced || !bigScene ? 140 : 1250;
    transition = { start: performance.now(), duration: duration, from: modelProgress, to: 1 };
    animate(shade, [{ opacity: shadeFrom }, { opacity: 1 }], { duration: reduced ? 140 : 950 });
    animate(info, [{ opacity: infoFrom, transform: reduced ? 'none' : 'translateY(20px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: duration === 140 ? 140 : 620, delay: duration === 140 || reversing ? 0 : 600 });
    [controls, sceneNote, closeButton, overlay.querySelector('.orbit-back')].forEach(function (el) { animate(el, [{ opacity: 0 }, { opacity: 1 }], { duration: duration === 140 ? 140 : 500, delay: duration === 140 ? 0 : 670 }); });
    var sceneFrames = duration === 140 ? [{ opacity: sceneAlpha, transform: 'none' }, { opacity: 1, transform: 'none' }]
      : [{ opacity: sceneAlpha, transform: sceneFrom || sourceTransform() }, { opacity: 1, transform: 'translate3d(0,0,0) scale(1)' }];
    if (markerOrigin && !reduced) {
      sceneFrames = [
        { opacity: reversing ? sceneAlpha : 1, transform: sceneFrom || markerTransform() },
        { opacity: 1, transform: 'translate3d(0,0,0) scale(1)' }
      ];
    }
    animateMap(sceneFrames, duration).then(function () { if (token !== serial) return; state = 'overview'; modelProgress = 1; transition = null; if (view) view.folding = false; if (bigScene) bigRenderer.shadowMap.needsUpdate = true; }).catch(function () {});
    dialog.focus({ preventScroll: true });
  }
  function close() {
    if (state === 'card' || state === 'closing') return;
    removeHud();
    if (mapsMenu) mapsMenu.close();
    if (drag && sceneEl.hasPointerCapture(drag.id)) sceneEl.releasePointerCapture(drag.id);
    drag = null;
    var from = getComputedStyle(sceneEl).transform, sceneAlpha = getComputedStyle(sceneEl).opacity, alpha = getComputedStyle(shade).opacity, infoAlpha = getComputedStyle(info).opacity;
    stopAnimations(); var token = ++serial; state = 'closing';
    if (view) view.folding = true;
    var returningToMarker = !!markerOrigin && !reduced;
    var duration = reduced || !bigScene ? 100 : returningToMarker ? 850 : 700;
    transition = { start: performance.now(), duration: duration, from: modelProgress, to: 0 };
    animate(info, [{ opacity: infoAlpha, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(12px)' }], { duration: reduced ? 100 : 220 });
    [controls, sceneNote, closeButton, overlay.querySelector('.orbit-back')].forEach(function (el) { animate(el, [{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], { duration: 160 }); });
    animate(shade, [{ opacity: alpha }, { opacity: 0 }], { duration: duration, delay: 0 });
    var destination = duration === 100 ? from : returningToMarker ? markerTransform() : sourceTransform();
    // The solid red disk takes the place of the sphere marker until the overlay closes.
    var sceneFrames = [{ opacity: sceneAlpha, transform: from }, { opacity: returningToMarker ? sceneAlpha : 0, transform: destination }];
    animateMap(sceneFrames, duration).then(function () {
      if (token !== serial) return;
      overlay.hidden = true; state = 'card'; transition = null; markerOrigin = null; document.body.classList.remove('orbit-showing');
      document.body.style.overflow = previousOverflow; document.documentElement.classList.remove('orbit-document-lock'); isolate(false); if (AS.lenis && !lenisWasStopped) AS.lenis.start();
      if (api && api.state) { api.state.visible = sphereWasVisible; api.last = 0; }
      if (api && !sphereWasPaused) api.setPaused(false);
      if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true }); stopAnimations();
      if (pendingCalculation) {
        pendingCalculation = false;
        var calculator = AS.CalcModal;
        var current = calculator.state().job.shifts;
        var durations = calculator.shiftCounts(object.id, {region:'',prof:'',sex:'',age:0});
        var shifts = durations.length ? Math.min(Math.max(current, durations[0]), durations[durations.length - 1]) : current;
        calculator.set({pick:object.id,region:'',prof:'',sex:'',age:0,shifts:shifts,auto:true,view:'calc'});
        document.querySelector('[data-cm-tab="job"]').click();
        document.querySelector('[data-calc-open]').click();
      }
    }).catch(function () {});
  }
  function setRotation(value) { rotating = !!value && !reduced; dirty = true; pauseButton.disabled = reduced; pauseButton.textContent = rotating ? 'Ⅱ' : '▷'; pauseButton.setAttribute('aria-pressed', String(!rotating)); pauseButton.setAttribute('aria-label', reduced ? 'Автовращение отключено настройкой уменьшения движения' : rotating ? 'Остановить вращение' : 'Продолжить вращение'); }
  closeButton.addEventListener('click', close);
  dialog.addEventListener('click', function (e) {
    if (e.target !== dialog && !e.target.classList.contains('orbit-layout')) return;
    var box = info.getBoundingClientRect(), right = box.right + (view && view.cut ? view.cut.extension : 0);
    if (e.clientX >= box.left && e.clientX <= right && e.clientY >= box.top && e.clientY <= box.bottom) return;   // белая полоса справа от текста
    close();
  });
  pauseButton.addEventListener('click', function () { if (!growing()) setRotation(!rotating); });
  // Пока макет растёт, он не поворачивается. Настоящий disabled сбрасывал бы фокус клавиатуры.
  function setBusy(on) {
    if (sceneArea.classList.contains('is-growing') === on) return;
    sceneArea.classList.toggle('is-growing', on);
    controls.querySelectorAll('button').forEach(function (button) { if (on) button.setAttribute('aria-disabled', 'true'); else button.removeAttribute('aria-disabled'); });
  }
  function stepRotation(screenDirection, step) {
    if (growing()) return;
    setRotation(false);
    turn -= screenDirection * step;
  }
  overlay.querySelector('[data-orbit-left]').addEventListener('click', function () { stepRotation(-1, .18); });
  overlay.querySelector('[data-orbit-right]').addEventListener('click', function () { stepRotation(1, .18); });
  sceneEl.addEventListener('pointerdown', function (e) {
    if (state !== 'overview' || drag || e.button !== 0 || growing()) return;
    sceneEl.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX };
  });
  sceneEl.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    var delta = e.clientX - drag.x;
    if (!delta) return;
    drag.x = e.clientX;
    // Orbiting the camera moves the front of the map in the opposite direction.
    turn -= delta * .005;
    dirty = true;
  });
  function finishDrag(e) { if (drag && e.pointerId === drag.id) { drag = null; if (hud && hud.ring) hud.replan = true; } }
  sceneEl.addEventListener('pointerup', finishDrag);
  sceneEl.addEventListener('pointercancel', finishDrag);
  sceneEl.addEventListener('lostpointercapture', finishDrag);
  sceneEl.addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); stepRotation(e.key === 'ArrowLeft' ? -1 : 1, .16); } });
  function keys(e) {
    if (e.defaultPrevented || state === 'card') return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    var focusable = Array.from(dialog.querySelectorAll('button,a[href],[tabindex="0"]')).filter(function (el) { return !el.disabled && el.getClientRects().length; });
    var first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || document.activeElement === dialog)) { e.preventDefault(); first.focus(); }
  }
  document.addEventListener('keydown', keys);
  info.querySelector('.orbit-info__calculate').addEventListener('click', function () {
    if (!AS.CalcModal) return;
    pendingCalculation = true; close();
  });
  function preference() {
    reduced = mq.matches; setRotation(!reduced);
    if (reduced && view && state !== 'card') { view.age = VIEW.end; bigRenderer.shadowMap.needsUpdate = true; }
    if (reduced && markerOrigin && transition) animations.forEach(function (animation) { animation.finish(); });
  }
  mq.addEventListener('change', preference);
  // Логотип или шрифт догрузились, и карточка или примечание стали выше — вырез пересчитываем.
  var infoObserver = new ResizeObserver(function () {
    if (view && view.cut && !overlay.hidden && Math.max(Math.abs(info.offsetHeight - view.cut.height), Math.abs(sceneArea.offsetHeight - view.cut.area)) > 1) resizeMain();
  });
  infoObserver.observe(info); infoObserver.observe(sceneArea);
  function resize() { if (!overlay.hidden) resizeMain(); }
  addEventListener('resize', resize);
  function tick(now) {
    if (disposed) return; requestAnimationFrame(tick);
    var dt = lastFrame ? Math.min(.05, (now - lastFrame) / 1000) : 0; lastFrame = now;
    if (!object || document.hidden) return;
    if (state !== 'card') {
      if (!bigScene) return;
      var markerMotion = transition && transition.clock && !reduced;
      if (transition) {
        var elapsed = markerMotion ? transition.clock.currentTime || 0 : now - transition.start;
        var t = T.MathUtils.clamp(elapsed / transition.duration, 0, 1);
        var progress = t * t * (3 - 2 * t);
        modelProgress = T.MathUtils.lerp(transition.from, transition.to, progress);
      }
      var moving = state === 'overview' && growing();
      setBusy(!reduced && growing());
      if (moving) {
        view.age += dt * 1000;
        bigRenderer.shadowMap.needsUpdate = true;
      }
      // Покачивание подхватывает поворот ещё до конца роста, чтобы макет не замирал.
      if (state === 'overview' && rotating && !drag && view.age >= VIEW.hudAt) view.swing += dt;
      if (state === 'overview' && !hud && view.age >= VIEW.hudAt) openHud();
      poseMap();
      if (view.age >= VIEW.end && view.grownAt == null) view.grownAt = now;
      // Луч начинает первый проход от края крыши, когда рост закончился.
      var phase = view.grownAt == null ? 1 : ((now - view.grownAt) / 1000 % 6) / 6;
      sharedSweep.value = reduced || phase > .65 ? sweepFrom - 2 : sweepFrom + (sweepTo - sweepFrom) * phase / .65;
      if ((moving || transition || now - lastMain > 1000 / 40) && (!reduced || dirty || transition)) {
        if (transition && (!markerMotion || (modelProgress > .35 && now - lastShadow >= 1000 / 24))) {
          bigRenderer.shadowMap.needsUpdate = true;
          lastShadow = now;
        }
        bigRenderer.render(bigScene, bigCamera); drawHud(now); lastMain = now; dirty = false;
      }
    } else if (!noWebGL && card.classList.contains('is-details') && (!AS.heroSphere || !AS.heroSphere.state || AS.heroSphere.state.visible)) {
      if (!prefetched) prefetch();
    }
  }
  AS.ObjectOrbit = { select: select, open: open };
  setRotation(!reduced);
  requestAnimationFrame(tick);
  addEventListener('pagehide', function (event) {
    if (event.persisted) return;
    disposed = true; stopAnimations(); hudBoxObserver.disconnect(); infoObserver.disconnect(); document.removeEventListener('keydown', keys); mq.removeEventListener('change', preference); removeEventListener('resize', resize);
    release(mainResources, bigScene);
    if (bigRenderer) bigRenderer.dispose();
  });
})();

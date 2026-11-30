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
  var state = 'card', turn = 0, miniTurn = .55, rotating = !reduced, drag = null;
  var rotationSpeed = .07;
  var rotationDirection = 1;
  var lastFrame = 0, lastMini = 0, lastMain = 0, lastShadow = 0, disposed = false;
  var transition = null, animations = [], serial = 0, lastFocus = null, pendingCalculation = false;
  var previousOverflow = '', background = [], sphereWasVisible = true, sphereWasPaused = false, lenisWasStopped = false;
  var miniResources = [], mainResources = [], sharedSweep = { value: -10 }, sweepFrom = -5, sweepTo = 1;
  var modelProgress = 0, miniRenderer, bigRenderer, miniScene, bigScene, miniCamera, bigCamera;
  var buildingsRoot, mainSize = [0, 0], miniRendered = false, dirty = true;
  var markerOrigin = null, markerSurface = null, markerRim = null;
  var roofAnchors = null, hud = null;
  var viewDistance = 22, mapRadius = 0;
  var viewElevation = 39 * Math.PI / 180;
  var dataRequest = null, miniRequested = false, openingData = null, noWebGL = !T || !AS.ObjectOrbitScene;

  // Keep the fields consumed by Sphere.renderCard; only their presentation changes.
  card.classList.add('orbit-card', 'orbit-card--compact');
  var body = card.querySelector('.sc-body'), top = body.querySelector('.sc-top');
  var stats = body.querySelector('.sc-stats'), jobs = body.querySelector('.sc-line');
  var hostel = body.querySelectorAll('.sc-line')[1];
  hostel.hidden = true;
  var row = document.createElement('div'); row.className = 'orbit-card__row';
  var mini = document.createElement('div'); mini.className = 'orbit-card__mini';
  mini.setAttribute('role', 'img');
  var summary = document.createElement('div'); summary.hidden = true; summary.appendChild(stats); summary.appendChild(jobs);
  row.appendChild(mini); row.appendChild(summary); top.after(row);
  var details = document.createElement('div'); details.className = 'orbit-card__details'; row.appendChild(details);
  var openButton = document.createElement('button'); openButton.type = 'button'; openButton.className = 'orbit-card__open';
  openButton.setAttribute('aria-haspopup', 'dialog');
  openButton.innerHTML = '<span class="orbit-model-entry__caption">Условия работы<i aria-hidden="true"></i></span>';
  var previewRoles = document.createElement('ul'); previewRoles.className = 'orbit-card__roles';
  previewRoles.setAttribute('aria-label', 'Должности');
  details.append(previewRoles, openButton);
  ['pointerdown', 'pointerup'].forEach(function (type) { openButton.addEventListener(type, function (event) { event.stopPropagation(); }); });
  openButton.addEventListener('click', function (event) { event.preventDefault(); event.stopPropagation(); open(); });

  var overlay = document.createElement('section'); overlay.className = 'orbit-overlay'; overlay.hidden = true;
  overlay.innerHTML = '<div class="orbit-shade"></div><div class="orbit-dialog" role="dialog" aria-modal="true" aria-labelledby="orbit-title" tabindex="-1">'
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
      ? 'Контуры по карте и спутниковому снимку. Дороги стилизованы, высота зданий увеличена.'
      : 'Контуры OpenStreetMap. Дороги стилизованы, высота зданий увеличена.';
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

  function useResources(list) {
    function track(resource) { list.push(resource); return resource; }
    return {geometry:track,material:track,texture:track,sweep:sharedSweep};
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
    miniRequested = false;
    miniRendered = false;
    release(miniResources, miniScene); miniScene = null;
    release(mainResources, bigScene); bigScene = null; buildingsRoot = null; markerSurface = null; markerRim = null; roofAnchors = null;
    if (miniRenderer) miniRenderer.clear();
    mini.setAttribute('aria-label', 'Объёмная миниатюра. ' + object.short);
    mini.hidden = noWebGL;
    openButton.setAttribute('aria-label', 'Условия работы — ' + object.short);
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
  function requestMini() {
    miniRequested = true;
    var selected = object;
    loadData().then(function (data) {
      if (disposed || selected !== object || state !== 'card') { if (selected === object) miniRequested = false; return; }
      if (!data) { mini.hidden = true; return; }
      try {
        if (!miniRenderer) miniRenderer = renderer(mini, false);
        if (!miniCamera) miniCamera = new T.OrthographicCamera(-2.3, 2.3, 1.65, -1.65, .1, 40);
        miniScene = AS.ObjectOrbitScene(T, useResources(miniResources), data, true, roofAssets).scene;
        resizeMini();
      } catch (error) {
        release(miniResources, miniScene); miniScene = null;
        mini.hidden = true;
        console.warn('Миниатюра объекта ' + selected.id + ':', error.message);
      }
      var sphere = AS.heroSphere;
      if (!reduced && window.requestIdleCallback && sphere && sphere.prompt && sphere.prompt.mode !== 'autoplay') {
        requestIdleCallback(function () {
          if (disposed || selected !== object || state !== 'card' || openingData) return;
          buildOverview(data);
          if (bigScene) bigRenderer.compile(bigScene, bigCamera);
        });
      }
    });
  }
  function buildOverview(data) {
    if (bigScene || !data || noWebGL) return;
    try {
      if (!bigRenderer) bigRenderer = renderer(sceneEl, true);
      if (!bigCamera) bigCamera = new T.PerspectiveCamera(31, 1, .1, 80);
      var study = AS.ObjectOrbitScene(T, useResources(mainResources), data, false, roofAssets);
      bigScene = study.scene; buildingsRoot = study.buildings;
      roofAnchors = study.roofAnchors;
      study.root.rotation.y = -.38;
      var surface = new T.MeshBasicMaterial({color:'#ff392f',transparent:true,depthWrite:false,toneMapped:false});
      mainResources.push(surface);
      markerSurface = new T.Mesh(study.floor.geometry, surface);
      markerSurface.position.y = .003;
      markerSurface.rotation.copy(study.floor.rotation);
      markerSurface.visible = false;
      study.root.add(markerSurface);
      markerRim = { surface: study.plate.material.color, light: study.plate.material.color.clone(), red: new T.Color('#c51d20') };
      mapRadius = study.radius;
      sweepFrom = study.sweep[0]; sweepTo = study.sweep[1];
      sharedSweep.value = sweepFrom - 2;
      dirty = true; bigRenderer.shadowMap.needsUpdate = true;
    } catch (error) {
      release(mainResources, bigScene); bigScene = null;
      console.warn('Макет объекта ' + object.id + ':', error.message);
    }
  }
  function resizeMini() { if (!miniRenderer) return; var r = mini.getBoundingClientRect(), w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height)); miniRenderer.setSize(w, h, false); var a = w / h; var half=Math.max(1.02,1.6/a)*1.1; miniCamera.left = -half * a; miniCamera.right = half * a; miniCamera.top = half; miniCamera.bottom = -half; miniCamera.updateProjectionMatrix(); miniRendered = false; }
  var hudTraceDuration = 420, hudCornersDuration = 160;
  var hudTextStart = hudTraceDuration + hudCornersDuration + 60;
  var hudScrambleHold = 90, hudResolveDuration = 500;
  var hudNoteInterval = hudTextStart + hudScrambleHold + hudResolveDuration + 90;
  var hudBoxObserver = new ResizeObserver(sizeHud);
  function openHud() {
    if (!bigScene || !roofAnchors) return;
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
    hud.svg.setAttribute('viewBox', '0 0 ' + mainSize.join(' '));
    hud.notes.forEach(function (note, index) {
      var left = index === 0;
      note.port = { x: note.box.offsetLeft + (left ? note.box.offsetWidth : 0),
        y: note.box.offsetTop + note.box.offsetHeight / 2, side: left ? 1 : -1 };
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
  function connectHud() {
    var points = roofAnchors.map(function (anchor) { return projectHudAnchor(anchor).clone(); });
    var orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    var nearest, bestCost = Infinity;
    orders.forEach(function (order) {
      var cost = order.reduce(function (total, anchor, index) {
        var p = points[anchor], port = hud.notes[index].port;
        return total + Math.hypot(p.x - port.x - 15 * port.side, p.y - port.y);
      }, 0);
      if (cost < bestCost) { nearest = order; bestCost = cost; }
    });
    // Bind once so rotating the map never swaps a label to a different point.
    hud.notes.forEach(function (note, index) { note.anchor = roofAnchors[nearest[index]]; });
  }
  function drawHud(now) {
    if (!hud) return;
    if (hud.started === null) { connectHud(); hud.started = now; }
    var elapsed = reduced ? Infinity : now - hud.started;
    var alphabet = 'АБВГДЕКМНОРСТ', digits = '8062351749';
    hud.notes.forEach(function (note) {
      var p = projectHudAnchor(note.anchor);
      var x = p.x.toFixed(1), y = p.y.toFixed(1);
      var port = note.port;
      note.line.setAttribute('d', 'M' + x + ' ' + y + ' L' + (port.x + 15 * port.side) + ' ' + port.y + ' H' + port.x);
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
  function aimCamera(angle, elevation) {
    if (elevation == null) elevation = viewElevation;
    var orbitRadius = viewDistance * Math.cos(elevation);
    bigCamera.position.set(Math.sin(angle) * orbitRadius, .08 + viewDistance * Math.sin(elevation), Math.cos(angle) * orbitRadius);
    bigCamera.lookAt(0, .08, 0);
  }
  function fitPanelCutout(w, h) {
    info.classList.remove('has-map-cutout');
    if (window.innerWidth < 1050) return;

    // The round base projects to the same ellipse at every azimuth.
    aimCamera(0);
    bigCamera.updateMatrixWorld();
    var point = new T.Vector3();
    var left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (var i = 0; i < 64; i++) {
      var angle = i * Math.PI / 32;
      point.set(mapRadius * Math.cos(angle), 0, mapRadius * Math.sin(angle)).project(bigCamera);
      var x = (point.x + 1) * w / 2;
      var y = (1 - point.y) * h / 2;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    var radiusX = (right - left) / 2 + 11;
    var radiusY = (bottom - top) / 2 + 12;
    var centerX = sceneArea.offsetLeft + (right + left) / 2 - info.offsetLeft;
    var gap = centerX - radiusX - info.offsetWidth;
    var extension = Math.min(155, gap + 65);
    if (gap < 4 || extension - gap < 25) return;

    var centerY = (top + bottom) / 2;
    info.style.setProperty('--map-panel-shift', (centerY - sceneArea.offsetHeight / 2).toFixed(1) + 'px');
    info.style.setProperty('--map-cut-x', centerX.toFixed(1) + 'px');
    info.style.setProperty('--map-cut-rx', radiusX.toFixed(1) + 'px');
    info.style.setProperty('--map-cut-ry', radiusY.toFixed(1) + 'px');
    info.style.setProperty('--map-face-height', (bottom - top).toFixed(1) + 'px');
    info.style.setProperty('--map-panel-extension', extension.toFixed(1) + 'px');
    info.classList.add('has-map-cutout');
  }
  function resizeMain() {
    if (!bigScene) return;
    var w = Math.max(1, Math.round(sceneEl.clientWidth)), h = Math.max(1, Math.round(sceneEl.clientHeight));
    if (mainSize[0] !== w || mainSize[1] !== h) {
      mainSize = [w, h]; bigRenderer.setSize(w, h, false); dirty = true;
    }
    var halfH = Math.max(5.45, 6.65 / (w / h)) * mapRadius / 5.8;
    viewDistance = halfH / (.90 * Math.tan(T.MathUtils.degToRad(bigCamera.fov / 2)));
    bigCamera.aspect = w / h; bigCamera.updateProjectionMatrix();
    fitPanelCutout(w, h);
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
    var flatDiameter = mainSize[1] * mapRadius / ((viewDistance + .08) * Math.tan(T.MathUtils.degToRad(bigCamera.fov / 2)));
    var x = markerOrigin.x - to.left - to.width / 2;
    var y = markerOrigin.y - to.top - to.height / 2;
    return 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + markerOrigin.diameter / flatDiameter + ')';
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
  function poseMap() {
    var fromMarker = markerSurface && markerOrigin && !reduced;
    var lift = fromMarker ? T.MathUtils.smoothstep(modelProgress, .12, .96)
      : T.MathUtils.clamp((modelProgress - .24) / .7, 0, 1);
    buildingsRoot.scale.y = reduced ? 1 : Math.max(fromMarker ? .001 : .015, lift);
    if (markerSurface) {
      var blend = fromMarker ? T.MathUtils.smootherstep(modelProgress, .04, .95) : 1;
      markerSurface.material.opacity = 1 - blend;
      markerSurface.visible = blend < 1;
      markerRim.surface.lerpColors(markerRim.red, markerRim.light, blend);
      buildingsRoot.position.y = fromMarker ? -.14 * (1 - lift) : 0;
      buildingsRoot.visible = !fromMarker || modelProgress > .18;
    }
    var elevation = fromMarker ? T.MathUtils.lerp(Math.PI / 2 - .002, viewElevation, modelProgress) : viewElevation;
    aimCamera(turn - (fromMarker ? 1.55 * (1 - modelProgress) : 0), elevation);
  }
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
    animateMap(sceneFrames, duration).then(function () { if (token !== serial) return; state = 'overview'; modelProgress = 1; transition = null; if (bigScene) bigRenderer.shadowMap.needsUpdate = true; openHud(); }).catch(function () {});
    dialog.focus({ preventScroll: true });
  }
  function close() {
    if (state === 'card' || state === 'closing') return;
    if (hud) { hudBoxObserver.disconnect(); hud.layer.remove(); hud = null; }
    if (mapsMenu) mapsMenu.close();
    if (drag && sceneEl.hasPointerCapture(drag.id)) sceneEl.releasePointerCapture(drag.id);
    drag = null;
    var from = getComputedStyle(sceneEl).transform, sceneAlpha = getComputedStyle(sceneEl).opacity, alpha = getComputedStyle(shade).opacity, infoAlpha = getComputedStyle(info).opacity;
    stopAnimations(); var token = ++serial; state = 'closing';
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
  dialog.addEventListener('click', function (e) { if (e.target === dialog || e.target.classList.contains('orbit-layout')) close(); });
  pauseButton.addEventListener('click', function () { setRotation(!rotating); });
  function stepRotation(screenDirection, step) {
    setRotation(false);
    rotationDirection = -screenDirection;
    turn += rotationDirection * step;
  }
  overlay.querySelector('[data-orbit-left]').addEventListener('click', function () { stepRotation(-1, .18); });
  overlay.querySelector('[data-orbit-right]').addEventListener('click', function () { stepRotation(1, .18); });
  sceneEl.addEventListener('pointerdown', function (e) {
    if (state !== 'overview' || drag || e.button !== 0) return;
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
    rotationDirection = -Math.sign(delta);
    dirty = true;
  });
  function finishDrag(e) { if (drag && e.pointerId === drag.id) drag = null; }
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
    reduced = mq.matches; miniRendered = false; setRotation(!reduced);
    if (reduced && markerOrigin && transition) animations.forEach(function (animation) { animation.finish(); });
  }
  mq.addEventListener('change', preference);
  function resize() { resizeMini(); if (!overlay.hidden) resizeMain(); }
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
      if (state === 'overview' && rotating && !drag) turn += dt * rotationSpeed * rotationDirection;
      poseMap();
      var phase = ((now / 1000) % 6) / 6;
      sharedSweep.value = reduced || phase > .65 ? sweepFrom - 2 : sweepFrom + (sweepTo - sweepFrom) * phase / .65;
      if (now - lastMain > 1000 / 40 && (!reduced || dirty || transition)) {
        if (transition && (!markerMotion || (modelProgress > .35 && now - lastShadow >= 1000 / 24))) {
          bigRenderer.shadowMap.needsUpdate = true;
          lastShadow = now;
        }
        bigRenderer.render(bigScene, bigCamera); drawHud(now); lastMain = now; dirty = false;
      }
    } else if (!noWebGL && card.classList.contains('is-details') && (!AS.heroSphere || !AS.heroSphere.state || AS.heroSphere.state.visible)) {
      if (!miniRequested) requestMini();
      if (!miniScene) return;
      if (!reduced) miniTurn += dt * rotationSpeed;
      if (now - lastMini > 1000 / 24 && (!reduced || !miniRendered)) {
        miniCamera.position.set(Math.sin(miniTurn) * 5, 2.4, Math.cos(miniTurn) * 5); miniCamera.lookAt(0, .08, 0); miniRenderer.render(miniScene, miniCamera); lastMini = now; miniRendered = true;
      }
    }
  }
  AS.ObjectOrbit = { select: select, open: open };
  setRotation(!reduced);
  requestAnimationFrame(tick);
  addEventListener('pagehide', function (event) {
    if (event.persisted) return;
    disposed = true; stopAnimations(); hudBoxObserver.disconnect(); document.removeEventListener('keydown', keys); mq.removeEventListener('change', preference); removeEventListener('resize', resize);
    release(miniResources, miniScene); release(mainResources, bigScene);
    if (miniRenderer) miniRenderer.dispose(); if (bigRenderer) bigRenderer.dispose();
  });
})();

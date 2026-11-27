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
  var lastFrame = 0, lastMini = 0, lastMain = 0, disposed = false;
  var transition = null, animations = [], serial = 0, lastFocus = null, pendingCalculation = false;
  var previousOverflow = '', background = [], sphereWasVisible = true, sphereWasPaused = false, lenisWasStopped = false;
  var miniResources = [], mainResources = [], sharedSweep = { value: -10 }, sweepFrom = -5, sweepTo = 1;
  var modelProgress = 0, miniRenderer, bigRenderer, miniScene, bigScene, miniCamera, bigCamera;
  var buildingsRoot, mainSize = [0, 0], miniRendered = false, dirty = true;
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
  var recruitment = document.createElement('p'); recruitment.className = 'orbit-card__recruitment';
  var recruitmentText = document.createElement('strong'); recruitment.append(recruitmentText); details.append(recruitment, openButton);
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
    + '<dl class="orbit-info__shift-hours"></dl></div><dl class="orbit-info__facts"></dl></div>'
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
    sceneEl.setAttribute('aria-label', 'Круглый 3D-макет. ' + object.short + '. Стрелки влево и вправо поворачивают макет.');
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
    hours.replaceChildren();
    hours.hidden = !times.length;
    dial.parentElement.dataset.times = times.length ? 'known' : 'unknown';
    times.forEach(function (time, index) {
      var night = time[2] <= time[1];
      var item = appendFact(hours, night ? 'Ночная' : 'Дневная', time[1] + '–' + time[2]);
      item.className = night || index === 1 ? 'is-secondary' : '';
      if (night) item.classList.add('is-night');
    });
    if (times.length === 1 && hours.firstElementChild.classList.contains('is-night')) dial.parentElement.dataset.times = 'night';
    else if (times.length && !hours.querySelector('.is-night')) dial.parentElement.dataset.times = 'day';
    var facts = info.querySelector('.orbit-info__facts'); facts.replaceChildren();
    if (schedule) appendFact(facts, 'График', schedule[0]);
    appendFact(facts, 'Питание', object.meals.join(', '));
    if (object.hostel) appendFact(facts, 'Проживание', 'Хостел');
    var roles = info.querySelector('.orbit-info__roles'); roles.replaceChildren();
    object.jobs.forEach(function (job, index) {
      var item = document.createElement('li');
      var icon = rolePaths[job] || '<path d="M7 7V5h10v2M4 8h16v11H4zm0 5h16m-9-1h2v3h-2z"/>';
      item.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + icon + '</svg>';
      var name = object.jobsFull && object.jobsFull[index];
      item.append(document.createTextNode(name || job));
      roles.append(item);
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
    release(mainResources, bigScene); bigScene = null; buildingsRoot = null;
    if (miniRenderer) miniRenderer.clear();
    mini.setAttribute('aria-label', 'Объёмная миниатюра. ' + object.short);
    mini.hidden = noWebGL;
    openButton.setAttribute('aria-label', 'Условия работы — ' + object.short);
    var count = object.jobs.length;
    recruitmentText.textContent = count + ' ' + AS.plural(count, 'должность', 'должности', 'должностей');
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
    });
  }
  function buildOverview(data) {
    if (bigScene || !data || noWebGL) return;
    try {
      if (!bigRenderer) bigRenderer = renderer(sceneEl, true);
      if (!bigCamera) bigCamera = new T.PerspectiveCamera(31, 1, .1, 80);
      var study = AS.ObjectOrbitScene(T, useResources(mainResources), data, false, roofAssets);
      bigScene = study.scene; buildingsRoot = study.buildings;
      study.root.rotation.y = -.38;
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
  function aimCamera(angle) {
    var orbitRadius = viewDistance * Math.cos(viewElevation);
    bigCamera.position.set(Math.sin(angle) * orbitRadius, .08 + viewDistance * Math.sin(viewElevation), Math.cos(angle) * orbitRadius);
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
    viewDistance=halfH/Math.tan(T.MathUtils.degToRad(bigCamera.fov/2)); bigCamera.aspect=w/h; bigCamera.updateProjectionMatrix();
    fitPanelCutout(w, h);
  }
  function stopAnimations() { animations.forEach(function (a) { a.cancel(); }); animations = []; }
  function animate(el, frames, options) { var a = el.animate(frames, Object.assign({ fill: 'forwards', easing: 'cubic-bezier(.22,.75,.15,1)' }, options)); animations.push(a); return a; }
  function sourceTransform() {
    var from = sphereEl.getBoundingClientRect(), to = sceneEl.getBoundingClientRect();
    var scale = Math.max(.2, Math.min(.82, from.width / to.width * .78));
    return 'translate3d(' + (from.left + from.width / 2 - to.left - to.width / 2).toFixed(2) + 'px,' + (from.top + from.height / 2 - to.top - to.height / 2).toFixed(2) + 'px,0) scale(' + scale.toFixed(4) + ')';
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
      renderInformation(data && data.warehouses[data.selectedWarehouse]);
      buildOverview(data);
      showOverview();
    });
  }
  function showOverview() {
    pendingCalculation = false;
    var reversing = state === 'closing', sceneFrom = reversing ? getComputedStyle(sceneEl).transform : null, sceneAlpha = reversing ? getComputedStyle(sceneEl).opacity : '0';
    var shadeFrom = reversing ? getComputedStyle(shade).opacity : '0', infoFrom = reversing ? getComputedStyle(info).opacity : '0';
    stopAnimations(); var token = ++serial;
    if (!reversing) {
      lastFocus = document.activeElement; previousOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
      document.documentElement.classList.add('orbit-document-lock'); dirty = true;
      if (AS.lenis) { lenisWasStopped = AS.lenis.isStopped; AS.lenis.stop(); }
      api = AS.heroSphere;
      if (api) { sphereWasPaused = api.paused; api.setPaused(true); }
      if (api && api.state) { sphereWasVisible = api.state.visible; api.state.visible = false; }
      isolate(true); modelProgress = 0;
    }
    overlay.hidden = false; state = 'opening'; document.body.classList.add('orbit-showing');
    sceneArea.hidden = !bigScene; dialog.classList.toggle('orbit-dialog--flat', !bigScene);
    if (!bigScene) info.classList.remove('has-map-cutout');
    resizeMain();
    var duration = reduced || !bigScene ? 140 : 1250;
    transition = { start: performance.now(), duration: duration, from: modelProgress, to: 1 };
    animate(shade, [{ opacity: shadeFrom }, { opacity: 1 }], { duration: reduced ? 140 : 950 });
    animate(info, [{ opacity: infoFrom, transform: reduced ? 'none' : 'translateY(20px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: duration === 140 ? 140 : 620, delay: duration === 140 || reversing ? 0 : 600 });
    [controls, sceneNote, closeButton, overlay.querySelector('.orbit-back')].forEach(function (el) { animate(el, [{ opacity: 0 }, { opacity: 1 }], { duration: duration === 140 ? 140 : 500, delay: duration === 140 ? 0 : 670 }); });
    var sceneFrames = duration === 140 ? [{ opacity: sceneAlpha, transform: 'none' }, { opacity: 1, transform: 'none' }]
      : [{ opacity: sceneAlpha, transform: sceneFrom || sourceTransform() }, { opacity: 1, offset: .22, transform: sceneFrom || sourceTransform() }, { opacity: 1, transform: 'translate3d(0,0,0) scale(1)' }];
    animate(sceneEl, sceneFrames, { duration: duration }).finished.then(function () { if (token !== serial) return; state = 'overview'; modelProgress = 1; transition = null; if (bigScene) bigRenderer.shadowMap.needsUpdate = true; }).catch(function () {});
    dialog.focus({ preventScroll: true });
  }
  function close() {
    if (state === 'card' || state === 'closing') return;
    if (mapsMenu) mapsMenu.close();
    if (drag && sceneEl.hasPointerCapture(drag.id)) sceneEl.releasePointerCapture(drag.id);
    drag = null;
    var from = getComputedStyle(sceneEl).transform, sceneAlpha = getComputedStyle(sceneEl).opacity, alpha = getComputedStyle(shade).opacity, infoAlpha = getComputedStyle(info).opacity;
    stopAnimations(); var token = ++serial; state = 'closing';
    var duration = reduced || !bigScene ? 100 : 700;
    transition = { start: performance.now(), duration: duration, from: modelProgress, to: 0 };
    animate(info, [{ opacity: infoAlpha, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(12px)' }], { duration: reduced ? 100 : 220 });
    [controls, sceneNote, closeButton, overlay.querySelector('.orbit-back')].forEach(function (el) { animate(el, [{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], { duration: 160 }); });
    animate(shade, [{ opacity: alpha }, { opacity: 0 }], { duration: duration, delay: 0 });
    animate(sceneEl, [{ opacity: sceneAlpha, transform: from }, { opacity: 0, transform: duration === 100 ? from : sourceTransform() }], { duration: duration }).finished.then(function () {
      if (token !== serial) return;
      overlay.hidden = true; state = 'card'; transition = null; document.body.classList.remove('orbit-showing');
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
  function preference() { reduced = mq.matches; miniRendered = false; setRotation(!reduced); }
  mq.addEventListener('change', preference);
  function resize() { resizeMini(); if (!overlay.hidden) resizeMain(); }
  addEventListener('resize', resize);
  function tick(now) {
    if (disposed) return; requestAnimationFrame(tick);
    var dt = lastFrame ? Math.min(.05, (now - lastFrame) / 1000) : 0; lastFrame = now;
    if (!object || document.hidden) return;
    if (state !== 'card') {
      if (!bigScene) return;
      if (transition) { var t = Math.min(1, (now - transition.start) / transition.duration), ease = t * t * (3 - 2 * t); modelProgress = transition.from + (transition.to - transition.from) * ease; }
      var lift = Math.max(0, Math.min(1, (modelProgress - .24) / .7)); buildingsRoot.scale.y = reduced ? 1 : Math.max(.015, lift);
      if (state === 'overview' && rotating && !drag) turn += dt * rotationSpeed * rotationDirection;
      aimCamera(turn);
      if (transition) bigRenderer.shadowMap.needsUpdate = true;
      var phase = ((now / 1000) % 6) / 6;
      sharedSweep.value = reduced || phase > .65 ? sweepFrom - 2 : sweepFrom + (sweepTo - sweepFrom) * phase / .65;
      if (now - lastMain > 1000 / 40 && (!reduced || dirty || transition)) { bigRenderer.render(bigScene, bigCamera); lastMain = now; dirty = false; }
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
    disposed = true; stopAnimations(); document.removeEventListener('keydown', keys); mq.removeEventListener('change', preference); removeEventListener('resize', resize);
    release(miniResources, miniScene); release(mainResources, bigScene);
    if (miniRenderer) miniRenderer.dispose(); if (bigRenderer) bigRenderer.dispose();
  });
})();

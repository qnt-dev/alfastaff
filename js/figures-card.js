/* =====================================================================
   Блок цифр, колонка 100%: минималистичная дебетовая карта «Альфа-Стафф» (выбор 02.12, вид B — лозунг на карте).
   Тёмная карта, красный косой срез в правом верхнем углу, чип, значок бесконтактной оплаты, знак компании (#mark-inv).
   Номера, имени и срока нет: данные не выдумываем. Высота — ростом с соседний рисунок (--karta-fit в css/figures.css).
   Движение один раз при появлении: карта выезжает, срез прочерчивается из угла, значок оплаты мигает.
   Перенесено из примерки design-9 (pay/karta.js).
   ===================================================================== */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg', XL = 'http://www.w3.org/1999/xlink';
  var RATIO = 85.6 / 53.98;   // пропорции банковской карты

  try { init(); } catch (e) { try { console.warn('figures-card:', e); } catch (_) {} }

  function init() {
    var box = document.querySelector('.bento');
    var card = box && box.querySelector('.b-card--statement');
    var plate = card && card.querySelector('.p-graph');
    if (!plate || plate.querySelector('.pay-karta')) return;
    var reduceQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    var fig = 'shakhmatka', kind = 'b';   // вид B: лозунг на карте (выбор 02.12)
    var slogan = plate.querySelector('.b-card__big'), caption = card.querySelector('.p-text');

    box.classList.add('pay-karta-on', 'pay-karta--' + kind);
    if (fig) box.classList.add('pay-karta--' + fig);
    plate.classList.add('pay-karta-plate');

    /* ---------- рисунок ---------- */
    var wrap = document.createElement('div');
    wrap.className = 'pay-karta';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'pay-karta__svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var uid = 'karta' + Math.random().toString(36).slice(2, 7);
    var defs = el('defs'), clip = el('clipPath', { id: uid }), clipR = el('rect');
    clip.appendChild(clipR); defs.appendChild(clip); svg.appendChild(defs);
    var g = el('g'); svg.appendChild(g);
    var body = el('rect', { 'class': 'pay-karta__body' });
    var inner = el('g', { 'clip-path': 'url(#' + uid + ')' });
    var wedge = el('polygon', { 'class': 'pay-karta__cut' });
    var chip = el('g', { 'class': 'pay-karta__chip' });
    var wave = el('g', { 'class': 'pay-karta__wave' });
    var mark = el('use', { 'class': 'pay-karta__mark' });
    mark.setAttribute('href', '#mark-inv'); mark.setAttributeNS(XL, 'xlink:href', '#mark-inv');
    var dots = el('g', { 'class': 'pay-karta__dots' });
    g.appendChild(body); g.appendChild(inner);
    inner.appendChild(wedge); inner.appendChild(chip); inner.appendChild(wave); inner.appendChild(mark); inner.appendChild(dots);
    wrap.appendChild(svg);
    if (kind === 'b' && slogan) wrap.insertBefore(slogan, svg);   // B: лозунг лежит на карте (тот же элемент, не новый текст)
    plate.appendChild(wrap);

    function el(n, a) { var e = document.createElementNS(NS, n); if (a) for (var k in a) e.setAttribute(k, a[k]); return e; }
    function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }

    var geo = null, off = { x: 0, y: 0 }, K = 1;   // K — доля среза 0..1 (для движения)
    function wedgePts(k) {
      // срез растёт из правого верхнего угла: лозунг и номер внизу слева его не касаются
      var w = geo.w, x0 = w - geo.cx * k, y0 = geo.cy * k;
      return x0.toFixed(2) + ',-1 ' + (w + 1) + ',-1 ' + (w + 1) + ',' + y0.toFixed(2);
    }
    // высота: рисунок (с лозунгом в виде A) ростом с соседний рисунок; не выше подписи + 24 px
    function fitT(cs) {
      var fit = (cs.getPropertyValue('--karta-fit') || '').trim();
      if (fit === 'clock') {
        var cl = box.querySelector('.b-card--clock .clock svg');
        if (!cl) return 0;
        var bottom = wrap.getBoundingClientRect().bottom, top = cl.getBoundingClientRect().top;
        if (caption) top = Math.max(top, caption.getBoundingClientRect().bottom + 24);
        return bottom - top;
      }
      if (fit === 'people') { var pe = box.querySelector('.b-card--return .people'); return pe ? pe.getBoundingClientRect().height : 0; }
      if (fit === 'side') return plate.clientWidth;
      return 0;
    }
    function layout() {
      var cs = getComputedStyle(plate);
      var keep = svg.style.width; svg.style.width = '0px';
      var W = plate.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      svg.style.width = keep;
      var T = fitT(cs), h0 = parseFloat(cs.getPropertyValue('--karta-h')) || 56;
      var sH = kind === 'a' && slogan ? slogan.getBoundingClientRect().height + (parseFloat(cs.rowGap) || 16) : 0;
      var h = Math.max(h0, Math.floor(T - sH)), w = Math.round(h * RATIO);
      if (w > W) { w = Math.floor(W); h = Math.round(w / RATIO); }
      if (geo && geo.w === w && geo.h === h) return snap();
      var r = Math.max(6, Math.round(h * .085));
      geo = { w: w, h: h, cx: Math.round(w * .46), cy: Math.round(h * .92) };
      svg.setAttribute('width', w); svg.setAttribute('height', h); svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      svg.style.width = w + 'px'; svg.style.height = h + 'px';
      [body, clipR].forEach(function (e) { e.setAttribute('x', 0); e.setAttribute('y', 0); e.setAttribute('width', w); e.setAttribute('height', h); e.setAttribute('rx', r); });
      wedge.setAttribute('points', wedgePts(K));
      // знак компании — слева сверху
      var m = Math.round(h * .19), pad = Math.round(h * .12);
      mark.setAttribute('x', pad); mark.setAttribute('y', pad); mark.setAttribute('width', m); mark.setAttribute('height', m);
      // чип: 0,15 ширины, по пропорциям настоящего
      clear(chip);
      var cw = Math.round(w * .15), ch = Math.round(cw * .76), cxp = pad, cyp = Math.round(h * .44 - ch / 2);
      chip.appendChild(el('rect', { x: cxp, y: cyp, width: cw, height: ch, rx: Math.max(2, Math.round(cw * .14)), 'class': 'pay-karta__chip-b' }));
      var lw = Math.max(1, Math.round(cw / 22));
      chip.appendChild(el('rect', { x: cxp + Math.round(cw * .5 - lw / 2), y: cyp, width: lw, height: ch, 'class': 'pay-karta__chip-l' }));
      chip.appendChild(el('rect', { x: cxp, y: cyp + Math.round(ch * .34), width: cw, height: lw, 'class': 'pay-karta__chip-l' }));
      chip.appendChild(el('rect', { x: cxp, y: cyp + Math.round(ch * .66), width: cw, height: lw, 'class': 'pay-karta__chip-l' }));
      // бесконтактная оплата: три дуги справа от чипа
      clear(wave);
      var wx = cxp + cw + Math.round(w * .05), wy = cyp + ch / 2, s = ch * .42, sw = Math.max(1.25, +(h / 60).toFixed(2));
      for (var i = 0; i < 3; i++) {
        var rr = s * (.45 + i * .38), a = 50 * Math.PI / 180;
        var x1 = wx + rr * Math.cos(-a) - s * .2, y1 = wy + rr * Math.sin(-a), x2 = wx + rr * Math.cos(a) - s * .2, y2 = wy + rr * Math.sin(a);
        wave.appendChild(el('path', { d: 'M' + x1.toFixed(2) + ' ' + y1.toFixed(2) + 'A' + rr.toFixed(2) + ' ' + rr.toFixed(2) + ' 0 0 1 ' + x2.toFixed(2) + ' ' + y2.toFixed(2), 'stroke-width': sw, 'class': 'pay-karta__arc' }));
      }
      // вместо номера — четыре группы точек (в виде B на этом месте лозунг)
      clear(dots);
      {   // в виде B на компьютере их прячет CSS: там на их месте лозунг
        var dr = Math.max(1.1, +(h / 70).toFixed(2)), step = dr * 3.2, gstep = step * 4 + dr * 4, dy = Math.round(h * .8);
        for (var gi = 0; gi < 4; gi++) for (var di = 0; di < 4; di++)
          dots.appendChild(el('circle', { cx: (pad + dr + gi * gstep + di * step).toFixed(2), cy: dy, r: dr }));
      }
      wrap.style.setProperty('--karta-w', w + 'px'); wrap.style.setProperty('--karta-h', h + 'px'); wrap.style.setProperty('--karta-pad', pad + 'px');
      snap();
    }
    function snap() {   // целые пиксели: колонка может стоять на дробной координате
      var r = svg.getBoundingClientRect(), d = window.devicePixelRatio || 1;
      off.x = (Math.round(r.left * d) - r.left * d) / d; off.y = (Math.round(r.top * d) - r.top * d) / d;
      g.setAttribute('transform', 'translate(' + off.x.toFixed(3) + ' ' + off.y.toFixed(3) + ')');
    }
    layout();

    /* ---------- состояния и движение ---------- */
    var run = 0, state = 'full';
    var easeOut = function (p) { return 1 - Math.pow(1 - p, 3); };
    var clamp = function (p) { return p < 0 ? 0 : p > 1 ? 1 : p; };
    function setK(k) { K = k; if (geo) wedge.setAttribute('points', wedgePts(k)); }
    function arcs(v) { [].forEach.call(wave.childNodes, function (a, i) { a.style.strokeOpacity = v == null ? '' : v[i].toFixed(3); }); }
    function apply(s) {
      run++; state = s;
      wrap.style.opacity = s === 'empty' ? '0' : ''; wrap.style.transform = '';
      setK(s === 'full' ? 1 : 0); arcs(null);
    }
    function tween(ms, frame) {
      var id = ++run;
      return new Promise(function (res) {
        var t0 = performance.now();
        (function f(now) {
          if (id !== run) return res(false);
          var t = Math.max(0, now - t0); frame(Math.min(t, ms));
          if (t < ms) requestAnimationFrame(f); else res(true);
        })(t0);
      });
    }
    function blink(t, t0) {   // значок оплаты: дуги загораются изнутри наружу
      return [0, 1, 2].map(function (i) { var u = (t - t0 - i * 90) / 220; return u <= 0 ? .2 : u < 1 ? .2 + .8 * Math.sin(u * Math.PI) + .35 * u : .55; });
    }
    function story(fromEmpty) {
      var T = 1150;
      return tween(T, function (t) {
        if (fromEmpty) {
          var p = easeOut(clamp(t / 420));
          wrap.style.opacity = p.toFixed(3); wrap.style.transform = 'translateY(' + (12 * (1 - p)).toFixed(2) + 'px)';
        }
        setK(easeOut(clamp((t - (fromEmpty ? 300 : 0)) / 450)));
        arcs(blink(t, fromEmpty ? 720 : 420));
      }).then(function (ok) { if (ok) { state = 'full'; wrap.style.opacity = ''; wrap.style.transform = ''; setK(1); arcs(null); } return ok; });
    }
    function still() { return reduceQ.matches; }

    var mode = 'self';

    /* ---------- своя жизнь: один проигрыш при появлении ---------- */
    var started = false, startT = 0;
    function start() {
      if (started || mode !== 'self' || still()) return;
      started = true;
      startT = setTimeout(function () { if (mode === 'self') story(true); }, 200);
    }
    var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
      var e = es[es.length - 1];
      if (e.isIntersecting) snap();
      if (e.intersectionRatio >= .4) start();
    }, { threshold: [0, .4, .7] }) : null;
    if (io) io.observe(svg); else start();


    /* ---------- размеры, «меньше движения» ---------- */
    if ('ResizeObserver' in window) { var ro = new ResizeObserver(function () { layout(); }); ro.observe(plate); ro.observe(box); }
    window.addEventListener('resize', layout);
    window.addEventListener('load', layout);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
    function onReduce() { if (still()) { mode = 'rm'; clearTimeout(startT); apply('full'); } }
    if (reduceQ.addEventListener) reduceQ.addEventListener('change', onReduce); else if (reduceQ.addListener) reduceQ.addListener(onReduce);

    if (still()) { mode = 'rm'; apply('full'); } else apply('empty');
  }
})();

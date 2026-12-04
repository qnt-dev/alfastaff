/* «Маршрут» — раздел-лист с одной красной линией через четыре остановки. Стили — css/route.css.
   На главной — «Как проходит вахта» (#process, от звонка до первой выплаты), на «Бизнесу» — «Услуги для бизнеса»
   (#services, от разового подбора до участка под ключ).
   Линия строится по местам остановок (вёрстка решает, где они), на широком экране — плавная волна
   от остановки к остановке, на узком — прямая слева. Когда раздел на экране, линия прочерчивается за ~5 с,
   красная точка идёт по ней, остановки загораются по очереди. Один раз; при «меньше движения» — сразу целиком.
   section._sr = { stops, done() } — для перехода к остановке из меню (business.html#step-N, js/main.js). */
(function () {
  var NS = 'http://www.w3.org/2000/svg', reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var mob = matchMedia('(max-width: 900px)');

  [].forEach.call(document.querySelectorAll('.sr'), function (root, idx) { init(root, 'sr-mask-' + idx); });

  function init(root, maskId) {
    var route = root.querySelector('.sr__route'), svg = root.querySelector('.sr__svg');
    var stops = [].slice.call(root.querySelectorAll('.sr__stop')), end = root.querySelector('.sr__end');
    if (!route || !svg || !stops.length || !end) return;
    var p = reduce ? 1 : 0, started = reduce, marks = [], total = 1, pathEl, maskPath, head, halo, pins = [], endPin;

    function el(tag, attrs, parent) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); (parent || svg).appendChild(e); return e; }

    function layout() {
      // места берём без сдвига появления (offset* не учитывают transform)
      var R = { width: route.clientWidth, height: route.clientHeight }, ol = stops[0].offsetParent, ox = ol.offsetLeft, oy = ol.offsetTop, pts = [], endPt;
      if (!mob.matches) {
        var aB = oy + stops[0].offsetTop + stops[0].offsetHeight, bT = oy + stops[1].offsetTop;
        var y = (aB + bT) / 2, wob = Math.min(26, (bT - aB) * 0.24);
        stops.forEach(function (s, i) { pts.push([ox + s.offsetLeft + 7, y + (i % 2 ? wob : -wob)]); });
        endPt = [R.width - 7, y];
        end.style.top = Math.round(y - end.offsetHeight - 22) + 'px';
      } else {
        end.style.top = '';
        stops.forEach(function (s) {
          // остановка со сдвигом появления сама становится offsetParent для своих строк — считаем от неё
          var w = s.querySelector('.sr__when'), top = w.offsetParent === s ? s.offsetTop + w.offsetTop : w.offsetTop;
          pts.push([7, oy + top + w.offsetHeight / 2]);
        });
        endPt = [7, end.offsetTop + end.offsetHeight / 2];
      }
      var all = pts.concat([endPt]), d = 'M' + all[0][0].toFixed(1) + ' ' + all[0][1].toFixed(1), segs = [];
      for (var i = 1; i < all.length; i++) {
        var q = all[i - 1], r2 = all[i], seg;
        if (!mob.matches) { var dx = (r2[0] - q[0]) * 0.5; seg = ' C' + (q[0] + dx).toFixed(1) + ' ' + q[1].toFixed(1) + ' ' + (r2[0] - dx).toFixed(1) + ' ' + r2[1].toFixed(1) + ' ' + r2[0].toFixed(1) + ' ' + r2[1].toFixed(1); }
        else seg = ' L' + r2[0].toFixed(1) + ' ' + r2[1].toFixed(1);
        d += seg; segs.push(d);
      }
      svg.innerHTML = '';
      svg.setAttribute('viewBox', '0 0 ' + R.width.toFixed(1) + ' ' + R.height.toFixed(1)); svg.setAttribute('preserveAspectRatio', 'none');
      var defs = el('defs', {}), mask = el('mask', { id: maskId, maskUnits: 'userSpaceOnUse', x: -40, y: -40, width: R.width + 80, height: R.height + 80 }, defs);
      maskPath = el('path', { d: d, fill: 'none', stroke: '#fff', 'stroke-width': 14, 'stroke-linecap': 'round' }, mask);
      pathEl = el('path', { d: d, class: 'sr__base' });
      el('path', { d: d, class: 'sr__red', mask: 'url(#' + maskId + ')' });
      // длина пути до каждой остановки — по отрезкам
      total = pathEl.getTotalLength(); marks = [0];
      var tmp = el('path', { d: '', fill: 'none' });
      segs.forEach(function (sd) { tmp.setAttribute('d', sd); marks.push(tmp.getTotalLength()); });
      tmp.remove();
      maskPath.setAttribute('stroke-dasharray', total + ' ' + (total + 20));
      pins = pts.map(function (pt) {
        el('circle', { cx: pt[0], cy: pt[1], r: 7.5, class: 'sr__ring' });
        return el('circle', { cx: pt[0], cy: pt[1], r: 2.8, class: 'sr__pin' });
      });
      el('circle', { cx: endPt[0], cy: endPt[1], r: 17, class: 'sr__halo' });
      endPin = el('circle', { cx: endPt[0], cy: endPt[1], r: 7, class: 'sr__head-dot' });
      halo = el('circle', { r: 13, class: 'sr__halo' });
      head = el('circle', { r: 5, class: 'sr__head-dot' });
      paint();
    }

    function paint() {
      var L = total * p;
      maskPath.setAttribute('stroke-dashoffset', String(total - L));
      var pt = pathEl.getPointAtLength(Math.max(0.01, L));
      head.setAttribute('cx', pt.x); head.setAttribute('cy', pt.y); halo.setAttribute('cx', pt.x); halo.setAttribute('cy', pt.y);
      var show = p > 0 && p < 1;
      head.style.opacity = halo.style.opacity = show ? 1 : 0;
      endPin.style.opacity = p >= 1 ? 1 : 0.25;
      stops.forEach(function (s, i) { var on = L >= marks[i] - 2; s.classList.toggle('is-on', on); pins[i].classList.toggle('is-on', on); });
      route.classList.toggle('is-done', p >= 1);
    }

    function run() {
      if (started) return; started = true;
      var t0 = performance.now(), DUR = 5200;
      (function step(now) {
        if (p >= 1) return;   // уже показан целиком (переход из меню)
        var x = Math.min(1, (now - t0) / DUR);
        p = x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;   // плавный разгон и торможение
        paint();
        if (x < 1) requestAnimationFrame(step);
      })(t0);
    }

    if (!reduce) route.classList.add('is-armed');
    layout();
    // высота и ширина маршрута меняются от шрифтов и ширины окна — линию строим заново
    var rt, lastW = 0, lastH = 0;
    new ResizeObserver(function () {
      if (route.clientWidth === lastW && route.clientHeight === lastH) return;
      lastW = route.clientWidth; lastH = route.clientHeight; clearTimeout(rt); rt = setTimeout(layout, 60);
    }).observe(route);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
    if (!reduce && 'IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { io.disconnect(); setTimeout(run, 250); } }, { threshold: mob.matches ? 0.12 : 0.4 });
      io.observe(route);
    } else { p = 1; paint(); }

    function done() { started = true; p = 1; paint(); }
    root._sr = { stops: stops, done: done };
    if (!window.__sr) window.__sr = { done: done, at: function (v) { started = true; p = v; paint(); } };   // для проверок
  }
})();

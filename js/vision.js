/* Ветка vision: общий язык «точка» — каждая точка на сайте — объект, офис, человек или выплата. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };

  // блок цифр, «100 %»: поле из 100 красных точек — сто выплат из ста вовремя (вместо банковской карты)
  (function payDots() {
    var plate = $('.bento .b-card--statement .p-graph');
    if (!plate || plate.querySelector('.vdots100')) return;
    var box = document.createElement('div'), html = '';
    box.className = 'vdots100';
    box.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 100; i++) html += '<i style="--i:' + i + '"></i>';
    box.innerHTML = html;
    plate.insertBefore(box, plate.firstChild);
  })();

  /* ---------- маршрут по странице: справа — линия из точек, каждая точка — раздел (остановка) ----------
     Пройденные остановки красные, текущая — с подписью. Нажатие — к разделу. Последняя остановка — заявка:
     она подписана всегда и заменяет плавающие «Оставить заявку» и «Наверх». На телефоне маршрута нет (css/vision.css). */
  (function route() {
    var secs = Array.prototype.slice.call(document.querySelectorAll('main > section')).filter(function (s) { return s.offsetHeight > 240; });
    if (secs.length < 3) return;
    function label(s) {
      if (s.classList.contains('hero')) return 'Начало';
      if (s.id === 'contact') return 'Заявка';
      if (s.dataset.stop) return s.dataset.stop;   // своя подпись остановки, если надзаголовок не подходит
      var k = s.querySelector('.kicker__title'), h = s.querySelector('h1, h2');
      return (k ? k.textContent : h ? h.textContent : s.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
    }
    var nav = document.createElement('nav'), ol = document.createElement('ol'), fill = document.createElement('span');
    nav.className = 'vrail'; nav.setAttribute('aria-label', 'Разделы страницы');
    fill.className = 'vrail__fill'; fill.setAttribute('aria-hidden', 'true');
    var stops = secs.map(function (s, i) {
      if (!s.id) s.id = 'stop-' + (i + 1);
      var li = document.createElement('li'), a = document.createElement('a');
      a.className = 'vrail__stop' + (s.id === 'contact' ? ' vrail__stop--goal' : '');
      a.href = '#' + s.id;
      a.innerHTML = '<i class="vrail__dot" aria-hidden="true"></i><span class="vrail__label"><b>' + String(i + 1).padStart(2, '0') + '</b>' + label(s) + '</span>';
      a.addEventListener('click', function (e) {
        e.preventDefault();
        if (window.AS && AS.lenis) AS.lenis.scrollTo(s, { offset: 0 }); else s.scrollIntoView({ behavior: 'smooth' });
      });
      li.appendChild(a); ol.appendChild(li);
      return a;
    });
    nav.appendChild(fill); nav.appendChild(ol); document.body.appendChild(nav);
    document.documentElement.classList.add('has-vrail');
    var cur = -1, raf = 0, flashT = 0;
    function update() {
      raf = 0;
      var mid = window.innerHeight * 0.4, k = 0, frac = 0;
      for (var i = 0; i < secs.length; i++) {
        var r = secs[i].getBoundingClientRect();
        if (r.top <= mid) { k = i; frac = Math.max(0, Math.min(1, (mid - r.top) / Math.max(1, r.height))); }
      }
      var p = secs.length > 1 ? Math.min(1, (k + frac) / (secs.length - 1)) : 0;
      nav.style.setProperty('--p', p.toFixed(4));
      if (k === cur) return;
      var first = cur < 0;
      cur = k;
      if (!first) { nav.classList.add('is-flash'); clearTimeout(flashT); flashT = setTimeout(function () { nav.classList.remove('is-flash'); }, 1800); }   // подпись новой остановки — на 1,8 с
      stops.forEach(function (a, i) { a.classList.toggle('is-past', i < k); a.classList.toggle('is-cur', i === k); if (i === k) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current'); });
    }
    function onScroll() { if (!raf) raf = requestAnimationFrame(update); }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    update();
  })();
})();

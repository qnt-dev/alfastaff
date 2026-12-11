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

  /* ---------- маршрут по странице: справа из рамки выходит врезка (зеркало соцсетей слева на первом экране) ----------
     Во врезке — номер раздела, его название вертикально и полоска: сколько раздела прочитано. На первом экране — только номер.
     Внизу врезки — красная точка «Заявка»: она заменяет плавающие «Оставить заявку» и «Наверх».
     Наведение, фокус с клавиатуры или касание открывает оглавление. На телефоне врезки нет (css/vision.css). */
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
    function pad(n) { return String(n).padStart(2, '0'); }
    function go(s) { if (window.AS && AS.lenis) AS.lenis.scrollTo(s, { offset: 0 }); else s.scrollIntoView({ behavior: 'smooth' }); }
    var nav = document.createElement('nav'), now = document.createElement('div'), ol = document.createElement('ol');
    nav.className = 'vrail'; nav.setAttribute('aria-label', 'Разделы страницы');
    now.className = 'vrail__now';
    now.innerHTML = '<b class="vrail__num" aria-hidden="true"></b><span class="vrail__of" aria-hidden="true">/' + pad(secs.length) + '</span>' +
      '<span class="vrail__name" aria-hidden="true"></span><i class="vrail__bar" aria-hidden="true"></i>';
    var goalSec = document.getElementById('contact'), goal = null;
    if (goalSec && secs.indexOf(goalSec) >= 0) {
      goal = document.createElement('a');
      goal.className = 'vrail__goal'; goal.href = '#contact'; goal.title = 'Заявка'; goal.setAttribute('aria-label', 'Заявка');
      goal.addEventListener('click', function (e) { e.preventDefault(); go(goalSec); });
      now.appendChild(goal);
    }
    var names = secs.map(label);
    var stops = secs.map(function (s, i) {
      if (!s.id) s.id = 'stop-' + (i + 1);
      var li = document.createElement('li'), a = document.createElement('a');
      a.className = 'vrail__stop' + (s === goalSec ? ' vrail__stop--goal' : '');
      a.href = '#' + s.id;
      a.innerHTML = '<b>' + pad(i + 1) + '</b> ' + names[i];   // пробел — чтобы экранный диктор читал «01 Начало», а не «01Начало»
      a.addEventListener('click', function (e) { e.preventDefault(); nav.classList.remove('is-open'); go(s); });
      li.appendChild(a); ol.appendChild(li);
      return a;
    });
    nav.appendChild(now); nav.appendChild(ol); document.body.appendChild(nav);
    document.documentElement.classList.add('has-vrail');
    // касание (нет наведения): номер открывает и закрывает оглавление, нажатие мимо — закрывает
    now.addEventListener('click', function (e) {
      if (e.target.closest('.vrail__goal') || matchMedia('(hover: hover)').matches) return;
      nav.classList.toggle('is-open');
    });
    document.addEventListener('click', function (e) { if (!nav.contains(e.target)) nav.classList.remove('is-open'); });
    var numEl = now.querySelector('.vrail__num'), nameEl = now.querySelector('.vrail__name'), barEl = now.querySelector('.vrail__bar');
    // высота названия — по самому длинному названию на странице: врезка не прыгает и ничего не обрезается
    function fit() {
      var m = nameEl.cloneNode(false), max = 0;
      m.style.cssText = 'position:absolute;visibility:hidden;height:auto;max-height:none;transition:none';
      now.appendChild(m);
      names.forEach(function (n, i) { if (i) { m.textContent = n; max = Math.max(max, m.getBoundingClientRect().height); } });
      now.removeChild(m);
      if (max) nav.style.setProperty('--name-h', Math.ceil(max) + 'px');
    }
    fit();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    var cur = -1, raf = 0;
    function update() {
      raf = 0;
      var mid = window.innerHeight * 0.4, k = 0, frac = 0;
      for (var i = 0; i < secs.length; i++) {
        var r = secs[i].getBoundingClientRect();
        if (r.top <= mid) { k = i; frac = Math.max(0, Math.min(1, (mid - r.top) / Math.max(1, r.height))); }
      }
      barEl.style.setProperty('--p', frac.toFixed(3));
      if (k === cur) return;
      cur = k;
      numEl.textContent = pad(k + 1);
      if (k > 0) nameEl.textContent = names[k];   // на первом экране название не меняем: врезка сворачивается до номера
      nav.classList.toggle('is-top', k === 0);
      if (goal) goal.classList.toggle('is-cur', secs[k] === goalSec);
      stops.forEach(function (a, i) { a.classList.toggle('is-cur', i === k); if (i === k) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current'); });
    }
    function onScroll() { if (!raf) raf = requestAnimationFrame(update); }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () { fit(); onScroll(); });
    update();
  })();
})();

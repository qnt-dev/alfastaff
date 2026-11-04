/* Альфа-Стафф · связка сферы и карты. Раз в 4 с точка объекта на сфере (там, где стоит
   его карточка) мягко вспыхивает, и от неё по макету объекта катится красная волна света. Волну рисует
   js/clay-holo.js: он берёт отсюда точку (AS.heroTie.source) и время цикла (AS.heroTie.cycle). Вспышка — SVG поверх
   страницы, без нажатий. Связка работает, только когда видны и карточка на сфере, и макет (AS.tieTarget).
   Без анимации (prefers-reduced-motion) связки нет. */
(function () {
  'use strict';
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var AS = window.AS = window.AS || {};
  var PERIOD = 4, FLASH = 0.7;   // с: цикл и вспышка точки; волна по макету стартует на пике вспышки
  var t0 = performance.now() / 1000, live = false, src = { x: 0, y: 0 };
  var NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'hero-tie'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<defs><filter id="hero-tie-blur" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="4" /></filter></defs>'
    + '<circle class="hero-tie__glow" r="6" filter="url(#hero-tie-blur)" /><circle class="hero-tie__core" r="2.5" />';
  var css = document.createElement('style');
  css.textContent = '.hero-tie{position:fixed;left:0;top:0;width:100vw;height:100vh;overflow:visible;pointer-events:none;z-index:7}'
    + '.hero-tie__glow{fill:#ff2a3a;opacity:0}.hero-tie__core{fill:#fff;opacity:0}';
  document.head.appendChild(css); document.body.appendChild(svg);
  var glow = svg.querySelector('.hero-tie__glow'), core = svg.querySelector('.hero-tie__core');
  var geo = null, sphereEl = null;

  AS.heroTie = {
    FLASH: FLASH,
    // точка объекта на сфере в px окна; null — карточки нет, точка на обороте сферы или макет не виден
    source: function () { return live ? src : null; },
    // номер цикла и секунды от его начала
    cycle: function (t) { var k = (t - t0) / PERIOD, n = Math.floor(k); return { n: n, c: (k - n) * PERIOD }; }
  };

  (function frame() {
    requestAnimationFrame(frame);
    geo = geo || document.querySelector('[data-hero-geo]');
    sphereEl = sphereEl || document.querySelector('[data-sphere="hero"]');
    var P = AS.heroSphere && AS.heroSphere.prompt;
    live = !!(P && P.visible && P.screen && P.screen.front && sphereEl && geo && !geo.hidden && geo._tieWh && AS.tieTarget && !document.hidden);
    if (!live) { glow.style.opacity = core.style.opacity = '0'; return; }
    var a = sphereEl.getBoundingClientRect(); src.x = a.left + P.screen.x; src.y = a.top + P.screen.y;
    var c = AS.heroTie.cycle(performance.now() / 1000).c, e = c < FLASH ? Math.pow(Math.sin(Math.PI * c / FLASH), 2) : 0;
    glow.setAttribute('cx', src.x.toFixed(1)); glow.setAttribute('cy', src.y.toFixed(1)); glow.setAttribute('r', (5 + 9 * e).toFixed(1));
    glow.style.opacity = (0.85 * e).toFixed(3);
    core.setAttribute('cx', src.x.toFixed(1)); core.setAttribute('cy', src.y.toFixed(1)); core.style.opacity = (0.9 * e).toFixed(3);
  })();
})();

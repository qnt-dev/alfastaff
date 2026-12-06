/* Санта у сферы на первом экране (06.12). Только на компьютере: на телефоне сфера во всю ширину, места рядом нет.
   Картинка assets/img/hero-santa.webp — 736×981, отзеркалена, фон прозрачный по контуру Санты.
   Точки картинки: передний край очков (172, 300); стёртый шарик, на который он смотрел, — (93, 376).
   Значит, взгляд идёт влево и вниз под 44°. Глаза ставим на эту линию, проведённую из центра сферы вверх-вправо,
   и чуть сдвигаем вправо и вверх: Санта смотрит в сферу чуть выше центра. Он стоит за сферой, шуба уходит за её край.
   В помпоне — знак «Альфа-Стафф»; он поворачивается вместе со сферой на тот же угол. */
(function () {
  var stage = document.querySelector('.hero .stage'), sphere = stage && stage.querySelector('.sphere');
  if (!stage || !sphere) return;
  var mob = window.matchMedia('(max-width: 900px)');
  var W = 736, H = 981, EYE = { x: 172, y: 300 }, BALL = { x: 93, y: 376 };
  var HAT_R = 545 - EYE.x;                               // от очков до правого края помпона (с запасом)
  var ang = Math.atan2(BALL.y - EYE.y, EYE.x - BALL.x);  // ≈ 44° вниз
  // h — высота картинки в долях диаметра сферы; dist — расстояние от центра сферы до глаз в радиусах; dx, dy — сдвиг вправо / вверх в радиусах
  var K = { h: 0.8, dist: 1.4, dx: 0.1, dy: 0.16 };
  // знак в помпоне. Видимый мех помпона: x 478…534, y 243…307 → центр (506, 275); левый край помпона прячется под колпак.
  // Радиус знака 21 — вокруг остаётся полоска меха: 7 единиц по бокам, 11 сверху и снизу (помпон овальный, 56 × 65).
  var POM = { x: 506, y: 275, r: 21 };
  var box, fig, mark, built = false;

  function build() {
    built = true;
    box = document.createElement('div'); box.className = 'hero-santa'; box.setAttribute('aria-hidden', 'true');
    fig = document.createElement('div'); fig.className = 'hero-santa__fig';
    var img = new Image(); img.alt = ''; img.decoding = 'async'; img.src = 'assets/img/hero-santa.webp';
    var logo = document.createElement('span'); logo.className = 'hero-santa__logo';
    logo.style.left = (POM.x - POM.r) / W * 100 + '%';
    logo.style.top = (POM.y - POM.r) / H * 100 + '%';
    logo.style.width = 2 * POM.r / W * 100 + '%';
    logo.innerHTML = '<svg viewBox="0 0 100 100" focusable="false"><use href="#mark-sm" width="100" height="100"/></svg>';
    fig.appendChild(img); fig.appendChild(logo); box.appendChild(fig); stage.appendChild(box);
    mark = logo.firstChild;
    place();
    var n = 0, t = setInterval(function () { place(); if (++n > 20) clearInterval(t); }, 250);   // сфера встаёт на место после загрузки
    (img.decode ? img.decode() : Promise.resolve()).catch(function () {}).then(function () { setTimeout(function () { box.classList.add('is-in'); }, 600); });
    window.addEventListener('resize', place);
    new IntersectionObserver(function (es) { live = es[0].isIntersecting; prev = null; }).observe(box);
    requestAnimationFrame(spin);
  }

  function place() {
    if (mob.matches) return;
    var st = stage.getBoundingClientRect(), sp = sphere.getBoundingClientRect(), hero = stage.closest('.hero').getBoundingClientRect();
    var R = sp.width / 2, cx = sp.left + R - st.left, cy = sp.top + R - st.top;
    var bw = document.documentElement.clientWidth - st.left;
    var ex = cx + (Math.cos(ang) * K.dist + K.dx) * R, ey = cy - (Math.sin(ang) * K.dist + K.dy) * R;
    var s = Math.min(K.h * sp.width / H, (bw - 8 - ex) / HAT_R);   // помпон не уходит за край экрана
    box.style.width = bw + 'px';
    box.style.height = (hero.bottom - st.top) + 'px';
    fig.style.width = W * s + 'px'; fig.style.left = ex - EYE.x * s + 'px'; fig.style.top = ey - EYE.y * s + 'px';
  }

  /* Знак крутится с той же скоростью, что и сфера: каждый кадр берём поворот сферы за кадр
     (разница кватернионов globe) и поворачиваем знак на тот же угол.
     Передняя сторона сферы едет вправо → знак по часовой стрелке. Сфера стоит — знак стоит. */
  var prev = null, deg = 0, live = true;
  function spin() {
    requestAnimationFrame(spin);
    var sph = window.AS && window.AS.heroSphere, g = sph && sph.globe;
    if (!g || !window.THREE || !live || document.hidden || mob.matches) { prev = null; return; }
    var q = g.quaternion;
    if (prev) {
      var d = q.clone().multiply(prev.invert());          // сфера вращается premultiply → поворот в мировых осях
      var w = d.w, x = d.x, y = d.y;
      if (w < 0) { w = -w; x = -x; y = -y; }
      var a = 2 * Math.acos(Math.min(1, w));
      if (a > 1e-6) {
        var dir = Math.abs(y) >= Math.abs(x) ? Math.sign(y) : Math.sign(x);
        deg = (deg + dir * a * 180 / Math.PI) % 360;
        mark.style.transform = 'rotate(' + deg + 'deg)';
      }
    }
    prev = q.clone();
  }

  function check() { if (!mob.matches && !built) build(); else if (built) place(); }
  check();
  if (mob.addEventListener) mob.addEventListener('change', check);
})();

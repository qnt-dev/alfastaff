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
    box = document.createElement('div'); box.className = 'hero-santa';
    fig = document.createElement('div'); fig.className = 'hero-santa__fig';
    var img = new Image(); img.alt = ''; img.decoding = 'async'; img.src = 'assets/img/hero-santa.webp';
    var logo = document.createElement('span'); logo.className = 'hero-santa__logo'; logo.setAttribute('aria-hidden', 'true');
    logo.style.left = (POM.x - POM.r) / W * 100 + '%';
    logo.style.top = (POM.y - POM.r) / H * 100 + '%';
    logo.style.width = 2 * POM.r / W * 100 + '%';
    logo.innerHTML = '<svg viewBox="0 0 100 100" focusable="false"><use href="#mark-sm" width="100" height="100"/></svg>';
    fig.appendChild(img); fig.appendChild(logo); box.appendChild(fig); stage.appendChild(box);
    mark = logo.firstChild;
    place();
    var n = 0, t = setInterval(function () { place(); if (++n > 20) clearInterval(t); }, 250);   // сфера встаёт на место после загрузки
    (img.decode ? img.decode() : Promise.resolve()).catch(function () {}).then(function () { setupTiles(img, logo); });
    window.addEventListener('resize', place);
    new IntersectionObserver(function (es) { live = es[0].isIntersecting; prev = null; }).observe(box);
    requestAnimationFrame(spin);
  }

  // Собираем силуэт из цветных квадратов. После последнего кадра остаётся исходная картинка.
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  function setupTiles(img, logo) {
    box.classList.add('is-in');
    if (!img.naturalWidth) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'hero-santa__tiles';
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Цвета мозаики берём с изображения вместе со знаком в текущем повороте.
    const symbol = document.getElementById('mark-sm');
    if (!symbol) return;
    const badge = new Image();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="' +
      symbol.getAttribute('viewBox') + '">' + symbol.innerHTML + '</svg>';
    badge.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    function sampleSanta(scale) {
      ctx.save();
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, W, H);
      ctx.translate(POM.x, POM.y);
      ctx.rotate(deg * Math.PI / 180);
      ctx.drawImage(badge, -POM.r, -POM.r, POM.r * 2, POM.r * 2);
      ctx.restore();
    }

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'hero-santa__trigger';
    trigger.setAttribute('aria-label', 'Запустить пиксельную анимацию Санты');
    fig.appendChild(trigger);
    let frame = null;

    function finish() {
      cancelAnimationFrame(frame);
      frame = null;
      canvas.remove();
      logo.style.clipPath = '';
      box.classList.remove('is-assembling');
    }

    function reveal(event) {
      if (!badge.naturalWidth || frame !== null || mob.matches || reduced.matches || document.hidden || !live) return;

      // Волна расходится от места нажатия. При запуске с клавиатуры — от очков.
      const bounds = fig.getBoundingClientRect();
      const cx = event.detail ? (event.clientX - bounds.left) * W / bounds.width : EYE.x;
      const cy = event.detail ? (event.clientY - bounds.top) * H / bounds.height : EYE.y;
      const radius = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy));
      const size = 20, cols = Math.ceil(W / size), rows = Math.ceil(H / size);
      canvas.width = cols;
      canvas.height = rows;
      sampleSanta(1 / size);
      let pixels;
      try {
        pixels = ctx.getImageData(0, 0, cols, rows).data;
      } catch {
        // При открытии HTML с диска чтение пикселей может быть недоступно.
        trigger.disabled = true;
        return;
      }
      const tiles = [];
      const palette = ['#b11621', '#ed3532', '#82101c', '#fff5e3', '#b4d7e7'];
      for (let i = 0; i < cols * rows; i++) {
        const a = pixels[4*i+3];
        if (a < 18) continue;
        const x = i % cols, y = Math.floor(i / cols);
        tiles.push({
          x: x * size, y: y * size, alpha: a / 255,
          tone: 'rgb(' + pixels.slice(4*i, 4*i+3).join(',') + ')',
          spark: palette[Math.floor(Math.random() * palette.length)],
          start: 640 * Math.hypot(x * size - cx, y * size - cy) / radius + Math.random() * 165,
          flash: Math.random() * 125
        });
      }
      canvas.width = W;
      canvas.height = H;
      fig.insertBefore(canvas, trigger);
      box.classList.add('is-assembling');
      const start = performance.now();
      const left = POM.x - POM.r, top = POM.y - POM.r;
      const scale = bounds.width / W;
      const edge = (POM.r * 2 + size) * scale, pad = size * scale;
      const outline = 'M-' + pad + ' -' + pad + 'H' + edge + 'V' + edge + 'H-' + pad + 'Z';

      function paint(now) {
        const time = now - start;
        if (reduced.matches || document.hidden || !live || mob.matches) return finish();
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(img, 0, 0, W, H);
        // Сам SVG остаётся на месте со светом, тенью и вращением.
        // Вырезаем в нём только те клетки, по которым сейчас идёт волна.
        let holes = '';
        let done = true;
        for (const tile of tiles) {
          const {x, y, alpha, tone, spark, flash} = tile;
          const t = time - tile.start;
          if (t >= 460) continue;
          done = false;
          if (t >= 0) {
            if (Math.abs(x + size / 2 - POM.x) < POM.r + size / 2 &&
                Math.abs(y + size / 2 - POM.y) < POM.r + size / 2) {
              holes += 'M' + (x - left) * scale + ' ' + (y - top) * scale +
                'h' + size * scale + 'v' + size * scale + 'h-' + size * scale + 'Z';
            }
            ctx.clearRect(x, y, size, size);
            const glow = t < 90 || (t > 175 + flash && t < 245 + flash);
            ctx.globalAlpha = alpha * (glow ? 0.88 : 0.75 + t / 1840);
            ctx.fillStyle = glow ? spark : tone;
            const gap = t < 180 ? 2 : 1;
            ctx.fillRect(x + gap, y + gap, size - 2*gap, size - 2*gap);
            ctx.globalAlpha = 1;
          }
        }
        logo.style.clipPath = holes ? 'path(evenodd, "' + outline + holes + '")' : '';
        if (done) return finish();
        frame = requestAnimationFrame(paint);
      }
      paint(start);
    }

    trigger.addEventListener('click', reveal);
    window.addEventListener('resize', () => {
      if (frame !== null) finish();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) finish();
    });
  }

  function place() {
    if (mob.matches) return;
    var st = stage.getBoundingClientRect(), sp = sphere.getBoundingClientRect(), hero = stage.closest('.hero').getBoundingClientRect();
    var R = sp.width / 2, cx = sp.left + R - st.left, cy = sp.top + R - st.top;
    var bw = document.documentElement.clientWidth - st.left;
    var ex = cx + (Math.cos(ang) * K.dist + K.dx) * R, ey = cy - (Math.sin(ang) * K.dist + K.dy) * R;
    // На узком ноутбуке справа от сферы нет полей. Поднимаем Санту за её верхний край.
    var minScale = Math.min(.61 * sp.width / H, Math.max(0, (sp.top - hero.top - 10) / 400));
    ex = Math.min(ex, bw - 8 - minScale * HAT_R);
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
    if (reduced.matches || !g || !window.THREE || !live || document.hidden || mob.matches) { prev = null; return; }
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

/* Полутон из точек в тёмных панелях: частые вопросы и знак в «Принципах».
   Каждый вопрос — своя цифра-ответ: атрибуты data-dots (цифра, [в скобках] — красным, | — новая строка), data-dots-pre (о чём),
   data-dots-cap (пояснение) на <details>. В цифре можно сослаться на данные страницы:
   {stat:rate-max} — текст [data-stat="rate-max"] внутри ответа, {objects} — число из [data-objects-count],
   {regions} — «в 4 регионах» из [data-regions-in].
   Точки стоят на шестигранной сетке: размер точки — заливка цифры под ней, свет падает сверху слева
   и медленно гуляет (на компьютере — за курсором). Смена ответа — волна слева направо: точки сжимаются
   и раздуваются уже по новой цифре. Открыт вопрос — его ответ; наведение на вопрос — подсказка;
   все закрыты — ответы идут по кругу. Вместо ответов можно дать картинку (opts.image — знак компании):
   красные части рисуются красными точками. Панель снова на экране — цифра или знак собирается заново. */
(function () {
  'use strict';
  var AS = window.AS = window.AS || {};
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var canHover = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var WHITE = '#f4f1ec', RED = '#d81f20', BG_DOT = 'rgba(255,255,255,.07)';
  var WAVE = 0.5, DOT_T = 0.42, CYCLE = 4200;

  function dpr() { return Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2); }
  function css(name, def) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || def; }
  function ks() { return (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function ease(u) { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); }
  function hash(i) { var s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

  // «0 [₽]» → [['0 ', 0], ['₽', 1]]
  function parts(src) {
    var out = [], re = /\[([^\]]*)\]|[^\[]+/g, m;
    while ((m = re.exec(src))) out.push(m[1] != null ? [m[1], 1] : [m[0], 0]);
    return out;
  }
  function fill(src, d) {
    return src.replace(/\{stat:([\w-]+)\}/g, function (_, k) {
      var el = d.querySelector('[data-stat="' + k + '"]'); return el ? el.textContent.trim() : '';
    }).replace(/\{objects\}/g, function () {
      var el = d.querySelector('[data-objects-count]'), n = el && el.textContent.match(/\d+/); return n ? n[0] : '';
    }).replace(/\{regions\}/g, function () {
      var el = d.querySelector('[data-regions-in]'); return el ? el.textContent.split(':')[0].trim() : '';
    });
  }

  // подпись в одну строку или в две; разрыв ближе к середине, предлог не остаётся в конце строки
  function wrap(ctx, text, maxW) {
    var wds = text.split(' ');
    if (!text || ctx.measureText(text).width <= maxW || wds.length < 2) return text ? [text] : [];
    var best = 1, bd = 1e9;
    for (var j = 1; j < wds.length; j++) {
      var dd = Math.abs(ctx.measureText(wds.slice(0, j).join(' ')).width - ctx.measureText(wds.slice(j).join(' ')).width);
      if (wds[j - 1].length <= 2) dd += 1e4;
      if (dd < bd) { bd = dd; best = j; }
    }
    return [wds.slice(0, best).join(' '), wds.slice(best).join(' ')];
  }
  function monoFont(ctx, w, k) {
    ctx.font = w + ' ' + (12 * k).toFixed(1) + 'px ' + css('--f-mono', '"JetBrains Mono", monospace');
    if ('letterSpacing' in ctx) ctx.letterSpacing = (0.06 * 12 * k).toFixed(2) + 'px';
  }

  function Halftone(canvas, opts) {
    this.c = canvas; this.ctx = canvas.getContext('2d'); this.opts = opts || {};
    this.items = (this.opts.items || []).filter(function (d) { return d.dataset.dots; });
    this.states = []; this.cur = -1; this.t0 = 0; this.visible = false; this.lightA = 0; this.aim = null;
    var self = this;
    canvas._ht = this;   // для проверки из консоли
    if (this.opts.image) {
      // знак ещё грузится — точек нет; загрузился — собирается волной
      this.img = new Image();
      this.img.onload = function () { self.states = []; self.replay(); };
      this.img.src = new URL(this.opts.image, document.baseURI).href;
    }
    this.count = this.items.length || (this.img ? 1 : 0);
    this.resize();
    new ResizeObserver(function () { self.resize(); }).observe(canvas);
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) {
      var v = es[0].isIntersecting;
      if (v && !self.visible) self.replay();
      self.visible = v;
    }, { threshold: 0.25 }).observe(canvas);
    else this.visible = true;
    this.wire();
    this.pick();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // какие вопросы открыты, наведение, смена по кругу
  Halftone.prototype.wire = function () {
    var self = this, timer = 0;
    this.items.forEach(function (d, i) {
      d.addEventListener('toggle', function () { clearTimeout(timer); timer = setTimeout(function () { self.pick(); }, 30); });
      var sum = d.querySelector('summary');
      if (canHover && sum) sum.addEventListener('pointerenter', function () { self.hover = i; self.show(i); });
    });
    var list = this.items[0] && this.items[0].parentNode;
    if (canHover && list) list.addEventListener('pointerleave', function () { self.hover = null; self.pick(); });
    var media = this.c.parentNode;
    if (canHover && media) {
      media.addEventListener('pointermove', function (e) {
        var r = self.c.getBoundingClientRect(), b = self.box;
        self.aim = Math.atan2(e.clientY - r.top - b.cy, e.clientX - r.left - b.cx);
      });
      media.addEventListener('pointerleave', function () { self.aim = null; });
    }
  };
  Halftone.prototype.pick = function () {
    var open = -1;
    this.items.forEach(function (d, i) { if (open < 0 && d.open) open = i; });
    this.cycling = open < 0;
    this.show(open < 0 ? Math.max(0, this.cur) : open);
    this.nextAt = performance.now() + CYCLE;
  };
  // для общих сплит-секций: шагов у панели нет, номер шага не трогает ответ
  Halftone.prototype.set = function () {};
  Halftone.prototype.refit = function () { this.resize(); };

  Halftone.prototype.resize = function () {
    var r = this.c.getBoundingClientRect(), d = dpr(), k = ks();
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height); this.k = k;
    this.c.width = Math.round(this.w * d); this.c.height = Math.round(this.h * d);
    this.ctx.setTransform(d, 0, 0, d, 0, 0);
    var reg = this.opts.region ? this.opts.region() : null, top = reg ? reg[0] : this.h * 0.12, bot = reg ? reg[1] : this.h * 0.56;
    if (!(bot - top > 80)) { top = this.h * 0.12; bot = this.h * 0.56; }
    var pad = this.w * (this.w < 700 ? 0.07 : 0.085);
    this.box = { x0: pad, x1: this.w - pad, y0: top, y1: bot, cx: this.w / 2, cy: (top + bot) / 2 };
    // шаг сетки — от ширины панели: ~70 точек на строку цифры
    var p = this.p = clamp((this.box.x1 - this.box.x0) / 70, 4.2, 8.6 * k), rh = p * 0.866;
    var gy0 = top - 30 * k, gy1 = bot + 6 * k, xs = [], ys = [];
    for (var j = 0, y = gy0; y <= gy1; j++, y += rh) for (var x = (j % 2 ? p / 2 : 0); x <= this.w; x += p) { xs.push(x); ys.push(y); }
    this.n = xs.length; this.X = new Float32Array(xs); this.Y = new Float32Array(ys);
    this.gy = [gy0, gy1];
    // волна: задержка точки по горизонтали + немного случайности
    this.delay = new Float32Array(this.n);
    for (var i = 0; i < this.n; i++) this.delay[i] = clamp((this.X[i] - this.box.x0) / (this.box.x1 - this.box.x0), 0, 1) * WAVE + hash(i) * 0.08;
    // фон — тусклая сетка, к краям гаснет
    var bg = this.bg = document.createElement('canvas'); bg.width = this.c.width; bg.height = this.c.height;
    var bx = bg.getContext('2d'); bx.setTransform(d, 0, 0, d, 0, 0); bx.fillStyle = BG_DOT;
    for (i = 0; i < this.n; i++) {
      var X = this.X[i], Y = this.Y[i];
      var f = clamp(Math.min(Y - gy0, gy1 - Y, X + 30, this.w - X) / (60 * k), 0, 1);
      if (f <= 0) continue;
      bx.globalAlpha = f; bx.beginPath(); bx.arc(X, Y, 0.75 * k, 0, 6.2832); bx.fill();
    }
    // точки сейчас (с чего начнётся следующая волна) и цель
    var oldC = this.curC;
    this.curC = new Float32Array(this.n); this.curR = new Uint8Array(this.n);
    this.fromC = new Float32Array(this.n); this.fromR = new Uint8Array(this.n);
    this.states = []; this.empty = null;
    if (oldC && this.cur >= 0) { var s = this.state(this.cur); this.curC.set(s.c); this.curR.set(s.r); this.fromC.set(s.c); this.fromR.set(s.r); this.t0 = 0; }
    this.kick();
  };

  // маска цифры → заливка под каждой точкой сетки (среднее по квадрату ~2 шага, через суммы)
  Halftone.prototype.state = function (i) {
    if (this.states[i]) return this.states[i];
    var b = this.box, k = this.k, W = Math.ceil(this.w), H = Math.ceil(this.h);
    var mc = document.createElement('canvas'); mc.width = W; mc.height = H;
    var x = mc.getContext('2d'), L = this.items.length ? this.text(x, this.items[i]) : this.picture(x);
    if (!L) return this.empty || (this.empty = { c: new Float32Array(this.n), r: new Uint8Array(this.n), pre: '', lines: [], top: 0, bot: 0 });
    var cv = this.cover(x, W, H, L.gTop, L.gBot);
    return (this.states[i] = { c: cv.c, r: cv.r, pre: L.pre, lines: L.lines, top: L.top, bot: L.bot });
  };
  // знак: по центру области, во всю её высоту (не выше 280 px)
  Halftone.prototype.picture = function (x) {
    var im = this.img, b = this.box, k = this.k;
    if (!im || !im.complete || !im.naturalWidth) return null;
    var gTop = b.y0 + 4 * k, gBot = b.y1 - 4 * k, hh = Math.min(gBot - gTop, 280 * k, (b.x1 - b.x0) * im.naturalHeight / im.naturalWidth);
    var ww = hh * im.naturalWidth / im.naturalHeight, y0 = (gTop + gBot - hh) / 2;
    x.drawImage(im, b.cx - ww / 2, y0, ww, hh);
    return { gTop: y0, gBot: y0 + hh, pre: '', lines: [], top: y0, bot: y0 + hh };
  };
  // ответ: цифра шрифтом заголовков, сверху «о чём», снизу пояснение
  Halftone.prototype.text = function (x, d) {
    var b = this.box, k = this.k, FD = css('--f-display', '"Wix Madefor Display", sans-serif');
    // «Не|нужен» — две строки: слово крупнее и читается в точках
    // слова — заглавными, чтобы все буквы были одной высоты («МЫ», а не «Мы»)
    var up = function (t) { return (t || '').toUpperCase(); }, rw = b.x1 - b.x0;
    var rows = up(fill(d.dataset.dots, d)).split('|').map(parts);
    monoFont(x, 600, k);
    var lines = wrap(x, up(fill(d.dataset.dotsCap || '', d)), rw);
    if ('letterSpacing' in x) x.letterSpacing = '0px';
    x.textBaseline = 'alphabetic';
    // слова — чуть тоньше цифр: у «ж», «е» остаются просветы между точками
    var wt = /[а-яё]{2}/i.test(d.dataset.dots) ? 700 : 800;
    function measure(fs) {
      x.font = wt + ' ' + fs + 'px ' + FD;
      return rows.map(function (pr) {
        var m = x.measureText(pr.map(function (q) { return q[0]; }).join(''));
        return { w: m.width, asc: m.actualBoundingBoxAscent, des: m.actualBoundingBoxDescent };
      });
    }
    var LH = 0.86, ms = measure(100), last = ms.length - 1;
    var maxW = Math.max.apply(null, ms.map(function (r) { return r.w; })), totH = ms[0].asc + last * 100 * LH + ms[last].des;
    // место под цифру: сверху — подпись «о чём», снизу — пояснение (в две строки — ниже на строку)
    var gTop = b.y0 + 26 * k, gBot = b.y1 - 30 * k - (lines.length > 1 ? 17 * k : 0);
    // одна строка — не выше 200 px: короткий ответ («0») не должен давить на заголовок и значок справа
    var fs = Math.min(100 * rw * 0.92 / maxW, 100 * (gBot - gTop) / totH, last ? 1e9 : 100 * 200 * k / totH);
    ms = measure(fs);
    var hh = ms[0].asc + last * fs * LH + ms[last].des, top = (gTop + gBot - hh) / 2, by = top + ms[0].asc;
    rows.forEach(function (pr, j) {
      var tx = b.cx - ms[j].w / 2, ty = by + j * fs * LH;
      pr.forEach(function (q) { x.fillStyle = q[1] ? '#f00' : '#fff'; x.fillText(q[0], tx, ty); tx += x.measureText(q[0]).width; });
    });
    return { gTop: gTop, gBot: gBot, pre: up(fill(d.dataset.dotsPre || '', d)), lines: lines, top: top, bot: top + hh };
  };
  Halftone.prototype.cover = function (x, W, H, gTop, gBot) {
    var px = x.getImageData(0, 0, W, H).data;
    // суммы по прямоугольникам: заливка и доля красного
    var SA = new Float32Array((W + 1) * (H + 1)), SR = new Float32Array((W + 1) * (H + 1));
    for (var yy = 0; yy < H; yy++) {
      var ra = 0, rr = 0;
      for (var xx = 0; xx < W; xx++) {
        var o = (yy * W + xx) * 4, a = px[o + 3] / 255;
        ra += a; if (px[o] > px[o + 1] * 1.5) rr += a;
        var q = (yy + 1) * (W + 1) + xx + 1;
        SA[q] = SA[q - W - 1] + ra; SR[q] = SR[q - W - 1] + rr;
      }
    }
    function box(S, cx, cy, h) {
      var x0 = clamp(Math.round(cx - h), 0, W), x1 = clamp(Math.round(cx + h), 0, W), y0 = clamp(Math.round(cy - h), 0, H), y1 = clamp(Math.round(cy + h), 0, H);
      var ar = (x1 - x0) * (y1 - y0); if (ar <= 0) return 0;
      return (S[y1 * (W + 1) + x1] - S[y0 * (W + 1) + x1] - S[y1 * (W + 1) + x0] + S[y0 * (W + 1) + x0]) / ar;
    }
    var c = new Float32Array(this.n), r = new Uint8Array(this.n), h1 = this.p * 0.95, h2 = this.p * 0.55;
    for (var n = 0; n < this.n; n++) {
      var X = this.X[n], Y = this.Y[n];
      if (Y < gTop - this.p * 2 || Y > gBot + this.p * 2) continue;
      var cov = (box(SA, X, Y, h1) + box(SA, X, Y, h2)) / 2;
      if (cov < 0.04) continue;
      c[n] = Math.sqrt(cov);
      var red = box(SR, X, Y, h1); r[n] = red > box(SA, X, Y, h1) * 0.5 ? 1 : 0;
    }
    return { c: c, r: r };
  };

  Halftone.prototype.show = function (i) {
    if (!this.count || i === this.cur) return;
    // волна начинается с того, что видно сейчас (даже если прошлая волна не закончилась)
    this.fromC.set(this.curC); this.fromR.set(this.curR);
    this.prev = this.cur; this.cur = i; this.t0 = performance.now();
    this.kick();
  };
  Halftone.prototype.kick = function () { this.dirty = true; };
  // собрать текущую картинку заново из пустоты
  Halftone.prototype.replay = function () {
    if (!this.fromC || reduce) return;
    this.fromC.fill(0); this.fromR.fill(0); this.prev = -1; this.t0 = performance.now();
  };

  Halftone.prototype.loop = function (now) {
    requestAnimationFrame(this.loop);
    if (!this.visible || document.hidden || this.cur < 0) return;
    if (now - (this.last || 0) < 1000 / 30 - 2) return;
    this.last = now;
    // по кругу, пока ни один вопрос не открыт и курсор не на вопросе
    if (this.cycling && this.items.length > 1 && this.hover == null && !reduce && now > this.nextAt && now - this.t0 > 1500) {
      this.nextAt = now + CYCLE; this.show((this.cur + 1) % this.items.length);
    }
    var s = this.state(this.cur), ctx = this.ctx, b = this.box, k = this.k, p = this.p, n = this.n;
    var st = reduce ? 9 : (now - this.t0) / 1000, moving = st < WAVE + 0.1 + DOT_T;
    // свет: сверху слева, медленно гуляет; на компьютере поворачивается к курсору
    var base = Math.atan2(-0.45, -0.35), want = this.aim != null ? this.aim + Math.PI : base + (reduce ? 0 : 0.35 * Math.sin(now / 1000 * 0.3));
    var da = Math.atan2(Math.sin(want - this.lightA), Math.cos(want - this.lightA));
    this.lightA = this.lightA ? this.lightA + da * 0.08 : base;
    var lc = Math.cos(this.lightA) * 0.57, ls = Math.sin(this.lightA) * 0.57, rw = b.x1 - b.x0, rh = b.y1 - b.y0;
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.globalAlpha = 1; ctx.drawImage(this.bg, 0, 0, this.w, this.h);
    var paths = [new Path2D(), new Path2D()], R = p * 0.5;
    for (var i = 0; i < n; i++) {
      var cv, col;
      if (moving) {
        var u = (st - this.delay[i]) / DOT_T;
        if (u <= 0) { cv = this.fromC[i]; col = this.fromR[i]; }
        else if (u < 0.5) { cv = this.fromC[i] * (1 - ease(u * 2)); col = this.fromR[i]; }
        else { cv = s.c[i] * ease((u - 0.5) * 2); col = s.r[i]; }
      } else { cv = s.c[i]; col = s.r[i]; }
      this.curC[i] = cv; this.curR[i] = col;
      if (cv <= 0.01) continue;
      var lx = (this.X[i] - b.x0) / rw - 0.5, ly = (this.Y[i] - b.y0) / rh - 0.5;
      var light = clamp(0.92 + lc * lx + ls * ly, 0.55, 1.12);
      var rad = R * cv * light;
      if (rad < 0.35) continue;
      rad = Math.max(0.7 * k * Math.min(1, cv * 4), rad);
      paths[col].moveTo(this.X[i] + rad, this.Y[i]); paths[col].arc(this.X[i], this.Y[i], rad, 0, 6.2832);
    }
    ctx.globalAlpha = 0.95; ctx.fillStyle = WHITE; ctx.fill(paths[0]);
    ctx.globalAlpha = 1; ctx.fillStyle = RED; ctx.fill(paths[1]);
    // подписи: старая гаснет сразу, новая проявляется за волной
    var a = reduce ? 1 : ease((st - WAVE * 0.6) / 0.35);
    var old = this.prev != null && this.prev >= 0 && this.states[this.prev], ao = reduce ? 0 : 1 - ease(st / 0.2);
    if (old && ao > 0) this.labels(old, ao);
    this.labels(s, a);
    ctx.globalAlpha = 1;
  };
  Halftone.prototype.labels = function (s, a) {
    var ctx = this.ctx, k = this.k, b = this.box;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    if (s.pre) { monoFont(ctx, 700, k); ctx.globalAlpha = a * 0.9; ctx.fillStyle = RED; ctx.fillText(s.pre, b.cx, s.top - 16 * k); }
    monoFont(ctx, 600, k); ctx.globalAlpha = a * 0.6; ctx.fillStyle = '#fff';
    s.lines.forEach(function (ln, j) { ctx.fillText(ln, b.cx, s.bot + 28 * k + j * 17 * k); });
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  };

  AS.Halftone = Halftone;
})();

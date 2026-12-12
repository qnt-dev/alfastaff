(function () {
  const link = document.querySelector('.telegram-link');
  if (!link) return;
  const desktop = matchMedia('(hover: hover) and (min-width: 901px)');
  let timer;

  function close() {
    clearTimeout(timer);
    link.classList.remove('is-open');
  }
  function open() {
    clearTimeout(timer);
    if (desktop.matches) link.classList.add('is-open');
  }

  link.addEventListener('pointerenter', event => {
    if (!desktop.matches || event.pointerType === 'touch') return;
    clearTimeout(timer);
    timer = setTimeout(open, 100);
  });
  link.addEventListener('pointerleave', () => {
    clearTimeout(timer);
    if (!link.matches(':focus-visible')) timer = setTimeout(close, 180);
  });
  link.addEventListener('focus', () => {
    if (link.matches(':focus-visible')) open();
  });
  link.addEventListener('blur', close);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') close();
  });
  document.addEventListener('pointerdown', event => {
    if (!link.contains(event.target)) close();
  });
  desktop.addEventListener('change', close);

  if (new URLSearchParams(location.search).get('telegram') === '1') {
    open();
    window.addEventListener('scroll', close, { once: true });
  }
})();

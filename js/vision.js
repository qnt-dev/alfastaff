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
})();

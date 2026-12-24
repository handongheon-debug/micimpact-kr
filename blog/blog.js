/* MICIMPACT MAGAZINE — blog.js : /blog/ 카테고리 필터 (의존성 0) */
(function () {
  'use strict';
  var btns = Array.prototype.slice.call(document.querySelectorAll('[data-filter]'));
  var rows = Array.prototype.slice.call(document.querySelectorAll('.row[data-cat]'));
  var empty = document.querySelector('[data-empty]');
  if (!btns.length || !rows.length) return;

  var known = {};
  btns.forEach(function (b) { known[b.getAttribute('data-filter')] = true; });
  known.ALL = true;

  function apply(cat, push) {
    if (!known[cat]) cat = 'ALL';
    var shown = 0;
    rows.forEach(function (r) {
      var ok = cat === 'ALL' || r.getAttribute('data-cat') === cat;
      r.hidden = !ok;
      if (ok) shown++;
    });
    btns.forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-filter') === cat ? 'true' : 'false');
    });
    if (empty) empty.hidden = shown > 0;
    if (push) {
      try {
        var u = new URL(window.location.href);
        if (cat === 'ALL') u.searchParams.delete('cat');
        else u.searchParams.set('cat', cat);
        window.history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
      } catch (err) { /* file:// 등에서는 무시 */ }
    }
  }

  btns.forEach(function (b) {
    b.addEventListener('click', function () { apply(b.getAttribute('data-filter'), true); });
  });

  var initial = 'ALL';
  try {
    var p = new URLSearchParams(window.location.search).get('cat');
    if (p && known[p]) initial = p;
  } catch (err) { /* noop */ }
  apply(initial, false);
})();

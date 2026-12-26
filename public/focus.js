'use strict';
// "We're starting in <area>" progress, on the homepage and the diners page.
// The area and the goal come from src/focus-area.js.
(function () {
  var el = document.getElementById('focus'); if (!el) return;
  function text(tag, cls, t) { var n = document.createElement(tag); if (cls) n.className = cls; n.textContent = t; return n; }
  window.FSFocus = function () {
    fetch('/api/focus').then(function (r) { return r.ok ? r.json() : null; }).then(function (f) {
      if (!f) return;
      var box = document.createElement('div'), bar = document.createElement('div'), fill = document.createElement('i');
      box.className = 'focus-in' + (el.tagName === 'SECTION' ? ' wrap' : '');
      var words = document.createElement('div');
      words.appendChild(text('b', '', 'We’re starting in ' + f.name + ', ' + f.city + '.'));
      words.appendChild(text('span', '', 'Our first goal is ' + f.target + ' places there rated by real diners. You can still rate a place anywhere in India.'));
      var prog = document.createElement('div'); prog.className = 'focus-prog';
      prog.appendChild(text('b', '', f.rated + ' of ' + f.target + ' rated'));
      bar.className = 'focus-bar'; fill.style.width = Math.min(100, f.rated / f.target * 100) + '%'; bar.appendChild(fill); prog.appendChild(bar);
      box.appendChild(words); box.appendChild(prog);
      if (el.tagName === 'SECTION') { var a = text('a', 'btn btn-stamp', 'Rate a place in ' + f.name); a.href = '/diners#rate'; box.appendChild(a); }
      el.replaceChildren(box); el.hidden = false;
    }).catch(function () {});
  };
  window.FSFocus();
})();

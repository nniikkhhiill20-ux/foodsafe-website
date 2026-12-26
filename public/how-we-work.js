'use strict';
// Prints the 23-point checklist from checklist.js, numbered straight through.
(function () {
  var box = document.getElementById('hwList'), n = 1;
  window.FS_CHECKLIST.forEach(function (s) {
    var d = document.createElement('div'), h = document.createElement('h3'), ol = document.createElement('ol');
    h.textContent = s.name; ol.start = n;
    s.items.forEach(function (it) {
      var li = document.createElement('li'); li.textContent = it[1]; n++;
      if (it[2]) { var c = document.createElement('span'); c.className = 'crit'; c.textContent = 'Critical'; li.append(' ', c); }
      ol.appendChild(li);
    });
    d.append(h, ol); box.appendChild(d);
  });
})();

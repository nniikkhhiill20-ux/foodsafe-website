'use strict';
// Homepage: live numbers for the diner record. (The old pledge section was
// folded into the diner flow: the "I check before I eat" badge after a first
// rating. Past pledges stay in the database and /api/pledge still works.)
(function () {
  // Old links to sections that moved off the homepage.
  var MOVED = { kitchens: null, audit: '/kitchens', badge: '/kitchens', pricing: '/kitchens', rate: '/diners', mine: '/diners', national: '/diners', lookup: '/diners' };
  var h = location.hash.slice(1); if (MOVED[h]) { location.replace(MOVED[h] + '#' + h); return; }
  function nfmt(n) { return Number(n || 0).toLocaleString('en-IN'); }
  fetch('/api/stats').then(function (r) { return r.ok ? r.json() : null; }).then(function (s) {
    if (!s) return;
    var set = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
    set('cReviews', nfmt(s.reviews)); set('cAsked', nfmt(s.askedKitchens)); set('cOutlets', nfmt(s.outlets));
    set('cCities', nfmt(s.cities)); set('cAsks', nfmt(s.asks));
    // Totals only once there are enough real ratings to mean something.
    document.getElementById('community').hidden = s.early;
    document.getElementById('earlyNote').hidden = !s.early;
    document.getElementById('asksLine').hidden = s.early || !s.asks;
  }).catch(function () {});
})();

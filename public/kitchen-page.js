'use strict';
(function () {
  var COLORS = { A: '#1E9E5A', B: '#E8912B', C: '#E0432F', D: '#A32118' };
  function esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function stars(n) { var f = Math.round(n), s = ''; for (var i = 1; i <= 5; i++) s += i <= f ? '★' : '☆'; return s; }
  function rel(iso) { var d = (Date.now() - new Date(iso).getTime()) / 86400000; return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 30 ? Math.round(d) + ' days ago' : d < 365 ? Math.round(d / 30) + ' mo ago' : Math.round(d / 365) + ' yr ago'; }
  var card = document.getElementById('kCard');
  var m = location.pathname.match(/\/r\/(\d+)/);
  if (!m) { card.innerHTML = '<div class="rev-empty"><div class="big">Not found</div></div>'; return; }
  fetch('/api/restaurants/' + m[1]).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (o) {
    document.title = o.name + ' — FoodSafe Pro kitchen record';
    var has = o.reviewCount > 0, col = COLORS[o.grade] || '#3a4b55';
    card.innerHTML =
      '<div class="rev-top"><div class="grade-stamp ' + (has ? '' : 'empty') + '" style="' + (has ? 'background:' + col : '') + '"><span class="g">' + esc(o.grade || '?') + '</span><span class="s">GRADE</span></div>' +
      '<div><div class="name">' + esc(o.name) + '</div><div class="sub">' + esc([o.cuisine, o.address, o.city].filter(Boolean).join(' · ') || 'Restaurant') + (has ? ' · score ' + o.score + '/100' : '') + '</div>' +
      '<div class="stars">' + stars(o.avgStars) + '<b>' + (has ? o.avgStars.toFixed(1) + ' · ' + o.reviewCount.toLocaleString('en-IN') + ' review' + (o.reviewCount === 1 ? '' : 's') : 'no reviews yet') + '</b></div></div></div>' +
      '<div class="rev-body">' +
        '<div class="vstat"><span class="vdot"></span><span><b>Community-graded</b>This kitchen has not had a FoodSafe Pro verified audit yet. The grade comes from diner reviews only.</span></div>' +
        (o.fssai ? '<div class="fssai on"><span>FSSAI licence <b>on record</b> · <span class="mono">' + esc(o.fssai) + '</span></span> <a href="https://foscos.fssai.gov.in/" target="_blank" rel="noopener">verify ↗</a></div>' : '') +
        ((o.flags || []).length ? '<p class="rlabel">What diners report</p><div class="flags">' + o.flags.map(function (f) { return '<span class="flag">' + esc(f.flag) + ' <b>' + esc(f.c) + '</b></span>'; }).join('') + '</div>' : '') +
        ((o.reviews || []).length ? '<p class="rlabel">Recent reviews</p><div class="comments">' + o.reviews.map(function (r) { return '<div class="cmt"><div class="meta"><span class="st">' + stars(r.stars).slice(0, r.stars) + '</span> ' + esc(r.author) + ' · ' + rel(r.createdAt) + '</div>' + (r.comment ? '<p>' + esc(r.comment) + '</p>' : '') + '</div>'; }).join('') + '</div>' : '') +
        '<div id="kNom"></div>' +
        '<div class="kp-actions"><a class="btn btn-stamp" href="/diners#rate">Rate this kitchen</a><a class="btn btn-wa" id="kWa" target="_blank" rel="noopener" href="#">Share on WhatsApp</a><a class="btn btn-ghost" href="/">About FoodSafe Pro</a></div>' +
      '</div>';
    if (window.FSShare) {
      document.getElementById('kNom').appendChild(FSShare.nominateBox({ id: o.id, name: o.name, city: o.city, nominations: o.nominations || 0 }));
      document.getElementById('kWa').href = FSShare.waLink((has ? o.name + ' has a ' + o.grade + ' hygiene grade from diners' : 'Nobody has rated the hygiene at ' + o.name + ' yet') + ' on FoodSafe Pro. See it or rate it: ' + (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? location.origin : 'https://www.food-safe.in') + '/r/' + o.id);
    } else document.getElementById('kWa').remove();
  }).catch(function () { card.innerHTML = '<div class="rev-empty"><div class="big">Not found</div><div>This kitchen is not on the register.</div></div>'; });
})();

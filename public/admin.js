'use strict';
(function () {
  var COLORS = { A: '#1E9E5A', B: '#E8912B', C: '#E0432F', D: '#A32118', none: '#8595A0' };
  function gc(g) { return COLORS[g] || COLORS.none; }
  function esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function nfmt(n) { return Number(n).toLocaleString('en-IN'); }

  var map = L.map('natmap').setView([22.5, 80], 5);
  FSBasemap(map);
  var layer = L.layerGroup().addTo(map);

  async function load() {
    var data;
    try {
      var r = await fetch('/api/admin/map', { headers: { 'Accept': 'application/json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      data = await r.json();
    } catch (e) { document.getElementById('live').textContent = 'Error'; return; }

    var outlets = data.outlets || [], cities = data.cities || [];
    var totReviews = 0, starSum = 0;
    outlets.forEach(function (o) { o.reviewCount = Number(o.reviewCount) || 0; o.avgStars = Number(o.avgStars) || 0; totReviews += o.reviewCount; starSum += o.avgStars * o.reviewCount; });
    document.getElementById('tReviews').textContent = nfmt(totReviews);
    document.getElementById('tOutlets').textContent = nfmt(outlets.length);
    document.getElementById('tScore').textContent = totReviews ? Math.round((starSum / totReviews) * 20) : 0;
    document.getElementById('tCities').textContent = cities.length;

    layer.clearLayers();
    outlets.forEach(function (o) {
      var radius = 5 + Math.sqrt(o.reviewCount || 0) * 1.8;
      var m = L.circleMarker([o.lat, o.lng], { radius: Math.min(radius, 26), color: '#fff', weight: 1.5, fillColor: gc(o.grade), fillOpacity: 0.8 });
      m.bindPopup('<b>' + esc(o.name) + '</b><br>' + esc(o.city || '') + '<br>' + (o.grade ? 'Grade ' + o.grade + ' · ' + o.score + '/100' : 'unrated') + ' · ' + nfmt(o.reviewCount) + ' reviews');
      m.addTo(layer);
    });

    var rows = cities.map(function (c) {
      return '<div class="trow"><span class="c">' + esc(c.city) + ' <span class="r">· ' + c.outlets + ' outlets</span></span>' +
        '<span class="r">' + nfmt(c.reviews) + '</span>' +
        '<span class="sc" style="background:' + gc(c.avgScore >= 82 ? 'A' : c.avgScore >= 64 ? 'B' : c.avgScore >= 45 ? 'C' : 'D') + '">' + c.avgScore + '</span></div>';
    }).join('');
    document.getElementById('cityRows').innerHTML = rows || '<div class="trow"><span>No data yet</span></div>';
  }
  async function loadModeration() {
    var wrap = document.getElementById('modRows'); if (!wrap) return;
    try {
      var r = await fetch('/api/admin/reviews'); var d = await r.json();
      var list = d.reviews || [];
      wrap.innerHTML = list.map(function (x) {
        var stars = ''; for (var i = 0; i < x.stars; i++) stars += '★';
        return '<div class="modrow' + (x.status === 'hidden' ? ' hidden-row' : '') + '">' +
          '<div class="modmain"><b>' + esc(x.restaurant) + '</b>' + (x.city ? ' <span class="r">· ' + esc(x.city) + '</span>' : '') +
            ' <span class="r">· ' + stars + '</span>' + (x.reports ? '<span class="rep">⚑ ' + x.reports + '</span>' : '') + (x.status === 'hidden' ? '<span class="rep">hidden</span>' : '') +
            '<div class="modcmt">' + esc(x.comment || '(no comment)') + ' — ' + esc(x.author || 'Anonymous') + '</div></div>' +
          '<div class="modbtns">' +
            (x.status === 'hidden'
              ? '<button class="btn btn-ghost mod" data-act="unhide" data-id="' + x.id + '">Unhide</button>'
              : '<button class="btn btn-ghost mod" data-act="hide" data-id="' + x.id + '">Hide</button>') +
            '<button class="btn btn-ghost mod" data-act="delete" data-id="' + x.id + '">Delete</button>' +
          '</div></div>';
      }).join('') || '<div class="modrow"><span class="modmain">No reviews yet.</span></div>';
      Array.prototype.forEach.call(wrap.querySelectorAll('.mod'), function (b) {
        b.onclick = function () { modAction(b.getAttribute('data-act'), b.getAttribute('data-id')); };
      });
    } catch (e) { wrap.innerHTML = '<div class="modrow"><span class="modmain">Could not load reviews.</span></div>'; }
  }
  async function modAction(act, id) {
    if (act === 'delete' && !confirm('Delete this review permanently?')) return;
    var url = '/api/admin/reviews/' + id + (act === 'delete' ? '' : '/' + act);
    try { await fetch(url, { method: act === 'delete' ? 'DELETE' : 'POST' }); loadModeration(); load(); }
    catch (e) {}
  }

  var clearBtn = document.getElementById('clearSeedBtn');
  if (clearBtn) clearBtn.onclick = async function () {
    if (!confirm('Delete all fictional sample (seed) restaurants and their reviews? Real community/OSM data is kept. This cannot be undone.')) return;
    clearBtn.disabled = true; clearBtn.textContent = 'Clearing…';
    try {
      var r = await fetch('/api/admin/clear-seed', { method: 'POST' });
      var d = await r.json();
      if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status));
      document.getElementById('clearSeedMsg').textContent = 'Removed ' + (d.deleted || 0) + ' sample outlets. Set SEED_ON_START=false in Railway so they do not return.';
      load();
    } catch (e) { document.getElementById('clearSeedMsg').textContent = 'Failed: ' + e.message; }
    clearBtn.disabled = false; clearBtn.textContent = 'Clear sample (seed) data';
  };

  load();
  loadModeration();

  // ---- self-audit reports ----
  (async function loadAudits() {
    var el = document.getElementById('auditRows'); if (!el) return;
    try {
      var r = await fetch('/api/admin/audits', { headers: { 'Accept': 'application/json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var list = (await r.json()).audits || [];
      el.innerHTML = list.length ? list.map(function (a) {
        return '<div class="modrow"><div class="modmain"><b>' + esc(a.outlet) + '</b> <span class="r">' + esc(a.score) + '% · ' + esc(a.risk) + ' risk · ' + esc(a.answered) + ' answered · ' + a.photos.length + ' photos</span>' +
          '<div class="modcmt">' + esc(a.reportId) + (a.licence ? ' · FSSAI ' + esc(a.licence) : '') + (a.by ? ' · by ' + esc(a.by) : '') + ' · previous audit: ' + esc(a.prior && a.prior.audited === 'yes' ? [a.prior.type, a.prior.agency, a.prior.date, a.prior.result].filter(Boolean).join(', ') || 'yes' : (a.prior && a.prior.audited) || 'not answered') + ' · ' + new Date(a.createdAt).toLocaleString('en-IN') + ' · ' + esc(a.status) + '</div>' +
          '<div class="auditphotos">' + a.photos.map(function (p) { return '<a href="/api/admin/audit-photo/' + encodeURIComponent(p.id) + '" target="_blank" rel="noopener" title="' + esc(p.item) + (p.counted ? '' : ' (not counted)') + '"><img loading="lazy" src="/api/admin/audit-photo/' + encodeURIComponent(p.id) + '" alt="Evidence for ' + esc(p.item) + '"' + (p.counted ? '' : ' class="nc"') + '></a>'; }).join('') + '</div></div></div>';
      }).join('') : '<div class="modrow"><span class="modcmt">No reports yet.</span></div>';
    } catch (e) { el.innerHTML = '<div class="modrow"><span class="modcmt">Could not load reports.</span></div>'; }
  })();

  // ---- audit nominations ----
  (async function loadNoms() {
    var el = document.getElementById('nomRows'); if (!el) return;
    try {
      var r = await fetch('/api/admin/nominations', { headers: { 'Accept': 'application/json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var list = (await r.json()).nominations || [];
      el.innerHTML = list.length ? list.map(function (n) {
        return '<div class="modrow"><div class="modmain"><b>' + esc(n.name) + '</b> <span class="r">' + esc(n.city || '') + ' · ' + esc(n.count) + ' diner' + (n.count == 1 ? '' : 's') + ' asking</span>' +
          '<div class="modcmt">Last asked ' + new Date(n.last).toLocaleString('en-IN') + ' · <a href="/r/' + encodeURIComponent(n.id) + '" target="_blank" rel="noopener">kitchen page</a>' +
            (n.phone ? ' · <a href="tel:' + esc(n.phone.replace(/[^0-9+]/g, '')) + '">' + esc(n.phone) + '</a>' : '') +
            (n.waPhone ? ' · <a href="https://wa.me/' + esc(n.waPhone) + '" target="_blank" rel="noopener">WhatsApp</a>' : '') +
            (n.website ? ' · <a href="' + esc(n.website) + '" target="_blank" rel="noopener noreferrer">website</a>' : '') + '</div></div>' +
          '<button type="button" class="btn btn-ghost" data-outreach="' + esc(n.id) + '">Copy outreach message</button></div>';
      }).join('') : '<div class="modrow"><span class="modcmt">No nominations yet.</span></div>';
      // A ready message for the founder to send the restaurant (WhatsApp, Instagram DM, phone or in person).
      el.onclick = function (e) {
        var b = e.target.closest('[data-outreach]'); if (!b) return;
        var n = list.filter(function (x) { return String(x.id) === b.getAttribute('data-outreach'); })[0]; if (!n) return;
        var url = 'https://www.food-safe.in/r/' + n.id;
        var msg = 'Hi ' + n.name + ' team, this is FoodSafe Pro. ' + n.count + ' diner' + (n.count == 1 ? ' has' : 's have') + ' asked on our site for your kitchen to get a verified hygiene audit: ' + url +
          '\n\nA verified audit gives you a "Verified" badge for your door, menu and Instagram, and shows guests you have nothing to hide. Can we set up a quick call?';
        if (navigator.clipboard) navigator.clipboard.writeText(msg).then(function () { b.textContent = 'Copied ✓'; }, function () { window.prompt('Copy this message:', msg); });
      };
    } catch (e) { el.innerHTML = '<div class="modrow"><span class="modcmt">Could not load nominations.</span></div>'; }
  })();

  // ---- early-access leads ----
  (async function loadLeads() {
    var el = document.getElementById('leadRows'); if (!el) return;
    try {
      var r = await fetch('/api/admin/leads', { headers: { 'Accept': 'application/json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var d = await r.json(), list = d.leads || [];
      el.innerHTML = list.length ? list.map(function (l) {
        return '<div class="modrow"><div class="modmain"><b>' + esc(l.outlet) + '</b> <span class="r">' + esc(l.city || '') + ' · ' + esc(l.outlets) + ' outlet' + (l.outlets == 1 ? '' : 's') + ' · ' + esc(l.plan) + '</span>' +
          '<div class="modcmt">' + esc(l.name) + ' · ' + esc(l.contact) + ' · ' + new Date(l.createdAt).toLocaleString('en-IN') + '</div></div></div>';
      }).join('') : '<div class="modrow"><span class="modcmt">No requests yet.</span></div>';
    } catch (e) { el.innerHTML = '<div class="modrow"><span class="modcmt">Could not load requests.</span></div>'; }
  })();

  // ---- restaurant replies/disputes and bill photos ----
  function starsOf(n) { return '★'.repeat(Number(n) || 0); }
  function aboutReview(x) { return 'Review: ' + starsOf(x.stars) + ' ' + esc(x.comment || '(no comment)') + ' — ' + esc(x.author || 'Anonymous'); }
  async function decidePanel(elId, listUrl, key, empty, row) {
    var el = document.getElementById(elId); if (!el) return;
    try {
      var r = await fetch(listUrl, { headers: { 'Accept': 'application/json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var list = (await r.json())[key] || [];
      el.innerHTML = list.length ? list.map(row).join('') : '<div class="modrow"><span class="modcmt">' + empty + '</span></div>';
      el.onclick = async function (e) {
        var b = e.target.closest('[data-post]'); if (!b) return;
        b.disabled = true;
        try { var p = await fetch(b.getAttribute('data-post'), { method: 'POST' }); if (!p.ok && p.status !== 404) throw new Error(); }
        catch (x) { b.disabled = false; b.textContent = 'Failed, try again'; return; }
        decidePanel(elId, listUrl, key, empty, row); loadModeration(); load();
      };
    } catch (e) { el.innerHTML = '<div class="modrow"><span class="modcmt">Could not load.</span></div>'; }
  }
  function btn(url, label) { return '<button type="button" class="btn btn-ghost mod" data-post="' + esc(url) + '">' + label + '</button>'; }
  decidePanel('respRows', '/api/admin/responses', 'responses', 'Nothing from restaurants yet.', function (x) {
    var u = '/api/admin/responses/' + x.id + '/', dispute = x.kind === 'dispute';
    return '<div class="modrow' + (x.status === 'pending' ? '' : ' hidden-row') + '"><div class="modmain"><b>' + esc(x.restaurant) + '</b> <span class="r">' + esc(x.city || '') + ' · ' + (dispute ? 'dispute' : 'reply') + ' · ' + esc(x.status) + '</span>' +
      '<div>' + esc(x.message) + '</div><div class="modcmt">From ' + esc(x.name) + ', ' + esc(x.role) + ' · ' + esc(x.contact) + (x.phone ? ' · restaurant’s listed phone: ' + esc(x.phone) : '') + ' · <a href="/r/' + encodeURIComponent(x.rid) + '" target="_blank" rel="noopener">kitchen page</a></div>' +
      '<div class="modcmt">' + aboutReview(x) + '</div></div>' +
      (x.status === 'pending' ? '<div class="modbtns">' + btn(u + 'accept', dispute ? 'Hide the review' : 'Publish reply') + btn(u + 'reject', dispute ? 'Keep the review' : 'Reject') + '</div>' : '') + '</div>';
  });
  decidePanel('billRows', '/api/admin/bills', 'bills', 'No bill photos waiting.', function (x) {
    var u = '/api/admin/bills/' + x.id + '/';
    return '<div class="modrow"><div class="modmain"><b>' + esc(x.restaurant) + '</b> <span class="r">' + esc(x.city || '') + '</span><div class="modcmt">' + aboutReview(x) + '</div>' +
      '<a href="' + u + 'photo" target="_blank" rel="noopener"><img src="' + u + 'photo" alt="Bill photo" style="max-height:180px;margin-top:8px;border-radius:8px"></a></div>' +
      '<div class="modbtns">' + btn(u + 'confirm', 'Bill matches') + btn(u + 'reject', 'Doesn’t match') + '</div></div>';
  });
})();

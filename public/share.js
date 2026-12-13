'use strict';
// Sharing and "get this kitchen verified" nominations, used on the diners
// page and on public kitchen pages (/r/:id). WhatsApp first: it's how most
// people in India share links.
(function () {
  // Links people share always point at the public domain (local testing keeps its own address).
  var SITE = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? location.origin : 'https://www.food-safe.in';
  var SITE_HOST = SITE.replace(/^https?:\/\//, '');
  function esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function clientId() {
    var c; try { c = localStorage.getItem('foodsafe_client_id'); } catch (e) {}
    if (!c) {
      c = (crypto.randomUUID ? crypto.randomUUID() : (Date.now() + '-' + Math.random().toString(36).slice(2))).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
      try { localStorage.setItem('foodsafe_client_id', c); } catch (e) {}
    }
    return c;
  }
  function pageURL(id) { return SITE + '/r/' + id; }
  function waLink(text) { return 'https://wa.me/?text=' + encodeURIComponent(text); }
  function toast(m) {
    var t = document.getElementById('toast'); if (!t) return;
    t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function copy(text) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast('Link copied.'); }, function () { toast(text); });
    else toast(text);
  }

  // ---------- rating card image (1080x1350, fits WhatsApp status and Instagram) ----------
  function wrap(ctx, text, maxW) {
    var words = String(text).split(/\s+/), lines = [], line = '';
    words.forEach(function (w) { var t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; });
    if (line) lines.push(line);
    return lines;
  }
  function ratingCard(r) {
    var W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var c = cv.getContext('2d'), sans = '"IBM Plex Sans", "Segoe UI", Arial, sans-serif', disp = 'Anton, Impact, "Arial Black", sans-serif';
    c.fillStyle = '#0F212C'; c.fillRect(0, 0, W, H);
    c.strokeStyle = '#E8A200'; c.lineWidth = 6; c.strokeRect(36, 36, W - 72, H - 72);
    c.fillStyle = '#E8A200'; c.font = '600 34px ' + sans; c.fillText('FOODSAFE PRO', 96, 150);
    c.fillStyle = '#9DB6C0'; c.font = '500 30px ' + sans; c.fillText("India's community food-safety record", 96, 196);
    c.fillStyle = '#EAF1F3'; c.font = '120px ' + disp; c.fillText('I RATED', 96, 400);
    c.font = '84px ' + disp; c.fillStyle = '#FFFFFF';
    var nl = wrap(c, String(r.name).toUpperCase(), W - 192).slice(0, 3), y = 510;
    nl.forEach(function (l) { c.fillText(l, 96, y); y += 96; });
    c.fillStyle = '#9DB6C0'; c.font = '500 34px ' + sans; if (r.city) { c.fillText(r.city, 96, y + 4); y += 50; }
    y += 50;
    for (var i = 0; i < 5; i++) { c.fillStyle = i < r.stars ? '#E8A200' : 'rgba(255,255,255,.18)'; c.font = '110px ' + sans; c.fillText('★', 96 + i * 120, y + 90); }
    y += 170;
    c.font = '600 32px ' + sans; var x = 96;
    (r.flags || []).slice(0, 4).forEach(function (f) {
      var w = c.measureText(f).width + 48; if (x + w > W - 96) { x = 96; y += 76; }
      c.fillStyle = 'rgba(255,255,255,.1)'; c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, 58, 29); else c.rect(x, y, w, 58); c.fill();
      c.fillStyle = '#EAF1F3'; c.fillText(f, x + 24, y + 40); x += w + 16;
    });
    c.fillStyle = '#D63F1E'; c.fillRect(0, H - 230, W, 230);
    c.fillStyle = '#FFFFFF'; c.font = '64px ' + disp; c.fillText('RATE THE PLACES YOU EAT', 96, H - 128);
    c.font = '500 34px ' + sans; c.fillText(SITE_HOST + '/r/' + r.id, 96, H - 70);
    return cv;
  }
  function cardBlob(r) { return new Promise(function (res) { ratingCard(r).toBlob(function (b) { res(b); }, 'image/png'); }); }
  function fileName(r) { return 'FoodSafePro-' + String(r.name).replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40) + '.png'; }

  // Shown after a diner posts a review. r = {id, name, city, stars, flags}
  function sharePanel(r) {
    var text = 'I just rated ' + r.name + (r.city ? ', ' + r.city : '') + ' ' + r.stars + '/5 for hygiene on FoodSafe Pro. ' +
      'Rate the places you eat and help build India\'s food-safety record: ' + pageURL(r.id);
    var el = document.createElement('div');
    el.className = 'sharebox';
    el.innerHTML = '<b>Thanks for rating! Now get your friends to rate too.</b>' +
      '<div class="sharebtns">' +
        '<a class="btn btn-wa" href="' + esc(waLink(text)) + '" target="_blank" rel="noopener">Share on WhatsApp</a>' +
        '<button type="button" class="btn btn-ghost" data-act="img">Share as image</button>' +
        '<button type="button" class="btn btn-ghost" data-act="copy">Copy link</button>' +
      '</div><small>The image fits a WhatsApp status or Instagram story.</small>';
    el.addEventListener('click', async function (e) {
      var b = e.target.closest('[data-act]'); if (!b) return;
      if (b.getAttribute('data-act') === 'copy') return copy(pageURL(r.id));
      var blob = await cardBlob(r), file = new File([blob], fileName(r), { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], text: text }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
      }
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
      toast('Image saved. Post it to your status or story.');
    });
    return el;
  }

  // "Get this kitchen verified" box. k = {id, name, city, nominations}
  function nominateBox(k) {
    var el = document.createElement('div'), n = k.nominations || 0, mine = false;
    try { mine = !!JSON.parse(localStorage.getItem('foodsafe_nominated') || '{}')[k.id]; } catch (e) {}
    el.className = 'nombox';
    function msg(count) {
      return 'Hi ' + k.name + ', ' + (count > 1 ? count + ' diners' : 'diners') + ' on FoodSafe Pro want your kitchen to get a verified hygiene audit. ' +
        'A verified badge shows guests you have nothing to hide: ' + pageURL(k.id);
    }
    function paint() {
      el.innerHTML = '<div class="nomcount"><b>' + n + '</b><span>' + (n === 1 ? 'diner wants' : 'diners want') + ' this kitchen verified</span></div>' +
        (mine
          ? '<p>You asked for a verified audit. Tell the restaurant: send them a WhatsApp, or share this with friends who eat there.</p>' +
            '<div class="sharebtns"><a class="btn btn-wa" href="' + esc(waLink(msg(n))) + '" target="_blank" rel="noopener">Tell them on WhatsApp</a></div>'
          : '<p>Want proof this kitchen is clean? Ask it to get a FoodSafe Pro verified audit. We\'ll let the restaurant know diners are asking.</p>' +
            '<button type="button" class="btn btn-gold" data-nom="1">Ask for a verified audit</button>');
    }
    paint();
    el.addEventListener('click', async function (e) {
      if (!e.target.closest('[data-nom]')) return;
      var b = e.target.closest('[data-nom]'); b.disabled = true; b.textContent = 'Sending…';
      try {
        if (!k.id && k.ensure) k.id = await k.ensure(); // a map place not yet on the register
        var r = await fetch('/api/restaurants/' + k.id + '/nominate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId: clientId() }) });
        var j = await r.json(); if (!r.ok) throw new Error(j.error || 'failed');
        n = j.count; mine = true;
        try { var s = JSON.parse(localStorage.getItem('foodsafe_nominated') || '{}'); s[k.id] = 1; localStorage.setItem('foodsafe_nominated', JSON.stringify(s)); } catch (er) {}
        paint(); toast(j.already ? 'You already asked. Thanks!' : 'Thanks! Your request is counted.');
      } catch (er) { b.disabled = false; b.textContent = 'Ask for a verified audit'; toast('Could not send: ' + er.message); }
    });
    return el;
  }

  window.FSShare = { sharePanel: sharePanel, nominateBox: nominateBox, waLink: waLink, ratingCard: ratingCard };
})();

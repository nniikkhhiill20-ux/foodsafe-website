'use strict';
// Sharing and "get this kitchen verified" nominations, used on the diners
// page and on public kitchen pages (/r/:id). WhatsApp first: it's how most
// people in India share links.
(function () {
  // Links people share always point at the public domain (local testing keeps its own address).
  var SITE = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? location.origin : 'https://www.food-safe.in';
  var SITE_HOST = SITE.replace(/^https?:\/\//, '');
  var IG = '@foodsafe.in';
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
    c.fillStyle = '#9DB6C0'; c.font = '500 30px ' + sans; c.fillText('Diners pushing for cleaner kitchens', 96, 196);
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
    c.textAlign = 'right'; c.fillText(IG, W - 96, H - 70); c.textAlign = 'left';
    return cv;
  }
  function fileName(r) { return 'FoodSafePro-' + String(r.name).replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40) + '.png'; }

  // Share an image: the phone's share sheet (Instagram, WhatsApp status…) where
  // the browser supports it, otherwise download it to post by hand.
  // Instagram has no web link that posts for you, so this is the only route.
  async function shareImage(cv, name, text) {
    var blob = await new Promise(function (res) { cv.toBlob(function (b) { res(b); }, 'image/png'); });
    var file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], text: text }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
    }
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    toast('Image saved. Open Instagram on your phone, add it to your story, and tag the restaurant and @foodsafe.in.');
  }

  // Story image (1080x1920) asking a restaurant to get verified, for the diner to post and tag it.
  function nominationCard(k, n) {
    var W = 1080, H = 1920, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var c = cv.getContext('2d'), sans = '"IBM Plex Sans", "Segoe UI", Arial, sans-serif', disp = 'Anton, Impact, "Arial Black", sans-serif';
    c.fillStyle = '#0F212C'; c.fillRect(0, 0, W, H);
    c.strokeStyle = '#E8A200'; c.lineWidth = 6; c.strokeRect(40, 40, W - 80, H - 80);
    c.fillStyle = '#E8A200'; c.font = '600 38px ' + sans; c.fillText('FOODSAFE PRO', 100, 180);
    c.fillStyle = '#E8A200'; c.font = '300px ' + disp; c.fillText(String(n), 100, 560);
    c.fillStyle = '#EAF1F3'; c.font = '96px ' + disp; c.fillText(n === 1 ? 'DINER WANTS' : 'DINERS WANT', 100, 690);
    c.fillStyle = '#FFFFFF'; c.font = '110px ' + disp;
    var y = 830; wrap(c, String(k.name).toUpperCase(), W - 200).slice(0, 3).forEach(function (l) { c.fillText(l, 100, y); y += 124; });
    c.fillStyle = '#EAF1F3'; c.font = '72px ' + disp; c.fillText('TO GET A VERIFIED', 100, y + 30); c.fillText('HYGIENE AUDIT', 100, y + 116);
    c.fillStyle = '#9DB6C0'; c.font = '500 40px ' + sans; c.fillText('Show us your kitchen is clean.', 100, y + 210);
    c.fillStyle = 'rgba(255,255,255,.08)'; c.fillRect(100, H - 520, W - 200, 150);
    c.fillStyle = '#9DB6C0'; c.font = '500 34px ' + sans; c.fillText('Tag the restaurant here, and ' + IG, 140, H - 430);
    c.fillStyle = '#D63F1E'; c.fillRect(0, H - 300, W, 300);
    c.fillStyle = '#FFFFFF'; c.font = '70px ' + disp; c.fillText('ADD YOUR VOTE', 100, H - 175);
    c.font = '500 40px ' + sans; c.fillText(SITE_HOST + '/r/' + k.id, 100, H - 105);
    c.textAlign = 'right'; c.fillText(IG, W - 100, H - 105); c.textAlign = 'left';
    return cv;
  }

  // "I check before I eat" badge (1080x1080), offered after a diner's first rating.
  // It replaces the old homepage pledge: a promise backed by a real rating.
  function checkerCard(r) {
    var W = 1080, H = 1080, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var c = cv.getContext('2d'), sans = '"IBM Plex Sans", "Segoe UI", Arial, sans-serif', disp = 'Anton, Impact, "Arial Black", sans-serif';
    c.fillStyle = '#0F212C'; c.fillRect(0, 0, W, H);
    var cx = W / 2, cy = 400;
    c.strokeStyle = '#E8A200'; c.lineWidth = 10; c.beginPath(); c.arc(cx, cy, 250, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 3; c.setLineDash([8, 14]); c.beginPath(); c.arc(cx, cy, 200, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
    c.strokeStyle = '#E8A200'; c.lineWidth = 34; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(cx - 95, cy + 5); c.lineTo(cx - 25, cy + 75); c.lineTo(cx + 110, cy - 85); c.stroke();
    c.textAlign = 'center';
    c.fillStyle = '#FFFFFF'; c.font = '104px ' + disp; c.fillText('I CHECK BEFORE', cx, 790); c.fillText('I EAT', cx, 900);
    c.fillStyle = '#9DB6C0'; c.font = '500 34px ' + sans;
    var sub = 'I rate the kitchens I eat from' + (r && r.name ? ', starting with ' + String(r.name).slice(0, 40) : '') + '.';
    if (c.measureText(sub).width > W - 100) sub = 'I rate the kitchens I eat from.';
    c.fillText(sub, cx, 968);
    c.fillStyle = '#E8A200'; c.font = '600 32px ' + sans; c.fillText(SITE_HOST + '  ·  ' + IG + '  ·  #GradeBeforeYouEat', cx, 1030);
    c.textAlign = 'left';
    return cv;
  }

  // Shown after a diner posts a review. r = {id, name, city, stars, flags}
  function sharePanel(r) {
    var text = 'I just rated ' + r.name + (r.city ? ', ' + r.city : '') + ' ' + r.stars + '/5 for hygiene on FoodSafe Pro. ' +
      'When enough of us rate, kitchens have to raise their standards. Rate the places you eat: ' + pageURL(r.id) + ' (Instagram: ' + IG + ')';
    var el = document.createElement('div');
    el.className = 'sharebox';
    el.innerHTML = '<b>Thanks for rating! Now get your friends to rate too.</b>' +
      '<div class="sharebtns">' +
        '<a class="btn btn-wa" href="' + esc(waLink(text)) + '" target="_blank" rel="noopener">Share on WhatsApp</a>' +
        '<button type="button" class="btn btn-ig" data-act="img">Share to Instagram story</button>' +
        '<button type="button" class="btn btn-ghost" data-act="copy">Copy link</button>' +
      '</div><small>On your phone, pick Instagram (or WhatsApp status) from the share menu. On a computer, the image downloads so you can post it from your phone. Tag @foodsafe.in so we can reshare it.</small>';
    // First rating on this device: offer the "I check before I eat" badge.
    var first = false;
    try { first = !localStorage.getItem('foodsafe_checker'); if (first) localStorage.setItem('foodsafe_checker', String(Date.now())); } catch (er) {}
    if (first) {
      var cb = document.createElement('div'); cb.className = 'checkerbox';
      cb.innerHTML = '<b>Your first rating. You check before you eat.</b>' +
        '<p>Get the badge and share it, so your friends know they can rate the places they eat too.</p>' +
        '<button type="button" class="btn btn-gold" data-act="badge">Get my “I check before I eat” badge</button>';
      el.appendChild(cb);
    }
    el.addEventListener('click', async function (e) {
      var b = e.target.closest('[data-act]'); if (!b) return;
      var act = b.getAttribute('data-act');
      if (act === 'copy') return copy(pageURL(r.id));
      if (act === 'badge') return shareImage(checkerCard(r), 'FoodSafePro-I-check-before-I-eat.png',
        'I check before I eat. I rate the hygiene of the places I eat at on FoodSafe Pro, so kitchens feel the pressure to keep standards high. Rate yours: ' + SITE + '/diners ' + IG + ' #GradeBeforeYouEat');
      await shareImage(ratingCard(r), fileName(r), text);
    });
    return el;
  }

  // "Get this kitchen verified" box. k = {id, name, city, nominations}
  function nominateBox(k) {
    var el = document.createElement('div'), n = k.nominations || 0, mine = false;
    try { mine = !!JSON.parse(localStorage.getItem('foodsafe_nominated') || '{}')[k.id]; } catch (e) {}
    el.className = 'nombox';
    function friendsMsg() {
      return 'Want ' + k.name + ' to prove its kitchen is clean? I\'ve asked it to get a verified hygiene audit on FoodSafe Pro. The more of us ask, the harder it is to ignore. Add your vote: ' + pageURL(k.id);
    }
    function directMsg() {
      return 'Hi! I eat at ' + k.name + ' and I\'d love to see your kitchen get a verified hygiene audit on FoodSafe Pro. ' + n + ' diner' + (n === 1 ? ' has' : 's have') + ' asked so far: ' + pageURL(k.id);
    }
    function paint() {
      el.innerHTML = '<div class="nomcount"><b>' + n + '</b><span>' + (n === 1 ? 'diner wants' : 'diners want') + ' this kitchen verified</span></div>' +
        (mine
          ? '<p>Your request is counted and shown here. The FoodSafe Pro team contacts the kitchens with the most requests. Want to push it? Tag the restaurant on Instagram, or get friends who eat here to add their vote.</p>' +
            '<div class="sharebtns"><button type="button" class="btn btn-ig" data-tag="1">Tag them on Instagram</button>' +
            '<a class="btn btn-wa" href="' + esc(waLink(friendsMsg())) + '" target="_blank" rel="noopener">Get friends to vote</a></div>' +
            (k.waPhone ? '<p class="nomdirect">Or tell them yourself: <a href="' + esc('https://wa.me/' + k.waPhone + '?text=' + encodeURIComponent(directMsg())) + '" target="_blank" rel="noopener">message ' + esc(k.name) + ' on WhatsApp</a>. You send it from your own phone.</p>' : '')
          : '<p>Want proof this kitchen is clean? Ask it to get a FoodSafe Pro verified audit. Requests are counted publicly here, and the FoodSafe Pro team contacts the kitchens with the most requests.</p>' +
            '<button type="button" class="btn btn-gold" data-nom="1">Ask for a verified audit</button>');
    }
    paint();
    el.addEventListener('click', async function (e) {
      if (e.target.closest('[data-tag]')) {
        return shareImage(nominationCard(k, n), 'FoodSafePro-verify-' + String(k.name).replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40) + '.png',
          n + ' diners want ' + k.name + ' to get a verified hygiene audit. Add your vote: ' + pageURL(k.id) + ' ' + IG);
      }
      if (!e.target.closest('[data-nom]')) return;
      var b = e.target.closest('[data-nom]'); b.disabled = true; b.textContent = 'Sending…';
      try {
        if (!k.id && k.ensure) k.id = await k.ensure(); // a map place not yet on the register
        var body = { clientId: clientId() };
        // Google places: look up the phone number only now, when a diner actually asks (it's the costly lookup).
        if (k.contact) { try { var c = await k.contact(); if (c) { body.phone = c.phone || ''; body.website = c.website || ''; } } catch (er) {} }
        var r = await fetch('/api/restaurants/' + k.id + '/nominate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        var j = await r.json(); if (!r.ok) throw new Error(j.error || 'failed');
        n = j.count; mine = true; if (j.waPhone) k.waPhone = j.waPhone;
        try { var s = JSON.parse(localStorage.getItem('foodsafe_nominated') || '{}'); s[k.id] = 1; localStorage.setItem('foodsafe_nominated', JSON.stringify(s)); } catch (er) {}
        paint(); toast(j.already ? 'You already asked. Thanks!' : 'Thanks! Your request is counted.');
      } catch (er) { b.disabled = false; b.textContent = 'Ask for a verified audit'; toast('Could not send: ' + er.message); }
    });
    return el;
  }

  // A verified audit is a different thing from the community grade, so it gets its
  // own strip with its own shape (shield, not round stamp). No kitchen can be
  // marked Verified in the database yet, so there is only the one state.
  function auditStrip() {
    return '<div class="vstat"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l8 3v6c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10v-6z"/><path d="M8.5 12h7"/></svg>' +
      '<span><b>Verified audit: not audited yet</b>The community grade is what diners think. It is not an inspection result. <a href="/how-we-work#signals">What\'s the difference?</a></span></div>';
  }

  window.FSShare = { auditStrip: auditStrip, checkerCard: checkerCard, sharePanel: sharePanel, nominateBox: nominateBox, waLink: waLink, ratingCard: ratingCard, nominationCard: nominationCard };
})();

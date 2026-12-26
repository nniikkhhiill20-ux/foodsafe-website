'use strict';
(function () {
  var COLORS = { A: '#1E9E5A', B: '#E8912B', C: '#E0432F', D: '#A32118' };
  function esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function stars(n) { var f = Math.round(n), s = ''; for (var i = 1; i <= 5; i++) s += i <= f ? '★' : '☆'; return s; }
  function rel(iso) { var d = (Date.now() - new Date(iso).getTime()) / 86400000; return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 30 ? Math.round(d) + ' days ago' : d < 365 ? Math.round(d / 30) + ' mo ago' : Math.round(d / 365) + ' yr ago'; }
  // Right of reply: the restaurant answers or disputes one review.
  function openForm(btn) {
    var id = btn.getAttribute('data-respond'), f = document.createElement('form');
    f.className = 'respform'; f.noValidate = true;
    f.innerHTML =
      '<label><input type="radio" name="kind" value="reply" checked> Reply publicly under this review</label>' +
      '<label><input type="radio" name="kind" value="dispute"> Dispute it (fake, abusive, or about another place)</label>' +
      '<textarea name="message" maxlength="1000" aria-label="Your message" placeholder="Your message"></textarea>' +
      '<input type="text" name="name" maxlength="80" autocomplete="name" aria-label="Your name" placeholder="Your name">' +
      '<input type="text" name="role" maxlength="60" aria-label="Your role at the restaurant" placeholder="Your role, e.g. owner or manager">' +
      '<input type="text" name="contact" maxlength="120" aria-label="Email or phone" placeholder="Email or phone, so we can check it’s you">' +
      '<small>Your name, role and contact are never published. Only a reply’s message is, after we have checked you represent the restaurant.</small>' +
      '<div class="formerr" role="alert"></div>' +
      '<div class="submitrow"><button class="btn btn-stamp" type="submit">Send</button><button class="btn btn-ghost" type="button">Cancel</button></div>';
    btn.hidden = true; btn.after(f);
    f.querySelector('.btn-ghost').onclick = function () { f.remove(); btn.hidden = false; };
    f.onsubmit = async function (e) {
      e.preventDefault();
      var send = f.querySelector('.btn-stamp'), err = f.querySelector('.formerr'); err.textContent = ''; send.disabled = true;
      try {
        var r = await fetch('/api/reviews/' + id + '/response', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(f))) });
        var d = await r.json().catch(function () { return {}; });
        if (!r.ok) throw new Error(d.error || 'Could not send. Please try again.');
        var ok = document.createElement('p'); ok.className = 'respok'; ok.setAttribute('role', 'status');
        ok.textContent = 'Received. We’ll check that you represent this restaurant, then act on it.';
        f.replaceWith(ok);
      } catch (x) { err.textContent = x.message; send.disabled = false; }
    };
  }
  var card = document.getElementById('kCard');
  var m = location.pathname.match(/\/r\/(\d+)/);
  if (!m) { card.innerHTML = '<div class="rev-empty"><div class="big">Not found</div></div>'; return; }
  fetch('/api/restaurants/' + m[1]).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (o) {
    document.title = o.name + ' — FoodSafe Pro kitchen record';
    var has = o.reviewCount > 0, col = COLORS[o.grade] || '#3a4b55';
    card.innerHTML =
      '<div class="rev-top"><div class="grade-stamp ' + (has ? '' : 'empty') + '" style="' + (has ? 'background:' + col : '') + '"><span class="g">' + esc(o.grade || '?') + '</span><span class="s">COMMUNITY</span></div>' +
      '<div><div class="name">' + esc(o.name) + '</div><div class="sub">' + esc([o.cuisine, o.address, o.city].filter(Boolean).join(' · ') || 'Restaurant') + (has ? ' · community score ' + o.score + '/100' : '') + '</div>' +
      '<div class="stars">' + stars(o.avgStars) + '<b>' + (has ? o.avgStars.toFixed(1) + ' · ' + o.reviewCount.toLocaleString('en-IN') + ' review' + (o.reviewCount === 1 ? '' : 's') : 'no reviews yet') + '</b></div></div></div>' +
      '<div class="rev-body">' +
        (window.FSShare ? FSShare.auditStrip() : '') +
        (o.fssai ? '<div class="fssai on"><span>FSSAI licence <b>on record</b> · <span class="mono">' + esc(o.fssai) + '</span></span> <a href="https://foscos.fssai.gov.in/" target="_blank" rel="noopener">verify ↗</a></div>' : '') +
        ((o.flags || []).length ? '<p class="rlabel">What diners report</p><div class="flags">' + o.flags.map(function (f) { return '<span class="flag">' + esc(f.flag) + ' <b>' + esc(f.c) + '</b></span>'; }).join('') + '</div>' : '') +
        ((o.reviews || []).length ? '<p class="rlabel" id="respond">Recent reviews</p><p class="ownnote">Run this restaurant? Use “reply or dispute” under any review. It’s free, and we check who you are before publishing anything. <a href="/how-we-work#reply">How it works</a></p><div class="comments">' + o.reviews.map(function (r) { return '<div class="cmt"><div class="meta"><span class="st">' + stars(r.stars).slice(0, r.stars) + '</span> ' + esc(r.author) + ' · ' + rel(r.createdAt) + (r.billChecked ? ' · <span class="billok">✓ bill checked</span>' : '') + '</div>' + (r.comment ? '<p>' + esc(r.comment) + '</p>' : '') + (r.reply ? '<div class="kreply"><b>Reply from the restaurant</b>' + esc(r.reply) + '</div>' : '') + '<button type="button" class="linkbtn" data-respond="' + esc(r.id) + '">reply or dispute</button></div>'; }).join('') + '</div>' : '') +
        '<div id="kNom"></div>' +
        '<div class="kp-actions"><a class="btn btn-stamp" href="/diners#rate">Rate this kitchen</a><a class="btn btn-wa" id="kWa" target="_blank" rel="noopener" href="#">Share on WhatsApp</a><a class="btn btn-ghost" href="/">About FoodSafe Pro</a></div>' +
      '</div>';
    if (window.FSShare) {
      document.getElementById('kNom').appendChild(FSShare.nominateBox({ id: o.id, name: o.name, city: o.city, nominations: o.nominations || 0 }));
      document.getElementById('kWa').href = FSShare.waLink((has ? o.name + ' has a community hygiene grade of ' + o.grade + ' from diners' : 'Nobody has rated the hygiene at ' + o.name + ' yet') + ' on FoodSafe Pro. See it or rate it: ' + (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? location.origin : 'https://www.food-safe.in') + '/r/' + o.id);
    } else document.getElementById('kWa').remove();
    card.addEventListener('click', function (e) { var b = e.target.closest('[data-respond]'); if (b) openForm(b); });
    if (location.hash === '#respond' && document.getElementById('respond')) document.getElementById('respond').scrollIntoView();
  }).catch(function () { card.innerHTML = '<div class="rev-empty"><div class="big">Not found</div><div>This kitchen is not on the register.</div></div>'; });
})();

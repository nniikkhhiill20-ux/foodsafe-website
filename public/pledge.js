'use strict';
// Homepage: the pledge, live community numbers, and the certificate.
(function () {
  // Old links to sections that moved off the homepage.
  var MOVED = { kitchens: '/kitchens', audit: '/kitchens', badge: '/kitchens', pricing: '/kitchens', rate: '/diners', mine: '/diners', national: '/diners', lookup: '/diners' };
  var h = location.hash.slice(1); if (MOVED[h]) { location.replace(MOVED[h] + '#' + h); return; }
  function esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function nfmt(n) { return Number(n).toLocaleString('en-IN'); }
  var toastEl = document.getElementById('toast'), toastT;
  function say(m) { toastEl.textContent = m; toastEl.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(function () { toastEl.classList.remove('show'); }, 2600); }
  async function api(url, opts) {
    var r = await fetch(url, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts || {}));
    var data = null; try { data = await r.json(); } catch (e) {}
    if (!r.ok) throw new Error((data && data.error) || ('HTTP ' + r.status));
    return data;
  }

  // ---------------- pledge ----------------
  var PKEY = 'foodsafe_pledge_token';
  function pledgeToken() {
    var t = localStorage.getItem(PKEY);
    if (!t) { t = (crypto.randomUUID ? crypto.randomUUID() : (Date.now() + '-' + Math.random().toString(36).slice(2))).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64); }
    return t;
  }
  var NKEY = 'foodsafe_pledge_name', NUMKEY = 'foodsafe_pledge_no', DKEY = 'foodsafe_pledge_date';
  function updateGoal(count) { document.getElementById('goalFill').style.width = Math.max(2, Math.min(100, (count / 100000) * 100)).toFixed(1) + '%'; }
  function certNo(n) { return n ? 'No. ' + String(n).padStart(5, '0') : ''; }

  function showCertificate(name, number, dateStr) {
    var no = certNo(number);
    var date = dateStr || new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
    var msg = encodeURIComponent('I just took the FoodSafe Pro pledge' + (no ? ' (' + no + ')' : '') + ' — I’ll check the grade before I order and rate the kitchens I eat from. Join the movement for public food safety. #GradeBeforeYouEat');
    var url = encodeURIComponent((/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? location.origin : 'https://www.food-safe.in') + '/');
    var seal = '<svg class="cseal" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" fill="none" stroke="#E8A200" stroke-width="4"/><circle cx="50" cy="50" r="34" fill="none" stroke="#E8A200" stroke-width="2" stroke-dasharray="3 5"/><path d="M34 52l11 11 22-26" fill="none" stroke="#E8A200" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    document.getElementById('pledgeState').innerHTML =
      '<div class="certificate" id="certCard">' + seal +
        '<div class="ckicker">Certificate of Pledge</div>' +
        '<div class="cintro">This certifies that</div>' +
        '<div class="cname">' + esc(name) + '</div>' +
        '<div class="cbody">has taken the FoodSafe Pro pledge — to check the grade before they eat, rate the kitchens they visit, and stand for public, honest food safety.</div>' +
        '<div class="cmeta">Pledge ' + no + ' &nbsp;·&nbsp; ' + esc(date) + '</div>' +
        '<div class="cbrand">FoodSafe Pro</div>' +
        '<div class="ctag">#GradeBeforeYouEat</div>' +
      '</div>' +
      '<div class="share-row" style="margin-top:16px">' +
        '<button class="btn btn-gold" id="dlCert">Download certificate</button>' +
        '<a class="btn btn-ghost" style="color:var(--on-navy);border-color:rgba(255,255,255,.5)" target="_blank" rel="noopener" href="https://wa.me/?text=' + msg + '%20' + url + '">Share on WhatsApp</a>' +
        '<a class="btn btn-ghost" style="color:var(--on-navy);border-color:rgba(255,255,255,.5)" target="_blank" rel="noopener" href="https://twitter.com/intent/tweet?text=' + msg + '&url=' + url + '">Share on X</a>' +
      '</div>' +
      '<div class="donenum">You’re pledge ' + no + '. Send your certificate to 3 friends — that’s how movements move.</div>';
    var dl = document.getElementById('dlCert');
    if (dl) dl.onclick = function () { downloadCert(name); };
  }

  function downloadCert(name) {
    if (!window.html2canvas) { say('Preparing certificate… try again in a moment.'); return; }
    say('Generating your certificate…');
    window.html2canvas(document.getElementById('certCard'), { backgroundColor: '#0F212C', scale: 2, useCORS: true }).then(function (canvas) {
      var a = document.createElement('a');
      a.download = 'FoodSafePro-Pledge-' + String(name || 'certificate').replace(/[^A-Za-z0-9]+/g, '-') + '.png';
      a.href = canvas.toDataURL('image/png'); document.body.appendChild(a); a.click(); a.remove();
    }).catch(function () { say('Could not generate the image.'); });
  }

  document.getElementById('pledgeBtn').onclick = async function () {
    var nameEl = document.getElementById('pledgeName');
    var name = (nameEl.value || '').trim().replace(/\s+/g, ' ');
    var errEl = document.getElementById('pledgeErr');
    if (name.length < 2) { errEl.textContent = 'Please enter your name to pledge.'; nameEl.focus(); return; }
    errEl.textContent = '';
    var t = pledgeToken();
    try {
      var r = await api('/api/pledge', { method: 'POST', body: JSON.stringify({ token: t, name: name }) });
      var date = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
      localStorage.setItem(PKEY, t); localStorage.setItem(NKEY, r.name || name);
      localStorage.setItem(NUMKEY, String(r.number || '')); localStorage.setItem(DKEY, date);
      document.getElementById('pledgeCount').textContent = nfmt(r.count); updateGoal(r.count);
      showCertificate(r.name || name, r.number, date); say('Pledge taken — thank you.');
    } catch (e) { document.getElementById('pledgeErr').textContent = e.message; }
  };


  async function loadStats() {
    try {
      var s = await api('/api/stats');
      var set = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
      set('pledgeCount', nfmt(s.pledges)); set('cPledges', nfmt(s.pledges)); updateGoal(s.pledges);
      set('cReviews', nfmt(s.reviews)); set('cOutlets', nfmt(s.outlets)); set('cCities', s.cities);
    } catch (e) {}
  }

  if (localStorage.getItem(PKEY) && localStorage.getItem(NKEY)) showCertificate(localStorage.getItem(NKEY), localStorage.getItem(NUMKEY), localStorage.getItem(DKEY));
  loadStats();
})();

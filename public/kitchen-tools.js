'use strict';
// Restaurant-facing tools: Hygiene Rating readiness self-audit (with photo
// evidence + photo quality checks + risk score + fingerprinted report),
// QR trust-badge builder, and the early-access form.
(function () {
  function $(id) { return document.getElementById(id); }
  function esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  var toastEl = $('toast'), toastT;
  function say(m) { toastEl.textContent = m; toastEl.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(function () { toastEl.classList.remove('show'); }, 2600); }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  var COLORS = { A: '#1E9E5A', B: '#E8912B', C: '#E0432F', D: '#A32118', none: '#8595A0' };

  // ===================== SELF-AUDIT =====================
  // Items are written in plain language for kitchen owners. "c" marks a
  // critical item: a "No" there makes the overall risk high.
  var SECTIONS = [
    { id: 'staff', name: 'Staff hygiene', items: [
      ['s1', 'Food handlers wear clean aprons and head covers, and gloves when handling ready-to-eat food', 1],
      ['s2', 'Handwash station with running water, soap and a way to dry hands is next to the prep area', 1],
      ['s3', 'Staff who are ill, or have open cuts, are kept away from food', 1],
      ['s4', 'Medical fitness certificates for food handlers are on file and current', 0]] },
    { id: 'store', name: 'Storage & temperature', items: [
      ['t1', 'Fridges hold 5°C or colder and freezers −18°C or colder, checked and logged daily', 1],
      ['t2', 'Raw meat and fish are stored below and apart from cooked and ready-to-eat food', 1],
      ['t3', 'Stored food is covered, labelled and dated', 0],
      ['t4', 'Stock is used first-in, first-out and nothing past its date is on the shelves', 1]] },
    { id: 'cook', name: 'Cooking & handling', items: [
      ['k1', 'Hot food on hold stays at 60°C or hotter', 1],
      ['k2', 'Separate boards and knives are used for raw meat and for vegetables', 0],
      ['k3', 'Frying oil is checked and changed before it darkens or smokes, not reused for days', 0],
      ['k4', 'Water for cooking, drinking and ice is potable, with a recent water test report', 1]] },
    { id: 'clean', name: 'Cleaning & pests', items: [
      ['c1', 'A cleaning schedule is displayed and signed off each day', 0],
      ['c2', 'No signs of pests; pest control is done by a licensed agency, with service records', 1],
      ['c3', 'Drains are covered, and bins have lids and are emptied at least daily', 0],
      ['c4', 'Food-contact surfaces are cleaned and sanitised between tasks', 0]] },
    { id: 'prem', name: 'Premises & equipment', items: [
      ['p1', 'Floors, walls and ceilings in the kitchen are intact, with no peeling paint or damp', 0],
      ['p2', 'The kitchen has good lighting and a working exhaust or ventilation', 0],
      ['p3', 'Equipment is in good repair and thermometers are checked for accuracy', 0]] },
    { id: 'docs', name: 'Licence & records', items: [
      ['d1', 'A valid FSSAI licence or registration is displayed where customers can see it', 1],
      ['d2', 'At least one FoSTaC-trained food safety supervisor works each shift', 0],
      ['d3', 'Supplier list and purchase bills are kept, so ingredients can be traced', 0],
      ['d4', 'Customer complaints are recorded, with what was done about each one', 0]] }
  ];
  var ITEMS = [];
  SECTIONS.forEach(function (s) { s.items.forEach(function (it) { ITEMS.push({ id: it[0], text: it[1], crit: !!it[2], sec: s.id }); }); });

  var AKEY = 'foodsafe_audit_v1';
  var A = load(AKEY, { ans: {}, notes: {}, photos: {}, meta: {} });
  function newDraftId() { return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64); }
  if (!A.draftId) A.draftId = newDraftId();
  // A check still 'pending' from an earlier visit will never finish: ask for a re-upload.
  Object.keys(A.photos || {}).forEach(function (k) { var a = A.photos[k].ai; if (a && a.verdict === 'pending') A.photos[k].ai = { verdict: 'error', reason: 'AI check was interrupted. Remove the photo and add it again.' }; });
  A.ans = A.ans || {}; A.notes = A.notes || {}; A.photos = A.photos || {}; A.meta = A.meta || {};
  function save() {
    if (!store(AKEY, A)) { // storage full: keep answers, drop photos from storage only
      var lite = { ans: A.ans, notes: A.notes, photos: {}, meta: A.meta };
      store(AKEY, lite);
    }
  }

  var list = $('auditList');
  if (list) {
    list.innerHTML = SECTIONS.map(function (s) {
      return '<div class="asec"><h3>' + esc(s.name) + '</h3>' + s.items.map(function (it) {
        var id = it[0];
        return '<div class="aitem" data-id="' + id + '">' +
          '<div class="atext">' + esc(it[1]) + (it[2] ? ' <span class="crit">Critical</span>' : '') + '</div>' +
          '<div class="aans" role="radiogroup" aria-label="Answer">' +
            ['yes', 'no', 'na'].map(function (v) { return '<button type="button" class="ab ab-' + v + '" data-v="' + v + '" aria-pressed="false">' + (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : 'N/A') + '</button>'; }).join('') +
            '<label class="ab ab-photo" title="Attach a photo as evidence"><input type="file" accept="image/*" capture="environment" data-photo="' + id + '" hidden>Photo</label>' +
          '</div>' +
          '<div class="aextra"><div class="aph" id="ph-' + id + '"></div><input type="text" class="anote" data-note="' + id + '" maxlength="200" placeholder="Note (optional)"></div>' +
        '</div>';
      }).join('') + '</div>';
    }).join('');

    list.addEventListener('click', function (e) {
      var b = e.target.closest('.ab[data-v]'); if (!b) return;
      var id = b.closest('.aitem').getAttribute('data-id');
      A.ans[id] = A.ans[id] === b.getAttribute('data-v') ? undefined : b.getAttribute('data-v');
      if (!A.ans[id]) delete A.ans[id];
      save(); paintItem(id); score();
    });
    list.addEventListener('input', function (e) {
      var n = e.target.getAttribute('data-note'); if (!n) return;
      A.notes[n] = e.target.value.slice(0, 200); save(); score();
    });
    list.addEventListener('change', function (e) {
      var id = e.target.getAttribute('data-photo'); if (!id || !e.target.files || !e.target.files[0]) return;
      var f = e.target.files[0]; e.target.value = '';
      if (!/^image\//.test(f.type)) { say('That file is not an image.'); return; }
      checkPhoto(f).then(function (r) {
        var big = r.big; delete r.big;
        if (r.ok) r.ai = { verdict: 'pending' };
        A.photos[id] = r; save(); ITEMS.forEach(function (x) { paintItem(x.id); }); score();
        say(r.ok ? (AI_ON ? 'Photo attached. Checking it with AI…' : 'Photo attached. Saving…') : 'Photo attached, but ' + r.issue.toLowerCase() + '. Consider retaking it.');
        if (r.ai) uploadPhoto(id, r, big);
      }).catch(function () { say('Could not read that photo.'); });
    });
    list.addEventListener('click', function (e) {
      var x = e.target.closest('[data-rmphoto]'); if (!x) return;
      delete A.photos[x.getAttribute('data-rmphoto')]; save(); ITEMS.forEach(function (y) { paintItem(y.id); }); score();
    });

    // Previous audit: ask first, and only collect details when the answer is yes.
    var PRI = ['aPType', 'aPAgency', 'aPDate', 'aPResult', 'aPCert'];
    function paintPrior() {
      var v = A.meta.aPrior || '';
      Array.prototype.forEach.call(document.querySelectorAll('input[name="aPrior"]'), function (r) { r.checked = r.value === v; });
      $('aPriorMore').hidden = v !== 'yes';
      $('aPriorNote').textContent = v === 'no' || v === 'unsure' ? 'That’s fine. Most outlets haven’t been audited yet. This checklist is your self-assessment.' : v === 'yes' ? 'Past audit details are recorded as you give them. FoodSafe Pro does not check them.' : '';
    }
    Array.prototype.forEach.call(document.querySelectorAll('input[name="aPrior"]'), function (r) {
      r.addEventListener('change', function () { A.meta.aPrior = r.value; save(); paintPrior(); });
    });
    PRI.forEach(function (k) {
      var el = $(k); el.value = A.meta[k] || '';
      el.addEventListener('input', function () { A.meta[k] = el.value; save(); });
      el.addEventListener('change', function () { A.meta[k] = el.value; save(); });
    });
    paintPrior();
    ['aOutlet', 'aLicence', 'aBy'].forEach(function (k) {
      var el = $(k); el.value = A.meta[k] || '';
      el.addEventListener('input', function () { A.meta[k] = el.value; save(); });
    });
    ITEMS.forEach(function (it) { paintItem(it.id); var n = list.querySelector('[data-note="' + it.id + '"]'); if (n) n.value = A.notes[it.id] || ''; });
    score();
  }

  function paintItem(id) {
    var row = list.querySelector('.aitem[data-id="' + id + '"]'); if (!row) return;
    var v = A.ans[id];
    Array.prototype.forEach.call(row.querySelectorAll('.ab[data-v]'), function (b) { var on = b.getAttribute('data-v') === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    row.classList.toggle('is-no', v === 'no');
    var p = A.photos[id], ph = $('ph-' + id), dup = isDuplicate(id), it = ITEMS.filter(function (x) { return x.id === id; })[0];
    row.classList.toggle('needs-ev', !!(it && it.crit && v === 'yes' && !hasEvidence(id)));
    ph.innerHTML = p ? '<img src="' + p.src + '" alt="Evidence photo"><span class="pq ' + (hasEvidence(id) ? 'ok' : p.ai && p.ai.verdict === 'pending' && p.ok && !dup ? 'wait' : 'bad') + '">' + esc(dup ? 'Same photo as another item' : !p.ok ? p.issue : aiLabel(p) || 'Good evidence') + '</span>' + (p.ok && !dup && p.ai && p.ai.reason ? '<span class="pai">' + esc(p.ai.reason) + (p.ai.text && p.ai.text.length ? ' <i>Read: ' + esc(p.ai.text.slice(0, 4).join(' · ')) + '</i>' : '') + '</span>' : '') + '<span class="pt">' + esc(new Date(p.t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + '</span><button type="button" class="prm" data-rmphoto="' + id + '" aria-label="Remove photo">×</button>' : '';
  }

  // Photo quality check, entirely in the browser: brightness and sharpness
  // (variance of the Laplacian) on a downscaled copy. Returns a small JPEG
  // thumbnail for the report.
  function checkPhoto(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var W = 320, sc = Math.min(1, W / Math.max(img.width, img.height));
        var w = Math.max(1, Math.round(img.width * sc)), h = Math.max(1, Math.round(img.height * sc));
        var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        var cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, w, h);
        var d = cx.getImageData(0, 0, w, h).data, g = new Float32Array(w * h), sum = 0;
        for (var i = 0; i < w * h; i++) { var L = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; g[i] = L; sum += L; }
        var mean = sum / (w * h), ls = 0, ls2 = 0, n = 0;
        for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) {
          var k = y * w + x, lap = g[k - 1] + g[k + 1] + g[k - w] + g[k + w] - 4 * g[k];
          ls += lap; ls2 += lap * lap; n++;
        }
        var varLap = n ? ls2 / n - Math.pow(ls / n, 2) : 0;
        // 8x8 average hash, to spot the same photo reused for several items
        var hc = document.createElement('canvas'); hc.width = 8; hc.height = 8;
        var hx = hc.getContext('2d'); hx.drawImage(img, 0, 0, 8, 8);
        var hd = hx.getImageData(0, 0, 8, 8).data, hv = [], hs = 0;
        for (var j = 0; j < 64; j++) { var v = hd[j * 4] + hd[j * 4 + 1] + hd[j * 4 + 2]; hv.push(v); hs += v; }
        var hash = hv.map(function (v) { return v > hs / 64 ? '1' : '0'; }).join('');
        var taken = file.lastModified || Date.now(), ageDays = (Date.now() - taken) / 86400000;
        var issue = mean < 45 ? 'Too dark' : mean > 225 ? 'Washed out' : varLap < 40 ? 'Blurry' : ageDays > 7 ? 'Old photo (' + Math.round(ageDays) + ' days)' : '';
        var B = 1024, bs = Math.min(1, B / Math.max(img.width, img.height)), bc = document.createElement('canvas');
        bc.width = Math.max(1, Math.round(img.width * bs)); bc.height = Math.max(1, Math.round(img.height * bs));
        bc.getContext('2d').drawImage(img, 0, 0, bc.width, bc.height);
        var big = bc.toDataURL('image/jpeg', 0.8);
        URL.revokeObjectURL(url);
        resolve({ big: big, src: cv.toDataURL('image/jpeg', 0.72), ok: !issue, issue: issue, t: Date.now(), taken: taken, hash: hash, name: String(file.name || '').slice(0, 80) });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('bad image')); };
      img.src = url;
    });
  }

  // Same image (by 8x8 hash, near-identical allowed) attached to more than one item?
  function isDuplicate(id) {
    var p = A.photos[id]; if (!p || !p.hash) return false;
    return Object.keys(A.photos).some(function (k) {
      if (k === id || !A.photos[k].hash) return false;
      var a = p.hash, b = A.photos[k].hash, d = 0;
      for (var i = 0; i < 64; i++) if (a[i] !== b[i]) d++;
      return d <= 4;
    });
  }
  // AI photo check (server, Claude): reads text in the photo and says whether
  // it really shows the item. Off if the server has no API key.
  var AI_ON = false;
  fetch('/api/audit/photo-check').then(function (r) { return r.json(); }).then(function (j) {
    AI_ON = !!(j && j.enabled);
  }).catch(function () {});
  // Every usable photo is saved on the server (and AI-checked there when on).
  function uploadPhoto(id, rec, big) {
    var it = ITEMS.filter(function (x) { return x.id === id; })[0];
    fetch('/api/audit/photo-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ draftId: A.draftId, itemId: id, item: it ? it.text : '', image: big, taken: rec.taken }) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, j: j }; }); })
      .then(function (x) {
        if (A.photos[id] !== rec) return; // photo was replaced or removed meanwhile
        if (x.ok) {
          rec.photoId = x.j.photoId;
          var ai = x.j.ai;
          rec.ai = ai ? { verdict: ai.verdict, reason: ai.reason || '', text: ai.text_found || [] } : { verdict: 'off' };
        } else rec.ai = { verdict: 'error', reason: (x.j && x.j.error) || 'Could not save the photo. Remove it and try again.' };
        save(); ITEMS.forEach(function (y) { paintItem(y.id); }); score();
        if (x.ok && x.j.ai) say(x.j.ai.verdict === 'pass' ? 'AI check passed.' : 'AI check: ' + (x.j.ai.reason || 'photo not accepted.'));
        else if (x.ok) say('Photo saved.');
      })
      .catch(function () {
        if (A.photos[id] !== rec) return;
        rec.ai = { verdict: 'error', reason: 'Could not save the photo. Remove it and try again.' };
        save(); paintItem(id); score();
      });
  }
  function aiBlock(p) { return !!(p && p.ai && p.ai.verdict !== 'pass' && p.ai.verdict !== 'off'); }
  function aiLabel(p) {
    var a = p && p.ai; if (!a || a.verdict === 'off') return '';
    return a.verdict === 'pending' ? (AI_ON ? 'AI checking…' : 'Saving…') : a.verdict === 'pass' ? 'AI: matches item' : a.verdict === 'unclear' ? 'AI: can’t confirm' : a.verdict === 'fail' ? 'AI: doesn’t match' : 'Check failed';
  }
  // A photo counts as evidence only if it passed the quality checks, isn't
  // reused, and (when the AI check is on) the AI confirmed it shows the item.
  function hasEvidence(id) { var p = A.photos[id]; return !!(p && p.ok && !isDuplicate(id) && !aiBlock(p)); }

  function whyNoEv(id) {
    var p = A.photos[id]; if (!p) return 'Critical "Yes" needs a photo';
    if (isDuplicate(id)) return 'Same photo used for another item';
    if (!p.ok) return 'Photo not usable: ' + p.issue.toLowerCase();
    if (p.ai && p.ai.verdict === 'pending') return 'Photo is still being saved and checked';
    return 'AI check: ' + (p.ai && p.ai.reason ? p.ai.reason : 'photo not accepted');
  }
  // Scoring: a "Yes" only earns full marks with photo evidence. A critical
  // "Yes" without evidence earns nothing; a non-critical one earns half.
  function compute() {
    var got = 0, max = 0, done = 0, crit = [], photos = 0, unproven = [], bySec = {}, missing = [];
    ITEMS.forEach(function (it) {
      var v = A.ans[it.id], w = it.crit ? 2 : 1, ev = hasEvidence(it.id);
      if (A.photos[it.id]) photos++;
      if (!bySec[it.sec]) bySec[it.sec] = { got: 0, max: 0 };
      if (v) done++; else missing.push({ it: it, why: 'Not answered' });
      if (v === 'na' && it.crit && !(A.notes[it.id] || '').trim()) missing.push({ it: it, why: 'Critical item marked N/A: add a note saying why' });
      if (v === 'na' || !v) return;
      max += w; bySec[it.sec].max += w;
      if (v === 'yes') {
        var e = ev ? w : it.crit ? 0 : w / 2;
        got += e; bySec[it.sec].got += e;
        if (!ev) { unproven.push(it); if (it.crit) missing.push({ it: it, why: whyNoEv(it.id) }); }
      }
      if (v === 'no' && it.crit) crit.push(it);
    });
    var pct = max ? Math.round(got / max * 100) : 0;
    var risk = !done ? '' : crit.length ? 'high' : pct < 75 ? 'medium' : 'low';
    return { pct: pct, done: done, total: ITEMS.length, crit: crit, photos: photos, unproven: unproven, missing: missing, risk: risk, bySec: bySec };
  }

  function score() {
    if (!$('aScore')) return;
    var r = compute();
    $('aScore').textContent = r.pct; $('aDone').textContent = r.done; $('aTotal').textContent = r.total;
    $('aCrit').textContent = r.crit.length; $('aPhotos').textContent = r.photos;
    var g = $('aGate');
    if (g) g.innerHTML = !r.done ? '' : r.missing.length
      ? '<b>' + r.missing.length + ' thing' + (r.missing.length === 1 ? '' : 's') + ' to finish before a report</b>' + (r.unproven.length ? '<span>' + r.unproven.length + ' "Yes" answer' + (r.unproven.length === 1 ? ' has' : 's have') + ' no photo, so ' + (r.unproven.length === 1 ? 'it scores' : 'they score') + ' lower.</span>' : '')
      : '<b class="okg">Ready for a report</b>' + (r.unproven.length ? '<span>' + r.unproven.length + ' non-critical "Yes" without a photo still score half.</span>' : '');
    var C = 2 * Math.PI * 50, fg = $('dialFg');
    fg.style.strokeDasharray = C; fg.style.strokeDashoffset = C * (1 - r.pct / 100);
    fg.style.stroke = r.risk === 'high' ? 'var(--red)' : r.risk === 'medium' ? 'var(--amber)' : r.risk === 'low' ? 'var(--green)' : 'var(--line)';
    var rk = $('aRisk');
    rk.className = 'risk ' + r.risk;
    rk.textContent = !r.done ? 'Start answering' : r.risk === 'high' ? 'High risk: fix critical gaps first' : r.risk === 'medium' ? 'Medium risk: getting close' : 'Low risk: looks audit-ready';
    $('aBars').innerHTML = SECTIONS.map(function (s) {
      var b = r.bySec[s.id], p = b && b.max ? Math.round(b.got / b.max * 100) : null;
      return '<div class="abar"><span>' + esc(s.name) + '</span><i><em style="width:' + (p || 0) + '%;background:' + (p == null ? 'transparent' : p >= 75 ? 'var(--green)' : p >= 50 ? 'var(--amber)' : 'var(--red)') + '"></em></i><b>' + (p == null ? '–' : p + '%') + '</b></div>';
    }).join('');
  }

  async function sha256(text) {
    if (!(window.crypto && crypto.subtle)) return '';
    var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }

  var lastPrint = '';
  // Popup listing everything that blocks the report, each with a jump link.
  function goToItem(id) {
    $('missModal').classList.remove('on');
    var row = list.querySelector('.aitem[data-id="' + id + '"]');
    if (row) { row.scrollIntoView({ behavior: 'smooth', block: 'center' }); row.classList.add('flash'); setTimeout(function () { row.classList.remove('flash'); }, 1600); }
  }
  function showMissing(missing) {
    var photos = missing.filter(function (m) { return /photo|AI/i.test(m.why); }).length;
    $('missTitle').textContent = photos ? 'Please attach photos first' : 'A few items to finish first';
    $('missLead').textContent = missing.length + ' item' + (missing.length === 1 ? '' : 's') + ' must be done before the report can be made.' + (photos ? ' Every critical item answered “Yes” needs a clear, recent photo of its own.' : '');
    $('missList').innerHTML = missing.map(function (m) {
      return '<li><button type="button" data-go="' + m.it.id + '"><b>' + esc(m.it.text) + '</b><span>' + esc(m.why) + '</span></button></li>';
    }).join('');
    $('missGo').onclick = function () { goToItem(missing[0].it.id); };
    $('missModal').classList.add('on');
  }
  if ($('missModal')) {
    $('missList').addEventListener('click', function (e) { var b = e.target.closest('[data-go]'); if (b) goToItem(b.getAttribute('data-go')); });
    $('missClose').onclick = function () { $('missModal').classList.remove('on'); };
    $('missModal').addEventListener('click', function (e) { if (e.target === $('missModal')) $('missModal').classList.remove('on'); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') $('missModal').classList.remove('on'); });
  }

  async function buildReport() {
    var r = compute();
    if (r.missing.length) { showMissing(r.missing); return; }
    var now = new Date();
    var meta = { outlet: (A.meta.aOutlet || '').trim() || 'Unnamed outlet', licence: (A.meta.aLicence || '').replace(/\s/g, ''), by: (A.meta.aBy || '').trim(),
      prior: A.meta.aPrior === 'yes' ? { audited: 'yes', type: A.meta.aPType || '', agency: (A.meta.aPAgency || '').trim(), date: A.meta.aPDate || '', result: (A.meta.aPResult || '').trim(), cert: (A.meta.aPCert || '').trim() } : { audited: A.meta.aPrior || 'not answered' } };
    var reportId = 'FSP-' + now.getFullYear() + String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0') + '-' + Math.random().toString(36).slice(2, 7).toUpperCase();
    var payload = JSON.stringify({ id: reportId, at: now.toISOString(), meta: meta, ans: A.ans, notes: A.notes, photos: Object.keys(A.photos).sort().map(function (k) { return [k, A.photos[k].src.length, A.photos[k].t]; }), score: r.pct, risk: r.risk });
    var fp = await sha256(payload);
    lastPrint = fp;
    saveReport(reportId, meta, r, fp);
    var label = { yes: 'Yes', no: 'No', na: 'N/A' };
    $('reportDoc').innerHTML =
      '<div class="rd-wm" aria-hidden="true">SELF-DECLARED · NOT VERIFIED</div>' +
      '<header class="rd-head"><div><div class="rd-brand">FoodSafe Pro</div><h2>Self-declared hygiene readiness report</h2><div class="rd-notcert">Not a certificate. Answers are the owner\'s own and have not been checked by a verifier.</div></div><div class="rd-id"><b>' + esc(reportId) + '</b><span>' + esc(now.toLocaleString('en-IN', { dateStyle: 'long', timeStyle: 'short' })) + '</span></div></header>' +
      '<div class="rd-sum"><div><small>Outlet</small><b>' + esc(meta.outlet) + '</b></div><div><small>FSSAI licence / reg.</small><b>' + esc(meta.licence || 'Not given') + '</b></div><div><small>Filled in by</small><b>' + esc(meta.by || 'Not given') + '</b></div><div><small>Previous audit (as declared)</small><b>' + esc(priorText(meta.prior)) + '</b></div>' +
        '<div><small>Readiness</small><b class="big">' + r.pct + '%</b></div><div><small>Risk</small><b class="rk ' + r.risk + '">' + esc(r.risk.charAt(0).toUpperCase() + r.risk.slice(1)) + '</b></div><div><small>Answered · with photo evidence</small><b>' + r.done + '/' + r.total + ' · ' + ITEMS.filter(function (it) { return hasEvidence(it.id); }).length + '</b></div></div>' +
      (r.crit.length ? '<div class="rd-crit"><b>Critical gaps to fix first</b><ul>' + r.crit.map(function (it) { return '<li>' + esc(it.text) + '</li>'; }).join('') + '</ul></div>' : '') +
      SECTIONS.map(function (s) {
        return '<h3>' + esc(s.name) + '</h3><table class="rd-t"><thead><tr><th>Item</th><th>Answer</th><th>Evidence</th></tr></thead><tbody>' + s.items.map(function (it) {
          var id = it[0], v = A.ans[id], p = A.photos[id];
          return '<tr class="' + (v === 'no' ? 'no' : '') + '"><td>' + esc(it[1]) + (it[2] ? ' <span class="crit">Critical</span>' : '') + (A.notes[id] ? '<div class="rd-note">' + esc(A.notes[id]) + '</div>' : '') + '</td><td class="ans">' + (v ? label[v] : '—') + '</td><td>' +
            (p ? '<img src="' + p.src + '" alt="Evidence"><div class="rd-pq">' + esc(isDuplicate(id) ? 'Reused photo' : !p.ok ? p.issue : aiLabel(p) || 'Good') + ' · taken ' + esc(new Date(p.taken || p.t).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })) + '</div>' + (p.ai && p.ai.text && p.ai.text.length ? '<div class="rd-ocr">Text read: ' + esc(p.ai.text.slice(0, 4).join(' · ')) + '</div>' : '') : '<span class="rd-none">' + (v === 'yes' ? 'None: self-declared' : 'None') + '</span>') + '</td></tr>';
        }).join('') + '</tbody></table>';
      }).join('') +
      '<footer class="rd-foot"><div><b>Report fingerprint (SHA-256)</b><code>' + esc(fp || 'unavailable in this browser') + '</code><p>The fingerprint is calculated from every answer, note and photo in this report. If anything is changed, the fingerprint no longer matches.</p></div>' +
      '<div class="rd-sign"><span>Owner signature</span><span>FoodSafe Pro verifier: <b>visit pending</b></span></div>' +
      '<p class="rd-disc">Self-assessment prepared with FoodSafe Pro. It is not an FSSAI inspection, licence or official Hygiene Rating, and is not verified until signed by a FoodSafe Pro verifier.</p></footer>';
    $('reportView').hidden = false; document.body.classList.add('noscroll');
    $('reportView').scrollTop = 0;
  }
  var PTYPE = { 'fssai-inspection': 'FSSAI inspection', 'fssai-hygiene-rating': 'FSSAI Hygiene Rating audit', 'third-party': 'Third-party audit', 'brand-internal': 'Brand / chain audit', other: 'Other audit' };
  function priorText(p) {
    if (!p || p.audited !== 'yes') return p && p.audited === 'no' ? 'None' : p && p.audited === 'unsure' ? 'Not sure' : 'Not answered';
    return [PTYPE[p.type] || 'Audit', p.agency, p.date ? new Date(p.date + 'T00:00:00').toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '', p.result].filter(Boolean).join(' · ');
  }
  // Store the finished report on the server, linked to its saved photos.
  function saveReport(reportId, meta, r, fp) {
    var ev = {};
    Object.keys(A.photos).forEach(function (k) { var p = A.photos[k]; ev[k] = { photoId: p.photoId || null, quality: p.issue || '', duplicate: isDuplicate(k), counted: hasEvidence(k) }; });
    var cid = ''; try { cid = localStorage.getItem('foodsafe_client_id') || ''; } catch (e) {}
    var st = $('rSaved'); if (st) st.textContent = 'Saving report…';
    fetch('/api/audits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reportId: reportId, draftId: A.draftId, meta: meta, ans: A.ans, notes: A.notes, evidence: ev, score: r.pct, risk: r.risk, fingerprint: lastPrint || fp, clientId: cid }) })
      .then(function (x) { if (!x.ok) throw new Error(); if (st) st.textContent = 'Saved to FoodSafe Pro records · ' + reportId; })
      .catch(function () { if (st) st.textContent = 'Not saved: check your connection and generate the report again.'; });
  }
  if ($('aReport')) {
    $('aReport').onclick = buildReport;
    $('aReset').onclick = function () {
      var b = $('aReset');
      if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Tap again to clear all answers'; setTimeout(function () { b.dataset.armed = ''; b.textContent = 'Start over'; }, 3500); return; }
      b.dataset.armed = ''; b.textContent = 'Start over';
      A = { ans: {}, notes: {}, photos: {}, meta: {}, draftId: newDraftId() }; save();
      ['aOutlet', 'aLicence', 'aBy', 'aPType', 'aPAgency', 'aPDate', 'aPResult', 'aPCert'].forEach(function (k) { $(k).value = ''; });
      Array.prototype.forEach.call(document.querySelectorAll('input[name="aPrior"]'), function (r) { r.checked = false; }); $('aPriorMore').hidden = true; $('aPriorNote').textContent = '';
      Array.prototype.forEach.call(list.querySelectorAll('.anote'), function (n) { n.value = ''; });
      ITEMS.forEach(function (it) { paintItem(it.id); }); score(); say('Cleared.');
    };
    $('rClose').onclick = function () { $('reportView').hidden = true; document.body.classList.remove('noscroll'); };
    $('rPrint').onclick = function () { window.print(); };
    $('rCopy').onclick = function () {
      if (!lastPrint) { say('No fingerprint available.'); return; }
      if (navigator.clipboard) navigator.clipboard.writeText(lastPrint).then(function () { say('Fingerprint copied.'); }, function () { say('Copy failed.'); });
    };
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('reportView').hidden) $('rClose').onclick(); });
  }

  // ===================== QR TRUST BADGE =====================
  var badgeTarget = null;
  function gradeColor(g) { return COLORS[g] || COLORS.none; }
  var SITE = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? location.origin : 'https://www.food-safe.in';
  var SITE_HOST = SITE.replace(/^https?:\/\//, '');
  function badgeURL(id) { return SITE + '/r/' + id; }

  function qrRects(text, x0, y0, size) {
    if (!window.qrcode) return '';
    var q = qrcode(0, 'M'); q.addData(text); q.make();
    var n = q.getModuleCount(), m = size / (n + 8), out = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) out += '<rect x="' + (x0 + (c + 4) * m).toFixed(2) + '" y="' + (y0 + (r + 4) * m).toFixed(2) + '" width="' + (m + 0.3).toFixed(2) + '" height="' + (m + 0.3).toFixed(2) + '"/>';
    return '<rect x="' + x0 + '" y="' + y0 + '" width="' + size + '" height="' + size + '" rx="14" fill="#fff"/><g fill="#0F212C">' + out + '</g>';
  }
  function trunc(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

  function badgeSVG(o) {
    var g = o.grade || '?', col = o.grade ? gradeColor(o.grade) : COLORS.none, url = badgeURL(o.id);
    var reviews = o.reviewCount ? o.reviewCount.toLocaleString('en-IN') + ' diner review' + (o.reviewCount === 1 ? '' : 's') + (o.score ? ' · ' + o.score + '/100' : '') : 'No diner reviews yet';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360" font-family="IBM Plex Sans, Segoe UI, Arial, sans-serif">' +
      '<rect width="640" height="360" rx="28" fill="#0F212C"/>' +
      '<rect x="10" y="10" width="620" height="340" rx="20" fill="none" stroke="#E8A200" stroke-width="3"/>' +
      '<text x="40" y="62" fill="#E8A200" font-size="15" font-weight="700" letter-spacing="3">FOODSAFE PRO · TRUST BADGE</text>' +
      '<circle cx="104" cy="166" r="62" fill="' + col + '" stroke="rgba(255,255,255,.55)" stroke-width="5"/>' +
      '<text x="104" y="190" text-anchor="middle" fill="#fff" font-size="70" font-weight="800" font-family="Anton, Impact, sans-serif">' + esc(g) + '</text>' +
      '<text x="104" y="252" text-anchor="middle" fill="#9DB6C0" font-size="13" letter-spacing="2">DINER GRADE</text>' +
      '<text x="190" y="140" fill="#EAF1F3" font-size="23" font-weight="700">' + esc(trunc(o.name, 18)) + '</text>' +
      '<text x="190" y="168" fill="#9DB6C0" font-size="16">' + esc(trunc([o.cuisine, o.city].filter(Boolean).join(' · '), 32)) + '</text>' +
      '<text x="190" y="200" fill="#EAF1F3" font-size="16">' + esc(reviews) + '</text>' +
      '<rect x="190" y="218" width="190" height="30" rx="15" fill="rgba(255,255,255,.08)" stroke="rgba(255,255,255,.3)"/>' +
      '<text x="285" y="238" text-anchor="middle" fill="#EAF1F3" font-size="13" font-weight="600">Community-graded</text>' +
      '<text x="40" y="318" fill="#9DB6C0" font-size="14">Scan for the live record · ' + esc(SITE_HOST + '/r/' + o.id) + '</text>' +
      qrRects(url, 420, 92, 180) +
      '</svg>';
  }

  // Printable window sticker (portrait) for the door or counter.
  function stickerSVG(o) {
    var g = o.grade || '?', col = o.grade ? gradeColor(o.grade) : COLORS.none, url = badgeURL(o.id);
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1120" width="800" height="1120" font-family="IBM Plex Sans, Segoe UI, Arial, sans-serif">' +
      '<rect width="800" height="1120" rx="36" fill="#0F212C"/>' +
      '<rect x="18" y="18" width="764" height="1084" rx="26" fill="none" stroke="#E8A200" stroke-width="5"/>' +
      '<text x="400" y="104" text-anchor="middle" fill="#E8A200" font-size="26" font-weight="700" letter-spacing="5">FOODSAFE PRO</text>' +
      '<text x="400" y="196" text-anchor="middle" fill="#fff" font-size="74" font-family="Anton, Impact, sans-serif">HOW CLEAN IS</text>' +
      '<text x="400" y="276" text-anchor="middle" fill="#fff" font-size="74" font-family="Anton, Impact, sans-serif">OUR KITCHEN?</text>' +
      '<text x="400" y="326" text-anchor="middle" fill="#9DB6C0" font-size="24">' + esc(trunc(o.name, 34)) + '</text>' +
      qrRects(url, 170, 360, 460) +
      '<circle cx="400" cy="912" r="62" fill="' + col + '" stroke="rgba(255,255,255,.55)" stroke-width="5"/>' +
      '<text x="400" y="938" text-anchor="middle" fill="#fff" font-size="70" font-family="Anton, Impact, sans-serif">' + esc(g) + '</text>' +
      '<text x="400" y="1022" text-anchor="middle" fill="#EAF1F3" font-size="28" font-weight="700">Scan to see our hygiene grade, or rate us</text>' +
      '<text x="400" y="1062" text-anchor="middle" fill="#9DB6C0" font-size="20">' + esc(SITE_HOST + '/r/' + o.id) + '  ·  Instagram @foodsafe.in</text>' +
      '</svg>';
  }
  // Square post for Instagram / WhatsApp status.
  function instaSVG(o) {
    var g = o.grade || '?', col = o.grade ? gradeColor(o.grade) : COLORS.none, url = badgeURL(o.id);
    var sub = o.reviewCount ? o.reviewCount.toLocaleString('en-IN') + ' diner review' + (o.reviewCount === 1 ? '' : 's') : 'Be the first to rate us';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080" width="1080" height="1080" font-family="IBM Plex Sans, Segoe UI, Arial, sans-serif">' +
      '<rect width="1080" height="1080" fill="#0F212C"/>' +
      '<rect x="40" y="40" width="1000" height="1000" rx="30" fill="none" stroke="#E8A200" stroke-width="6"/>' +
      '<text x="100" y="150" fill="#E8A200" font-size="32" font-weight="700" letter-spacing="6">FOODSAFE PRO</text>' +
      '<text x="100" y="290" fill="#fff" font-size="110" font-family="Anton, Impact, sans-serif" textLength="700" lengthAdjust="spacingAndGlyphs">NOTHING TO</text>' +
      '<text x="100" y="410" fill="#fff" font-size="110" font-family="Anton, Impact, sans-serif">HIDE.</text>' +
      '<text x="100" y="480" fill="#9DB6C0" font-size="34">' + esc(trunc(o.name, 38)) + (o.city ? ' · ' + esc(trunc(o.city, 18)) : '') + '</text>' +
      '<circle cx="190" cy="660" r="90" fill="' + col + '" stroke="rgba(255,255,255,.55)" stroke-width="6"/>' +
      '<text x="190" y="696" text-anchor="middle" fill="#fff" font-size="100" font-family="Anton, Impact, sans-serif">' + esc(g) + '</text>' +
      '<text x="310" y="645" fill="#EAF1F3" font-size="36" font-weight="700">Diner hygiene grade</text>' +
      '<text x="310" y="692" fill="#9DB6C0" font-size="30">' + esc(sub) + '</text>' +
      qrRects(url, 690, 560, 290) +
      '<rect x="0" y="900" width="1080" height="180" fill="#D63F1E"/>' +
      '<text x="100" y="985" fill="#fff" font-size="54" font-family="Anton, Impact, sans-serif" textLength="880" lengthAdjust="spacingAndGlyphs">CHECK OUR RECORD ON FOODSAFE PRO</text>' +
      '<text x="100" y="1036" fill="#fff" font-size="28">' + esc(SITE_HOST + '/r/' + o.id) + '</text>' +
      '<text x="980" y="1036" text-anchor="end" fill="#fff" font-size="28" font-weight="700">@foodsafe.in</text>' +
      '</svg>';
  }
  function savePNG(svg, w, h, label) {
    var img = new Image();
    img.onload = function () {
      var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      var a = document.createElement('a'); a.download = 'FoodSafePro-' + label + '-' + String(badgeTarget.name).replace(/[^A-Za-z0-9]+/g, '-') + '.png';
      a.href = cv.toDataURL('image/png'); document.body.appendChild(a); a.click(); a.remove();
    };
    img.onerror = function () { say('Could not render the image.'); };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function showBadge(o) {
    if (!o || !o.id) return;
    badgeTarget = o;
    $('bPreview').innerHTML = badgeSVG(o);
    $('bActions').hidden = false;
    $('bOpen').href = '/r/' + o.id;
  }

  var bSearch = $('bSearch'), bRes = $('bResults'), bT, bList = [];
  if (bSearch) {
    bSearch.addEventListener('input', function () {
      var q = bSearch.value.trim(); clearTimeout(bT);
      if (q.length < 2) { bRes.hidden = true; return; }
      bT = setTimeout(async function () {
        try {
          var r = await fetch('/api/search/restaurants?q=' + encodeURIComponent(q)); var d = await r.json();
          bList = d.results || [];
          bRes.innerHTML = bList.length ? bList.map(function (x, i) { return '<div class="sr" data-i="' + i + '"><b>' + esc(x.name) + '</b><small>' + esc([x.cuisine, x.city].filter(Boolean).join(' · ')) + ' · ' + (x.grade ? 'Grade ' + esc(x.grade) : 'unrated') + '</small></div>'; }).join('')
            : '<div class="sr-empty">Not on the register yet. Find it on the map above and leave the first review, or use “Add a kitchen”.</div>';
          bRes.hidden = false;
        } catch (e) { /* silent */ }
      }, 300);
    });
    bRes.addEventListener('click', function (e) { var el = e.target.closest('[data-i]'); if (!el) return; var x = bList[+el.getAttribute('data-i')]; bRes.hidden = true; bSearch.value = x.name; showBadge(x); });
    document.addEventListener('click', function (e) { if (!e.target.closest('.bsearch')) bRes.hidden = true; });
    if ($('bUseMap')) document.addEventListener('fs:selected', function (e) { var o = e.detail; $('bUseMap').hidden = !(o && o.id); });
    if ($('bUseMap')) $('bUseMap').onclick = function () { var o = window.FS_selected; if (o && o.id) { bSearch.value = o.name; showBadge(o); } };
    $('bCopy').onclick = function () { if (!badgeTarget) return; var u = badgeURL(badgeTarget.id); if (navigator.clipboard) navigator.clipboard.writeText(u).then(function () { say('Link copied.'); }, function () { say(u); }); else say(u); };
    $('bDownload').onclick = function () { if (badgeTarget) savePNG(badgeSVG(badgeTarget), 1280, 720, 'badge'); };
    if ($('bSticker')) $('bSticker').onclick = function () { if (badgeTarget) savePNG(stickerSVG(badgeTarget), 1600, 2240, 'window-sticker'); };
    if ($('bInsta')) $('bInsta').onclick = function () { if (badgeTarget) savePNG(instaSVG(badgeTarget), 1080, 1080, 'instagram'); };
    if ($('bWa')) $('bWa').onclick = function () {
      if (!badgeTarget) return;
      window.open('https://wa.me/?text=' + encodeURIComponent('See how clean our kitchen is, or rate us, on FoodSafe Pro: ' + badgeURL(badgeTarget.id) + ' (Instagram: @foodsafe.in)'), '_blank', 'noopener');
    };
  }

  // ===================== EARLY ACCESS =====================
  var leadModal = $('leadModal');
  if (leadModal) {
    Array.prototype.forEach.call(document.querySelectorAll('[data-plan]'), function (b) {
      b.addEventListener('click', function () { $('lPlan').value = b.getAttribute('data-plan'); $('leadTitle').textContent = b.getAttribute('data-title') || 'Request pricing'; $('leadErr').textContent = ''; leadModal.classList.add('on'); setTimeout(function () { $('lName').focus(); }, 50); });
    });
    $('leadCancel').onclick = function () { leadModal.classList.remove('on'); };
    leadModal.addEventListener('click', function (e) { if (e.target === leadModal) leadModal.classList.remove('on'); });
    $('leadForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      var body = { name: $('lName').value.trim(), outlet: $('lOutlet').value.trim(), city: $('lCity').value.trim(), outlets: $('lOutlets').value.trim(), contact: $('lContact').value.trim(), plan: $('lPlan').value };
      var btn = $('leadSubmit'); btn.disabled = true; btn.textContent = 'Sending…';
      try {
        var r = await fetch('/api/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        var d = await r.json().catch(function () { return {}; });
        if (!r.ok) throw new Error(d.error || 'Could not send.');
        leadModal.classList.remove('on'); $('leadForm').reset(); $('lOutlets').value = '1';
        say('Thanks! We’ll send your pricing soon.');
      } catch (err) { $('leadErr').textContent = err.message; }
      btn.disabled = false; btn.textContent = 'Send';
    });
  }
})();

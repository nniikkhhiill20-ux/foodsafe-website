'use strict';
// "Report to the food authorities": shows the authority for the restaurant's own
// state, asks a few questions, and turns the answers into text to paste into that
// authority's form. The answers stay in the browser; nothing here is sent to us.
(function () {
  var A = window.FSAuthorities, modal = document.getElementById('reportModal'), body = document.getElementById('reportBody');
  if (!A || !modal || !body) return;
  var place = null, where = {}, code = '', ans = {}, pick = '', seq = 0, opener = null;

  function esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function $(id) { return document.getElementById(id); }
  function today() { var d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  function niceDate(s) { var p = String(s).split('-'); return p.length === 3 ? new Date(+p[0], p[1] - 1, +p[2]).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; }
  function telHref(t) { return 'tel:' + t.replace(/[^\d+]/g, ''); }
  function telLinks(list) { return list.map(function (t) { return '<a href="' + telHref(t) + '">' + esc(t) + '</a>'; }).join(' or '); }
  function mailLinks(list) { return list.map(function (m) { return '<a href="mailto:' + esc(m) + '">' + esc(m) + '</a>'; }).join(', '); }
  function webLink(w) { return '<a href="' + esc(w.url) + '" target="_blank" rel="noopener">' + esc(w.n) + ' ↗</a>'; }
  function hasOwn(s) { return !!(s.web || s.tel || s.mail); }

  // The regional office for the restaurant's district, or all of them if we cannot tell.
  function offices(s, district) {
    var all = s.offices || [], hit = all.filter(function (o) { return o.districts.test(district || ''); });
    return hit.length === 1 ? hit : all;
  }

  // ---------------- step 1: who to complain to ----------------
  function stateCard() {
    var s = A.states[code];
    if (!s) return '<p class="rp-note">Choose the state above to see its food authority.</p>';
    var rows = '';
    if (s.web) rows += '<li><span>Online</span><div>' + webLink(s.web) + '</div></li>';
    if (s.tel) rows += '<li><span>Call</span><div>' + telLinks(s.tel) + '</div></li>';
    if (s.wa) rows += '<li><span>WhatsApp</span><div><a href="https://wa.me/91' + s.wa + '" target="_blank" rel="noopener">' + s.wa + '</a></div></li>';
    if (s.mail) rows += '<li><span>Email</span><div>' + mailLinks(s.mail) + '</div></li>';
    offices(s, ans.district).forEach(function (o) { rows += '<li><span>' + esc(o.n) + '</span><div>' + telLinks([o.tel]) + '<br>' + mailLinks([o.mail]) + '</div></li>'; });
    return '<div class="rp-card first"><b>' + esc(s.a) + ', ' + esc(s.n) + '</b>' +
      (rows ? '<ul>' + rows + '</ul>' : '<p>We could not find a public complaint contact for this authority. Use the national channel below.</p>') + '</div>';
  }
  function showWho(status) {
    var n = A.national;
    var opts = Object.keys(A.states).sort(function (a, b) { return A.states[a].n < A.states[b].n ? -1 : 1; }).map(function (k) {
      return '<option value="' + k + '"' + (k === code ? ' selected' : '') + '>' + esc(A.states[k].n) + '</option>';
    }).join('');
    body.innerHTML =
      '<p class="rp-lead">Ratings raise the alarm. For adulterated or spoiled food, or serious hygiene problems, complain to the regulator. They can inspect and take action.</p>' +
      '<label for="rpState">State where ' + esc(place.name || 'the restaurant') + ' is</label>' +
      '<select id="rpState"><option value="">Choose the state</option>' + opts + '</select>' +
      '<p class="rp-note" id="rpStatus" role="status">' + esc(status || '') + '</p>' +
      '<div id="rpCard">' + stateCard() + '</div>' +
      '<div class="rp-card"><b>' + esc(n.n) + '</b><p>India’s national food regulator, FSSAI. Works in every state.</p><ul><li><span>Online</span><div>' + webLink(n.web) + '</div></li><li><span>Call</span><div>' + telLinks(n.tel) + '</div></li></ul></div>' +
      '<div class="rp-go"><button type="button" class="btn btn-stamp" id="rpStart">Prepare my complaint</button><small>Answer a few questions and get text to paste into their form.</small></div>' +
      '<p class="rp-fine">FoodSafe Pro is independent and not affiliated with these bodies. Contacts are from official lists, checked December 2026.</p>';
    $('rpState').onchange = function () { code = this.value; $('rpStatus').textContent = ''; $('rpCard').innerHTML = stateCard(); };
    $('rpStart').onclick = function () {
      if (!code) { $('rpStatus').textContent = 'Choose the state first.'; $('rpState').focus(); return; }
      showQuestions();
    };
  }

  // ---------------- step 2: questions ----------------
  var PROBLEMS = ['Spoiled or stale food', 'Insect, hair or other object in food', 'Suspected adulteration', 'Dirty kitchen, tables or plates', 'Pests on the premises', 'Food handled unhygienically', 'Expired or unlabelled product', 'Someone fell ill after eating', 'No FSSAI licence on display'];
  var HOW = { dine: 'Ate there', takeaway: 'Took it away', app: 'Ordered on a delivery app', packed: 'Bought a packaged product' };
  function field(id, label, html) { return '<label for="' + id + '">' + label + '</label>' + html; }
  function input(id, key, max, ph) { return '<input type="text" id="' + id + '" data-k="' + key + '" maxlength="' + max + '" value="' + esc(ans[key] || '') + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + '>'; }
  function showQuestions() {
    body.innerHTML =
      '<p class="rp-lead">Write only what you saw or experienced yourself. Your answers stay on this device. We do not receive or save them.</p>' +
      '<fieldset><legend>What was wrong? Tick all that apply</legend><div class="flagpick" id="rpProblems">' + PROBLEMS.map(function (p, i) {
        return '<label class="rp-tick"><input type="checkbox" value="' + i + '"' + ((ans.problems || []).indexOf(p) >= 0 ? ' checked' : '') + '><span>' + esc(p) + '</span></label>'; }).join('') + '</div></fieldset>' +
      field('rpDesc', 'What happened?', '<textarea id="rpDesc" data-k="desc" maxlength="1000" placeholder="What you saw, smelled or tasted, and what staff said when you told them.">' + esc(ans.desc || '') + '</textarea>') +
      '<div class="row2"><div>' + field('rpDate', 'Date', '<input type="date" id="rpDate" data-k="date" max="' + today() + '" value="' + esc(ans.date || '') + '">') + '</div>' +
      '<div>' + field('rpTime', 'Time (optional)', '<input type="time" id="rpTime" data-k="time" value="' + esc(ans.time || '') + '">') + '</div></div>' +
      field('rpHow', 'How did you get the food?', '<select id="rpHow" data-k="how">' + Object.keys(HOW).map(function (k) { return '<option value="' + k + '"' + (ans.how === k ? ' selected' : '') + '>' + HOW[k] + '</option>'; }).join('') + '</select>') +
      '<div id="rpAppBox">' + '<div class="row2"><div>' + field('rpApp', 'Which app?', input('rpApp', 'app', 40, 'e.g. Swiggy')) + '</div><div>' + field('rpOrder', 'Order number', input('rpOrder', 'order', 40)) + '</div></div></div>' +
      '<div class="row2"><div>' + field('rpDish', 'Dish or product', input('rpDish', 'dish', 80, 'e.g. Paneer tikka')) + '</div><div>' + field('rpBill', 'Bill number (optional)', input('rpBill', 'bill', 40)) + '</div></div>' +
      '<div id="rpIllBox">' + field('rpIll', 'Who fell ill, and how?', input('rpIll', 'ill', 200, 'e.g. 2 people, vomiting from that night, saw a doctor')) + '<p class="rp-note">If anyone is seriously ill, get medical help first. Call 112.</p></div>' +
      field('rpName', 'Restaurant name', input('rpName', 'name', 120)) +
      field('rpAddr', 'Restaurant address. Please check it', input('rpAddr', 'address', 200, 'Street, area, city, PIN code')) +
      '<div class="row2"><div>' + field('rpDist', 'District', input('rpDist', 'district', 80)) + '</div><div>' + field('rpLand', 'Landmark (optional)', input('rpLand', 'landmark', 100)) + '</div></div>' +
      field('rpLic', 'FSSAI licence number, if you have it', input('rpLic', 'licence', 20, '14 digits, printed on the bill or the wall')) +
      field('rpProof', 'What proof do you have? (optional)', input('rpProof', 'proof', 160, 'e.g. photos, bill, the food itself')) +
      '<div class="row2"><div>' + field('rpMe', 'Your name (optional)', input('rpMe', 'me', 80)) + '</div><div>' + field('rpPhone', 'Your phone (optional)', input('rpPhone', 'phone', 20)) + '</div></div>' +
      '<div class="formerr" id="rpErr" role="alert"></div>' +
      '<div class="submitrow"><button type="button" class="btn btn-stamp" id="rpMake">Get my text</button><button type="button" class="btn btn-ghost" id="rpBack">Back</button></div>';
    modal.querySelector('.modal').scrollTop = 0;
    function sync() {
      Array.prototype.forEach.call(body.querySelectorAll('[data-k]'), function (el) { ans[el.getAttribute('data-k')] = el.value.trim(); });
      ans.problems = Array.prototype.map.call(body.querySelectorAll('#rpProblems input:checked'), function (c) { return PROBLEMS[+c.value]; });
      $('rpAppBox').hidden = ans.how !== 'app';
      $('rpIllBox').hidden = ans.problems.indexOf('Someone fell ill after eating') < 0;
    }
    body.oninput = body.onchange = function () { if ($('rpMake')) sync(); };
    sync();
    $('rpBack').onclick = function () { sync(); showWho(); modal.querySelector('.modal').scrollTop = 0; };
    $('rpMake').onclick = function () {
      sync();
      var lic = ans.licence.replace(/\s/g, ''), bad =
        !ans.problems.length ? ['Tick at least one problem.', body.querySelector('#rpProblems input')] :
        ans.desc.length < 15 ? ['Describe what happened in a sentence or two.', $('rpDesc')] :
        (!ans.date || ans.date > today()) ? ['Enter the date it happened.', $('rpDate')] :
        !ans.name ? ['Enter the restaurant name.', $('rpName')] :
        ans.address.length < 5 ? ['Enter the address so an inspector can find the place.', $('rpAddr')] :
        (lic && !/^\d{14}$/.test(lic)) ? ['An FSSAI number has 14 digits. Correct it or leave it blank.', $('rpLic')] : null;
      if (bad) { $('rpErr').textContent = bad[0]; bad[1].focus(); return; }
      ans.licence = lic; pick = ''; showText();
    };
  }

  // ---------------- step 3: text for each channel ----------------
  function subject() { return 'Food safety complaint: ' + ans.name + (ans.district ? ', ' + ans.district : ''); }
  function clean(s) { return s.replace(/\s+$/, '').replace(/([^.!?])$/, '$1.'); }
  function when() { return niceDate(ans.date) + (ans.time ? ' at about ' + ans.time : ''); }
  function story() {
    var got = { dine: 'I ate at ', takeaway: 'I took away food from ', app: 'I ordered food on a delivery app from ', packed: 'I bought a packaged product at ' }[ans.how];
    var out = [got + ans.name + ' on ' + when() + '.', 'Problem: ' + ans.problems.join('; ') + '.', clean(ans.desc)];
    if (ans.dish) out.splice(1, 0, 'Food: ' + clean(ans.dish));
    if (ans.how === 'app' && (ans.app || ans.order)) out.push('Ordered on: ' + [ans.app, ans.order && 'order ' + ans.order].filter(Boolean).join(', ') + '.');
    if (ans.bill) out.push('Bill number: ' + clean(ans.bill));
    if (ans.problems.indexOf('Someone fell ill after eating') >= 0 && ans.ill) out.push('Illness: ' + clean(ans.ill));
    if (ans.proof) out.push('Proof I have: ' + clean(ans.proof));
    return out.join('\n');
  }
  function placeLines() {
    return ['Restaurant: ' + ans.name, 'Address: ' + ans.address, ans.district && 'District: ' + ans.district, 'State: ' + A.states[code].n,
      ans.landmark && 'Landmark: ' + ans.landmark, ans.licence && 'FSSAI licence number: ' + ans.licence].filter(Boolean).join('\n');
  }
  var ASK = 'Please inspect this place and tell me what action is taken.';
  function letter() {
    var s = A.states[code];
    return 'To: ' + s.a + ', ' + s.n + '\n\n' + story() + '\n\n' + placeLines() + '\n\n' + ASK +
      (ans.me || ans.phone ? '\n\n' + [ans.me, ans.phone && 'Phone: ' + ans.phone].filter(Boolean).join('\n') : '');
  }
  // Each block is [label, text]; blank ones are dropped. Labels follow what the form asks for.
  function blocks(form) {
    var s = A.states[code], list, pin = (/\b\d{6}\b/.exec(ans.address) || [''])[0], app = ans.how === 'app';
    // FSSAI and Maharashtra labels were read from the forms themselves on 26 Dec 2026.
    // FSSAI allows 2,000 characters of description; the question limits keep story() under that.
    if (form === 'fssai') list = [['Category to choose', { packed: 'Packaged food', app: 'Online aggregator or delivery platform' }[ans.how] || 'Food premises', 1],
      ['Company/Outlet Name or Restaurant Name', ans.name], ['Delivery Agency Name', app && ans.app], ['Product Name', ans.dish],
      ['FSSAI License/Registration No.', ans.licence], ['Order No.', app && ans.order], ['Bill No.', ans.bill],
      ['Company/Outlet address or Incident Location', ans.address + (ans.landmark ? ' (near ' + ans.landmark + ')' : '')],
      ['State and District to choose', s.n + (ans.district ? ', ' + ans.district : ''), 1], ['Pin Code', pin], ['Complaint Description', story() + '\n' + ASK]];
    else if (form === 'maharashtra') list = [['What is your complaint about?', 'Food', 1], ['Shop / establishment name', ans.name], ['Product or dish', ans.dish],
      ['Date of purchase / incident', niceDate(ans.date), 1], ['Where bought or consumed', ans.address], ['District', ans.district, 1], ['Landmark', ans.landmark], ['Pin code', pin],
      ['Describe what happened', story() + (ans.licence ? '\nFSSAI licence number: ' + ans.licence : '') + '\n' + ASK]];
    else if (form === 'kerala') list = [['District', ans.district, 1], ['Institution name', ans.name], ['Location', ans.address], ['Landmark', ans.landmark],
      ['Complaint', ans.problems.join('; ')], ['Complaint details', story() + (ans.licence ? '\nFSSAI licence number: ' + ans.licence : '') + '\n' + ASK]];
    else if (form === 'mail') list = [['Subject', subject()], ['Message', letter()]];
    else list = [['Subject, if asked', subject()], ['Complaint', letter()]];
    return list.filter(function (b) { return b[1]; });
  }
  function channels() {
    var s = A.states[code], out = [];
    if (s.web) out.push({ k: 'web', n: s.web.n, web: s.web, form: s.web.form });
    if (s.mail) {
      var to = s.mail.slice();
      if (s.offices) offices(s, ans.district).forEach(function (o) { out.push({ k: 'm' + o.n, n: 'Email, ' + o.n, to: [o.mail], cc: to, form: 'mail' }); });
      else out.push({ k: 'mail', n: 'Email to ' + s.a, to: to, form: 'mail' });
    }
    if (s.wa) out.push({ k: 'wa', n: 'WhatsApp', wa: s.wa, form: 'chat' });
    out.push({ k: 'fssai', n: A.national.n + ' (national)', web: A.national.web, form: 'fssai' });
    if (s.tel) out.push({ k: 'tel', n: 'Phone call', tel: s.tel, form: 'call' });
    return out;
  }
  function showText() {
    var list = channels(), c = list.filter(function (x) { return x.k === pick; })[0] || list[0];
    pick = c.k;
    var bl = c.form === 'chat' ? [['Message', letter()]] : c.form === 'call' ? [['Read this out on the call', story() + '\n\n' + placeLines() + '\n\n' + ASK]] : blocks(c.form), go = '', tip = '';
    if (c.web) { go = '<a class="btn btn-stamp" href="' + esc(c.web.url) + '" target="_blank" rel="noopener">Open the website ↗</a>'; tip = c.web.note + ' Copy each box into the matching field. Labels on their form may differ slightly.'; }
    if (c.to) {
      go = '<a class="btn btn-stamp" href="mailto:' + c.to.join(',') + '?' + (c.cc ? 'cc=' + c.cc.join(',') + '&' : '') + 'subject=' + encodeURIComponent(subject()) + '&body=' + encodeURIComponent(letter().replace(/\n/g, '\r\n')) + '">Open in my email app</a>';
      tip = 'To: ' + c.to.join(', ') + (c.cc ? '. Copy to: ' + c.cc.join(', ') : '') + '. Attach your photos and bill before you send it.';
    }
    if (c.wa) { go = '<a class="btn btn-stamp" href="https://wa.me/91' + c.wa + '?text=' + encodeURIComponent(letter()) + '" target="_blank" rel="noopener">Open in WhatsApp ↗</a>'; tip = 'Send your photos and bill in the same chat.'; }
    if (c.tel) { go = c.tel.map(function (t) { return '<a class="btn btn-stamp" href="' + telHref(t) + '">Call ' + esc(t) + '</a>'; }).join(''); tip = 'Ask for a complaint number and write it down.'; }
    body.innerHTML =
      '<label for="rpPick">Where will you send it?</label><select id="rpPick">' + list.map(function (x) { return '<option value="' + esc(x.k) + '"' + (x.k === pick ? ' selected' : '') + '>' + esc(x.n) + '</option>'; }).join('') + '</select>' +
      '<p class="rp-note">' + esc(tip) + '</p>' +
      bl.map(function (b, i) {
        return '<div class="rp-block"><div><b id="rpL' + i + '">' + esc(b[0]) + '</b>' + (b[2] ? '' : '<button type="button" class="linkbtn" data-copy="' + i + '" aria-label="Copy: ' + esc(b[0]) + '">Copy</button>') + '</div><pre tabindex="0" aria-labelledby="rpL' + i + '">' + esc(b[1]) + '</pre></div>';
      }).join('') +
      '<p class="rp-note" id="rpCopied" role="status"></p>' +
      '<div class="submitrow">' + go + '<button type="button" class="btn btn-ghost" id="rpAll">Copy everything</button><button type="button" class="btn btn-ghost" id="rpEdit">Edit answers</button></div>' +
      '<p class="rp-fine">Keep your photos, the bill and the complaint number they give you.</p>';
    modal.querySelector('.modal').scrollTop = 0;
    $('rpPick').onchange = function () { pick = this.value; showText(); $('rpPick').focus(); };
    $('rpEdit').onclick = showQuestions;
    $('rpAll').onclick = function () { copy(bl.length === 1 ? bl[0][1] : bl.map(function (b) { return b[0] + ':\n' + b[1]; }).join('\n\n'), this); };
    Array.prototype.forEach.call(body.querySelectorAll('[data-copy]'), function (b) { b.onclick = function () { copy(bl[+b.getAttribute('data-copy')][1], b); }; });
  }
  async function copy(text, btn) {
    var ok = true;
    try { await navigator.clipboard.writeText(text); }
    catch (e) { // older browsers, and in-app browsers that block the clipboard
      var t = document.createElement('textarea'); t.value = text; t.className = 'rp-off'; body.appendChild(t); t.select();
      try { ok = document.execCommand('copy'); } catch (er) { ok = false; }
      t.remove(); btn.focus();
    }
    if (!$('rpCopied')) return;
    $('rpCopied').textContent = ok ? 'Copied.' : 'Your browser blocked copying. Press and hold the text to select it.';
    if (ok) { var was = btn.textContent; if (was !== 'Copied ✓') { btn.textContent = 'Copied ✓'; setTimeout(function () { btn.textContent = was; }, 1600); } }
  }

  // ---------------- open / close ----------------
  async function open(o, comment) {
    var my = ++seq;
    place = o; where = {}; code = ''; pick = ''; opener = document.activeElement;
    ans = { name: o.name || '', address: o.address || '', licence: o.fssai || '', desc: comment || '', how: 'dine' };
    showWho('Finding the state from the map…');
    modal.classList.add('on'); $('reportClose').focus({ preventScroll: true }); modal.querySelector('.modal').scrollTop = 0;
    var failed = 'We could not tell which state this is in. Please choose it.';
    try {
      var r = await fetch('/api/where?lat=' + encodeURIComponent(o.lat) + '&lng=' + encodeURIComponent(o.lng));
      if (r.ok) where = await r.json();
    } catch (e) { /* the diner chooses the state */ }
    if (my !== seq) return;
    if (!ans.address) ans.address = where.address || '';
    if (!ans.district) ans.district = where.district || '';
    // Leave the page alone if the diner already chose a state or moved on.
    if (code || !$('rpState')) return;
    code = A.states[where.code] ? where.code : '';
    showWho(code ? 'Taken from the restaurant’s place on the map. Change it if it is wrong.' : failed);
  }
  function close() { seq++; modal.classList.remove('on'); if (opener && opener.focus) opener.focus(); }
  $('reportClose').onclick = close;
  // No close on a backdrop tap: a slip would throw away a half-written complaint.
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && modal.classList.contains('on')) close(); });
  window.FSReport = { open: open };
})();

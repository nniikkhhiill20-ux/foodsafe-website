'use strict';
(function () {
  var FLAGSET = ['Clean tables & cutlery', 'Clean washroom', 'Staff wore gloves & caps', 'Served hot & fresh', 'Sealed, clean packaging', 'Open kitchen looked clean', 'Dirty tables or plates', 'Dirty washroom', 'Food handled bare-handed', 'Tasted stale or off', 'Felt unwell after eating', 'Pests in dining area'];
  var COLORS = { A: '#1E9E5A', B: '#E8912B', C: '#E0432F', D: '#A32118', none: '#8595A0' };
  function gradeColor(g) { return COLORS[g] || COLORS.none; }
  function esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function starStr(avg) { var f = Math.round(avg), s = ''; for (var i = 1; i <= 5; i++) s += i <= f ? '★' : '☆'; return s; }
  function relTime(iso) {
    var d = (Date.now() - new Date(iso).getTime()) / 86400000;
    if (d < 1) return 'today'; if (d < 2) return 'yesterday';
    if (d < 30) return Math.round(d) + ' days ago'; if (d < 365) return Math.round(d / 30) + ' mo ago';
    return Math.round(d / 365) + ' yr ago';
  }
  function nfmt(n) { return Number(n).toLocaleString('en-IN'); }
  function keyOf(p) { return p.dbId ? 'd' + p.dbId : 'o' + p.osmId; }
  function clientId() {
    var c; try { c = localStorage.getItem('foodsafe_client_id'); } catch (e) {}
    if (!c) {
      c = (crypto.randomUUID ? crypto.randomUUID() : (Date.now() + '-' + Math.random().toString(36).slice(2))).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
      try { localStorage.setItem('foodsafe_client_id', c); } catch (e) {}
    }
    return c;
  }

  var toastEl = document.getElementById('toast'), toastT;
  function say(m) { toastEl.textContent = m; toastEl.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(function () { toastEl.classList.remove('show'); }, 2600); }

  async function api(url, opts) {
    var r = await fetch(url, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts || {}));
    var data = null; try { data = await r.json(); } catch (e) {}
    if (!r.ok) throw new Error((data && data.error) || ('HTTP ' + r.status));
    return data;
  }

  // ---------------- map ----------------
  var FOCUS = window.FS_FOCUS || { name: 'Bandra', city: 'Mumbai', lat: 19.0596, lng: 72.8295 };
  var DEFAULT = [FOCUS.lat, FOCUS.lng];
  var map = FSMapKit('map', DEFAULT, 15); // Google Maps when configured, otherwise Leaflet + OpenFreeMap
  var markersByKey = {}, placeByKey = {};
  var selectedKey = null, addMode = false, loadTimer = null, loadSeq = 0;

  function styleFor(p) {
    var col = p.grade ? gradeColor(p.grade) : COLORS.none;
    var sel = keyOf(p) === selectedKey;
    return { radius: sel ? 11 : (p.reviewCount > 0 ? 8 : 6.5), color: '#fff', weight: 2, fillColor: col, fillOpacity: p.reviewCount > 0 ? 0.95 : 0.7 };
  }
  function renderMarkers(places) {
    map.clearMarkers(); markersByKey = {}; placeByKey = {};
    places.forEach(function (p) {
      var k = keyOf(p); placeByKey[k] = p;
      markersByKey[k] = map.addCircle(p.lat, p.lng, styleFor(p), p.name + (p.grade ? ' · ' + p.grade : (p.reviewCount ? '' : ' · unrated')), function () { selectPlace(p); });
    });
  }
  function refreshStyles() { Object.keys(placeByKey).forEach(function (k) { if (markersByKey[k]) markersByKey[k].setStyle(styleFor(placeByKey[k])); }); }

  async function loadForView(fit) {
    var c = map.getCenter();
    var radius = Math.min(6000, Math.max(1200, Math.round(map.radiusM())));
    var seq = ++loadSeq;
    document.getElementById('locLabel').textContent = 'Loading nearby places…';
    try {
      var res = await api('/api/places/near?lat=' + c.lat + '&lng=' + c.lng + '&radius=' + radius);
      if (seq !== loadSeq) return; // a newer load superseded this one
      renderMarkers(res.places);
      document.getElementById('locLabel').textContent = res.places.length + ' places nearby';
      if (fit && res.places.length) {
        map.fitTo(res.places.slice(0, 25).map(function (o) { return [o.lat, o.lng]; }).concat([[c.lat, c.lng]]), 16);
      }
      if (!res.places.length) say('No places found here — try “Add a kitchen”.');
      else if (res.osmError) say('Showing saved places (OpenStreetMap was slow to respond).');
    } catch (e) { document.getElementById('locLabel').textContent = 'Could not load'; say('Could not load places: ' + e.message); }
  }
  map.onMoveEnd(function () { if (addMode) return; clearTimeout(loadTimer); loadTimer = setTimeout(function () { loadForView(false); }, 400); });

  // ---------------- review card ----------------
  var revCard = document.getElementById('revCard');
  var pickStars = 0, pickFlags = {};

  function placeToDetail(p) {
    return { id: p.dbId || null, osmId: p.osmId || null, name: p.name, cuisine: p.cuisine, city: p.city, lat: p.lat, lng: p.lng, source: p.source, reviewCount: 0, avgStars: 0, score: 0, grade: null, flags: [], reviews: [] };
  }
  async function selectPlace(p) {
    selectedKey = keyOf(p); refreshStyles();
    if (p.dbId) {
      revCard.innerHTML = '<div class="rev-empty"><div class="big">Loading…</div></div>';
      try { var d = await api('/api/restaurants/' + p.dbId); d.osmId = p.osmId || d.osm_id || null; d.lat = p.lat; d.lng = p.lng; d.source = p.source; renderRev(d); }
      catch (e) { revCard.innerHTML = '<div class="rev-empty"><div class="big">Error</div><div>' + esc(e.message) + '</div></div>'; }
    } else {
      renderRev(placeToDetail(p));
    }
  }

  // Google places: show the place's first Google photo above the card, with the
  // photographer credit Google requires. Asking for the photo list is free
  // (IDs-only fields); loading the image is billed as a Place Photo, so it is
  // small, loaded only when a card opens, and remembered for this visit.
  var photoCache = {};
  async function loadPlacePhoto(o) {
    if (!o.osmId || !/^g\//.test(o.osmId) || !map.places) return;
    var pid = o.osmId.slice(2), ph = photoCache[pid];
    try {
      if (ph === undefined) {
        var P = await map.places();
        var pl = new P.Place({ id: pid });
        await pl.fetchFields({ fields: ['photos'] });
        var first = (pl.photos || [])[0];
        ph = photoCache[pid] = first ? {
          src: first.getURI({ maxWidth: 640, maxHeight: 360 }),
          by: (first.authorAttributions || []).map(function (a) { return { name: a.displayName, uri: a.uri }; }),
        } : null;
      }
      if (!ph || window.FS_selected !== o) return; // no photo, or the diner already opened another card
      var top = revCard.querySelector('.rev-top'); if (!top || revCard.querySelector('.rev-photo')) return;
      var fig = document.createElement('figure'); fig.className = 'rev-photo';
      var img = document.createElement('img'); img.alt = 'Photo of ' + o.name; img.loading = 'lazy'; img.referrerPolicy = 'strict-origin-when-cross-origin'; img.src = ph.src;
      img.onerror = function () { fig.remove(); };
      var cap = document.createElement('figcaption');
      cap.innerHTML = 'Photo' + (ph.by.length ? ': ' + ph.by.map(function (a) {
        return a.uri ? '<a href="' + esc(a.uri) + '" target="_blank" rel="noopener noreferrer">' + esc(a.name) + '</a>' : esc(a.name);
      }).join(', ') : '') + ' · Google Maps';
      fig.appendChild(img); fig.appendChild(cap);
      top.parentNode.insertBefore(fig, top);
    } catch (e) { photoCache[pid] = null; }
  }

  function renderRev(o) {
    pickStars = 0; pickFlags = {};
    var hasR = o.reviewCount > 0;
    var col = o.grade ? gradeColor(o.grade) : COLORS.none;
    var srcTag = o.source === 'osm' ? 'OpenStreetMap' : (o.source === 'google' ? 'Google Maps' : (o.source === 'community' ? 'community-added' : ''));
    var flagsHtml = (o.flags || []).map(function (f) { return '<span class="flag">' + esc(f.flag) + ' <b>' + f.c + '</b></span>'; }).join('');
    var cmts = (o.reviews || []).map(function (r) {
      return '<div class="cmt"><div class="meta"><span class="st">' + starStr(r.stars).slice(0, r.stars) + '</span> ' + esc(r.author) + ' · ' + relTime(r.createdAt) + (r.billChecked ? ' · <span class="billok">✓ bill checked</span>' : '') +
        (r.id ? ' · <a href="#" class="reportrev" data-rid="' + r.id + '">report</a>' : '') + '</div>' +
        (r.comment ? '<p>' + esc(r.comment) + '</p>' : '') +
        (r.reply ? '<div class="kreply"><b>Reply from the restaurant</b>' + esc(r.reply) + '</div>' : '') + '</div>';
    }).join('');
    var fssaiHtml = o.fssai
      ? '<div class="fssai on"><span>FSSAI licence <b>on record</b> · <span class="mono">' + esc(o.fssai) + '</span></span> <a href="https://foscos.fssai.gov.in/" target="_blank" rel="noopener">verify ↗</a></div>'
      : '';
    revCard.innerHTML =
      '<div class="rev-top">' +
        '<div class="grade-stamp ' + (hasR ? '' : 'empty') + '" style="' + (hasR ? 'background:' + col : '') + '"><span class="g">' + (o.grade || '?') + '</span><span class="s">COMMUNITY</span></div>' +
        '<div><div class="name">' + esc(o.name) + '</div>' +
          '<div class="sub">' + esc(o.cuisine || 'Restaurant') + (o.city ? ' · ' + esc(o.city) : '') + ' · ' + (hasR ? 'community score ' + o.score + '/100' : 'unrated' + (srcTag ? ' · ' + srcTag : '')) + '</div>' +
          '<div class="stars">' + starStr(o.avgStars) + '<b>' + (hasR ? o.avgStars.toFixed(1) + ' · ' + nfmt(o.reviewCount) + ' review' + (o.reviewCount === 1 ? '' : 's') : 'no reviews yet') + '</b></div>' +
        '</div></div>' +
      '<div class="rev-body">' +
        (window.FSShare ? FSShare.auditStrip() : '') +
        fssaiHtml +
        (flagsHtml ? '<p class="rlabel">What diners report</p><div class="flags">' + flagsHtml + '</div>' : '') +
        (cmts ? '<p class="rlabel">Recent reviews</p><div class="comments">' + cmts + '</div>' + (o.id ? '<a class="ownlink" href="/r/' + o.id + '#respond">Your restaurant? Reply to or dispute a review</a>' : '') : (hasR ? '' : '<p style="color:var(--muted);font-size:14px;margin:0 0 6px">No reviews yet. Be the first to grade this kitchen.</p>')) +
        '<a href="#" class="report-link" id="reportLink">⚠ Report unsafe food to the authorities →</a>' +
        '<div class="rev-form">' +
          '<p class="rlabel">Add your rating</p>' +
          '<p class="rhint">Tick only what you saw or experienced yourself.</p>' +
          '<div class="starpick" id="starpick">' + [1, 2, 3, 4, 5].map(function (i) { return '<button type="button" data-s="' + i + '" aria-label="' + i + ' star">★</button>'; }).join('') + '</div>' +
          '<div class="flagpick" id="flagpick">' + FLAGSET.map(function (f) { return '<span class="flag" role="button" tabindex="0" data-f="' + esc(f) + '">' + esc(f) + '</span>'; }).join('') + '</div>' +
          '<input type="text" id="authorBox" maxlength="40" placeholder="Your name (optional)" style="margin-bottom:10px">' +
          '<textarea id="cmtBox" maxlength="600" placeholder="What did you see and taste? Tables, plates, washroom, staff, how fresh the food was, how you felt afterwards. Be honest and specific."></textarea>' +
          '<label class="billpick"><input type="file" id="billBox" accept="image/*"><span><b>Add a photo of your bill (optional)</b>' +
            '<small>Shows you really ate here. Only our team sees it, and we delete it once checked. Cover any phone or card numbers.</small></span></label>' +
          '<div class="formerr" id="formErr"></div>' +
          '<div class="submitrow"><button class="btn btn-stamp" id="submitRev">Post review</button>' +
          '<span class="mono" style="font-size:11px;color:var(--muted)">Public · shared on the register</span></div>' +
        '</div>' +
      '</div>';

    var sp = document.getElementById('starpick');
    sp.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return;
      pickStars = +b.getAttribute('data-s');
      Array.prototype.forEach.call(sp.children, function (btn, i) { btn.classList.toggle('on', i < pickStars); });
      document.getElementById('formErr').textContent = '';
    });
    var fp = document.getElementById('flagpick');
    function toggleFlag(s) { var f = s.getAttribute('data-f'); pickFlags[f] = !pickFlags[f]; s.classList.toggle('sel', pickFlags[f]); }
    fp.addEventListener('click', function (e) { var s = e.target.closest('[data-f]'); if (s) toggleFlag(s); });
    fp.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { var s = e.target.closest('[data-f]'); if (s) { e.preventDefault(); toggleFlag(s); } } });
    document.getElementById('submitRev').onclick = function () { submitReview(o); };
    window.FS_selected = o; // shared with the trust-badge builder
    document.dispatchEvent(new CustomEvent('fs:selected', { detail: o }));
    loadPlacePhoto(o);
    if (window.FSShare) {
      // The audit request sits at the very end of the card, after the rating form.
      var bodyEl = revCard.querySelector('.rev-body');
      bodyEl.appendChild(FSShare.nominateBox({ id: o.id, name: o.name, city: o.city, nominations: o.nominations || 0,
        waPhone: o.waPhone || '',
        contact: (o.osmId && /^g\//.test(o.osmId) && !o.hasPhone && map.places) ? async function () {
          var P = await map.places();
          var pl = new P.Place({ id: o.osmId.slice(2) });
          await pl.fetchFields({ fields: ['internationalPhoneNumber', 'websiteURI'] });
          return { phone: pl.internationalPhoneNumber || '', website: pl.websiteURI || '' };
        } : null,
        ensure: async function () { var ens = await api('/api/places/ensure', { method: 'POST', body: JSON.stringify({ osmId: o.osmId, name: o.name, cuisine: o.cuisine, city: o.city, lat: o.lat, lng: o.lng }) }); o.id = ens.id; return ens.id; } }));
    }
    var rl = document.getElementById('reportLink');
    if (rl) rl.onclick = function (e) { e.preventDefault(); openReport(o); };
    Array.prototype.forEach.call(revCard.querySelectorAll('.reportrev'), function (el) {
      el.onclick = function (e) { e.preventDefault(); reportReview(el.getAttribute('data-rid'), el); };
    });
  }

  async function reportReview(rid, el) {
    if (el) { el.textContent = 'reported'; el.classList.add('reported'); }
    try { await api('/api/reviews/' + rid + '/report', { method: 'POST', body: '{}' }); say('Thanks — flagged for review.'); }
    catch (e) { say('Could not report: ' + e.message); }
  }

  // ---------------- report to authorities (official channels) ----------------
  var MH_CITIES = ['mumbai', 'pune', 'nagpur', 'nashik', 'nashik road', 'thane', 'navi mumbai', 'aurangabad', 'chhatrapati sambhajinagar', 'sambhajinagar', 'solapur', 'kolhapur', 'amravati', 'nanded', 'sangli', 'jalgaon', 'akola', 'latur', 'dhule', 'ahmednagar', 'chandrapur'];
  function officialLinks(city) {
    var isMH = city && MH_CITIES.indexOf(String(city).trim().toLowerCase()) >= 0;
    var mh = { name: 'Maharashtra FDA complaint portal', desc: 'AI complaint portal run by the Maharashtra FDA. Report food adulteration and unsafe food, and track your complaint.', url: 'https://complaints.mahafda.in' };
    var fssai = { name: 'FSSAI Food Safety Connect', desc: "India's national food-safety regulator. Report unhygienic kitchens, adulteration, restaurants and delivery apps — with photos.", url: 'https://foscos.fssai.gov.in/consumergrievance/' };
    return isMH ? [mh, fssai] : [fssai, mh];
  }
  var reportModal = document.getElementById('reportModal');
  function openReport(o) {
    var links = officialLinks(o.city);
    document.getElementById('reportLinks').innerHTML = links.map(function (l) {
      return '<a class="reportopt" href="' + l.url + '" target="_blank" rel="noopener"><b>' + esc(l.name) + ' ↗</b><small>' + esc(l.desc) + '</small></a>';
    }).join('');
    reportModal.classList.add('on');
  }
  document.getElementById('reportClose').onclick = function () { reportModal.classList.remove('on'); };
  reportModal.addEventListener('click', function (e) { if (e.target === reportModal) reportModal.classList.remove('on'); });

  // Downscale in the browser. Redrawing also drops the photo's hidden data (location, phone model).
  function shrinkPhoto(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight)), cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
        var c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); c.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url); resolve(cv.toDataURL('image/jpeg', 0.75));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
      img.src = url;
    });
  }

  async function submitReview(o) {
    if (!pickStars) { document.getElementById('formErr').textContent = 'Pick a star rating first.'; return; }
    var fssaiEl = document.getElementById('fssaiBox');
    var fssaiVal = fssaiEl ? fssaiEl.value.replace(/\s/g, '') : '';
    if (fssaiVal && !/^\d{14}$/.test(fssaiVal)) { document.getElementById('formErr').textContent = 'FSSAI number must be 14 digits (or leave it blank).'; return; }
    var body = {
      stars: pickStars,
      comment: document.getElementById('cmtBox').value.trim(),
      author: document.getElementById('authorBox').value.trim(),
      flags: Object.keys(pickFlags).filter(function (f) { return pickFlags[f]; }),
      fssai: fssaiVal,
      clientId: clientId()
    };
    var btn = document.getElementById('submitRev'); btn.textContent = 'Posting…'; btn.disabled = true;
    try {
      var id = o.id;
      if (!id) { // an OSM place not yet in our DB — create it first
        var ens = await api('/api/places/ensure', { method: 'POST', body: JSON.stringify({ osmId: o.osmId, name: o.name, cuisine: o.cuisine, city: o.city, lat: o.lat, lng: o.lng }) });
        id = ens.id;
      }
      var billFile = document.getElementById('billBox').files[0], bill = '';
      if (billFile) {
        try { bill = await shrinkPhoto(billFile); }
        catch (er) { throw new Error('We could not read that bill photo. Choose another one, or remove it.'); }
      }
      var posted = await api('/api/restaurants/' + id + '/reviews', { method: 'POST', body: JSON.stringify(body) });
      var note = 'Review posted — thank you for keeping it honest.';
      if (bill) {
        try { await api('/api/reviews/' + posted.reviewId + '/bill', { method: 'POST', body: JSON.stringify({ clientId: body.clientId, image: bill }) }); note = 'Review posted. We’ll check your bill photo, then delete it.'; }
        catch (er) { note = 'Review posted, but the bill photo did not upload.'; }
      }
      say(note);
      await selectPlace({ dbId: id, osmId: o.osmId, name: o.name, cuisine: o.cuisine, city: o.city, lat: o.lat, lng: o.lng, source: o.source });
      if (window.FSShare) {
        var rb = revCard.querySelector('.rev-body');
        if (rb) { var sp = FSShare.sharePanel({ id: id, name: o.name, city: o.city, stars: body.stars, flags: body.flags }); rb.insertBefore(sp, rb.firstChild); sp.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
      }
      loadForView(false); loadStats(); loadMyReviews(); if (window.FSFocus) FSFocus();
    } catch (e) { document.getElementById('formErr').textContent = e.message; btn.textContent = 'Post review'; btn.disabled = false; }
  }

  // ---------------- geolocation ----------------
  document.getElementById('geoBtn').onclick = function () {
    if (!navigator.geolocation) { say('Location not available in this browser.'); return; }
    say('Requesting your location…');
    navigator.geolocation.getCurrentPosition(function (pos) {
      map.setView([pos.coords.latitude, pos.coords.longitude], 16);
      loadForView(false); say('Centred on you.');
    }, function () { say('Could not get location — showing default area.'); }, { timeout: 8000 });
  };

  // A pulsing beacon marker at a searched location.
  function dropBeacon(lat, lng, label) {
    map.setBeacon(lat, lng, label);
  }

  // ---------------- search (geocode) ----------------
  var searchBox = document.getElementById('placeSearch');
  var searchResults = document.getElementById('searchResults');
  var searchT, lastResults = [];
  function renderSearchResults(list) {
    lastResults = list;
    if (!list.length) { searchResults.innerHTML = '<div class="sr-empty">No matches. Try adding the city, e.g. “Cafe Andora Mumbai”, or <button type="button" class="linkbtn" data-add="1">add it to the map yourself</button>.</div>'; searchResults.hidden = false; return; }
    searchResults.innerHTML = list.map(function (r, i) {
      var parts = r.label.split(', ');
      return '<div class="sr" data-i="' + i + '"><b>' + esc(parts[0]) + '</b><small>' + esc(parts.slice(1, 4).join(', ')) + '</small></div>';
    }).join('');
    searchResults.hidden = false;
  }
  var AREA_CLASSES = ['place', 'boundary', 'highway', 'landuse', 'natural', 'railway', 'waterway', 'route'];
  var FOOD_TYPES = ['restaurant', 'cafe', 'fast_food', 'food_court', 'ice_cream', 'bar', 'pub', 'bakery', 'biergarten', 'deli'];
  function chooseResult(r) {
    if (!r) return;
    if (r.g) return chooseGoogle(r);
    searchResults.hidden = true;
    var title = r.name || r.label.split(', ')[0];
    searchBox.value = title;
    var isFood = r.osmType && r.osmId && FOOD_TYPES.indexOf(r.type) >= 0;
    // Anything that is a single place (not an area, road or city) can be rated,
    // even when OpenStreetMap doesn't tag it as a restaurant.
    var isPlace = r.osmType && r.osmId && AREA_CLASSES.indexOf(r.cls) < 0 && r.type !== 'administrative';
    map.setView([r.lat, r.lng], isPlace ? 17 : 15);
    dropBeacon(r.lat, r.lng, title);
    loadForView(false);
    if (isPlace) {
      selectPlace({ dbId: null, osmId: r.osmType + '/' + r.osmId, name: title, cuisine: isFood ? (r.type || '').replace(/_/g, ' ') : '', city: r.city || '', lat: r.lat, lng: r.lng, source: 'osm' });
    } else {
      revCard.innerHTML = '<div class="rev-empty"><div class="big">' + esc(title) + '</div><div>That’s an area, not a single place. Tap a pin nearby to rate it. If the place you want isn’t shown, <button type="button" class="linkbtn" data-add="1">add it to the map</button>.</div></div>';
    }
    document.getElementById('revCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  // Google Places search (only when the Google map is on). Economical by design:
  // one session token per search (typing + the final pick bill as one session),
  // and the pick asks only for Essentials fields (location, address, types).
  var GAREA = ['locality', 'sublocality', 'sublocality_level_1', 'sublocality_level_2', 'neighborhood', 'route',
    'political', 'administrative_area_level_1', 'administrative_area_level_2', 'administrative_area_level_3',
    'postal_code', 'country', 'colloquial_area', 'natural_feature', 'geocode'];
  var GFOOD = ['restaurant', 'cafe', 'bakery', 'bar', 'meal_takeaway', 'meal_delivery', 'food', 'fast_food_restaurant', 'coffee_shop', 'food_court'];
  var gSession = null, gSearchOff = false;
  async function googleSuggest(q) {
    var P = await map.places();
    if (!gSession) gSession = new P.AutocompleteSessionToken();
    var c = map.getCenter();
    var res = await P.AutocompleteSuggestion.fetchAutocompleteSuggestions({
      input: q, sessionToken: gSession, includedRegionCodes: ['in'],
      locationBias: { center: c, radius: Math.min(Math.max(map.radiusM(), 2000), 50000) },
    });
    var list = (res.suggestions || []).filter(function (s) { return s.placePrediction; }).slice(0, 6).map(function (s) {
      var p = s.placePrediction;
      var main = p.mainText ? p.mainText.text : p.text.text, sec = p.secondaryText ? p.secondaryText.text : '';
      return { g: p, name: main, label: main + (sec ? ', ' + sec : '') };
    });
    renderSearchResults(list);
  }
  async function chooseGoogle(r) {
    searchResults.hidden = true; searchBox.value = r.name;
    try {
      var place = r.g.toPlace();
      await place.fetchFields({ fields: ['location', 'formattedAddress', 'types', 'addressComponents'] });
      gSession = null; // the pick closes the billing session
      var types = place.types || [];
      var isPlace = !types.some(function (t) { return GAREA.indexOf(t) >= 0; });
      var food = types.filter(function (t) { return GFOOD.indexOf(t) >= 0; })[0] || '';
      var city = '';
      (place.addressComponents || []).forEach(function (a) { if (!city && a.types && a.types.indexOf('locality') >= 0) city = a.longText || ''; });
      var lat = place.location.lat(), lng = place.location.lng();
      map.setView([lat, lng], isPlace ? 17 : 15);
      dropBeacon(lat, lng, r.name);
      loadForView(false);
      if (isPlace) {
        var known = null;
        try { known = await api('/api/places/ref?osmId=' + encodeURIComponent('g/' + place.id)); } catch (er) { /* not on the register yet */ }
        if (known && known.id) return selectPlace({ dbId: known.id, osmId: 'g/' + place.id, lat: lat, lng: lng, source: 'google' });
        selectPlace({ dbId: null, osmId: 'g/' + place.id, name: r.name, cuisine: food.replace(/_/g, ' ').replace(/ restaurant$/, ''), city: city, lat: lat, lng: lng, source: 'google' });
      } else {
        revCard.innerHTML = '<div class="rev-empty"><div class="big">' + esc(r.name) + '</div><div>That’s an area, not a single place. Search for the restaurant’s name, or tap a pin nearby to rate it.</div></div>';
      }
      document.getElementById('revCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (e) { say('Could not open that place. Please try again.'); }
  }
  searchBox.addEventListener('input', function () {
    var q = searchBox.value.trim();
    clearTimeout(searchT);
    if (q.length < 3 && map.engine === 'google' && !gSearchOff) { searchResults.hidden = true; return; }
    if (q.length < 2) { searchResults.hidden = true; return; }
    searchT = setTimeout(async function () {
      if (map.engine === 'google' && !gSearchOff) {
        try { await googleSuggest(q); return; }
        catch (e) {
          // Google search refused (API not enabled, quota, key limits): use the free search for this visit.
          gSearchOff = true;
          if (window.console) console.warn('[search] Google Places failed, using OpenStreetMap search:', e && e.message);
        }
      }
      try { var c = map.getCenter(); var d = await api('/api/geocode?q=' + encodeURIComponent(q) + '&lat=' + c.lat + '&lng=' + c.lng); renderSearchResults(d.results || []); }
      catch (e) { /* silent */ }
    }, map.engine === 'google' ? 400 : 350);
  });
  searchBox.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); chooseResult(lastResults[0]); }
    else if (e.key === 'Escape') { searchResults.hidden = true; }
  });
  searchResults.addEventListener('click', function (e) { var el = e.target.closest('[data-i]'); if (el) chooseResult(lastResults[+el.getAttribute('data-i')]); });
  // "Add it to the map" links in search results and the review card.
  document.addEventListener('click', function (e) {
    if (!e.target.closest('[data-add]')) return;
    searchResults.hidden = true; setAddMode(true);
    document.getElementById('map').scrollIntoView({ behavior: 'smooth', block: 'center' });
    say('Tap the map where the place is.');
  });
  document.addEventListener('click', function (e) { if (!e.target.closest('.mapsearch')) searchResults.hidden = true; });

  // ---------------- quick-jump cities ----------------
  var CITIES = [
    [FOCUS.name, FOCUS.lat, FOCUS.lng],
    ['Mumbai', 19.0760, 72.8777], ['Delhi', 28.6139, 77.2090], ['Bengaluru', 12.9716, 77.5946],
    ['Hyderabad', 17.3850, 78.4867], ['Chennai', 13.0827, 80.2707], ['Kolkata', 22.5726, 88.3639],
    ['Pune', 18.5204, 73.8567], ['Ahmedabad', 23.0225, 72.5714], ['Jaipur', 26.9124, 75.7873]
  ];
  var cityRow = document.getElementById('cityRow');
  if (cityRow) {
    CITIES.forEach(function (c) {
      var b = document.createElement('button');
      b.className = 'citychip'; b.type = 'button'; b.textContent = c[0];
      b.onclick = function () {
        Array.prototype.forEach.call(cityRow.children, function (el) { el.classList.toggle('active', el === b); });
        map.clearBeacon();
        map.setView([c[1], c[2]], 14);
        loadForView(false);
      };
      cityRow.appendChild(b);
    });
  }

  // ---------------- add a kitchen ----------------
  var addBtn = document.getElementById('addBtn'), addBanner = document.getElementById('addBanner');
  var addModal = document.getElementById('addModal'), pickedLatLng = null;
  function setAddMode(on) { addMode = on; addBanner.classList.toggle('on', on); addBtn.textContent = on ? 'Cancel adding' : 'Add a kitchen'; map.setCursor(on ? 'crosshair' : ''); }
  addBtn.onclick = function () { setAddMode(!addMode); };
  map.onClick(function (latlng) { if (!addMode) return; pickedLatLng = latlng; document.getElementById('addErr').textContent = ''; addModal.classList.add('on'); });
  document.getElementById('addCancel').onclick = function () { addModal.classList.remove('on'); };
  addModal.addEventListener('click', function (e) { if (e.target === addModal) addModal.classList.remove('on'); });
  document.getElementById('addSubmit').onclick = async function () {
    var name = document.getElementById('fName').value.trim();
    if (name.length < 2) { document.getElementById('addErr').textContent = 'Enter the kitchen name.'; return; }
    if (!pickedLatLng) { document.getElementById('addErr').textContent = 'Pick a location on the map.'; return; }
    var body = { name: name, cuisine: document.getElementById('fCuisine').value.trim(), city: document.getElementById('fCity').value.trim(), address: document.getElementById('fAddr').value.trim(), lat: pickedLatLng.lat, lng: pickedLatLng.lng };
    try {
      var r = await api('/api/restaurants', { method: 'POST', body: JSON.stringify(body) });
      addModal.classList.remove('on'); setAddMode(false);
      ['fName', 'fCuisine', 'fCity', 'fAddr'].forEach(function (id) { document.getElementById(id).value = ''; });
      say('Added to the register — now leave the first review.');
      await loadForView(false);
      selectPlace({ dbId: r.id, name: body.name, cuisine: body.cuisine, city: body.city, lat: body.lat, lng: body.lng, source: 'community' });
      document.getElementById('revCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (e) { document.getElementById('addErr').textContent = e.message; }
  };

  // ---------------- stats ----------------
  async function loadStats() {
    try {
      var s = await api('/api/stats');
      var set = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
      set('statReviews', nfmt(s.reviews)); set('statOutlets', nfmt(s.outlets));
      set('statScore', s.avgScore); set('statCities', s.cities);
      document.getElementById('natTiles').hidden = s.early;
      document.getElementById('natEarly').hidden = !s.early;
    } catch (e) {}
  }

  // ---------------- your review history ----------------
  async function loadMyReviews() {
    var sec = document.getElementById('mine'), wrap = document.getElementById('myList'), nav = document.getElementById('navMine');
    try {
      var d = await api('/api/my/reviews?clientId=' + encodeURIComponent(clientId()));
      var list = d.reviews || [];
      if (!list.length) { sec.hidden = true; if (nav) nav.hidden = true; return; }
      wrap.innerHTML = list.map(function (r) {
        return '<button class="myrow" type="button" data-rid="' + r.rid + '" data-lat="' + r.lat + '" data-lng="' + r.lng + '">' +
          '<span class="mystars">' + starStr(r.stars).slice(0, r.stars) + '</span>' +
          '<span class="myinfo"><b>' + esc(r.name) + '</b>' + (r.city ? ' <span class="mycity">' + esc(r.city) + '</span>' : '') +
            (r.comment ? '<small>' + esc(r.comment) + '</small>' : '') + '</span>' +
          '<span class="mydate">' + relTime(r.createdAt) + '</span></button>';
      }).join('');
      sec.hidden = false; if (nav) nav.hidden = false;
      Array.prototype.forEach.call(wrap.querySelectorAll('.myrow'), function (el) {
        el.onclick = function () {
          var rid = +el.getAttribute('data-rid'), lat = +el.getAttribute('data-lat'), lng = +el.getAttribute('data-lng');
          map.setView([lat, lng], 17); loadForView(false);
          selectPlace({ dbId: rid, name: '', lat: lat, lng: lng });
          document.getElementById('rate').scrollIntoView({ behavior: 'smooth', block: 'start' });
        };
      });
    } catch (e) { sec.hidden = true; }
  }

  // ---------------- public national map ----------------
  var natMap;
  function initNationalMap() {
    var el = document.getElementById('natmapPublic');
    if (!el || natMap) return;
    natMap = L.map('natmapPublic', { scrollWheelZoom: false }).setView([22.5, 80], 4);
    FSBasemap(natMap);
    var layer = L.layerGroup().addTo(natMap);
    api('/api/national/map').then(function (d) {
      (d.outlets || []).forEach(function (o) {
        var col = o.grade ? gradeColor(o.grade) : COLORS.none;
        var radius = Math.min(5 + Math.sqrt(Number(o.reviewCount) || 0) * 1.6, 22);
        L.circleMarker([o.lat, o.lng], { radius: radius, color: '#fff', weight: 1, fillColor: col, fillOpacity: 0.75 })
          .bindPopup('<b>' + esc(o.name) + '</b><br>' + esc(o.city || '') + '<br>' + (o.grade ? 'Community grade ' + o.grade + ' · ' + o.score + '/100' : 'unrated') + ' · ' + nfmt(o.reviewCount) + ' reviews')
          .addTo(layer);
      });
      setTimeout(function () { natMap.invalidateSize(); }, 200);
    }).catch(function () {});
  }

  // ---------------- look up a restaurant's public record ----------------
  // Shows places already on the register first, then matching places from
  // OpenStreetMap that nobody has rated yet, so the search is useful before
  // the register has many reviews.
  (function () {
    var inp = document.getElementById('lookupQ'), out = document.getElementById('lookupResults'), t = null, seq = 0, osmList = [];
    if (!inp) return;
    function norm(x) { return String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }
    inp.addEventListener('input', function () {
      clearTimeout(t); var q = inp.value.trim();
      if (q.length < 2) { out.innerHTML = ''; return; }
      t = setTimeout(async function () {
        var my = ++seq;
        out.innerHTML = '<div class="lk-none">Searching…</div>';
        var c = map.getCenter();
        var both = await Promise.all([
          api('/api/search/restaurants?q=' + encodeURIComponent(q)).catch(function () { return null; }),
          api('/api/geocode?q=' + encodeURIComponent(q) + '&lat=' + c.lat + '&lng=' + c.lng).catch(function () { return null; })
        ]);
        if (my !== seq) return;
        if (!both[0] && !both[1]) { out.innerHTML = '<div class="lk-none">Search failed. Try again.</div>'; return; }
        var reg = (both[0] && both[0].results) || [];
        var seen = {}; reg.forEach(function (r) { seen[norm(r.name) + '|' + norm(r.city)] = 1; seen[norm(r.name) + '|'] = 1; });
        osmList = ((both[1] && both[1].results) || []).filter(function (r) {
          var single = r.osmType && r.osmId && AREA_CLASSES.indexOf(r.cls) < 0 && r.type !== 'administrative';
          var nm = r.name || r.label.split(', ')[0];
          return single && !seen[norm(nm) + '|' + norm(r.city)] && !seen[norm(nm) + '|'];
        }).slice(0, 5);
        var html = reg.map(function (r) {
          var g = r.grade ? '<span class="lk-g" style="background:' + gradeColor(r.grade) + '">' + r.grade + '</span>' : '<span class="lk-g" style="background:' + COLORS.none + '">–</span>';
          return '<a class="lk-row" href="/r/' + r.id + '">' + g + '<span><b>' + esc(r.name) + '</b><small>' + esc([r.cuisine, r.city].filter(Boolean).join(' · ')) + ' · ' + (r.reviewCount ? nfmt(r.reviewCount) + ' reviews' : 'no reviews yet') + '</small></span><span class="lk-go">Open record →</span></a>';
        }).join('');
        html += osmList.map(function (r, i) {
          var parts = r.label.split(', '), nm = r.name || parts[0];
          return '<button type="button" class="lk-row lk-new" data-osm="' + i + '"><span class="lk-g" style="background:' + COLORS.none + '">–</span><span><b>' + esc(nm) + '</b><small>' + esc(parts.slice(1, 4).join(', ')) + ' · No reviews yet. Be the first to rate it.</small></span><span class="lk-go">Rate it →</span></button>';
        }).join('');
        out.innerHTML = html || '<div class="lk-none">No match found. <button type="button" class="linkbtn" id="lkMap">Find it on the map and rate it</button></div>';
        var lb = document.getElementById('lkMap');
        if (lb) lb.onclick = function () {
          var sb = document.getElementById('placeSearch'); sb.value = q; sb.dispatchEvent(new Event('input'));
          document.getElementById('rate').scrollIntoView({ behavior: 'smooth', block: 'start' }); sb.focus({ preventScroll: true });
        };
      }, 300);
    });
    out.addEventListener('click', function (e) {
      var b = e.target.closest('[data-osm]'); if (!b) return;
      var r = osmList[+b.getAttribute('data-osm')]; if (!r) return;
      document.getElementById('rate').scrollIntoView({ behavior: 'smooth', block: 'start' });
      chooseResult(r);
    });
  })();

  // ---------------- init ----------------
  setTimeout(function () { map.invalidate(); loadForView(true); }, 100);
  loadStats();
  loadMyReviews();
  initNationalMap();
})();

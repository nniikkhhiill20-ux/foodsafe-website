'use strict';
// One small map interface for the diners map, with two engines:
//  - Google Maps, when the server has a GOOGLE_MAPS_API_KEY (window.FS_GMAPS_KEY)
//  - Leaflet + OpenFreeMap (the free fallback), otherwise
// app.js only talks to this interface, so either engine can sit underneath.
(function () {
  var KEY = window.FS_GMAPS_KEY || '';
  // If Google rejects the key (wrong key, billing off, referrer not allowed),
  // fall back to the free map for the rest of this visit instead of a broken map.
  try { if (sessionStorage.getItem('fs_nogmaps')) KEY = ''; } catch (e) {}
  window.gm_authFailure = function () {
    try { sessionStorage.setItem('fs_nogmaps', '1'); } catch (e) { return; }
    location.reload();
  };

  // ---------- Leaflet engine ----------
  function leafletKit(elId, center, zoom) {
    var map = L.map(elId, { scrollWheelZoom: false }).setView(center, zoom);
    if (window.FSBasemap) FSBasemap(map);
    var markers = L.layerGroup().addTo(map), beacon = L.layerGroup().addTo(map);
    return {
      engine: 'leaflet',
      setView: function (c, z) { map.setView(c, z); },
      getCenter: function () { var c = map.getCenter(); return { lat: c.lat, lng: c.lng }; },
      radiusM: function () { return map.getCenter().distanceTo(map.getBounds().getNorthEast()); },
      fitTo: function (pts, maxZoom) { if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.2), { maxZoom: maxZoom }); },
      onMoveEnd: function (fn) { map.on('moveend', fn); },
      onClick: function (fn) { map.on('click', function (e) { fn({ lat: e.latlng.lat, lng: e.latlng.lng }); }); },
      setCursor: function (c) { map.getContainer().style.cursor = c; },
      invalidate: function () { map.invalidateSize(); },
      clearMarkers: function () { markers.clearLayers(); },
      addCircle: function (lat, lng, st, tip, onClick) {
        var m = L.circleMarker([lat, lng], st);
        if (tip) m.bindTooltip(tip, { direction: 'top' });
        if (onClick) m.on('click', onClick);
        m.addTo(markers);
        return { setStyle: function (s) { m.setStyle(s); } };
      },
      setBeacon: function (lat, lng, label) {
        beacon.clearLayers();
        var icon = L.divIcon({ className: 'beacon', html: '<div class="beacon-ring"></div><div class="beacon-ring beacon-ring2"></div><div class="beacon-core"></div>', iconSize: [22, 22], iconAnchor: [11, 11] });
        var mk = L.marker([lat, lng], { icon: icon, interactive: false, zIndexOffset: 1000, keyboard: false }).addTo(beacon);
        if (label) mk.bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -10], className: 'beacon-label' }).openTooltip();
      },
      clearBeacon: function () { beacon.clearLayers(); },
    };
  }

  // ---------- Google engine ----------
  // Pins are drawn as plain HTML dots on an OverlayView, so they need no Map ID
  // and none of the deprecated Marker class. Calls made before the Google
  // script has loaded are remembered and replayed once it's ready.
  function loadGoogle() {
    if (loadGoogle.p) return loadGoogle.p;
    loadGoogle.p = new Promise(function (resolve, reject) {
      window.FSGmapsReady = function () { resolve(window.google); };
      var s = document.createElement('script');
      s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(KEY) + '&v=weekly&libraries=places&loading=async&region=IN&callback=FSGmapsReady';
      s.async = true; s.onerror = function () { reject(new Error('Google Maps failed to load')); };
      document.head.appendChild(s);
    });
    return loadGoogle.p;
  }

  function googleKit(elId, center, zoom) {
    var el = document.getElementById(elId), g = null, map = null, Overlay = null;
    var state = { center: { lat: center[0], lng: center[1] }, zoom: zoom };
    var queue = [], moveFns = [], clickFns = [], dots = [], beaconOv = null, cursor = '';
    function whenReady(fn) { if (map) fn(); else queue.push(fn); }

    function makeOverlayClass() {
      Overlay = function (lat, lng, node) { this.pos = new g.maps.LatLng(lat, lng); this.node = node; };
      Overlay.prototype = new g.maps.OverlayView();
      Overlay.prototype.onAdd = function () { this.getPanes().overlayMouseTarget.appendChild(this.node); };
      Overlay.prototype.draw = function () {
        var p = this.getProjection().fromLatLngToDivPixel(this.pos); if (!p) return;
        this.node.style.left = p.x + 'px'; this.node.style.top = p.y + 'px';
      };
      Overlay.prototype.onRemove = function () { if (this.node.parentNode) this.node.parentNode.removeChild(this.node); };
    }
    function paintDot(node, st) {
      var r = st.radius || 7;
      node.style.width = node.style.height = (r * 2) + 'px';
      node.style.background = st.fillColor; node.style.opacity = st.fillOpacity == null ? 1 : st.fillOpacity;
      node.style.borderWidth = (st.weight || 2) + 'px';
    }

    loadGoogle().then(function (google) {
      g = google; makeOverlayClass();
      map = new g.maps.Map(el, {
        center: state.center, zoom: state.zoom, gestureHandling: 'cooperative', clickableIcons: false,
        mapTypeControl: false, streetViewControl: false, fullscreenControl: true,
      });
      map.addListener('idle', function () { moveFns.forEach(function (f) { f(); }); });
      map.addListener('click', function (e) { clickFns.forEach(function (f) { f({ lat: e.latLng.lat(), lng: e.latLng.lng() }); }); });
      if (cursor) map.setOptions({ draggableCursor: cursor });
      var q = queue; queue = []; q.forEach(function (f) { f(); });
    }).catch(function (e) {
      el.innerHTML = '<div class="basemap-note" style="position:static;margin:12px">Google Maps could not load (' + String(e.message).replace(/</g, '') + '). Please refresh the page.</div>';
    });

    return {
      engine: 'google',
      places: function () { return loadGoogle().then(function (google) { return google.maps.importLibrary('places'); }); },
      setView: function (c, z) { state.center = { lat: c[0], lng: c[1] }; state.zoom = z; whenReady(function () { map.setCenter(state.center); map.setZoom(z); }); },
      getCenter: function () { var c = map && map.getCenter(); return c ? { lat: c.lat(), lng: c.lng() } : state.center; },
      radiusM: function () {
        if (!map || !map.getBounds() || !map.getCenter()) return 156543 * 300 / Math.pow(2, state.zoom); // not drawn yet: estimate from the zoom
        return g.maps.geometry ? g.maps.geometry.spherical.computeDistanceBetween(map.getCenter(), map.getBounds().getNorthEast())
          : haversine(this.getCenter(), { lat: map.getBounds().getNorthEast().lat(), lng: map.getBounds().getNorthEast().lng() });
      },
      fitTo: function (pts, maxZoom) {
        whenReady(function () {
          if (!pts.length) return;
          var b = new g.maps.LatLngBounds(); pts.forEach(function (p) { b.extend({ lat: p[0], lng: p[1] }); });
          map.fitBounds(b, 40);
          g.maps.event.addListenerOnce(map, 'idle', function () { if (map.getZoom() > maxZoom) map.setZoom(maxZoom); });
        });
      },
      onMoveEnd: function (fn) { moveFns.push(fn); },
      onClick: function (fn) { clickFns.push(fn); },
      setCursor: function (c) { cursor = c; if (map) map.setOptions({ draggableCursor: c || null }); },
      invalidate: function () { /* Google Maps resizes itself */ },
      clearMarkers: function () { dots.forEach(function (o) { o.setMap(null); }); dots = []; },
      addCircle: function (lat, lng, st, tip, onClick) {
        var node = document.createElement('button');
        node.type = 'button'; node.className = 'gdot'; node.title = tip || ''; node.setAttribute('aria-label', tip || 'place');
        paintDot(node, st);
        if (onClick) node.addEventListener('click', function (e) { e.stopPropagation(); onClick(); });
        var ov = null;
        whenReady(function () { ov = new Overlay(lat, lng, node); ov.setMap(map); dots.push(ov); });
        return { setStyle: function (s) { paintDot(node, s); node.classList.toggle('sel', (s.radius || 0) >= 11); } };
      },
      setBeacon: function (lat, lng, label) {
        whenReady(function () {
          if (beaconOv) beaconOv.setMap(null);
          var node = document.createElement('div'); node.className = 'gbeacon';
          node.innerHTML = '<div class="beacon-ring"></div><div class="beacon-ring beacon-ring2"></div><div class="beacon-core"></div>' +
            (label ? '<span class="gbeacon-label"></span>' : '');
          if (label) node.querySelector('.gbeacon-label').textContent = label;
          beaconOv = new Overlay(lat, lng, node); beaconOv.setMap(map);
        });
      },
      clearBeacon: function () { if (beaconOv) { beaconOv.setMap(null); beaconOv = null; } },
    };
  }
  function haversine(a, b) {
    var R = 6371000, t = Math.PI / 180, dLat = (b.lat - a.lat) * t, dLng = (b.lng - a.lng) * t;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  window.FSMapKit = function (elId, center, zoom) { return KEY ? googleKit(elId, center, zoom) : leafletKit(elId, center, zoom); };
  window.FSMapKit.hasGoogle = !!KEY;
})();

'use strict';
// Shared basemap for every Leaflet map on the site.
// OpenStreetMap's own tile servers (tile.openstreetmap.org) block apps that
// embed them in production, so we render OpenFreeMap vector tiles (free, no
// key, OSM data) through MapLibre GL. If WebGL isn't available, we fall back
// to CARTO's light raster basemap so the map is never blank.
window.FSBasemap = function (map) {
  var ATTR = '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
  var webgl = false;
  try { var c = document.createElement('canvas'); webgl = !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); } catch (e) {}
  if (webgl && window.maplibregl && L.maplibreGL) {
    var gl = L.maplibreGL({ style: 'https://tiles.openfreemap.org/styles/positron', attribution: ATTR, interactive: false }).addTo(map);
    return gl;
  }
  return L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
    maxZoom: 19, subdomains: 'abcd',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>'
  }).addTo(map);
};

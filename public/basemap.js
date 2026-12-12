'use strict';
// Shared basemap for every Leaflet map on the site.
// OpenStreetMap's own tile servers (tile.openstreetmap.org) block apps that
// embed them in production, so we render OpenFreeMap vector tiles (free, no
// key, OSM data) through MapLibre GL. MapLibre needs WebGL; in the rare
// browser where WebGL is turned off we show the pins on a plain background
// with a short note, rather than load tiles from a service we have no
// permission to use.
window.FSBasemap = function (map) {
  var ATTR = '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
  var webgl = false;
  try { var c = document.createElement('canvas'); webgl = !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); } catch (e) {}
  if (webgl && window.maplibregl && L.maplibreGL) {
    return L.maplibreGL({ style: 'https://tiles.openfreemap.org/styles/positron', attribution: ATTR, interactive: false }).addTo(map);
  }
  map.getContainer().classList.add('no-basemap');
  map.attributionControl.addAttribution('Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>');
  var Note = L.Control.extend({ options: { position: 'bottomleft' }, onAdd: function () {
    var d = L.DomUtil.create('div', 'basemap-note');
    d.textContent = 'Street map unavailable: this browser has WebGL turned off. Pins still work.';
    return d;
  } });
  new Note().addTo(map);
  return null;
};

// The 2D map: India, tracks, stations and every running train.
import * as maplibregl from 'maplibre-gl';
import { CLASSES } from './classes.js';

const FONT = ['Klokantech Noto Sans Regular'], BOLD = ['Klokantech Noto Sans Bold'];

// Top-down train icon, drawn once per type; rotated by the map to the train's heading (pointing up = north)
function trainIcon(color, selected) {
  const s = 2, w = 26 * s, h = 44 * s, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  const r = (x, y, W, H, R) => { g.beginPath(); g.roundRect(x, y, W, H, R); };
  g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 5 * s; g.shadowOffsetY = 1.5 * s;
  r(4 * s, 3 * s, 18 * s, 38 * s, [9 * s, 9 * s, 4 * s, 4 * s]); g.fillStyle = selected ? '#ffffff' : '#f8fafc'; g.fill(); g.shadowColor = 'transparent';
  r(6 * s, 5 * s, 14 * s, 34 * s, [7 * s, 7 * s, 3 * s, 3 * s]); g.fillStyle = color; g.fill();
  g.fillStyle = 'rgba(255,255,255,.9)'; r(8.5 * s, 7.5 * s, 9 * s, 5 * s, [3 * s, 3 * s, 1 * s, 1 * s]); g.fill();          // windscreen
  g.fillStyle = 'rgba(11,21,38,.55)'; for (let i = 0; i < 5; i++) { r(9 * s, (16 + i * 4.4) * s, 8 * s, 2.6 * s, 1 * s); g.fill(); } // roof units
  if (selected) { g.strokeStyle = '#7fb2ff'; g.lineWidth = 2 * s; r(2 * s, 1 * s, 22 * s, 42 * s, 11 * s); g.stroke(); }
  return { width: w, height: h, data: g.getImageData(0, 0, w, h).data };
}

export function createMap(el, pack, { onTrain, onStation, onMove }) {
  const map = new maplibregl.Map({
    container: el, attributionControl: false, maxPitch: 75, renderWorldCopies: false,
    center: [80.5, 22.8], zoom: 4.3, minZoom: 3.2, maxZoom: 18, hash: false, fadeDuration: 150,
    style: {
      version: 8, glyphs: 'pack/fonts/{fontstack}/{range}.pbf',
      sources: {
        terrain: { type: 'raster-dem', tiles: ['tiles/terrain/{z}/{x}/{y}'], tileSize: 256, encoding: 'terrarium', maxzoom: 12 },
        satellite: { type: 'raster', tiles: ['tiles/satellite/{z}/{x}/{y}'], tileSize: 256, maxzoom: 14 },
        india: { type: 'geojson', data: pack.india },
        states: { type: 'geojson', data: pack.states },
        tracks: { type: 'geojson', data: pack.tracks, tolerance: 0.6, buffer: 32 },
        stations: { type: 'geojson', data: pack.stationsGeo },
        route: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, lineMetrics: true },
        trains: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        me: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': '#081120' } },
        { id: 'sat', type: 'raster', source: 'satellite', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.85, 'raster-saturation': -0.2, 'raster-brightness-max': 0.75 } },
        { id: 'india-fill', type: 'fill', source: 'india', paint: { 'fill-color': '#0f1b30', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 4, 0.95, 9, 0.6] } },
        { id: 'hills', type: 'hillshade', source: 'terrain', paint: { 'hillshade-exaggeration': 0.45, 'hillshade-shadow-color': '#02060d', 'hillshade-highlight-color': '#2d4266', 'hillshade-accent-color': '#0a1426' } },
        { id: 'states', type: 'line', source: 'states', paint: { 'line-color': '#6f7fb0', 'line-opacity': 0.35, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.4, 8, 1], 'line-dasharray': [3, 2] } },
        { id: 'india-line', type: 'line', source: 'india', paint: { 'line-color': '#b4a4f0', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.2, 8, 2.2], 'line-opacity': 0.9 } },
        { id: 'tracks-case', type: 'line', source: 'tracks', minzoom: 9, filter: ['!', ['get', 'svc']], layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#050b16', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2.5, 16, 9] } },
        { id: 'tracks', type: 'line', source: 'tracks', layout: { 'line-cap': 'round', 'line-join': 'round' },
          filter: ['any', ['!', ['get', 'svc']], ['>=', ['zoom'], 12]],
          paint: {
            'line-color': ['case', ['get', 'cons'], '#5b6478', ['get', 'metro'], '#2bb3a0', ['get', 'narrow'], '#d58f5c', ['get', 'metre'], '#c9a35e', ['get', 'elec'], '#6a7fae', '#8c7d68'],
            'line-width': ['interpolate', ['linear'], ['zoom'], 3.5, 0.35, 6, 0.8, 9, 1.4, 13, 2.6, 16, 5],
            'line-opacity': ['interpolate', ['linear'], ['zoom'], 3.5, 0.55, 8, 0.85],
            'line-dasharray': ['case', ['get', 'cons'], ['literal', [2, 2]], ['literal', [1, 0]]] } },
        { id: 'bridges', type: 'line', source: 'tracks', minzoom: 11, filter: ['get', 'bridge'], paint: { 'line-color': '#a9b9dd', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2, 16, 7], 'line-gap-width': 2, 'line-opacity': 0.5 } },
        { id: 'route-glow', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#3b82f6', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 6, 12, 14], 'line-opacity': 0.25, 'line-blur': 4 } },
        { id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['case', ['get', 'done'], '#3b82f6', '#9cc3ff'], 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2.2, 12, 5], 'line-dasharray': ['case', ['get', 'approx'], ['literal', [1.5, 1.5]], ['literal', [1, 0]]] } },
        { id: 'stations', type: 'circle', source: 'stations', filter: ['>=', ['zoom'], ['case', ['>', ['get', 'n'], 200], 5, ['>', ['get', 'n'], 60], 7, ['>', ['get', 'n'], 15], 9, 11]],
          paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2, 12, 5], 'circle-color': '#0b1526', 'circle-stroke-color': '#c7d4f0', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 1, 12, 2] } },
        { id: 'station-labels', type: 'symbol', source: 'stations', filter: ['>=', ['zoom'], ['case', ['>', ['get', 'n'], 400], 4, ['>', ['get', 'n'], 200], 5.3, ['>', ['get', 'n'], 80], 7, ['>', ['get', 'n'], 20], 9, 11]],
          layout: { 'text-field': ['get', 'name'], 'text-font': BOLD, 'text-size': ['interpolate', ['linear'], ['zoom'], 4, 11.5, 10, 13.5], 'text-offset': [0, 1.1], 'text-anchor': 'top', 'symbol-sort-key': ['-', ['get', 'n']], 'text-padding': 4 },
          paint: { 'text-color': '#e2e9fb', 'text-halo-color': '#081120', 'text-halo-width': 1.6 } },
        { id: 'trains', type: 'symbol', source: 'trains',
          layout: { 'icon-image': ['concat', 't-', ['get', 'cls'], ['case', ['get', 'sel'], '-sel', '']], 'icon-rotate': ['get', 'hd'], 'icon-rotation-alignment': 'map',
            'icon-size': ['interpolate', ['linear'], ['zoom'], 3.5, ['case', ['get', 'sel'], 0.42, 0.24], 7, ['case', ['get', 'sel'], 0.55, 0.34], 12, 0.55, 16, 0.8],
            'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['case', ['get', 'sel'], 1e6, ['get', 'z']], 'symbol-z-order': 'source' },
          paint: { 'icon-opacity': ['case', ['get', 'dim'], 0.35, 1] } },
        { id: 'train-labels', type: 'symbol', source: 'trains', minzoom: 10, filter: ['!', ['get', 'sel']],
          layout: { 'text-field': ['get', 'no'], 'text-font': BOLD, 'text-size': 11, 'text-offset': [0, -2.2], 'text-anchor': 'bottom', 'text-optional': true },
          paint: { 'text-color': '#ffffff', 'text-halo-color': '#0b1526', 'text-halo-width': 1.4 } },
        { id: 'train-sel-label', type: 'symbol', source: 'trains', filter: ['get', 'sel'],
          layout: { 'text-field': ['concat', ['get', 'no'], '  ·  ', ['get', 'kmh']], 'text-font': BOLD, 'text-size': 13, 'text-offset': [0, -2.4], 'text-anchor': 'bottom', 'text-allow-overlap': true, 'text-ignore-placement': true },
          paint: { 'text-color': '#ffffff', 'text-halo-color': '#2563eb', 'text-halo-width': 6 } },
        { id: 'me-acc', type: 'circle', source: 'me', paint: { 'circle-radius': 18, 'circle-color': '#34d399', 'circle-opacity': 0.18 } },
        { id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 7, 'circle-color': '#34d399', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } },
      ],
    },
  });
  map.on('style.load', () => {
    for (const [k, c] of Object.entries(CLASSES)) { map.addImage(`t-${k}`, trainIcon(c.color, false), { pixelRatio: 4 }); map.addImage(`t-${k}-sel`, trainIcon(c.color, true), { pixelRatio: 4 }); }
  });
  map.on('styleimagemissing', e => { const m = e.id.match(/^t-(.+?)(-sel)?$/); if (m && !map.hasImage(e.id)) map.addImage(e.id, trainIcon('#f59e0b', !!m[2]), { pixelRatio: 4 }); });
  map.on('error', e => { if (!/tile|404|Failed to fetch/i.test(String(e.error?.message || e.error))) console.warn('map', e.error); });

  const pick = (layer, cb) => { map.on('click', layer, e => { const f = e.features?.[0]; if (f) { e.originalEvent.cancelBubble = true; cb(f.properties, e); } });
    map.on('mouseenter', layer, () => map.getCanvas().style.cursor = 'pointer'); map.on('mouseleave', layer, () => map.getCanvas().style.cursor = ''); };
  pick('trains', p => onTrain(p.no)); pick('stations', p => onStation(p.code));
  map.on('moveend', () => onMove?.());

  return {
    map,
    setTrains(fc) { map.getSource('trains')?.setData(fc); },
    setRoute(fc) { map.getSource('route')?.setData(fc); },
    setMe(pt) { map.getSource('me')?.setData({ type: 'FeatureCollection', features: pt ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: pt }, properties: {} }] : [] }); },
    layer(id, on) { map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); },
  };
}

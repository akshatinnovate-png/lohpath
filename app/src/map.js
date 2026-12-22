// The 2D map: India, tracks, stations and every running train.
import * as maplibregl from 'maplibre-gl';
import { CLASSES } from './classes.js';

// MapLibre works out its worker's address only for http(s) pages; the desktop app is served from app://, so say where it is.
// Without the worker nothing vector is drawn: no trains, tracks, stations or borders.
maplibregl.setWorkerUrl(new URL('./maplibre-gl-worker.mjs', import.meta.url).href);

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

// A polygon covering the world with India cut out, to dim everything outside the country
function outsideIndia(india) {
  const holes = []; const add = g => { if (g.type === 'Polygon') holes.push(g.coordinates[0]); else if (g.type === 'MultiPolygon') g.coordinates.forEach(p => holes.push(p[0])); };
  for (const f of india.features || india.geometries || [india]) add(f.geometry || f);
  // MapLibre tells holes from outer rings by winding, so give every hole the opposite winding to the world ring
  const area = r => { let s = 0; for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return s; };
  const world = [[-179, -85], [179, -85], [179, 85], [-179, 85], [-179, -85]], sw = Math.sign(area(world));
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [world, ...holes.map(h => Math.sign(area(h)) === sw ? h.slice().reverse() : h)] } };
}

export function createMap(el, pack, { onTrain, onStation, onMove }) {
  const map = new maplibregl.Map({
    container: el, attributionControl: false, maxPitch: 75, renderWorldCopies: false,
    center: [80.5, 22.8], zoom: 4.3, minZoom: 3.2, maxZoom: 18, hash: false, fadeDuration: 150,
    style: {
      version: 8, glyphs: 'pack/fonts/{fontstack}/{range}.pbf',
      sources: {
        terrain: { type: 'raster-dem', tiles: ['tiles/terrain/{z}/{x}/{y}'], tileSize: 256, encoding: 'terrarium', maxzoom: 12 },
        relief: { type: 'raster-dem', tiles: ['tiles/terrain/{z}/{x}/{y}'], tileSize: 256, encoding: 'terrarium', maxzoom: 12 },
        mask: { type: 'geojson', data: outsideIndia(pack.india) },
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
        { id: 'bg', type: 'background', paint: { 'background-color': '#06110f' } },
        // zoomed out the free mosaic shows its seams (it was stitched from different seasons), so it is muted there and trains stand out
        // satellite imagery, graded toward deep teal: lifted contrast, darker blacks, gentle saturation
        { id: 'sat', type: 'raster', source: 'satellite', paint: { 'raster-opacity': 1, 'raster-saturation': ['interpolate', ['linear'], ['zoom'], 5, -0.55, 8, 0.12], 'raster-contrast': ['interpolate', ['linear'], ['zoom'], 5, -0.15, 8, 0.22], 'raster-brightness-min': 0.0, 'raster-brightness-max': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 8, 0.86], 'raster-hue-rotate': -10, 'raster-fade-duration': 300 } },
        { id: 'hills', type: 'hillshade', source: 'relief', paint: { 'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 4, 0.55, 10, 0.3], 'hillshade-shadow-color': 'rgba(0,10,8,0.75)', 'hillshade-highlight-color': 'rgba(210,240,225,0.18)', 'hillshade-accent-color': 'rgba(0,20,15,0.4)', 'hillshade-illumination-direction': 315 } },
        // everything outside India sinks into the dark so the country reads first
        { id: 'mask', type: 'fill', source: 'mask', paint: { 'fill-color': '#030a09', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 4, 0.78, 9, 0.6, 12, 0.35] } },
        { id: 'india-fill', type: 'fill', source: 'india', layout: { visibility: 'none' }, paint: { 'fill-color': '#0f1b30', 'fill-opacity': 0 } },
        { id: 'states', type: 'line', source: 'states', paint: { 'line-color': '#e9f2ec', 'line-opacity': ['interpolate', ['linear'], ['zoom'], 4, 0.16, 8, 0.24], 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.5, 8, 1], 'line-dasharray': [2, 3] } },
        { id: 'india-glow', type: 'line', source: 'india', paint: { 'line-color': '#9fe3c7', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 6, 8, 12], 'line-opacity': 0.12, 'line-blur': 6 } },
        { id: 'india-line', type: 'line', source: 'india', paint: { 'line-color': '#e6fff3', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.9, 8, 1.6], 'line-opacity': 0.7 } },
        { id: 'tracks-case', type: 'line', source: 'tracks', minzoom: 9, filter: ['!', ['get', 'svc']], layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': 'rgba(2,8,6,0.55)', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2.5, 16, 9] } },
        { id: 'tracks', type: 'line', source: 'tracks', layout: { 'line-cap': 'round', 'line-join': 'round' },
          filter: ['any', ['!', ['get', 'svc']], ['>=', ['zoom'], 12]],
          paint: {
            'line-color': ['case', ['get', 'cons'], 'rgba(220,230,225,0.5)', ['get', 'metro'], '#5fd4bd', ['any', ['get', 'narrow'], ['get', 'metre']], '#e7c27d', '#f3efe4'],
            'line-width': ['interpolate', ['linear'], ['zoom'], 3.5, 0.3, 6, 0.6, 9, 1.1, 13, 2.2, 16, 4.5],
            'line-opacity': ['interpolate', ['linear'], ['zoom'], 3.5, 0.32, 7, 0.45, 11, 0.7],
            'line-dasharray': ['case', ['get', 'cons'], ['literal', [2, 2]], ['literal', [1, 0]]] } },
        { id: 'bridges', type: 'line', source: 'tracks', minzoom: 11, filter: ['all', ['get', 'bridge'], ['!', ['get', 'metro']]], paint: { 'line-color': '#a9b9dd', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2, 16, 7], 'line-gap-width': 2, 'line-opacity': 0.5 } },
        { id: 'route-glow', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 7, 12, 16], 'line-opacity': 0.14, 'line-blur': 6 } },
        { id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['case', ['get', 'done'], '#ff6a3d', '#ffffff'], 'line-opacity': ['case', ['get', 'done'], 0.95, 0.8], 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.6, 12, 3.2], 'line-dasharray': ['case', ['get', 'approx'], ['literal', [1.5, 1.5]], ['literal', [1, 0]]] } },
        { id: 'stations', type: 'circle', source: 'stations', filter: ['>=', ['zoom'], ['case', ['>', ['get', 'n'], 200], 5, ['>', ['get', 'n'], 60], 7, ['>', ['get', 'n'], 15], 9, 11]],
          paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 1.8, 12, 4.5], 'circle-color': 'rgba(10,22,19,0.9)', 'circle-stroke-color': '#f3efe4', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 0.8, 12, 1.6], 'circle-stroke-opacity': 0.85 } },
        { id: 'station-labels', type: 'symbol', source: 'stations', filter: ['>=', ['zoom'], ['case', ['>', ['get', 'n'], 400], 4, ['>', ['get', 'n'], 200], 5.3, ['>', ['get', 'n'], 80], 7, ['>', ['get', 'n'], 20], 9, 11]],
          layout: { 'text-field': ['get', 'name'], 'text-font': BOLD, 'text-size': ['interpolate', ['linear'], ['zoom'], 4, 11.5, 10, 13.5], 'text-offset': [0, 1.1], 'text-anchor': 'top', 'symbol-sort-key': ['-', ['get', 'n']], 'text-padding': 4 },
          paint: { 'text-color': '#f2f5f1', 'text-halo-color': 'rgba(3,12,10,0.85)', 'text-halo-width': 1.4, 'text-halo-blur': 0.6 } },
        { id: 'train-halo', type: 'circle', source: 'trains', maxzoom: 9.5, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 4, 9, 9], 'circle-color': ['get', 'color'], 'circle-opacity': ['case', ['get', 'dim'], 0.05, 0.16], 'circle-blur': 1 } },
        { id: 'train-dots', type: 'circle', source: 'trains', maxzoom: 9.5, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 2.1, 7, 3.4, 9.5, 5], 'circle-color': ['get', 'color'], 'circle-opacity': ['case', ['get', 'dim'], 0.4, 1], 'circle-stroke-color': 'rgba(255,255,255,0.75)', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 4, 0, 8, 0.6] } },
        { id: 'trains', type: 'symbol', source: 'trains', minzoom: 9.5,
          layout: { 'icon-image': ['concat', 't-', ['get', 'cls'], ['case', ['get', 'sel'], '-sel', '']], 'icon-rotate': ['get', 'hd'], 'icon-rotation-alignment': 'map',
            'icon-size': ['interpolate', ['linear'], ['zoom'], 9.5, 0.95, 12, 1.25, 16, 1.9],
            'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['case', ['get', 'sel'], 1e6, ['get', 'z']], 'symbol-z-order': 'source' },
          paint: { 'icon-opacity': ['case', ['get', 'dim'], 0.35, 1] } },
        { id: 'train-labels', type: 'symbol', source: 'trains', minzoom: 10, filter: ['!', ['get', 'sel']],
          layout: { 'text-field': ['get', 'no'], 'text-font': BOLD, 'text-size': 11, 'text-offset': [0, -2.4], 'text-anchor': 'bottom', 'text-optional': true },
          paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(3,12,10,0.85)', 'text-halo-width': 1.4 } },
        { id: 'me-acc', type: 'circle', source: 'me', paint: { 'circle-radius': 18, 'circle-color': '#34d399', 'circle-opacity': 0.18 } },
        { id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 7, 'circle-color': '#34d399', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } },
      ],
    },
  });
  map.on('style.load', () => {
    map.setTerrain({ source: 'terrain', exaggeration: 1.35 });
    map.setSky({ 'sky-color': '#0b1c19', 'horizon-color': '#4d6f66', 'fog-color': '#08140f', 'sky-horizon-blend': 0.55, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.35, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 10, 1, 12, 0] });
    for (const [k, c] of Object.entries(CLASSES)) { map.addImage(`t-${k}`, trainIcon(c.color, false), { pixelRatio: 4 }); map.addImage(`t-${k}-sel`, trainIcon(c.color, true), { pixelRatio: 4 }); }
  });
  map.on('styleimagemissing', e => { const m = e.id.match(/^t-(.+?)(-sel)?$/); if (m && !map.hasImage(e.id)) map.addImage(e.id, trainIcon('#f59e0b', !!m[2]), { pixelRatio: 4 }); });
  map.on('error', e => { if (!/tile|404|Failed to fetch/i.test(String(e.error?.message || e.error))) console.warn('map', e.error); });

  const pick = (layer, cb) => { map.on('click', layer, e => { const f = e.features?.[0]; if (f) { e.originalEvent.cancelBubble = true; cb(f.properties, e); } });
    map.on('mouseenter', layer, () => map.getCanvas().style.cursor = 'pointer'); map.on('mouseleave', layer, () => map.getCanvas().style.cursor = ''); };
  pick('trains', p => onTrain(p.no)); pick('train-dots', p => onTrain(p.no)); pick('stations', p => onStation(p.code));
  map.on('moveend', () => onMove?.());

  return {
    map,
    setTrains(fc) { map.getSource('trains')?.setData(fc); },
    setRoute(fc) { map.getSource('route')?.setData(fc); },
    // the selected train: a glowing orange point inside a soft white ring (an HTML marker, so it can pulse)
    setSelected(pt) {
      if (!pt) { this.selMarker?.remove(); this.selMarker = null; return; }
      if (!this.selMarker) { const e = document.createElement('div'); e.className = 'selmark'; e.innerHTML = '<i></i><b></b>'; e.onclick = ev => { ev.stopPropagation(); onTrain(null, 'marker'); };
        this.selMarker = new maplibregl.Marker({ element: e, pitchAlignment: 'viewport' }).setLngLat(pt).addTo(map); }
      else this.selMarker.setLngLat(pt);
    },
    setMe(pt) { map.getSource('me')?.setData({ type: 'FeatureCollection', features: pt ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: pt }, properties: {} }] : [] }); },
    layer(id, on) { map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); },
    // Switch satellite provider: new tile addresses (so the browser cache never mixes providers) and its top zoom
    setImagery(info) { const apply = () => { const L = map.getStyle().layers.find(l => l.id === 'sat'); if (!L) return;
        const before = map.getStyle().layers[map.getStyle().layers.findIndex(l => l.id === 'sat') + 1]?.id;
        map.removeLayer('sat'); map.removeSource('satellite');
        map.addSource('satellite', { type: 'raster', tiles: [`tiles/satellite/{z}/{x}/{y}?p=${encodeURIComponent(info.id)}`], tileSize: 256, maxzoom: Math.min(info.max || 14, 19) });
        map.addLayer(L, before); };
      if (map.isStyleLoaded()) apply(); else map.once('load', apply); },
  };
}

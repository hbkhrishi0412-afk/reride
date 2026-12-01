/**
 * Runnable check: the default basemap is OpenStreetMap (street & area labels),
 * with a Satellite layer-control option (Esri imagery + roads + place names).
 * Run: npx tsx utils/mapTileLayer.selfcheck.mjs
 */
import assert from 'node:assert/strict';
import { addLeafletBasemap } from './mapTileLayer.ts';

const added = [];
const allTiles = [];
let controlBaseLayers = null;
const L = {
  tileLayer: (url) => {
    allTiles.push(url);
    return { url, addTo: () => { added.push(url); return { url }; } };
  },
  layerGroup: (layers) => ({ layers }),
  control: {
    layers: (base) => ({ addTo: () => { controlBaseLayers = base; } }),
  },
};
addLeafletBasemap(L, {});

assert.equal(added.length, 1, 'street map is added to the map by default');
assert.ok(added[0].includes('openstreetmap.org'), 'default layer is OpenStreetMap with area and road names');
assert.ok(controlBaseLayers?.Map && controlBaseLayers?.Satellite, 'layer switcher provides Map and Satellite');
assert.ok(allTiles.some((u) => u.includes('World_Imagery')), 'satellite includes imagery');
assert.ok(allTiles.some((u) => u.includes('World_Transportation')), 'satellite includes road labels');
assert.ok(allTiles.some((u) => u.includes('World_Boundaries_and_Places')), 'satellite includes place labels');

console.log('mapTileLayer.selfcheck: ok');

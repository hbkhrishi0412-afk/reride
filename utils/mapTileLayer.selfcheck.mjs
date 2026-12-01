/**
 * Runnable check: the default basemap is Esri imagery plus a place-name overlay, and it is added to the map.
 * Run: npx tsx utils/mapTileLayer.selfcheck.mjs
 */
import assert from 'node:assert/strict';
import { addLeafletBasemap } from './mapTileLayer.ts';

const urls = [];
const L = { tileLayer: (url) => ({ addTo: () => urls.push(url) }) };
addLeafletBasemap(L, {});

assert.equal(urls.length, 2, 'imagery and label layers');
assert.ok(urls[0].includes('World_Imagery'), 'first layer is satellite imagery');
assert.ok(urls[1].includes('World_Boundaries_and_Places'), 'second layer is place names');

console.log('mapTileLayer.selfcheck: ok');

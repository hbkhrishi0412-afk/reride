import type LType from 'leaflet';

/**
 * Adds the basemap to a Leaflet map: OpenStreetMap street/area map by default
 * (with clear locality, road and landmark labels), plus a Satellite toggle with
 * Esri imagery, road and place-name overlays.
 * VITE_MAP_TILE_URL overrides it with a single custom tile layer.
 */
export function addLeafletBasemap(L: typeof LType, map: LType.Map): void {
  const env =
    typeof import.meta !== 'undefined'
      ? (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
      : undefined;

  const customUrl = env?.VITE_MAP_TILE_URL?.trim();
  if (customUrl) {
    L.tileLayer(customUrl, { maxZoom: 19 }).addTo(map);
    return;
  }

  const street = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    subdomains: 'abc',
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);

  if (L.layerGroup && L.control?.layers) {
    const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services';
    const attribution = 'Tiles &copy; Esri';
    const satellite = L.layerGroup([
      L.tileLayer(`${esri}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, attribution }),
      L.tileLayer(`${esri}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, {
        maxZoom: 19,
        attribution,
      }),
      L.tileLayer(`${esri}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, {
        maxZoom: 19,
        attribution,
      }),
    ]);
    L.control
      .layers({ Map: street, Satellite: satellite }, undefined, { position: 'topright' })
      .addTo(map);
  }
}

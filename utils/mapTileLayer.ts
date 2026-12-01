import type LType from 'leaflet';

/**
 * Adds the basemap to a Leaflet map: Esri satellite imagery plus a place-name overlay.
 * Free, no API key. Shows real roads and buildings, and names where OSM tiles have none.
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

  const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services';
  const attribution = 'Tiles &copy; Esri';
  L.tileLayer(`${esri}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, attribution }).addTo(map);
  L.tileLayer(`${esri}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19 }).addTo(map);
}

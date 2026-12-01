import React, { useEffect, useRef } from 'react';
import type LType from 'leaflet';
import { CITY_COORDINATES } from '../../constants/location';
import { addLeafletBasemap } from '../../utils/mapTileLayer';

interface Props {
  lat: number | null;
  lng: number | null;
  city?: string;
  onPick: (lat: number, lng: number) => void;
}

const DEFAULT_CENTER: [number, number] = [17.385, 78.4867]; // Hyderabad
// Zoom 12 shows only city names; 14 shows localities and main roads.
const CITY_ZOOM = 14;

const PIN_HTML =
  '<div style="width:28px;height:36px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.35));">' +
  '<svg viewBox="0 0 24 32" width="28" height="36" aria-hidden="true">' +
  '<path d="M12 0C5.4 0 0 5.4 0 12c0 8.4 12 20 12 20s12-11.6 12-20C24 5.4 18.6 0 12 0z" fill="#f97316" stroke="#ffffff" stroke-width="2"/>' +
  '<circle cx="12" cy="12" r="4.5" fill="#ffffff"/>' +
  '</svg></div>';

function cityCenter(city?: string): [number, number] {
  const key = (city || '').trim().toLowerCase();
  if (!key) return DEFAULT_CENTER;
  const hit = Object.entries(CITY_COORDINATES).find(([name]) => name.toLowerCase() === key);
  return hit ? [hit[1].lat, hit[1].lng] : DEFAULT_CENTER;
}

/** Interactive Leaflet map: tap anywhere or drag the orange pin to set exact spot coordinates. */
const ParkingMapPicker: React.FC<Props> = ({ lat, lng, city, onPick }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const markerRef = useRef<LType.Marker | null>(null);
  const leafletRef = useRef<typeof LType | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  // Set when the pin moved because the user tapped/dragged on the map, so we don't re-center and zoom under their finger.
  const pickedOnMap = useRef(false);

  const pickFromMap = (a: number, b: number) => {
    pickedOnMap.current = true;
    onPickRef.current(a, b);
  };

  useEffect(() => {
    let cancelled = false;
    const el = hostRef.current;
    if (!el || typeof window === 'undefined') return;

    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')])
      .then(([mod]) => {
        if (cancelled || !hostRef.current) return;
        const L = (mod.default ?? mod) as typeof LType;
        leafletRef.current = L;

        const hasPin = lat != null && lng != null;
        const initial: [number, number] = hasPin ? [lat, lng] : cityCenter(city);
        const map = L.map(hostRef.current, {
          center: initial,
          zoom: hasPin ? 16 : CITY_ZOOM,
          scrollWheelZoom: true,
        });
        addLeafletBasemap(L, map);

        const icon = L.divIcon({
          html: PIN_HTML,
          className: '',
          iconSize: [28, 36],
          iconAnchor: [14, 36],
        });

        const placeMarker = (a: number, b: number) => {
          if (markerRef.current) {
            markerRef.current.setLatLng([a, b]);
          } else {
            const m = L.marker([a, b], { draggable: true, icon }).addTo(map);
            m.on('dragend', () => {
              const p = m.getLatLng();
              pickFromMap(p.lat, p.lng);
            });
            markerRef.current = m;
          }
        };

        if (hasPin) placeMarker(lat, lng);

        map.on('click', (e: LType.LeafletMouseEvent) => {
          placeMarker(e.latlng.lat, e.latlng.lng);
          pickFromMap(e.latlng.lat, e.latlng.lng);
        });

        mapRef.current = map;
      })
      .catch(() => {
        // Non-browser test environments (e.g. jsdom) skip map initialization cleanly.
      });

    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- map mounts once; pin updates run in the effect below
  }, []);

  // Keep map view and pin synced when coordinates change from search, geolocation, or typing.
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!map || !L) return;
    if (lat == null || lng == null) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (markerRef.current) {
      markerRef.current.setLatLng([lat, lng]);
    } else {
      const icon = L.divIcon({
        html: PIN_HTML,
        className: '',
        iconSize: [28, 36],
        iconAnchor: [14, 36],
      });
      const m = L.marker([lat, lng], { draggable: true, icon }).addTo(map);
      m.on('dragend', () => {
        const p = m.getLatLng();
        pickFromMap(p.lat, p.lng);
      });
      markerRef.current = m;
    }
    if (pickedOnMap.current) {
      pickedOnMap.current = false;
      return;
    }
    map.setView([lat, lng], Math.max(map.getZoom(), 16), { animate: true });
  }, [lat, lng]);

  // No pin yet: follow the city the user typed, so the map isn't stuck on the default city.
  useEffect(() => {
    const map = mapRef.current;
    if (map && lat == null) map.setView(cityCenter(city), CITY_ZOOM);
  }, [city, lat]);

  return (
    <div className="mt-3">
      <div className="mb-1.5 flex items-center justify-between text-xs text-gray-600">
        <span>Tap on the map or drag the orange pin to mark your exact spot.</span>
      </div>
      <div
        ref={hostRef}
        aria-label="Pin your parking spot on the map"
        className="relative z-0 h-64 w-full overflow-hidden rounded-xl border border-gray-300 bg-gray-100"
      />
    </div>
  );
};

export default ParkingMapPicker;

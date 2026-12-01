import React, { useEffect, useRef, useState } from 'react';
import type LType from 'leaflet';
import { CITY_COORDINATES } from '../../constants/location';
import type { ParkingSearchHit } from '../../services/parkingService';
import { addLeafletBasemap } from '../../utils/mapTileLayer';

// Hyderabad, same default as the listing map picker.
const DEFAULT_CENTER: [number, number] = [17.385, 78.4867];

function cityCenter(city?: string): [number, number] {
  const key = (city || '').trim().toLowerCase();
  if (!key) return DEFAULT_CENTER;
  const hit = Object.entries(CITY_COORDINATES).find(([name]) => name.toLowerCase() === key);
  return hit ? [hit[1].lat, hit[1].lng] : DEFAULT_CENTER;
}

interface Props {
  spots: ParkingSearchHit[];
  mode: 'hourly' | 'monthly';
  center?: [number, number] | null;
  city?: string;
  radiusKm?: number;
  onOpen: (id: string) => void;
}

const zoomForRadius = (radiusKm?: number) => {
  if (!radiusKm) return 12;
  if (radiusKm <= 1) return 15;
  if (radiusKm <= 5) return 13;
  return 11;
};

/** Search results on a Leaflet map: one price pill per spot, click to open it. */
const ParkingResultsMap: React.FC<Props> = ({ spots, mode, center, city, radiusKm, onOpen }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [env, setEnv] = useState<{ L: typeof LType; map: LType.Map } | null>(null);
  // Marker click handlers read this ref, so a parent re-render doesn't rebuild every pin.
  const openRef = useRef(onOpen);
  openRef.current = onOpen;

  const [fallbackLat, fallbackLng] = center ?? cityCenter(city);
  const fallbackZoom = zoomForRadius(radiusKm);
  const initialViewRef = useRef<{ center: [number, number]; zoom: number }>({
    center: [fallbackLat, fallbackLng],
    zoom: fallbackZoom,
  });
  initialViewRef.current = { center: [fallbackLat, fallbackLng], zoom: fallbackZoom };

  useEffect(() => {
    let map: LType.Map | undefined;
    let cancelled = false;
    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')])
      .then(([mod]) => {
        if (cancelled || !hostRef.current) return;
        const L = (mod.default ?? mod) as typeof LType;
        map = L.map(hostRef.current, initialViewRef.current);
        addLeafletBasemap(L, map);
        setEnv({ L, map });
      })
      .catch(() => {
        // Non-browser test environments (e.g. jsdom) skip map initialization cleanly.
      });
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, []);

  useEffect(() => {
    if (!env) return;
    const { L, map } = env;
    const layer = L.layerGroup().addTo(map);
    const pts: [number, number][] = [];
    for (const s of spots) {
      if (s.lat == null || s.lng == null) continue;
      const price = mode === 'monthly' ? s.monthlyPrice : s.hourlyPrice;
      const label = price != null ? `₹${price.toLocaleString('en-IN')}` : 'Spot';
      // Only numbers and fixed strings go into this HTML, so it is safe to inline.
      const icon = L.divIcon({
        className: '',
        iconSize: [0, 0],
        html:
          `<div style="display:inline-flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);cursor:pointer;filter:drop-shadow(0 2px 4px rgba(0,0,0,.35))">` +
          `<span style="white-space:nowrap;border-radius:9999px;background:#f97316;border:2px solid #fff;padding:3px 10px;font:700 13px/1.2 system-ui,sans-serif;color:#fff">${label}</span>` +
          `<span style="width:0;height:0;margin-top:-1px;border-left:6px solid transparent;border-right:6px solid transparent;border-top:8px solid #f97316"></span>` +
          `</div>`,
      });
      L.marker([s.lat, s.lng], { icon, title: s.title })
        .on('click', () => openRef.current(s.id))
        .addTo(layer);
      pts.push([s.lat, s.lng]);
    }
    if (pts.length) {
      map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
    } else {
      map.setView([fallbackLat, fallbackLng], fallbackZoom);
    }
    return () => {
      layer.remove();
    };
  }, [env, spots, mode, fallbackLat, fallbackLng, fallbackZoom]);

  return (
    <div
      ref={hostRef}
      aria-label="Parking spots on a map"
      className="relative z-0 h-96 w-full overflow-hidden rounded-2xl border border-gray-200 bg-gray-100"
    />
  );
};

export default ParkingResultsMap;

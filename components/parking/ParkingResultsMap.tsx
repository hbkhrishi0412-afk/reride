import React, { useEffect, useRef, useState } from 'react';
import type LType from 'leaflet';
import type { ParkingSearchHit } from '../../services/parkingService';
import { addLeafletBasemap } from '../../utils/mapTileLayer';

// Hyderabad, same default as the listing map picker.
const DEFAULT_CENTER: [number, number] = [17.385, 78.4867];

interface Props {
  spots: ParkingSearchHit[];
  mode: 'hourly' | 'monthly';
  onOpen: (id: string) => void;
}

/** Search results on a Leaflet map: one price pill per spot, click to open it. */
const ParkingResultsMap: React.FC<Props> = ({ spots, mode, onOpen }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [env, setEnv] = useState<{ L: typeof LType; map: LType.Map } | null>(null);
  // Marker click handlers read this ref, so a parent re-render doesn't rebuild every pin.
  const openRef = useRef(onOpen);
  openRef.current = onOpen;

  useEffect(() => {
    let map: LType.Map | undefined;
    let cancelled = false;
    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')])
      .then(([mod]) => {
        if (cancelled || !hostRef.current) return;
        const L = (mod.default ?? mod) as typeof LType;
        map = L.map(hostRef.current, { center: DEFAULT_CENTER, zoom: 13 });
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
        html: `<span style="display:inline-block;transform:translate(-50%,-50%);white-space:nowrap;border-radius:9999px;background:#fff;border:1px solid #e5e7eb;padding:3px 9px;font:600 13px system-ui,sans-serif;color:#111827;box-shadow:0 1px 4px rgba(0,0,0,.3);cursor:pointer">${label}</span>`,
      });
      L.marker([s.lat, s.lng], { icon, title: s.title }).on('click', () => openRef.current(s.id)).addTo(layer);
      pts.push([s.lat, s.lng]);
    }
    if (pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
    return () => {
      layer.remove();
    };
  }, [env, spots, mode]);

  return (
    <div
      ref={hostRef}
      aria-label="Parking spots on a map"
      className="relative z-0 h-96 w-full overflow-hidden rounded-2xl border border-gray-200 bg-gray-100"
    />
  );
};

export default ParkingResultsMap;

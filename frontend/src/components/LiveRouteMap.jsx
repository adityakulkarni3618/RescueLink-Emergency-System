import React, { useEffect, useRef, useState, lazy, Suspense } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const ThreeDAmbulanceCorridor = lazy(() => import('./ThreeDAmbulanceCorridor'));

// Helper to check for valid latitude and longitude
const isValidLatLng = (loc) => {
  if (!loc) return false;
  const lat = loc.lat !== undefined ? loc.lat : loc[0];
  const lng = loc.lng !== undefined ? loc.lng : loc[1];
  return typeof lat === 'number' && !isNaN(lat) && typeof lng === 'number' && !isNaN(lng);
};

const parseLatLng = (loc) => {
  if (!isValidLatLng(loc)) return null;
  const lat = loc.lat !== undefined ? loc.lat : loc[0];
  const lng = loc.lng !== undefined ? loc.lng : loc[1];
  return [lat, lng];
};

export default function LiveRouteMap({
  routeGeometry,
  ambulancePosition,
  originMarker,
  destinationMarker,
  junctions = [],
  incidents = [],
  hazards = [],
  mode = 'driver',
  theme = 'dark',
  extraAmbulances = {},
  extraHospitals = {},
  routeToPatient = [],
  routeToHospital = [],
  greenCorridorActive = false
}) {
  const [viewMode, setViewMode] = useState('2d'); // '2d' | '3d'
  const [isLightTheme, setIsLightTheme] = useState(() =>
    document.body?.getAttribute('data-theme')?.startsWith('light') || theme === 'light'
  );
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const ambulanceMarkerRef = useRef(null);
  const originMarkerRef = useRef(null);
  const destinationMarkerRef = useRef(null);
  const routePolylineRef = useRef(null);
  const routeGlowPolylineRef = useRef(null);
  const extraPolylinesRef = useRef([]);
  const searchRadiusRef = useRef(null);
  const extraMarkersRef = useRef({});

  // 1. Initialize Leaflet Map
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    // Find first valid registered entity for dynamic initial center
    let initialCenter = null;
    if (isValidLatLng(ambulancePosition)) initialCenter = parseLatLng(ambulancePosition);
    else if (isValidLatLng(originMarker)) initialCenter = parseLatLng(originMarker);
    else if (isValidLatLng(destinationMarker)) initialCenter = parseLatLng(destinationMarker);

    if (!initialCenter && extraHospitals && typeof extraHospitals === 'object') {
      const firstHosp = Object.values(extraHospitals).find(h => isValidLatLng(h.location || h.pos || (h.lat && h.lng ? { lat: h.lat, lng: h.lng } : null)));
      if (firstHosp) {
        const hLoc = firstHosp.location || firstHosp.pos || { lat: firstHosp.lat, lng: firstHosp.lng };
        initialCenter = parseLatLng(hLoc);
      }
    }

    if (!initialCenter && extraAmbulances && typeof extraAmbulances === 'object') {
      const firstAmb = Object.values(extraAmbulances).find(a => isValidLatLng(a.location || a.pos || (a.latitude && a.longitude ? { lat: a.latitude, lng: a.longitude } : (a.lat && a.lng ? { lat: a.lat, lng: a.lng } : null))));
      if (firstAmb) {
        const aLoc = firstAmb.location || firstAmb.pos || { lat: firstAmb.latitude || firstAmb.lat, lng: firstAmb.longitude || firstAmb.lng };
        initialCenter = parseLatLng(aLoc);
      }
    }

    if (!initialCenter) initialCenter = [18.5204, 73.8567]; // Pune default center if no entities present

    const map = L.map(mapContainerRef.current, {
      center: initialCenter,
      zoom: 13,
      zoomControl: false,
      attributionControl: false,
      zoomAnimation: false,
      fadeAnimation: false
    });

    const isLight = theme === 'light' || document.body?.getAttribute('data-theme')?.startsWith('light');
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      className: isLight ? 'light-map-tiles' : 'dark-map-tiles'
    }).addTo(map);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    mapRef.current = map;

    // Trigger map tile invalidation after mount and on layout resize to prevent gray missing tile issue
    const invalidateTimer = setTimeout(() => {
      if (mapRef.current) {
        mapRef.current.invalidateSize();
      }
    }, 250);

    const handleResize = () => {
      if (mapRef.current) {
        mapRef.current.invalidateSize();
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      clearTimeout(invalidateTimer);
      window.removeEventListener('resize', handleResize);
      if (mapRef.current) {
        try { mapRef.current.stop(); } catch (e) {}
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // 2. Render & Update Route Geometry
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Remove existing polylines & radius ring
    if (routePolylineRef.current) {
      map.removeLayer(routePolylineRef.current);
      routePolylineRef.current = null;
    }
    if (routeGlowPolylineRef.current) {
      map.removeLayer(routeGlowPolylineRef.current);
      routeGlowPolylineRef.current = null;
    }
    if (searchRadiusRef.current) {
      map.removeLayer(searchRadiusRef.current);
      searchRadiusRef.current = null;
    }
    extraPolylinesRef.current.forEach(p => { try { map.removeLayer(p); } catch {} });
    extraPolylinesRef.current = [];

    // 10 km radar circle when User is waiting / scanning around origin
    if (mode === 'user' && isValidLatLng(originMarker) && !isValidLatLng(destinationMarker)) {
      const originPos = parseLatLng(originMarker);
      searchRadiusRef.current = L.circle(originPos, {
        radius: 10000,
        color: '#00c8ff',
        weight: 1.5,
        opacity: 0.45,
        fillColor: '#00c8ff',
        fillOpacity: 0.05,
        dashArray: '6, 6'
      }).addTo(map);
    }

    // Secondary WarRoom / multi-leg routes
    if (Array.isArray(routeToPatient) && routeToPatient.length >= 2) {
      const pts = routeToPatient.map(parseLatLng).filter(Boolean);
      if (pts.length >= 2) {
        extraPolylinesRef.current.push(
          L.polyline(pts, { color: '#ffb800', weight: 4, opacity: 0.8, dashArray: '8, 6' }).addTo(map)
        );
      }
    }
    if (Array.isArray(routeToHospital) && routeToHospital.length >= 2) {
      const pts = routeToHospital.map(parseLatLng).filter(Boolean);
      if (pts.length >= 2) {
        extraPolylinesRef.current.push(
          L.polyline(pts, { color: '#00ff88', weight: 5, opacity: 0.9 }).addTo(map)
        );
      }
    }

    let coords = [];
    if (routeGeometry) {
      let rawList = [];
      if (Array.isArray(routeGeometry)) {
        rawList = routeGeometry;
      } else if (routeGeometry.coordinates && Array.isArray(routeGeometry.coordinates)) {
        rawList = routeGeometry.coordinates.map(c => (Array.isArray(c) ? [c[1], c[0]] : c));
      }

      coords = rawList
        .map(p => parseLatLng(p))
        .filter(p => p !== null && typeof p[0] === 'number' && !isNaN(p[0]) && typeof p[1] === 'number' && !isNaN(p[1]));
    }

    if (coords.length >= 2) {
      try {
        const hasTrafficAlert = Array.isArray(incidents) && incidents.length > 0;
        const glowColor = greenCorridorActive ? '#00ff88' : (hasTrafficAlert ? '#ffb800' : '#ff3333');
        routeGlowPolylineRef.current = L.polyline(coords, {
          color: glowColor,
          weight: greenCorridorActive ? 14 : 10,
          opacity: greenCorridorActive ? 0.5 : 0.35,
          lineCap: 'round',
          lineJoin: 'round'
        }).addTo(map);

        routePolylineRef.current = L.polyline(coords, {
          color: greenCorridorActive ? '#ecfdf5' : '#ffffff',
          weight: greenCorridorActive ? 4 : 3,
          opacity: 0.95,
          dashArray: greenCorridorActive ? '10, 8' : undefined,
          lineCap: 'round',
          lineJoin: 'round'
        }).addTo(map);

        map.fitBounds(routePolylineRef.current.getBounds(), { padding: [40, 40], animate: false });
      } catch (err) {
        console.warn('[LiveRouteMap] Error rendering polyline bounds:', err);
      }
    } else {
      // Auto-center map on the panel entity position when no route is active
      let targetCenter = null;
      if (mode === 'hospital' && isValidLatLng(destinationMarker)) targetCenter = parseLatLng(destinationMarker);
      else if (mode === 'user' && isValidLatLng(originMarker)) targetCenter = parseLatLng(originMarker);
      else if (mode === 'driver' && isValidLatLng(ambulancePosition)) targetCenter = parseLatLng(ambulancePosition);
      else if (isValidLatLng(ambulancePosition)) targetCenter = parseLatLng(ambulancePosition);
      else if (isValidLatLng(originMarker)) targetCenter = parseLatLng(originMarker);
      else if (isValidLatLng(destinationMarker)) targetCenter = parseLatLng(destinationMarker);

      if (targetCenter) {
        map.setView(targetCenter, 14, { animate: true });
      }
    }
  }, [routeGeometry, routeToPatient, routeToHospital, ambulancePosition, originMarker, destinationMarker, mode, greenCorridorActive, incidents]);

  // 3. Update Markers (Ambulance, Patient, Hospital, Extra Fleet)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Ambulance Marker
    if (isValidLatLng(ambulancePosition)) {
      const pos = parseLatLng(ambulancePosition);
      const heading = ambulancePosition.heading || 0;
      const iconHtml = `<div style="font-size: 28px; transform: rotate(${heading}deg); filter: drop-shadow(0 0 10px #ff3333); text-align: center;">🚑</div>`;
      const customIcon = L.divIcon({ html: iconHtml, className: '', iconSize: [36, 36], iconAnchor: [18, 18] });

      if (!ambulanceMarkerRef.current) {
        ambulanceMarkerRef.current = L.marker(pos, { icon: customIcon }).addTo(map);
      } else {
        ambulanceMarkerRef.current.setLatLng(pos);
        ambulanceMarkerRef.current.setIcon(customIcon);
      }
    }

    // Origin (Patient) Marker
    if (isValidLatLng(originMarker)) {
      const pos = parseLatLng(originMarker);
      const iconHtml = `<div style="font-size: 26px; filter: drop-shadow(0 0 8px #ffb800); text-align: center;">🧍</div>`;
      const customIcon = L.divIcon({ html: iconHtml, className: '', iconSize: [32, 32], iconAnchor: [16, 16] });

      if (!originMarkerRef.current) {
        originMarkerRef.current = L.marker(pos, { icon: customIcon }).addTo(map);
      } else {
        originMarkerRef.current.setLatLng(pos);
      }
    }

    // Destination (Hospital) Marker
    if (isValidLatLng(destinationMarker)) {
      const pos = parseLatLng(destinationMarker);
      const iconHtml = `<div style="font-size: 28px; filter: drop-shadow(0 0 10px #00ff88); text-align: center;">🏥</div>`;
      const customIcon = L.divIcon({ html: iconHtml, className: '', iconSize: [36, 36], iconAnchor: [18, 18] });

      if (!destinationMarkerRef.current) {
        destinationMarkerRef.current = L.marker(pos, { icon: customIcon }).addTo(map);
      } else {
        destinationMarkerRef.current.setLatLng(pos);
      }
    }

    // Extra Hospitals
    if (extraHospitals && typeof extraHospitals === 'object') {
      Object.values(extraHospitals).forEach(h => {
        const hLoc = h.location || h.pos || (h.lat && h.lng ? { lat: h.lat, lng: h.lng } : null);
        if (isValidLatLng(hLoc)) {
          const key = `hosp_${h.id || h.name}`;
          const pos = parseLatLng(hLoc);
          const iconHtml = `<div style="font-size: 24px; filter: drop-shadow(0 0 8px #00c8ff); text-align: center;">🏥</div>`;
          const icon = L.divIcon({ html: iconHtml, className: '', iconSize: [28, 28], iconAnchor: [14, 14] });
          if (!extraMarkersRef.current[key]) {
            const m = L.marker(pos, { icon }).addTo(map);
            m.bindPopup(`<strong style="color:#00c8ff;">🏥 ${h.name}</strong><br/>City: ${h.city || 'Registered Center'}<br/>Beds: ${h.icu_beds || 0} ICU / ${h.total_beds || 0} Total`);
            extraMarkersRef.current[key] = m;
          } else {
            extraMarkersRef.current[key].setLatLng(pos);
          }
        }
      });
    }

    // Extra Ambulances
    if (extraAmbulances && typeof extraAmbulances === 'object') {
      Object.values(extraAmbulances).forEach(a => {
        const aLoc = a.location || a.pos || (a.latitude && a.longitude ? { lat: a.latitude, lng: a.longitude } : (a.lat && a.lng ? { lat: a.lat, lng: a.lng } : null));
        if (isValidLatLng(aLoc)) {
          const key = `amb_${a.id || a.vehicleNo || a.unitId}`;
          const pos = parseLatLng(aLoc);
          const now = Date.now();
          const lastUpdateSec = a.timestamp || a.location?.timestamp ? Math.max(0, Math.round((now - (a.timestamp || a.location?.timestamp)) / 1000)) : 0;
          const status = a.status || a.location?.status || (lastUpdateSec > 15 ? 'STALE' : 'LIVE');
          const source = a.source || a.location?.source || 'MOBILE_BROWSER_GPS';
          const sourceLabel = source === 'MOBILE_BROWSER_GPS' ? 'Mobile Phone' : (source === 'SIMULATOR' ? 'Simulator' : 'GPS');
          const accuracyVal = a.accuracy !== undefined && a.accuracy !== null ? a.accuracy : (a.location?.accuracy !== undefined && a.location?.accuracy !== null ? a.location?.accuracy : null);
          const accuracyText = accuracyVal !== null ? `±${accuracyVal} m` : 'N/A';
          const speedVal = a.speed !== undefined && a.speed !== null ? a.speed : (a.location?.speed !== undefined && a.location?.speed !== null ? a.location?.speed : null);
          const speedText = speedVal !== null ? `${Math.round(speedVal)} km/h` : 'N/A';
          const statusColor = status === 'LIVE' ? '#00ff88' : status === 'STALE' ? '#ffb800' : '#ff4444';

          const iconHtml = `<div style="font-size: 24px; filter: drop-shadow(0 0 8px ${statusColor}); text-align: center;">🚑</div>`;
          const icon = L.divIcon({ html: iconHtml, className: '', iconSize: [28, 28], iconAnchor: [14, 14] });

          const popupContent = `
            <div style="font-family: sans-serif; font-size: 11px; color: #111;">
              <strong style="color: #0088cc;">🚑 Unit: ${a.vehicleNo || a.unitId || 'Ambulance'}</strong><br/>
              <strong>Driver:</strong> ${a.driverName || 'Paramedic'}<br/>
              <strong>GPS:</strong> <span style="font-weight: bold; color: ${statusColor === '#00ff88' ? '#00aa44' : statusColor}">${status}</span><br/>
              <strong>Source:</strong> ${sourceLabel}<br/>
              <strong>Accuracy:</strong> ${accuracyText}<br/>
              <strong>Speed:</strong> ${speedText}<br/>
              <strong>Last update:</strong> ${lastUpdateSec} sec ago
            </div>
          `;

          if (!extraMarkersRef.current[key]) {
            const m = L.marker(pos, { icon }).addTo(map);
            m.bindPopup(popupContent);
            extraMarkersRef.current[key] = m;
          } else {
            extraMarkersRef.current[key].setLatLng(pos);
            extraMarkersRef.current[key].setIcon(icon);
            extraMarkersRef.current[key].getPopup().setContent(popupContent);
          }
        }
      });
    }
  }, [ambulancePosition, originMarker, destinationMarker, extraAmbulances, extraHospitals, incidents, hazards, junctions, greenCorridorActive]);

  // 4. Render Traffic Incidents, Hazards & Green Corridor Junctions
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    Object.keys(extraMarkersRef.current).forEach(k => {
      if (k.startsWith('inc_') || k.startsWith('junc_')) {
        try { map.removeLayer(extraMarkersRef.current[k]); } catch {}
        delete extraMarkersRef.current[k];
      }
    });

    const trafficList = [...(Array.isArray(incidents) ? incidents : []), ...(Array.isArray(hazards) ? hazards : [])];
    trafficList.forEach((inc, idx) => {
      const pos = parseLatLng(inc?.location || inc);
      if (!pos) return;
      const key = `inc_${inc.id || idx}`;
      const iconHtml = `<div style="font-size: 20px; filter: drop-shadow(0 0 8px #ffb800);">⚠️</div>`;
      const icon = L.divIcon({ html: iconHtml, className: '', iconSize: [24, 24], iconAnchor: [12, 12] });
      const m = L.marker(pos, { icon }).addTo(map);
      m.bindPopup(`<strong style="color:#d97706;">⚠️ TRAFFIC DELAY</strong><br/>${inc.type || inc.description || 'Congestion reported — routing around if faster'}`);
      extraMarkersRef.current[key] = m;
    });

    if (Array.isArray(junctions)) {
      junctions.forEach((j, idx) => {
        const pos = parseLatLng(j?.location || j);
        if (!pos) return;
        const key = `junc_${j.id || j.junction_id || idx}`;
        const isGreen = greenCorridorActive || j.corridor_state === 'PREEMPT_ACTIVE' || j.preemption_active;
        const iconHtml = `<div style="width:14px;height:14px;border-radius:50%;background:${isGreen ? '#00ff88' : '#ffb800'};border:2px solid #fff;box-shadow:0 0 10px ${isGreen ? '#00ff88' : '#ffb800'};"></div>`;
        const icon = L.divIcon({ html: iconHtml, className: '', iconSize: [16, 16], iconAnchor: [8, 8] });
        const m = L.marker(pos, { icon }).addTo(map);
        m.bindPopup(`<strong>🚦 ${j.name || `Corridor Signal ${idx + 1}`}</strong><br/>Status: ${isGreen ? 'GREEN PREEMPTED' : 'MONITORING'}`);
        extraMarkersRef.current[key] = m;
      });
    }
  }, [incidents, hazards, junctions, greenCorridorActive]);

  useEffect(() => {
    const syncTheme = () => {
      const bodyTheme = document.body?.getAttribute('data-theme') || '';
      setIsLightTheme(bodyTheme ? bodyTheme.startsWith('light') : theme === 'light');
    };
    syncTheme();
    if (typeof MutationObserver === 'undefined' || !document.body) return;
    const mo = new MutationObserver(syncTheme);
    mo.observe(document.body, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, [theme]);

  useEffect(() => {
    if (viewMode === '2d' && mapRef.current) {
      setTimeout(() => { try { mapRef.current.invalidateSize(); } catch {} }, 100);
    }
  }, [viewMode]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', minHeight: '350px', background: isLightTheme ? '#e2e8f0' : '#050d1a' }}>
      <style>{`
        .dark-map-tiles {
          filter: brightness(0.6) invert(1) contrast(3) hue-rotate(200deg) saturate(0.3) !important;
        }
        body[data-theme^='light'] .dark-map-tiles,
        [data-theme^='light'] .dark-map-tiles,
        .light-map-tiles {
          filter: none !important;
        }
        .rl-map-toggle-btn {
          min-height: 28px !important;
          height: 28px !important;
          padding: 4px 10px !important;
          border: none !important;
          box-shadow: none !important;
          border-radius: 0 !important;
          font-family: 'Orbitron', sans-serif !important;
          font-weight: 700 !important;
          font-size: 9px !important;
          line-height: 1 !important;
          transform: none !important;
          cursor: pointer !important;
        }
        .rl-map-toggle-btn.is-active-2d {
          background: #00c8ff !important;
          color: #020617 !important;
        }
        .rl-map-toggle-btn.is-active-3d {
          background: #00ff88 !important;
          color: #020617 !important;
        }
        .rl-map-toggle-btn.is-inactive {
          background: transparent !important;
          color: #93c5fd !important;
        }
        body[data-theme^='light'] .rl-map-toggle-wrap {
          background: rgba(255,255,255,0.96) !important;
          border-color: #cbd5e1 !important;
          box-shadow: 0 2px 10px rgba(15,23,42,0.12) !important;
        }
        body[data-theme^='light'] .rl-map-toggle-btn.is-inactive {
          color: #334155 !important;
        }
        body[data-theme^='light'] .rl-map-toggle-btn.is-active-2d {
          background: #1d4ed8 !important;
          color: #ffffff !important;
        }
      `}</style>

      {/* Top-Right 2D / 3D Corridor View Switcher (positioned below search bar in User view) */}
      <div style={{
        position: 'absolute', top: mode === 'user' ? 68 : 12, right: 12, zIndex: 1100,
        display: 'flex', gap: 6, alignItems: 'center'
      }}>
        {greenCorridorActive && (
          <div style={{
            padding: '5px 10px', borderRadius: 6, background: isLightTheme ? '#ecfdf5' : 'rgba(0,255,136,0.2)',
            border: `1px solid ${isLightTheme ? '#16a34a' : '#00ff88'}`, color: isLightTheme ? '#15803d' : '#00ff88', fontFamily: "'Orbitron'",
            fontSize: 9, fontWeight: 'bold', boxShadow: '0 0 14px rgba(0,255,136,0.35)'
          }}>
            🚦 GREEN CORRIDOR ACTIVE
          </div>
        )}
        <div className="rl-custom-ui rl-map-toggle-wrap" style={{
          display: 'flex', background: 'rgba(2,8,24,0.92)', border: '1px solid rgba(0,200,255,0.45)',
          borderRadius: 6, overflow: 'hidden', boxShadow: '0 4px 16px rgba(0,0,0,0.4)'
        }}>
          <button
            type="button"
            className={`rl-custom-ui rl-map-toggle-btn ${viewMode === '2d' ? 'is-active-2d' : 'is-inactive'}`}
            onClick={() => setViewMode('2d')}
          >
            🗺️ 2D MAP
          </button>
          <button
            type="button"
            className={`rl-custom-ui rl-map-toggle-btn ${viewMode === '3d' ? 'is-active-3d' : 'is-inactive'}`}
            onClick={() => setViewMode('3d')}
          >
            🧊 3D ROAD TWIN
          </button>
        </div>
      </div>

      <div 
        ref={mapContainerRef} 
        style={{ 
          width: '100%', 
          height: '100%', 
          position: 'absolute', 
          top: 0, 
          bottom: 0,
          visibility: viewMode === '2d' ? 'visible' : 'hidden'
        }} 
      />

      {viewMode === '3d' && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 900 }}>
          <Suspense
            fallback={(
              <div style={{
                width: '100%', height: '100%', minHeight: 350, background: isLightTheme ? '#f8fafc' : '#040b18',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: isLightTheme ? '#1d4ed8' : '#00c8ff', fontFamily: "'Orbitron'", fontSize: 11
              }}>
                🧊 LOADING 3D CORRIDOR ENGINE...
              </div>
            )}
          >
            <ThreeDAmbulanceCorridor
              routeGeometry={routeGeometry}
              routeToPatient={routeToPatient}
              routeToHospital={routeToHospital}
              ambulancePosition={ambulancePosition}
              originMarker={originMarker}
              destinationMarker={destinationMarker}
              junctions={junctions}
              incidents={incidents}
              extraAmbulances={extraAmbulances}
              extraHospitals={extraHospitals}
              greenCorridorActive={greenCorridorActive}
              theme={isLightTheme ? 'light' : 'dark'}
              mode={mode}
            />
          </Suspense>
        </div>
      )}

      {(mode === 'corridor' || greenCorridorActive) && viewMode === '2d' && (
        <div style={{
          position: 'absolute',
          bottom: 8,
          left: 8,
          background: 'rgba(5, 15, 35, 0.85)',
          border: `1px solid ${greenCorridorActive ? '#00ff88' : 'rgba(0, 200, 255, 0.25)'}`,
          borderRadius: 4,
          padding: '3px 8px',
          fontSize: '9px',
          color: greenCorridorActive ? '#00ff88' : '#00c8ff',
          fontFamily: 'monospace',
          zIndex: 1000
        }}>
          {greenCorridorActive ? '🚦 Live Green Corridor Signal Preemption synchronized across all units.' : 'ℹ️ AI corridor signal integration active.'}
        </div>
      )}
    </div>
  );
}

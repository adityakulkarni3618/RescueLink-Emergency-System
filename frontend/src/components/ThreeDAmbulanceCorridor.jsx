import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

/**
 * Interactive Three.js 3D Emergency Road Corridor Visualizer
 * Renders live road geometry, traffic-coded corridor segments, animated 3D Ambulance with beacons,
 * Green Corridor signal gantries, Patient SOS beacon, and Hospital trauma center with helipad.
 */
export default function ThreeDAmbulanceCorridor({
  routeGeometry,
  routeToPatient = [],
  routeToHospital = [],
  ambulancePosition,
  originMarker,
  destinationMarker,
  junctions = [],
  incidents = [],
  extraAmbulances = {},
  extraHospitals = {},
  greenCorridorActive = false,
  theme = 'dark',
  mode = 'driver'
}) {
  const mountRef = useRef(null);
  const [cameraMode, setCameraMode] = useState('chase'); // 'chase' | 'aerial' | 'hospital'
  const cameraModeRef = useRef('chase');
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const propsRef = useRef({});
  propsRef.current = {
    routeGeometry,
    routeToPatient,
    routeToHospital,
    ambulancePosition,
    originMarker,
    destinationMarker,
    junctions,
    incidents,
    extraAmbulances,
    extraHospitals,
    greenCorridorActive,
    theme,
    mode
  };

  useEffect(() => {
    cameraModeRef.current = cameraMode;
  }, [cameraMode]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 380;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = false;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const isLight = theme === 'light';
    const skyColor = isLight ? 0xeef4fb : 0x040b18;
    scene.background = new THREE.Color(skyColor);
    scene.fog = new THREE.FogExp2(skyColor, 0.0042);

    const camera = new THREE.PerspectiveCamera(48, width / height, 0.5, 1200);
    camera.position.set(0, 28, 42);

    // Lighting
    const ambient = new THREE.AmbientLight(isLight ? 0xffffff : 0x8fb8ff, isLight ? 1.15 : 0.9);
    scene.add(ambient);
    const sun = new THREE.DirectionalLight(0xffffff, isLight ? 1.2 : 1.0);
    sun.position.set(40, 80, 35);
    scene.add(sun);
    const rimLight = new THREE.DirectionalLight(0x00c8ff, 0.45);
    rimLight.position.set(-40, 25, -40);
    scene.add(rimLight);

    // Ground Grid
    const groundGeo = new THREE.PlaneGeometry(700, 700);
    const groundMat = new THREE.MeshLambertMaterial({ color: isLight ? 0xdbe6f2 : 0x071224 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    scene.add(ground);

    const grid = new THREE.GridHelper(600, 60, isLight ? 0x94a3b8 : 0x0d2b45, isLight ? 0xcbd5e1 : 0x091c30);
    scene.add(grid);

    // Dynamic world layers
    const worldGroup = new THREE.Group();
    scene.add(worldGroup);

    // Procedural 3D Ambulance Builder
    const buildAmbulanceMesh = (isPrimary = true) => {
      const g = new THREE.Group();

      // Chassis body
      const bodyGeo = new THREE.BoxGeometry(2.3, 1.55, 4.4);
      const bodyMat = new THREE.MeshStandardMaterial({ color: isPrimary ? 0xf8fafc : 0xcbd5e1, roughness: 0.35 });
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.position.set(0, 1.1, -0.3);
      g.add(body);

      // Front cab
      const cabGeo = new THREE.BoxGeometry(2.15, 1.25, 1.45);
      const cabMat = new THREE.MeshStandardMaterial({ color: isPrimary ? 0xffffff : 0xe2e8f0, roughness: 0.3 });
      const cab = new THREE.Mesh(cabGeo, cabMat);
      cab.position.set(0, 0.95, 2.55);
      g.add(cab);

      // Windshield
      const windGeo = new THREE.BoxGeometry(1.9, 0.55, 0.12);
      const windMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x003366, roughness: 0.1 });
      const windshield = new THREE.Mesh(windGeo, windMat);
      windshield.position.set(0, 1.18, 3.26);
      g.add(windshield);

      // Emergency red stripe
      const stripeGeo = new THREE.BoxGeometry(2.36, 0.22, 4.42);
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0xff2a3c, emissive: 0x660011 });
      const stripe = new THREE.Mesh(stripeGeo, stripeMat);
      stripe.position.set(0, 0.9, -0.3);
      g.add(stripe);

      // Roof Red Cross
      const crossMat = new THREE.MeshStandardMaterial({ color: 0xff2222, emissive: 0xaa0000 });
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 0.32), crossMat);
      c1.position.set(0, 1.9, -0.6);
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 1.0), crossMat);
      c2.position.set(0, 1.9, -0.6);
      g.add(c1, c2);

      // Lightbars (Red left, Blue/Cyan right)
      const lightRedMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
      const lightBlueMat = new THREE.MeshBasicMaterial({ color: 0x00d8ff });
      const lightRed = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.25, 0.45), lightRedMat);
      lightRed.position.set(-0.48, 1.72, 2.35);
      const lightBlue = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.25, 0.45), lightBlueMat);
      lightBlue.position.set(0.48, 1.72, 2.35);
      g.add(lightRed, lightBlue);

      // Wheels
      const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.32, 16);
      const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111827 });
      [
        [-1.12, 0.42, 2.1],
        [1.12, 0.42, 2.1],
        [-1.12, 0.42, -1.6],
        [1.12, 0.42, -1.6]
      ].forEach(([wx, wy, wz]) => {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.rotation.z = Math.PI / 2;
        w.position.set(wx, wy, wz);
        g.add(w);
      });

      g.userData = { lightRed, lightBlue };
      return g;
    };

    const primaryAmbulance = buildAmbulanceMesh(true);
    scene.add(primaryAmbulance);

    // Patient SOS Beacon Group
    const patientBeacon = new THREE.Group();
    const sosCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.8, 4.5, 16),
      new THREE.MeshBasicMaterial({ color: 0xff3b5c, transparent: true, opacity: 0.72 })
    );
    sosCore.position.y = 2.25;
    const sosRing = new THREE.Mesh(
      new THREE.RingGeometry(2.2, 3.1, 32),
      new THREE.MeshBasicMaterial({ color: 0xff3b5c, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })
    );
    sosRing.rotation.x = -Math.PI / 2;
    sosRing.position.y = 0.08;
    patientBeacon.add(sosCore, sosRing);
    patientBeacon.visible = false;
    scene.add(patientBeacon);

    // Hospital 3D Trauma Center Group
    const hospitalGroup = new THREE.Group();
    const hBase = new THREE.Mesh(
      new THREE.BoxGeometry(9.5, 7.5, 7.5),
      new THREE.MeshStandardMaterial({ color: isLight ? 0xf1f5f9 : 0x0f2744, roughness: 0.45 })
    );
    hBase.position.y = 3.75;
    const hRoofPad = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.2, 0.25, 24),
      new THREE.MeshStandardMaterial({ color: 0x064e3b, emissive: 0x004d2c })
    );
    hRoofPad.position.y = 7.65;
    const hCross1 = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 0.15, 0.6),
      new THREE.MeshBasicMaterial({ color: 0x00ff88 })
    );
    hCross1.position.y = 7.82;
    const hCross2 = new THREE.Mesh(
      new THREE.BoxGeometry(0.6, 0.15, 2.6),
      new THREE.MeshBasicMaterial({ color: 0x00ff88 })
    );
    hCross2.position.y = 7.82;
    const hSign = new THREE.Mesh(
      new THREE.BoxGeometry(5.8, 0.9, 0.3),
      new THREE.MeshBasicMaterial({ color: 0x00c8ff })
    );
    hSign.position.set(0, 6.2, 3.85);
    hospitalGroup.add(hBase, hRoofPad, hCross1, hCross2, hSign);
    hospitalGroup.visible = false;
    scene.add(hospitalGroup);

    // Coordinate projection helper
    const parsePos = (p) => {
      if (!p) return null;
      if (Array.isArray(p) && p.length >= 2) {
        const lat = Number(p[0]);
        const lng = Number(p[1]);
        return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
      }
      const lat = Number(p.lat ?? p.latitude);
      const lng = Number(p.lng ?? p.longitude);
      return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    };

    const getAnchor = (data) => {
      const amb = parsePos(data.ambulancePosition);
      const orig = parsePos(data.originMarker);
      const dest = parsePos(data.destinationMarker);
      return amb || orig || dest || { lat: 18.5204, lng: 73.8567 };
    };

    const projectTo3D = (pt, anchor) => {
      const cosLat = Math.cos((anchor.lat * Math.PI) / 180);
      const x = (pt.lng - anchor.lng) * 111320 * cosLat * 0.045;
      const z = -(pt.lat - anchor.lat) * 111320 * 0.045;
      return new THREE.Vector3(Math.max(-240, Math.min(240, x)), 0, Math.max(-240, Math.min(240, z)));
    };

    // Keep track of camera drag rotation
    let orbitYaw = 0;
    let orbitZoom = 1;
    let isDragging = false;
    let lastX = 0;
    const onPointerDown = (e) => { isDragging = true; lastX = e.clientX; };
    const onPointerMove = (e) => {
      if (!isDragging) return;
      orbitYaw += (e.clientX - lastX) * 0.008;
      lastX = e.clientX;
    };
    const onPointerUp = () => { isDragging = false; };
    const onWheel = (e) => {
      orbitZoom = Math.max(0.55, Math.min(2.2, orbitZoom + e.deltaY * 0.0008));
    };
    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: true });

    let lastSceneSig = '';
    const smoothAmbPos = new THREE.Vector3(0, 0, 0);
    let smoothAmbYaw = 0;
    let animId = null;
    let clockTime = 0;
    let signalHeads = [];

    const rebuildWorld = (data) => {
      while (worldGroup.children.length > 0) {
        const obj = worldGroup.children.pop();
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
          else obj.material.dispose();
        }
      }
      signalHeads = [];

      const anchor = getAnchor(data);
      const coordsRaw = data.routeGeometry?.coordinates?.map(c => ({ lat: Number(c[1]), lng: Number(c[0]) })).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng)) || [];
      const fallbackPts = [parsePos(data.originMarker), parsePos(data.ambulancePosition), parsePos(data.destinationMarker)].filter(Boolean);
      const pathPts = coordsRaw.length >= 2 ? coordsRaw : fallbackPts;

      const worldPoints = pathPts.map(p => projectTo3D(p, anchor));

      // Draw 3D road deck segments + Green Corridor gantries + Traffic segments
      if (worldPoints.length >= 2) {
        const curve = new THREE.CatmullRomCurve3(worldPoints);
        const sampled = curve.getPoints(Math.min(72, Math.max(20, worldPoints.length * 4)));

        for (let i = 0; i < sampled.length - 1; i++) {
          const p1 = sampled[i];
          const p2 = sampled[i + 1];
          const segLen = p1.distanceTo(p2);
          if (segLen < 0.05) continue;

          const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
          const angle = Math.atan2(p2.x - p1.x, p2.z - p1.z);

          // Road asphalt deck
          const roadDeck = new THREE.Mesh(
            new THREE.BoxGeometry(4.2, 0.14, segLen + 0.35),
            new THREE.MeshStandardMaterial({ color: isLight ? 0x334155 : 0x0f172a, roughness: 0.7 })
          );
          roadDeck.position.set(mid.x, 0.07, mid.z);
          roadDeck.rotation.y = angle;
          worldGroup.add(roadDeck);

          // Center traffic / corridor status glow strip
          const hasTrafficIncident = (data.incidents || []).length > 0 && i % 7 === 3;
          const stripColor = data.greenCorridorActive
            ? 0x00ff88
            : (hasTrafficIncident ? 0xff4444 : 0x00c8ff);

          const strip = new THREE.Mesh(
            new THREE.BoxGeometry(data.greenCorridorActive ? 0.65 : 0.32, 0.18, segLen * 0.85),
            new THREE.MeshBasicMaterial({ color: stripColor })
          );
          strip.position.set(mid.x, 0.12, mid.z);
          strip.rotation.y = angle;
          worldGroup.add(strip);

          // Green Corridor Signal Gantries at key intervals
          if (i > 0 && i % 9 === 0) {
            const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569 });
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 4.6, 8), poleMat);
            const offset = new THREE.Vector3(Math.cos(angle) * 2.5, 2.3, -Math.sin(angle) * 2.5);
            post.position.copy(mid).add(offset);
            worldGroup.add(post);

            const arm = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.16, 0.16), poleMat);
            arm.position.set(mid.x, 4.55, mid.z);
            arm.rotation.y = angle + Math.PI / 2;
            worldGroup.add(arm);

            const bulb = new THREE.Mesh(
              new THREE.SphereGeometry(0.36, 12, 12),
              new THREE.MeshBasicMaterial({ color: data.greenCorridorActive ? 0x00ff88 : 0xffb800 })
            );
            bulb.position.set(mid.x, 4.35, mid.z);
            worldGroup.add(bulb);
            signalHeads.push(bulb);
          }

          // Deterministic roadside 3D city blocks
          if (i % 3 === 0) {
            const side = (i % 2 === 0 ? 1 : -1);
            const buildingH = 5 + ((i * 7) % 14);
            const bPos = new THREE.Vector3(
              mid.x + Math.cos(angle) * (side * 8.5),
              buildingH / 2,
              mid.z - Math.sin(angle) * (side * 8.5)
            );
            const bMesh = new THREE.Mesh(
              new THREE.BoxGeometry(4.8, buildingH, 4.8),
              new THREE.MeshStandardMaterial({
                color: isLight ? 0xcbd5e1 : 0x0b1f3a,
                emissive: isLight ? 0x000000 : 0x041224,
                roughness: 0.65
              })
            );
            bMesh.position.copy(bPos);
            worldGroup.add(bMesh);
          }
        }
      }

      // Render secondary network hospitals
      Object.values(data.extraHospitals || {}).forEach((h) => {
        const hp = parsePos(h?.pos || h?.location || h);
        if (!hp) return;
        const v = projectTo3D(hp, anchor);
        const hMesh = new THREE.Mesh(
          new THREE.BoxGeometry(5.5, 5.2, 5.5),
          new THREE.MeshStandardMaterial({ color: 0x0d3b66, emissive: 0x002244 })
        );
        hMesh.position.set(v.x, 2.6, v.z);
        worldGroup.add(hMesh);
      });

      // Render other online ambulances
      Object.values(data.extraAmbulances || {}).forEach((a) => {
        const ap = parsePos(a?.location || a);
        if (!ap) return;
        const v = projectTo3D(ap, anchor);
        const dot = new THREE.Mesh(
          new THREE.BoxGeometry(1.6, 1.1, 2.8),
          new THREE.MeshStandardMaterial({ color: a.available !== false ? 0x38bdf8 : 0xf59e0b })
        );
        dot.position.set(v.x, 0.55, v.z);
        worldGroup.add(dot);
      });
    };

    const animate = () => {
      animId = requestAnimationFrame(animate);
      clockTime += 0.04;
      const data = propsRef.current;
      const anchor = getAnchor(data);

      const sig = JSON.stringify({
        r: data.routeGeometry?.coordinates?.length || 0,
        r0: data.routeGeometry?.coordinates?.[0] || null,
        gc: !!data.greenCorridorActive,
        inc: (data.incidents || []).length,
        eh: Object.keys(data.extraHospitals || {}).length,
        ea: Object.keys(data.extraAmbulances || {}).length,
        o: data.originMarker ? [Number(data.originMarker.lat).toFixed(3), Number(data.originMarker.lng).toFixed(3)] : null,
        d: data.destinationMarker ? [Number(data.destinationMarker.lat).toFixed(3), Number(data.destinationMarker.lng).toFixed(3)] : null
      });
      if (sig !== lastSceneSig) {
        lastSceneSig = sig;
        rebuildWorld(data);
      }

      // Position Patient SOS Beacon
      const orig = parsePos(data.originMarker);
      if (orig) {
        const ov = projectTo3D(orig, anchor);
        patientBeacon.visible = true;
        patientBeacon.position.set(ov.x, 0, ov.z);
        const s = 1 + Math.sin(clockTime * 3) * 0.28;
        sosRing.scale.set(s, s, 1);
      } else {
        patientBeacon.visible = false;
      }

      // Position Destination Hospital 3D complex
      const dest = parsePos(data.destinationMarker);
      if (dest) {
        const dv = projectTo3D(dest, anchor);
        hospitalGroup.visible = true;
        hospitalGroup.position.set(dv.x, 0, dv.z);
      } else {
        hospitalGroup.visible = false;
      }

      // Move Primary 3D Ambulance smoothly along live coordinates
      const amb = parsePos(data.ambulancePosition);
      if (amb) {
        const targetVec = projectTo3D(amb, anchor);
        const dx = targetVec.x - smoothAmbPos.x;
        const dz = targetVec.z - smoothAmbPos.z;
        if (Math.hypot(dx, dz) > 0.04) {
          smoothAmbYaw = Math.atan2(dx, dz);
        } else if (Number.isFinite(Number(data.ambulancePosition?.heading))) {
          smoothAmbYaw = (Number(data.ambulancePosition.heading) * Math.PI) / 180;
        }
        smoothAmbPos.lerp(targetVec, 0.16);
        primaryAmbulance.visible = true;
        primaryAmbulance.position.copy(smoothAmbPos);
        primaryAmbulance.rotation.y = smoothAmbYaw;
      } else {
        primaryAmbulance.visible = false;
      }

      // Flash alternating red/blue ambulance lightbars
      const flash = Math.sin(clockTime * 6) > 0;
      const { lightRed, lightBlue } = primaryAmbulance.userData;
      if (lightRed && lightBlue) {
        lightRed.material.color.setHex(flash ? 0xff1122 : 0x440000);
        lightBlue.material.color.setHex(!flash ? 0x00eeff : 0x002244);
      }

      // Pulse Green Corridor signal bulbs
      signalHeads.forEach((b, idx) => {
        const pulse = 0.85 + 0.35 * Math.sin(clockTime * 4 + idx);
        b.scale.setScalar(data.greenCorridorActive ? pulse * 1.3 : 1);
      });

      // Update camera smoothly
      const camFocus = primaryAmbulance.visible ? primaryAmbulance.position : new THREE.Vector3(0, 0, 0);
      if (cameraModeRef.current === 'aerial') {
        camera.position.lerp(
          new THREE.Vector3(Math.sin(orbitYaw) * 65 * orbitZoom, 58 * orbitZoom, Math.cos(orbitYaw) * 65 * orbitZoom),
          0.08
        );
        camera.lookAt(0, 0, 0);
      } else if (cameraModeRef.current === 'hospital' && hospitalGroup.visible) {
        const hp = hospitalGroup.position;
        camera.position.lerp(
          new THREE.Vector3(hp.x + Math.sin(orbitYaw) * 28 * orbitZoom, 22 * orbitZoom, hp.z + Math.cos(orbitYaw) * 28 * orbitZoom),
          0.08
        );
        camera.lookAt(hp.x, 3, hp.z);
      } else {
        const chaseDist = 24 * orbitZoom;
        const camX = camFocus.x - Math.sin(smoothAmbYaw + orbitYaw) * chaseDist;
        const camZ = camFocus.z - Math.cos(smoothAmbYaw + orbitYaw) * chaseDist;
        camera.position.lerp(new THREE.Vector3(camX, 13 * orbitZoom, camZ), 0.1);
        camera.lookAt(camFocus.x, 1.5, camFocus.z);
      }

      renderer.render(scene, camera);
    };

    animate();

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 380;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      renderer.dispose();
    };
  }, [theme]);

  if (webglUnavailable) {
    return (
      <div style={{
        width: '100%', height: '100%', minHeight: 350, background: 'radial-gradient(circle at center, #081c36 0%, #030916 100%)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#00c8ff', fontFamily: "'Orbitron'"
      }}>
        <div style={{ fontSize: 32, marginBottom: 8 }}>🚑</div>
        <div style={{ fontSize: 12 }}>3D ROAD CORRIDOR TELEMETRY ACTIVE</div>
        <div style={{ fontSize: 10, color: '#00ff88', marginTop: 6 }}>
          {greenCorridorActive ? '🟢 GREEN CORRIDOR SIGNAL PREEMPTION LOCKED' : '📡 LIVE GPS + TRAFFIC SYNC'}
        </div>
      </div>
    );
  }

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', minHeight: 350 }}>
      <style>{`
        .rl-3d-cam-btn {
          min-height: 26px !important;
          height: 26px !important;
          padding: 4px 9px !important;
          border: none !important;
          box-shadow: none !important;
          font-family: 'Orbitron', sans-serif !important;
          font-weight: 700 !important;
          font-size: 9px !important;
          border-radius: 5px !important;
          transform: none !important;
          cursor: pointer !important;
        }
        .rl-3d-cam-btn.is-active {
          background: #00c8ff !important;
          color: #020617 !important;
        }
        .rl-3d-cam-btn.is-idle {
          background: rgba(255,255,255,0.08) !important;
          color: #bae6fd !important;
        }
      `}</style>
      <div ref={mountRef} style={{ width: '100%', height: '100%', minHeight: 350, cursor: 'grab' }} />

      {/* 3D Camera & Corridor HUD */}
      <div className="rl-custom-ui" style={{
        position: 'absolute', bottom: 12, right: 12, zIndex: 20,
        display: 'flex', gap: 6, background: 'rgba(2,8,24,0.88)', padding: '5px 8px',
        borderRadius: 8, border: '1px solid rgba(0,200,255,0.35)'
      }}>
        {[
          { id: 'chase', label: '🚑 CHASE' },
          { id: 'aerial', label: '🦅 AERIAL' },
          { id: 'hospital', label: '🏥 HOSPITAL' }
        ].map(btn => (
          <button
            key={btn.id}
            type="button"
            className={`rl-custom-ui rl-3d-cam-btn ${cameraMode === btn.id ? 'is-active' : 'is-idle'}`}
            onClick={() => setCameraMode(btn.id)}
          >
            {btn.label}
          </button>
        ))}
      </div>

      {/* Live Green Corridor HUD */}
      <div className="rl-custom-ui" style={{
        position: 'absolute', top: mode === 'user' ? 68 : 12, left: 12, zIndex: 20,
        background: 'rgba(2,8,24,0.88)', padding: '6px 12px', borderRadius: 8,
        border: `1px solid ${greenCorridorActive ? '#00ff88' : 'rgba(0,200,255,0.35)'}`,
        color: greenCorridorActive ? '#00ff88' : '#00c8ff',
        fontFamily: "'Orbitron'", fontSize: 10, fontWeight: 'bold'
      }}>
        {greenCorridorActive ? '🚦 3D GREEN CORRIDOR LIVE • ALL SIGNALS GREEN' : '🧊 3D LIVE TRAFFIC ROAD CORRIDOR (DRAG TO ORBIT)'}
      </div>
    </div>
  );
}

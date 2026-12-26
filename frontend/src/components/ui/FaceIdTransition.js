import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import gsap from 'gsap';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Compact Face ID glyph used inside the "Continue with Face ID" login button.
 */
export function FaceIdGlyph({ size = 18, color = 'currentColor' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: 'inline-block', flexShrink: 0 }}
    >
      {/* Corner brackets */}
      <path d="M4 8V6a2 2 0 0 1 2-2h2" />
      <path d="M16 4h2a2 2 0 0 1 2 2v2" />
      <path d="M20 16v2a2 2 0 0 1-2 2h-2" />
      <path d="M8 20H6a2 2 0 0 1-2-2v-2" />
      {/* Eyes, nose bridge, smile */}
      <path d="M9 9v1.6" />
      <path d="M15 9v1.6" />
      <path d="M12 9v3.6a.9.9 0 0 1-.9.9H10.5" />
      <path d="M9.2 15.8c.8.8 1.8 1.2 2.8 1.2s2-.4 2.8-1.2" />
    </svg>
  );
}

/**
 * Dark frosted Face ID biometric modal matching the 3-stage sequence:
 * 1) "scanning"   -> neon-green corner brackets + 3D wireframe face mesh + scan sweep beam
 * 2) "processing" -> glowing green spinning circular progress ring
 * 3) "unlocked"   -> green circular badge with draw-on checkmark
 */
export function FaceIdAuthModal({ phase = null, statusNote = '', onCancel }) {
  const { t } = useTranslation();
  const cardRef = useRef(null);
  const meshRef = useRef(null);
  const beamRef = useRef(null);
  const ringRef = useRef(null);
  const checkPathRef = useRef(null);
  const badgeRef = useRef(null);

  const isOpen = Boolean(phase);

  useEffect(() => {
    if (!isOpen || !cardRef.current || prefersReducedMotion()) return;
    gsap.fromTo(
      cardRef.current,
      { opacity: 0, scale: 0.84, y: 12 },
      { opacity: 1, scale: 1, y: 0, duration: 0.28, ease: 'back.out(1.6)' }
    );
  }, [isOpen]);

  useEffect(() => {
    if (!phase || prefersReducedMotion()) return;
    const ctx = gsap.context(() => {
      if (phase === 'scanning') {
        if (meshRef.current) {
          gsap.fromTo(
            meshRef.current,
            { scale: 0.94, opacity: 0.82 },
            { scale: 1.03, opacity: 1, duration: 0.85, yoyo: true, repeat: -1, ease: 'sine.inOut' }
          );
        }
        if (beamRef.current) {
          gsap.fromTo(
            beamRef.current,
            { y: -32, opacity: 0.85 },
            { y: 34, opacity: 0.95, duration: 0.9, yoyo: true, repeat: -1, ease: 'sine.inOut' }
          );
        }
      } else if (phase === 'processing') {
        if (ringRef.current) {
          gsap.to(ringRef.current, { rotation: 360, duration: 0.95, repeat: -1, ease: 'none', transformOrigin: '50% 50%' });
        }
      } else if (phase === 'unlocked') {
        if (badgeRef.current) {
          gsap.fromTo(
            badgeRef.current,
            { scale: 0.78, opacity: 0.5 },
            { scale: 1, opacity: 1, duration: 0.34, ease: 'back.out(2)' }
          );
        }
        if (checkPathRef.current) {
          const len = checkPathRef.current.getTotalLength ? checkPathRef.current.getTotalLength() : 42;
          gsap.set(checkPathRef.current, { strokeDasharray: len, strokeDashoffset: len });
          gsap.to(checkPathRef.current, { strokeDashoffset: 0, duration: 0.34, delay: 0.08, ease: 'power2.out' });
        }
      }
    });
    return () => ctx.revert();
  }, [phase]);

  if (!phase) return null;

  const label =
    phase === 'scanning'
      ? t('faceId.scanning', { defaultValue: 'Scanning' })
      : phase === 'processing'
        ? t('faceId.processing', { defaultValue: 'Processing' })
        : t('faceId.unlocked', { defaultValue: 'Unlocked' });

  return (
    <div
      className="rl-custom-ui"
      role="dialog"
      aria-modal="true"
      aria-label={`Face ID ${label}`}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 13000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(2, 6, 18, 0.55)',
        backdropFilter: 'blur(6px)',
        padding: 16,
      }}
    >
      <div
        ref={cardRef}
        className="rl-custom-ui"
        style={{
          width: 236,
          borderRadius: 28,
          background: 'rgba(22, 24, 31, 0.94)',
          backdropFilter: 'blur(24px)',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65), 0 0 36px rgba(34, 197, 94, 0.12)',
          overflow: 'hidden',
          textAlign: 'center',
          fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif",
          color: '#f8fafc',
        }}
      >
        <div style={{ padding: '30px 24px 20px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}>
          {/* Visual Viewport: Wireframe Mesh -> Green Ring -> Unlocked Checkmark */}
          <div style={{ position: 'relative', width: 92, height: 92, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {phase === 'scanning' && (
              <>
                <svg
                  ref={meshRef}
                  width="90"
                  height="90"
                  viewBox="0 0 100 100"
                  fill="none"
                  aria-hidden="true"
                  style={{ display: 'block' }}
                >
                  {/* Green Corner Brackets */}
                  <g stroke="#22c55e" strokeWidth="3.2" strokeLinecap="round">
                    <path d="M12 28V16a6 6 0 0 1 6-6h12" />
                    <path d="M70 10h12a6 6 0 0 1 6 6v12" />
                    <path d="M88 72v12a6 6 0 0 1-6 6H70" />
                    <path d="M30 90H18a6 6 0 0 1-6-6V72" />
                  </g>
                  {/* 3D Anatomical Wireframe Face Mesh */}
                  <g stroke="#4ade80" strokeWidth="0.95" opacity="0.88">
                    {/* Outer head silhouette & jaw */}
                    <ellipse cx="50" cy="49" rx="22" ry="29" />
                    <path d="M31 40 Q50 22 69 40" />
                    <path d="M29 52 Q50 78 71 52" />
                    <path d="M34 65 Q50 82 66 65" />
                    {/* Vertical contour meridians */}
                    <path d="M50 20 V78" />
                    <path d="M41 22 Q37 49 43 76" />
                    <path d="M59 22 Q63 49 57 76" />
                    <path d="M33 30 Q29 49 36 70" />
                    <path d="M67 30 Q71 49 64 70" />
                    {/* Horizontal contour parallels */}
                    <path d="M31 32 Q50 28 69 32" />
                    <path d="M28 42 Q50 40 72 42" />
                    <path d="M29 52 Q50 54 71 52" />
                    <path d="M34 62 Q50 65 66 62" />
                    {/* Eyes, nose bridge & mouth mesh */}
                    <ellipse cx="40" cy="42" rx="4.2" ry="2.2" fill="rgba(74,222,128,0.18)" />
                    <ellipse cx="60" cy="42" rx="4.2" ry="2.2" fill="rgba(74,222,128,0.18)" />
                    <path d="M47 44 L50 55 L53 44" />
                    <path d="M45 55 Q50 57.5 55 55" />
                    <ellipse cx="50" cy="64.5" rx="6.5" ry="2.1" />
                  </g>
                </svg>
                {/* Horizontal glowing laser scan beam */}
                <div
                  ref={beamRef}
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    left: 12,
                    right: 12,
                    height: 3,
                    borderRadius: 999,
                    background: 'linear-gradient(90deg, transparent, #4ade80, #bbf7d0, #4ade80, transparent)',
                    boxShadow: '0 0 12px #4ade80, 0 0 24px rgba(34, 197, 94, 0.7)',
                    pointerEvents: 'none',
                  }}
                />
              </>
            )}

            {phase === 'processing' && (
              <svg width="76" height="76" viewBox="0 0 76 76" fill="none" aria-hidden="true">
                <circle
                  cx="38"
                  cy="38"
                  r="31"
                  stroke="rgba(34, 197, 94, 0.2)"
                  strokeWidth="4.5"
                />
                <circle
                  ref={ringRef}
                  cx="38"
                  cy="38"
                  r="31"
                  stroke="#22c55e"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray="138 60"
                  style={{ filter: 'drop-shadow(0 0 8px rgba(34,197,94,0.65))' }}
                />
              </svg>
            )}

            {phase === 'unlocked' && (
              <div
                ref={badgeRef}
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: '50%',
                  background: 'rgba(34, 197, 94, 0.16)',
                  border: '3px solid #22c55e',
                  boxShadow: '0 0 26px rgba(34, 197, 94, 0.45)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true">
                  <path
                    ref={checkPathRef}
                    d="M9 18.5L15.2 24.5L27 12"
                    stroke="#4ade80"
                    strokeWidth="3.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            )}
          </div>

          <div>
            <div style={{ fontSize: 16, fontWeight: 600, letterSpacing: '0.02em', color: phase === 'unlocked' ? '#86efac' : '#f8fafc' }}>
              {label}
            </div>
            {statusNote && (
              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4, lineHeight: 1.35 }}>
                {statusNote}
              </div>
            )}
          </div>
        </div>

        {phase !== 'unlocked' && onCancel && (
          <button
            type="button"
            className="rl-custom-ui"
            onClick={onCancel}
            style={{
              width: '100%',
              padding: '13px 16px',
              background: 'transparent',
              border: 'none',
              borderTop: '1px solid rgba(255, 255, 255, 0.1)',
              color: '#e2e8f0',
              fontSize: 14,
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Full-screen swirling blue & purple wave transition into deep blue splash
 * with centered circular RescueLink logo before revealing the unlocked portal.
 */
export function WaveSplashTransition({ active = false, portalTitle = 'RESCUELINK', onComplete }) {
  const rootRef = useRef(null);
  const waveBackRef = useRef(null);
  const waveMidRef = useRef(null);
  const waveFrontRef = useRef(null);
  const checkBadgeRef = useRef(null);
  const logoBadgeRef = useRef(null);
  const titleRef = useRef(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!active) return;

    if (prefersReducedMotion()) {
      const t = setTimeout(() => onCompleteRef.current && onCompleteRef.current(), 350);
      return () => clearTimeout(t);
    }

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        onComplete: () => onCompleteRef.current && onCompleteRef.current(),
      });

      gsap.set(rootRef.current, { opacity: 1 });
      gsap.set([waveBackRef.current, waveMidRef.current, waveFrontRef.current], { yPercent: 105, scaleY: 1.15 });
      gsap.set(checkBadgeRef.current, { scale: 1, opacity: 1 });
      gsap.set(logoBadgeRef.current, { scale: 0.45, opacity: 0, rotate: -35 });
      gsap.set(titleRef.current, { opacity: 0, y: 12 });

      // 1. Swirling blue/cyan/purple liquid waves sweep across & upward
      tl.to(waveBackRef.current, { yPercent: -12, duration: 0.65, ease: 'power3.inOut' }, 0)
        .to(waveMidRef.current, { yPercent: -16, xPercent: -6, duration: 0.72, ease: 'power3.inOut' }, 0.08)
        .to(waveFrontRef.current, { yPercent: -22, xPercent: 4, duration: 0.78, ease: 'power3.inOut' }, 0.14)
        // 2. Green checkmark hands off smoothly to centered circular logo
        .to(checkBadgeRef.current, { scale: 0.55, opacity: 0, duration: 0.28, ease: 'power2.in' }, 0.24)
        .to(logoBadgeRef.current, { scale: 1, opacity: 1, rotate: 0, duration: 0.5, ease: 'back.out(1.7)' }, 0.38)
        .to(titleRef.current, { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out' }, 0.52)
        // 3. Reveal unlocked dashboard cleanly
        .to(rootRef.current, { opacity: 0, duration: 0.36, ease: 'power2.inOut' }, 1.08);
    }, rootRef);

    return () => ctx.revert();
  }, [active]);

  if (!active) return null;

  return (
    <div
      ref={rootRef}
      className="rl-custom-ui rl-wave-splash"
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 13500,
        overflow: 'hidden',
        background: 'radial-gradient(circle at 50% 42%, #172e6e 0%, #091538 58%, #030816 100%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'all',
      }}
    >
      {/* Swirling Blue & Purple Layered Wave Backdrop */}
      <svg
        ref={waveBackRef}
        viewBox="0 0 1440 900"
        preserveAspectRatio="none"
        style={{ position: 'absolute', inset: '-10%', width: '120%', height: '125%', pointerEvents: 'none' }}
      >
        <defs>
          <linearGradient id="rlWaveGrad1" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.95" />
            <stop offset="50%" stopColor="#2563eb" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#4f46e5" stopOpacity="0.9" />
          </linearGradient>
        </defs>
        <path
          d="M0,260 C280,140 520,420 820,260 C1120,100 1280,260 1440,180 L1440,950 L0,950 Z"
          fill="url(#rlWaveGrad1)"
        />
      </svg>

      <svg
        ref={waveMidRef}
        viewBox="0 0 1440 900"
        preserveAspectRatio="none"
        style={{ position: 'absolute', inset: '-10%', width: '125%', height: '125%', pointerEvents: 'none' }}
      >
        <defs>
          <linearGradient id="rlWaveGrad2" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#818cf8" stopOpacity="0.92" />
            <stop offset="55%" stopColor="#7c3aed" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.88" />
          </linearGradient>
        </defs>
        <path
          d="M0,380 C340,520 620,210 960,360 C1210,470 1350,310 1440,360 L1440,960 L0,960 Z"
          fill="url(#rlWaveGrad2)"
        />
      </svg>

      <svg
        ref={waveFrontRef}
        viewBox="0 0 1440 900"
        preserveAspectRatio="none"
        style={{ position: 'absolute', inset: '-10%', width: '125%', height: '125%', pointerEvents: 'none' }}
      >
        <defs>
          <linearGradient id="rlWaveGrad3" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#0f256e" stopOpacity="0.96" />
            <stop offset="60%" stopColor="#08143b" stopOpacity="0.98" />
            <stop offset="100%" stopColor="#03091f" stopOpacity="1" />
          </linearGradient>
        </defs>
        <path
          d="M0,490 C360,340 680,620 1040,460 C1260,365 1380,450 1440,420 L1440,980 L0,980 Z"
          fill="url(#rlWaveGrad3)"
        />
      </svg>

      {/* Center Stage: Green Checkmark -> Centered Circular RescueLink Logo */}
      <div style={{ position: 'relative', width: 120, height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2 }}>
        <div
          ref={checkBadgeRef}
          style={{
            position: 'absolute',
            width: 72,
            height: 72,
            borderRadius: '50%',
            background: 'rgba(34, 197, 94, 0.22)',
            border: '3px solid #22c55e',
            boxShadow: '0 0 28px rgba(34, 197, 94, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
            <path d="M9 18.5L15.2 24.5L27 12" stroke="#4ade80" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>

        <div
          ref={logoBadgeRef}
          style={{
            position: 'relative',
            width: 96,
            height: 96,
            borderRadius: '50%',
            background: 'linear-gradient(135deg, #ffffff 0%, #dbeafe 46%, #818cf8 100%)',
            boxShadow: '0 14px 48px rgba(59, 130, 246, 0.55), 0 0 0 4px rgba(147, 197, 253, 0.22)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <svg width="96" height="96" viewBox="0 0 96 96" fill="none" aria-hidden="true">
            <defs>
              <linearGradient id="rlSphereCrest" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#38bdf8" />
                <stop offset="55%" stopColor="#4f46e5" />
                <stop offset="100%" stopColor="#0f172a" />
              </linearGradient>
            </defs>
            <path d="M0,54 C24,38 46,68 96,42 L96,96 L0,96 Z" fill="url(#rlSphereCrest)" />
            <path d="M44 26h8v44h-8z M26 44h44v8H26z" fill="#ffffff" opacity="0.22" />
            <path d="M22 48h15l5-10 7 20 6-13 4 3h15" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </div>

      <div
        ref={titleRef}
        style={{
          position: 'relative',
          zIndex: 2,
          marginTop: 22,
          textAlign: 'center',
          fontFamily: "'Orbitron', -apple-system, BlinkMacSystemFont, sans-serif",
        }}
      >
        <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: '0.14em', color: '#ffffff' }}>
          RescueLink
        </div>
        <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.18em', color: 'rgba(191, 219, 254, 0.78)', marginTop: 6, fontFamily: "'Share Tech Mono', monospace" }}>
          {portalTitle} VERIFIED
        </div>
      </div>
    </div>
  );
}

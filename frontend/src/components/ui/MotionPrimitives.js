import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import gsap from 'gsap';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * 01. Toggle Squash — Tactile pill switch with horizontal squash-and-stretch physics.
 */
export function ToggleSquash({
  checked = false,
  onChange,
  label = '',
  ariaLabel = 'Toggle option',
  onColor = '#00ff88',
  offColor = 'rgba(148,163,184,0.35)',
  size = 'md',
}) {
  const knobRef = useRef(null);
  const trackRef = useRef(null);
  const mountedRef = useRef(false);
  const w = size === 'sm' ? 42 : 52;
  const h = size === 'sm' ? 24 : 28;
  const knob = h - 6;
  const travel = w - knob - 6;

  useEffect(() => {
    if (!knobRef.current) return;
    gsap.killTweensOf(knobRef.current);
    if (!mountedRef.current || prefersReducedMotion()) {
      mountedRef.current = true;
      gsap.set(knobRef.current, { x: checked ? travel : 0, scaleX: 1, scaleY: 1 });
      return;
    }
    const tl = gsap.timeline();
    tl.to(knobRef.current, {
      x: checked ? travel * 0.55 : travel * 0.45,
      scaleX: 1.38,
      scaleY: 0.78,
      duration: 0.13,
      ease: 'power2.out',
    }).to(knobRef.current, {
      x: checked ? travel : 0,
      scaleX: 1,
      scaleY: 1,
      duration: 0.32,
      ease: 'elastic.out(1, 0.55)',
    });
  }, [checked, travel]);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel || label}
      className="rl-custom-ui rl-toggle-squash"
      onClick={() => onChange && onChange(!checked)}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        background: 'transparent',
        border: 'none',
        padding: 0,
        cursor: 'pointer',
      }}
    >
      <span
        ref={trackRef}
        style={{
          width: w,
          height: h,
          borderRadius: 999,
          background: checked ? onColor : offColor,
          padding: 3,
          boxSizing: 'border-box',
          display: 'inline-flex',
          alignItems: 'center',
          position: 'relative',
          transition: 'background 0.25s ease',
          boxShadow: checked ? `0 0 12px ${onColor}55` : 'inset 0 1px 2px rgba(0,0,0,0.2)',
        }}
      >
        <span
          ref={knobRef}
          style={{
            width: knob,
            height: knob,
            borderRadius: '50%',
            background: '#ffffff',
            boxShadow: '0 2px 5px rgba(0,0,0,0.28)',
            display: 'block',
          }}
        />
      </span>
      {label ? (
        <span style={{ fontSize: 11, fontWeight: 700, color: 'inherit' }}>{label}</span>
      ) : null}
    </button>
  );
}

/**
 * 02. Hold to Confirm — Press-and-hold high-stakes action button preventing accidental taps.
 */
export function HoldToConfirmButton({
  onConfirm,
  children,
  holdHint = 'Hold to confirm',
  holdDurationMs = 950,
  color = '#ff4444',
  disabled = false,
  style = {},
  className = '',
  title = '',
}) {
  const fillRef = useRef(null);
  const btnRef = useRef(null);
  const timerRef = useRef(null);
  const activeHoldRef = useRef(false);
  const [holding, setHolding] = useState(false);

  const cancelHold = () => {
    if (!activeHoldRef.current && !timerRef.current) return;
    activeHoldRef.current = false;
    setHolding(false);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (fillRef.current) {
      gsap.killTweensOf(fillRef.current);
      gsap.to(fillRef.current, { scaleX: 0, duration: 0.2, ease: 'power2.out' });
    }
    if (btnRef.current) {
      gsap.killTweensOf(btnRef.current);
      gsap.to(btnRef.current, { scale: 1, duration: 0.2, ease: 'power2.out' });
    }
  };

  const startHold = () => {
    if (disabled || activeHoldRef.current) return;
    activeHoldRef.current = true;
    setHolding(true);
    if (btnRef.current && !prefersReducedMotion()) {
      gsap.killTweensOf(btnRef.current);
      gsap.to(btnRef.current, { scale: 0.97, duration: 0.15, ease: 'power2.out' });
    }
    if (fillRef.current && !prefersReducedMotion()) {
      gsap.killTweensOf(fillRef.current);
      gsap.fromTo(
        fillRef.current,
        { scaleX: 0 },
        { scaleX: 1, duration: holdDurationMs / 1000, ease: 'none' }
      );
    }
    timerRef.current = setTimeout(() => {
      activeHoldRef.current = false;
      timerRef.current = null;
      setHolding(false);
      if (btnRef.current && !prefersReducedMotion()) {
        gsap.fromTo(btnRef.current, { scale: 1.03 }, { scale: 1, duration: 0.25, ease: 'back.out(2)' });
      }
      if (fillRef.current) gsap.set(fillRef.current, { scaleX: 0 });
      onConfirm && onConfirm();
    }, holdDurationMs);
  };

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  return (
    <button
      ref={btnRef}
      type="button"
      disabled={disabled}
      title={title || holdHint}
      className={`rl-custom-ui rl-hold-confirm-btn ${className}`.trim()}
      onPointerDown={startHold}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !disabled && !e.repeat) {
          e.preventDefault();
          startHold();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          cancelHold();
        }
      }}
      style={{
        position: 'relative',
        overflow: 'hidden',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        touchAction: 'none',
        ...style,
      }}
    >
      <span
        ref={fillRef}
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          background: `${color}3b`,
          transformOrigin: '0% 50%',
          transform: 'scaleX(0)',
          pointerEvents: 'none',
        }}
      />
      <span style={{ position: 'relative', zIndex: 1 }}>
        {holding ? `⏳ ${holdHint}` : children}
      </span>
    </button>
  );
}

/**
 * 03. Magnetic Button — Subtle cursor-tracking pull with elastic snap-back.
 */
export function MagneticButton({
  children,
  onClick,
  strength = 0.28,
  className = '',
  style = {},
  disabled = false,
  type = 'button',
  title = '',
}) {
  const ref = useRef(null);

  useEffect(() => {
    if (disabled && ref.current) {
      gsap.set(ref.current, { x: 0, y: 0 });
    }
  }, [disabled]);

  const handleMove = (e) => {
    if (disabled || !ref.current || prefersReducedMotion()) return;
    const rect = ref.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = (e.clientX - (rect.left + rect.width / 2)) * strength;
    const dy = (e.clientY - (rect.top + rect.height / 2)) * strength;
    gsap.to(ref.current, { x: dx, y: dy, duration: 0.24, ease: 'power3.out', overwrite: 'auto' });
  };

  const handleLeave = () => {
    if (!ref.current) return;
    gsap.to(ref.current, { x: 0, y: 0, duration: 0.45, ease: 'elastic.out(1, 0.45)', overwrite: 'auto' });
  };

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      title={title}
      onClick={onClick}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      className={`rl-magnetic-btn ${className}`.trim()}
      style={{ willChange: 'transform', ...style }}
    >
      {children}
    </button>
  );
}

/**
 * 04. Tab Pill Glide — Sliding background capsule following the active tab button smoothly.
 */
export function TabPillGlide({
  tabs = [], // [{ id, label }]
  activeId,
  onSelect,
  pillColor = 'rgba(0,200,255,0.18)',
  pillBorder = '1px solid rgba(0,200,255,0.45)',
  activeColor = '#00c8ff',
  inactiveColor = 'rgba(160,200,255,0.65)',
  containerStyle = {},
  tabStyle = {},
}) {
  const wrapRef = useRef(null);
  const pillRef = useRef(null);
  const btnRefs = useRef({});
  const isFirstRenderRef = useRef(true);
  const tabsSignature = tabs.map((t) => `${t.id}:${t.label}`).join('|');

  useLayoutEffect(() => {
    const syncPill = (immediate = false) => {
      const activeBtn = btnRefs.current[activeId];
      const pillEl = pillRef.current;
      if (!activeBtn || !pillEl) return;

      const props = {
        x: activeBtn.offsetLeft,
        y: activeBtn.offsetTop,
        width: activeBtn.offsetWidth,
        height: activeBtn.offsetHeight,
      };

      if (immediate || prefersReducedMotion()) {
        gsap.set(pillEl, props);
      } else {
        gsap.to(pillEl, { ...props, duration: 0.34, ease: 'back.out(1.4)', overwrite: 'auto' });
      }
    };

    syncPill(isFirstRenderRef.current);
    isFirstRenderRef.current = false;

    const wrapEl = wrapRef.current;
    let ro = null;
    if (wrapEl && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => syncPill(true));
      ro.observe(wrapEl);
    }
    const onResize = () => syncPill(true);
    window.addEventListener('resize', onResize);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => syncPill(true)).catch(() => {});
    }
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [activeId, tabsSignature]);

  return (
    <div
      ref={wrapRef}
      className="rl-custom-ui rl-tab-pill-glide"
      style={{
        position: 'relative',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        padding: 4,
        borderRadius: 10,
        background: 'var(--theme-card-bg, rgba(0,0,0,0.22))',
        border: '1px solid var(--theme-border, rgba(0,200,255,0.14))',
        ...containerStyle,
      }}
    >
      <div
        ref={pillRef}
        className="rl-tab-pill-indicator"
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          height: 32,
          borderRadius: 7,
          background: pillColor || 'rgba(var(--theme-accent-rgb, 0, 200, 255), 0.16)',
          border: pillBorder || '1px solid rgba(var(--theme-accent-rgb, 0, 200, 255), 0.45)',
          pointerEvents: 'none',
          zIndex: 0,
        }}
      />
      {tabs.map((tab) => {
        const isActive = tab.id === activeId;
        return (
          <button
            key={tab.id}
            ref={(el) => { btnRefs.current[tab.id] = el; }}
            type="button"
            className="rl-custom-ui"
            onClick={() => onSelect && onSelect(tab.id)}
            style={{
              position: 'relative',
              zIndex: 1,
              background: 'transparent',
              border: 'none',
              padding: '8px 13px',
              color: isActive ? 'var(--theme-accent, ' + activeColor + ')' : 'var(--theme-text-secondary, ' + inactiveColor + ')',
              fontFamily: "'Orbitron', sans-serif",
              fontSize: 10.5,
              fontWeight: isActive ? 700 : 500,
              cursor: 'pointer',
              transition: 'color 0.2s ease',
              whiteSpace: 'nowrap',
              ...tabStyle,
            }}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * 05. Skeleton Handoff — Animated shimmer skeleton crossing smoothly into real content.
 */
export function SkeletonHandoff({ loading = false, rows = 3, children }) {
  const contentRef = useRef(null);
  const wasLoadingRef = useRef(loading);

  useEffect(() => {
    if (loading) {
      wasLoadingRef.current = true;
      return;
    }
    if (wasLoadingRef.current && contentRef.current && !prefersReducedMotion()) {
      wasLoadingRef.current = false;
      gsap.fromTo(
        contentRef.current,
        { opacity: 0, y: 8 },
        { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out', clearProps: 'transform,opacity' }
      );
    }
  }, [loading]);

  if (loading) {
    return (
      <div className="rl-skeleton-handoff" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <style>{`
          @keyframes rlShimmer {
            0% { background-position: -220% 0; }
            100% { background-position: 220% 0; }
          }
        `}</style>
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            style={{
              height: i === 0 ? 74 : 58,
              borderRadius: 12,
              background: 'linear-gradient(90deg, rgba(var(--theme-accent-rgb, 0, 200, 255), 0.08) 25%, rgba(var(--theme-accent-rgb, 0, 200, 255), 0.22) 50%, rgba(var(--theme-accent-rgb, 0, 200, 255), 0.08) 75%)',
              backgroundSize: '200% 100%',
              animation: 'rlShimmer 1.35s linear infinite',
              border: '1px solid var(--theme-border, rgba(0,200,255,0.16))',
            }}
          />
        ))}
      </div>
    );
  }

  return <div ref={contentRef}>{children}</div>;
}

/**
 * 06. Button to Progress — Button that morphs cleanly through idle -> loading -> success/error states.
 */
export function ButtonToProgress({
  status = 'idle', // 'idle' | 'loading' | 'success' | 'error'
  idleLabel = 'SUBMIT',
  loadingLabel = 'PROCESSING...',
  successLabel = '✓ DONE',
  errorLabel = 'RETRY',
  type = 'submit',
  disabled = false,
  onClick,
  className = '',
  style = {},
}) {
  const btnRef = useRef(null);
  const progressRef = useRef(null);
  const [showBar, setShowBar] = useState(status === 'loading');

  useEffect(() => {
    let hideTimer = null;
    if (status === 'loading') {
      setShowBar(true);
    } else if (status === 'success') {
      hideTimer = setTimeout(() => setShowBar(false), 260);
    } else {
      setShowBar(false);
    }
    return () => { if (hideTimer) clearTimeout(hideTimer); };
  }, [status]);

  useEffect(() => {
    if (!btnRef.current || prefersReducedMotion()) return;
    gsap.killTweensOf(btnRef.current);
    if (status === 'loading') {
      gsap.to(btnRef.current, { scale: 0.985, duration: 0.2, ease: 'power2.out' });
      if (progressRef.current) {
        gsap.killTweensOf(progressRef.current);
        gsap.fromTo(progressRef.current, { scaleX: 0, opacity: 1 }, { scaleX: 0.85, duration: 1.4, ease: 'power1.out' });
      }
    } else if (status === 'success') {
      if (progressRef.current) {
        gsap.to(progressRef.current, { scaleX: 1, opacity: 0, duration: 0.24, ease: 'power2.out' });
      }
      gsap.fromTo(btnRef.current, { scale: 0.96 }, { scale: 1, duration: 0.35, ease: 'back.out(2)' });
    } else if (status === 'error') {
      gsap.fromTo(btnRef.current, { x: -5 }, { x: 0, duration: 0.35, ease: 'elastic.out(1, 0.3)' });
    } else {
      gsap.to(btnRef.current, { scale: 1, duration: 0.2 });
    }
  }, [status, showBar]);

  const label =
    status === 'loading'
      ? loadingLabel
      : status === 'success'
        ? successLabel
        : status === 'error'
          ? errorLabel
          : idleLabel;

  return (
    <button
      ref={btnRef}
      type={type}
      disabled={disabled || status === 'loading'}
      aria-busy={status === 'loading'}
      onClick={onClick}
      className={`rl-btn-progress ${status === 'success' ? 'is-success' : ''} ${className}`.trim()}
      style={{
        position: 'relative',
        overflow: 'hidden',
        ...style,
        ...(status === 'success' ? { background: 'rgba(22,163,74,0.2)', border: '1px solid #22c55e', color: '#16a34a' } : {}),
      }}
    >
      {showBar && (
        <span
          ref={progressRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: 0,
            bottom: 0,
            height: 3,
            width: '100%',
            background: status === 'success' ? '#22c55e' : 'var(--theme-accent, #00c8ff)',
            transformOrigin: '0% 50%',
          }}
        />
      )}
      <span style={{ position: 'relative', zIndex: 1 }}>{label}</span>
    </button>
  );
}

/**
 * 07. Origin-Aware Menu — Dropdown surface scaling cleanly out of its anchor corner with item stagger.
 */
export function OriginAwareMenu({
  open = false,
  origin = 'top right',
  onClose = null,
  className = '',
  style = {},
  children,
}) {
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open || !menuRef.current) return;
    let ctx = null;
    if (!prefersReducedMotion()) {
      ctx = gsap.context(() => {
        gsap.fromTo(
          menuRef.current,
          { opacity: 0, scale: 0.86, y: -6, transformOrigin: origin },
          { opacity: 1, scale: 1, y: 0, duration: 0.28, ease: 'back.out(1.6)', clearProps: 'transform' }
        );
        if (menuRef.current.children && menuRef.current.children.length > 0) {
          gsap.fromTo(
            Array.from(menuRef.current.children),
            { opacity: 0, y: -4 },
            { opacity: 1, y: 0, stagger: 0.03, duration: 0.2, ease: 'power2.out' }
          );
        }
      });
    }

    const onKeyDown = (e) => {
      if (e.key === 'Escape' && onClose) onClose();
    };
    const onPointerDown = (e) => {
      if (!onClose || !menuRef.current) return;
      if (menuRef.current.contains(e.target)) return;
      if (e.target.closest && e.target.closest('[aria-label="Toggle quick menu"]')) return;
      onClose();
    };

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      if (ctx) ctx.revert();
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, origin, onClose]);

  if (!open) return null;

  return (
    <div ref={menuRef} role="menu" className={className} style={style}>
      {children}
    </div>
  );
}

/**
 * 08. Search Expand — Compact search pill expanding smoothly into a live filter input.
 */
export function SearchExpand({
  value = '',
  onChange,
  placeholder = 'Search...',
  expandedWidth = 220,
  ariaLabel = 'Search',
  onSubmit = null,
}) {
  const [expanded, setExpanded] = useState(Boolean(value));
  const wrapRef = useRef(null);
  const inputRef = useRef(null);
  const mountedRef = useRef(false);

  useEffect(() => {
    if (value && !expanded) setExpanded(true);
  }, [value, expanded]);

  useEffect(() => {
    if (!wrapRef.current) return;
    if (!mountedRef.current || prefersReducedMotion()) {
      mountedRef.current = true;
      gsap.set(wrapRef.current, { width: expanded ? expandedWidth : 38 });
      return;
    }
    gsap.to(wrapRef.current, {
      width: expanded ? expandedWidth : 38,
      duration: 0.34,
      ease: 'back.out(1.3)',
      overwrite: 'auto',
    });
    let focusTimer = null;
    if (expanded) {
      focusTimer = setTimeout(() => inputRef.current?.focus(), 60);
    }
    return () => { if (focusTimer) clearTimeout(focusTimer); };
  }, [expanded, expandedWidth]);

  return (
    <div
      ref={wrapRef}
      className="rl-custom-ui rl-search-expand"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        width: expanded ? expandedWidth : 38,
        height: 36,
        borderRadius: 999,
        background: 'var(--theme-card-bg, rgba(0,200,255,0.08))',
        border: '1px solid var(--theme-border, rgba(0,200,255,0.32))',
        color: 'var(--theme-text-primary, #e0eaff)',
        overflow: 'hidden',
        padding: '0 10px',
        boxSizing: 'border-box',
        gap: 6,
      }}
    >
      <button
        type="button"
        className="rl-custom-ui"
        aria-label={ariaLabel}
        onClick={() => setExpanded((prev) => !prev)}
        style={{
          background: 'none',
          border: 'none',
          color: 'var(--theme-accent, #00c8ff)',
          cursor: 'pointer',
          padding: 0,
          fontSize: 13,
          flexShrink: 0,
          lineHeight: 1,
        }}
      >
        🔍
      </button>
      {expanded && (
        <input
          ref={inputRef}
          type="text"
          className="rl-custom-ui"
          value={value}
          onChange={(e) => onChange && onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && onSubmit) onSubmit(e);
            if (e.key === 'Escape' && !value) setExpanded(false);
          }}
          placeholder={placeholder}
          style={{
            border: 'none',
            background: 'transparent',
            color: 'var(--theme-text-primary, inherit)',
            fontSize: 12,
            outline: 'none',
            width: '100%',
            minWidth: 0,
            padding: 0,
          }}
        />
      )}
      {expanded && value && (
        <button
          type="button"
          className="rl-custom-ui"
          onClick={() => onChange && onChange('')}
          aria-label="Clear search"
          style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 12, padding: 0 }}
        >
          ✕
        </button>
      )}
    </div>
  );
}

/**
 * 09. Velocity Tilt — Pointer-velocity responsive 3D perspective card tilt.
 */
export function VelocityTiltCard({
  children,
  onClick,
  className = '',
  style = {},
  maxTilt = 8,
}) {
  const cardRef = useRef(null);
  const lastPointerRef = useRef({ x: 0, y: 0, t: 0 });

  const handleMove = (e) => {
    if (!cardRef.current || prefersReducedMotion()) return;
    const rect = cardRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const now = performance.now();
    const dt = Math.max(8, now - (lastPointerRef.current.t || now));
    const vx = lastPointerRef.current.t ? (e.clientX - lastPointerRef.current.x) / dt : 0;
    const vy = lastPointerRef.current.t ? (e.clientY - lastPointerRef.current.y) / dt : 0;
    lastPointerRef.current = { x: e.clientX, y: e.clientY, t: now };

    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    const targetY = Math.max(-maxTilt * 1.25, Math.min(maxTilt * 1.25, nx * maxTilt * 2 + vx * 2.2));
    const targetX = Math.max(-maxTilt * 1.25, Math.min(maxTilt * 1.25, -ny * maxTilt * 2 - vy * 2.2));
    gsap.to(cardRef.current, {
      rotateY: targetY,
      rotateX: targetX,
      transformPerspective: 900,
      duration: 0.22,
      ease: 'power2.out',
      overwrite: 'auto',
    });
  };

  const handleLeave = () => {
    lastPointerRef.current = { x: 0, y: 0, t: 0 };
    if (!cardRef.current) return;
    gsap.to(cardRef.current, {
      rotateX: 0,
      rotateY: 0,
      duration: 0.55,
      ease: 'elastic.out(1, 0.5)',
      overwrite: 'auto',
    });
  };

  return (
    <div
      ref={cardRef}
      className={className}
      style={{ transformStyle: 'preserve-3d', willChange: 'transform', ...style }}
      onClick={onClick}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
    >
      {children}
    </div>
  );
}

/**
 * 10. Liquid Heart — Double-lub-dub cardiac beat SVG with animated liquid wave fill level.
 */
export function LiquidHeart({
  bpm = 78,
  fillPercent = 76,
  size = 24,
  color = '#ff3b5c',
}) {
  const svgRef = useRef(null);
  const waveRef = useRef(null);
  const pct = Math.max(15, Math.min(95, Number(fillPercent) || 76));
  const clipId = useRef(`rl-heart-clip-${Math.random().toString(36).slice(2, 8)}`).current;

  useEffect(() => {
    if (!svgRef.current || prefersReducedMotion()) return;
    const safeBpm = Math.max(40, Math.min(180, Number(bpm) || 78));
    const beatCycleSec = 60 / safeBpm;
    const ctx = gsap.context(() => {
      gsap.set(svgRef.current, { transformOrigin: '50% 50%' });
      const tl = gsap.timeline({ repeat: -1, repeatDelay: Math.max(0.25, beatCycleSec - 0.36) });
      tl.to(svgRef.current, { scale: 1.18, duration: 0.11, ease: 'power2.out' })
        .to(svgRef.current, { scale: 0.96, duration: 0.08, ease: 'power2.in' })
        .to(svgRef.current, { scale: 1.12, duration: 0.1, ease: 'power2.out' })
        .to(svgRef.current, { scale: 1, duration: 0.14, ease: 'power2.out' });
      if (waveRef.current) {
        gsap.fromTo(waveRef.current, { x: 0 }, { x: -24, duration: 1.9, ease: 'none', repeat: -1 });
      }
    });
    return () => ctx.revert();
  }, [bpm]);

  const fillY = 22 - (pct / 100) * 18;

  return (
    <svg
      ref={svgRef}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, transformOrigin: '50% 50%' }}
    >
      <defs>
        <clipPath id={clipId}>
          <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
        </clipPath>
      </defs>
      <path
        d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
        fill={`${color}26`}
        stroke={color}
        strokeWidth="1.5"
      />
      <g clipPath={`url(#${clipId})`}>
        <path
          ref={waveRef}
          d={`M0 ${fillY} Q 6 ${fillY - 1.6}, 12 ${fillY} T 24 ${fillY} T 36 ${fillY} T 48 ${fillY} L 48 26 L 0 26 Z`}
          fill={color}
          opacity="0.92"
        />
      </g>
    </svg>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';

/**
 * Apple-style minimal black & white GSAP Folding OTP Verification component.
 *
 * States (`status`):
 *  - 'idle'     : Split pill 482 - 961 joined cleanly at center dash
 *  - 'checking' : Joined bar winds up like a torsional spring while verifying
 *  - 'success'  : Halves hinge/fold at the dash into a checkmark, digits pour into green center dot, morphs to crisp green Verified ring
 *  - 'error'    : Center seam opens, dash morphs vertically into a red "!", code remains readable for instant correction
 */
export default function FoldOtpVerification({
  value = '',
  onChange,
  onComplete,
  status = 'idle', // 'idle' | 'checking' | 'success' | 'error'
  errorMessage = '',
  attemptsLeft = null,
  brandName = 'RescueLink',
  title = 'Enter verification code',
  subtitle = 'Enter the 6-digit code from your authenticator or alert',
  contactHint = '',
  verifiedTitle = 'Verified',
  verifiedSubtitle = 'This session is now trusted.',
  onResend = null,
  resendSeconds = 30,
  autoTriggerLength = 6,
  variant = 'card', // 'card' (full crisp Apple white surface) | 'compact' (drop-in dark/light adaptive panel)
  accentColor = '#16a34a',
  dangerColor = '#e11d48',
}) {
  const cleanDigits = String(value || '').replace(/\D/g, '').slice(0, 6);
  const [focused, setFocused] = useState(false);
  const [countdown, setCountdown] = useState(resendSeconds);
  const [pasteHint, setPasteHint] = useState('');

  const inputRef = useRef(null);
  const leftCapsuleRef = useRef(null);
  const rightCapsuleRef = useRef(null);
  const dashRef = useRef(null);
  const dotRef = useRef(null);
  const checkSvgRef = useRef(null);
  const checkPathRef = useRef(null);
  const checkRingRef = useRef(null);
  const barWrapRef = useRef(null);
  const leftDigitsRef = useRef([]);
  const rightDigitsRef = useRef([]);
  const lastCompletedCodeRef = useRef('');

  useEffect(() => {
    if (!onResend) return;
    setCountdown(resendSeconds);
  }, [resendSeconds, onResend]);

  useEffect(() => {
    if (!onResend || countdown <= 0) return;
    const timer = setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown, onResend]);

  // Reset completion memory if value drops below 6 digits
  useEffect(() => {
    if (cleanDigits.length < 6) {
      lastCompletedCodeRef.current = '';
    }
  }, [cleanDigits]);

  // Auto-fire onComplete once per unique 6-digit entry
  useEffect(() => {
    if (
      autoTriggerLength &&
      cleanDigits.length === autoTriggerLength &&
      status === 'idle' &&
      onComplete &&
      lastCompletedCodeRef.current !== cleanDigits
    ) {
      lastCompletedCodeRef.current = cleanDigits;
      onComplete(cleanDigits);
    }
  }, [cleanDigits, status, autoTriggerLength, onComplete]);

  // GSAP State Choreography
  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const ctx = gsap.context(() => {
      const leftEl = leftCapsuleRef.current;
      const rightEl = rightCapsuleRef.current;
      const dashEl = dashRef.current;
      const dotEl = dotRef.current;
      const barEl = barWrapRef.current;
      const checkWrap = checkSvgRef.current;
      const checkPath = checkPathRef.current;
      const checkRing = checkRingRef.current;
      const allDigits = [...leftDigitsRef.current, ...rightDigitsRef.current].filter(Boolean);

      if (!leftEl || !rightEl || !dashEl) return;

      gsap.killTweensOf([leftEl, rightEl, dashEl, dotEl, barEl, checkWrap, checkPath, checkRing, ...allDigits]);

      if (prefersReduced) {
        gsap.set([leftEl, rightEl, barEl], { clearProps: 'transform,opacity' });
        if (status === 'success' && checkWrap) {
          gsap.set([leftEl, rightEl, dashEl], { opacity: 0 });
          gsap.set(checkWrap, { opacity: 1, scale: 1 });
        } else if (checkWrap) {
          gsap.set(checkWrap, { opacity: 0 });
        }
        return;
      }

      if (status === 'idle') {
        gsap.to(leftEl, {
          x: 0,
          y: 0,
          rotation: 0,
          scale: 1,
          opacity: 1,
          duration: 0.35,
          ease: 'power3.out',
        });
        gsap.to(rightEl, {
          x: 0,
          y: 0,
          rotation: 0,
          scale: 1,
          opacity: 1,
          duration: 0.35,
          ease: 'power3.out',
        });
        gsap.to(dashEl, {
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          y: 0,
          opacity: 1,
          duration: 0.3,
          ease: 'power2.out',
        });
        gsap.to(allDigits, { x: 0, y: 0, opacity: 1, scale: 1, duration: 0.25 });
        if (dotEl) gsap.set(dotEl, { opacity: 0, scale: 0 });
        if (checkWrap) gsap.set(checkWrap, { opacity: 0, scale: 0.6 });
        if (barEl) gsap.to(barEl, { x: 0, rotation: 0, duration: 0.25 });
      } else if (status === 'checking') {
        if (checkWrap) gsap.set(checkWrap, { opacity: 0, scale: 0.5 });
        if (dotEl) gsap.set(dotEl, { opacity: 0, scale: 0 });
        gsap.set(allDigits, { opacity: 1, x: 0, y: 0 });
        // Spring windup animation while checking
        const wind = gsap.timeline({ repeat: -1, yoyo: true });
        wind
          .to(barEl, { rotation: -2.4, scale: 0.985, duration: 0.32, ease: 'power2.inOut' })
          .to(rightEl, { rotation: -8, y: -2, duration: 0.3, ease: 'back.inOut(1.6)' }, '<')
          .to(leftEl, { rotation: 3, y: 1, duration: 0.3, ease: 'back.inOut(1.6)' }, '<')
          .to(barEl, { rotation: 2.2, scale: 1.01, duration: 0.34, ease: 'power2.inOut' })
          .to(rightEl, { rotation: 4, y: 1, duration: 0.32, ease: 'back.inOut(1.6)' }, '<')
          .to(leftEl, { rotation: -4, y: -1, duration: 0.32, ease: 'back.inOut(1.6)' }, '<');
      } else if (status === 'success') {
        // Fold both pill halves at the central dash pivot -> pour digits into green dot -> checkmark circle
        const tl = gsap.timeline();
        if (checkPath) {
          const len = checkPath.getTotalLength ? checkPath.getTotalLength() : 80;
          gsap.set(checkPath, { strokeDasharray: len, strokeDashoffset: len });
        }
        tl.set(barEl, { rotation: 0, scale: 1 })
          .to(dashEl, { scale: 0, opacity: 0, duration: 0.14, ease: 'power2.in' })
          .to(
            leftEl,
            {
              rotation: 42,
              x: 16,
              y: 12,
              scaleX: 0.82,
              transformOrigin: '100% 50%',
              duration: 0.38,
              ease: 'back.inOut(1.5)',
            },
            '<0.04'
          )
          .to(
            rightEl,
            {
              rotation: -48,
              x: -14,
              y: 6,
              scaleX: 0.98,
              transformOrigin: '0% 50%',
              duration: 0.38,
              ease: 'back.inOut(1.5)',
            },
            '<'
          )
          .to(
            leftDigitsRef.current.filter(Boolean),
            {
              x: 24,
              y: 4,
              opacity: 0,
              scale: 0.5,
              stagger: 0.04,
              duration: 0.24,
              ease: 'power2.in',
            },
            '<0.08'
          )
          .to(
            rightDigitsRef.current.filter(Boolean),
            {
              x: -24,
              y: 4,
              opacity: 0,
              scale: 0.5,
              stagger: { each: 0.04, from: 'end' },
              duration: 0.24,
              ease: 'power2.in',
            },
            '<'
          )
          .fromTo(
            dotEl,
            { opacity: 0, scale: 0, y: 12 },
            { opacity: 1, scale: 1.15, y: 12, duration: 0.24, ease: 'back.out(2)' },
            '<0.14'
          )
          .to([leftEl, rightEl, dotEl], { opacity: 0, scale: 0.85, duration: 0.2, ease: 'power2.out' }, '+=0.14')
          .fromTo(
            checkWrap,
            { opacity: 0, scale: 0.65 },
            { opacity: 1, scale: 1, duration: 0.3, ease: 'back.out(1.7)' },
            '<0.05'
          );

        if (checkRing) {
          tl.fromTo(
            checkRing,
            { scale: 0.8, opacity: 0.7 },
            { scale: 1.08, opacity: 1, duration: 0.45, ease: 'power2.out' },
            '<'
          );
        }
        if (checkPath) {
          tl.to(checkPath, { strokeDashoffset: 0, duration: 0.38, ease: 'power2.out' }, '<0.06');
        }
      } else if (status === 'error') {
        if (checkWrap) gsap.set(checkWrap, { opacity: 0 });
        if (dotEl) gsap.set(dotEl, { opacity: 0 });
        const tl = gsap.timeline();
        tl.to(barEl, { x: -6, duration: 0.05 })
          .to(barEl, { x: 6, duration: 0.06 })
          .to(barEl, { x: -4, duration: 0.05 })
          .to(barEl, { x: 0, duration: 0.06 })
          .to(leftEl, { x: -12, rotation: 0, scale: 1, opacity: 1, duration: 0.32, ease: 'back.out(1.8)' }, '<')
          .to(rightEl, { x: 12, rotation: 0, scale: 1, opacity: 1, duration: 0.32, ease: 'back.out(1.8)' }, '<')
          .to(
            dashEl,
            {
              rotation: 90,
              scaleX: 1.2,
              scaleY: 1.4,
              opacity: 1,
              duration: 0.28,
              ease: 'back.out(2)',
            },
            '<'
          )
          .to(allDigits, { x: 0, y: 0, opacity: 1, scale: 1, duration: 0.2 }, '<');
      }
    });

    return () => ctx.revert();
  }, [status]);

  const handleInputChange = (e) => {
    const next = e.target.value.replace(/\D/g, '').slice(0, 6);
    if (onChange) onChange(next);
  };

  const handlePasteClick = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const txt = await navigator.clipboard.readText();
        const digits = String(txt || '').replace(/\D/g, '').slice(0, 6);
        if (digits) {
          if (onChange) onChange(digits);
          setPasteHint('');
          inputRef.current?.focus();
          return;
        }
      }
      setPasteHint('Press Ctrl+V to paste');
      inputRef.current?.focus();
    } catch {
      setPasteHint('Press Ctrl+V to paste');
      inputRef.current?.focus();
    }
  };

  const handleResendClick = () => {
    if (countdown > 0 || !onResend) return;
    setCountdown(resendSeconds);
    onResend();
  };

  const leftDigits = [cleanDigits[0] || '', cleanDigits[1] || '', cleanDigits[2] || ''];
  const rightDigits = [cleanDigits[3] || '', cleanDigits[4] || '', cleanDigits[5] || ''];

  const isError = status === 'error';
  const isSuccess = status === 'success';
  const isChecking = status === 'checking';

  const cardSurface = variant === 'card';
  const pillBg = isError
    ? '#f3f4f6'
    : '#0a0a0c';
  const pillText = isError ? '#111827' : '#ffffff';
  const pillBorder = isError
    ? '1px solid rgba(17,24,39,0.12)'
    : focused
      ? '1px solid #111827'
      : '1px solid rgba(255,255,255,0.16)';

  return (
    <div
      className="rl-custom-ui rl-fold-otp-card"
      style={{
        background: cardSurface ? '#ffffff' : 'rgba(255,255,255,0.97)',
        color: '#111827',
        borderRadius: cardSurface ? 24 : 18,
        padding: cardSurface ? '32px 26px 24px' : '22px 18px 18px',
        boxShadow: cardSurface
          ? '0 24px 60px rgba(0,0,0,0.22), 0 0 0 1px rgba(0,0,0,0.06)'
          : '0 12px 32px rgba(0,0,0,0.24), 0 0 0 1px rgba(255,255,255,0.2)',
        textAlign: 'center',
        position: 'relative',
        fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', sans-serif",
      }}
    >
      {/* Minimal Brand Glyph */}
      <div
        style={{
          fontWeight: 900,
          fontStyle: 'italic',
          fontSize: 13,
          letterSpacing: '-0.04em',
          color: '#111827',
          marginBottom: 14,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
        }}
      >
        <span>{brandName}</span>
        <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#f59e0b', display: 'inline-block' }} />
      </div>

      {/* Header */}
      <h3
        style={{
          margin: '0 0 6px',
          fontSize: cardSurface ? 23 : 19,
          fontWeight: 700,
          color: '#09090b',
          letterSpacing: '-0.025em',
        }}
      >
        {isSuccess ? verifiedTitle : title}
      </h3>
      <p
        style={{
          margin: '0 0 2px',
          fontSize: 13,
          color: '#6b7280',
          lineHeight: 1.45,
        }}
      >
        {isSuccess ? verifiedSubtitle : subtitle}
      </p>
      {contactHint && !isSuccess && (
        <div
          style={{
            fontSize: 13.5,
            fontWeight: 600,
            color: '#111827',
            letterSpacing: '0.03em',
            marginTop: 2,
          }}
        >
          {contactHint}
        </div>
      )}

      {/* Main Split Bar + Morph Stage */}
      <div
        onClick={() => inputRef.current?.focus()}
        style={{
          position: 'relative',
          height: 112,
          margin: '18px auto 6px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: isSuccess ? 'default' : 'text',
          userSelect: 'none',
        }}
      >
        {/* Real accessible single input supporting keyboard, paste, SMS one-time-code autofill */}
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={6}
          aria-label={title}
          value={cleanDigits}
          onChange={handleInputChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          disabled={isChecking || isSuccess}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            opacity: 0,
            zIndex: 4,
            cursor: isSuccess ? 'default' : 'pointer',
          }}
        />

        {/* Animated Halves Bar */}
        <div
          ref={barWrapRef}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            position: 'relative',
            zIndex: 2,
          }}
        >
          {/* Left Capsule (Digits 1-3) */}
          <div
            ref={leftCapsuleRef}
            style={{
              background: pillBg,
              color: pillText,
              border: pillBorder,
              borderRadius: 999,
              padding: '10px 18px',
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              minWidth: 114,
              justifyContent: 'center',
              boxShadow: isError ? 'inset 0 1px 2px rgba(0,0,0,0.06)' : '0 8px 20px rgba(0,0,0,0.14)',
              transition: 'background 0.25s ease, color 0.25s ease',
            }}
          >
            {leftDigits.map((d, idx) => (
              <span
                key={idx}
                ref={(el) => { leftDigitsRef.current[idx] = el; }}
                style={{
                  width: 16,
                  fontSize: 22,
                  fontWeight: 500,
                  fontVariantNumeric: 'tabular-nums',
                  lineHeight: 1.1,
                  color: d ? pillText : isError ? '#9ca3af' : 'rgba(255,255,255,0.28)',
                }}
              >
                {d || '•'}
              </span>
            ))}
          </div>

          {/* Joined Seam / Dash (Morphs to red "!" on error) */}
          <div
            ref={dashRef}
            style={{
              width: 12,
              height: isError ? 20 : 2.5,
              borderRadius: 99,
              background: isError ? dangerColor : '#111827',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              fontWeight: 900,
              fontSize: 15,
              lineHeight: 1,
              backgroundColor: isError ? 'transparent' : '#111827',
              flexShrink: 0,
            }}
          >
            {isError ? (
              <span
                style={{
                  color: dangerColor,
                  fontSize: 24,
                  fontWeight: 800,
                  transform: 'rotate(-90deg)',
                  display: 'inline-block',
                }}
              >
                !
              </span>
            ) : null}
          </div>

          {/* Right Capsule (Digits 4-6) */}
          <div
            ref={rightCapsuleRef}
            style={{
              background: pillBg,
              color: pillText,
              border: pillBorder,
              borderRadius: 999,
              padding: '10px 18px',
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              minWidth: 114,
              justifyContent: 'center',
              boxShadow: isError ? 'inset 0 1px 2px rgba(0,0,0,0.06)' : '0 8px 20px rgba(0,0,0,0.14)',
              transition: 'background 0.25s ease, color 0.25s ease',
            }}
          >
            {rightDigits.map((d, idx) => (
              <span
                key={idx}
                ref={(el) => { rightDigitsRef.current[idx] = el; }}
                style={{
                  width: 16,
                  fontSize: 22,
                  fontWeight: 500,
                  fontVariantNumeric: 'tabular-nums',
                  lineHeight: 1.1,
                  color: d ? pillText : isError ? '#9ca3af' : 'rgba(255,255,255,0.28)',
                }}
              >
                {d || '•'}
              </span>
            ))}
          </div>
        </div>

        {/* Center Green Pivot Dot (shown briefly during digit fold) */}
        <div
          ref={dotRef}
          style={{
            position: 'absolute',
            width: 12,
            height: 12,
            borderRadius: '50%',
            background: accentColor,
            boxShadow: `0 0 14px ${accentColor}`,
            opacity: 0,
            pointerEvents: 'none',
            zIndex: 3,
          }}
        />

        {/* Final Crisp Verified Green Checkmark Ring */}
        <div
          ref={checkSvgRef}
          style={{
            position: 'absolute',
            width: 96,
            height: 96,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: 0,
            pointerEvents: 'none',
            zIndex: 3,
          }}
        >
          <div
            ref={checkRingRef}
            style={{
              position: 'absolute',
              inset: 0,
              borderRadius: '50%',
              border: '1.5px solid rgba(22,163,74,0.25)',
              background: 'radial-gradient(circle, rgba(22,163,74,0.06) 0%, transparent 72%)',
            }}
          />
          <svg width="56" height="56" viewBox="0 0 56 56" fill="none">
            <path
              ref={checkPathRef}
              d="M14 29.5L23.5 39L42 18"
              stroke={accentColor}
              strokeWidth="4.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>

      {/* Live Status Caption */}
      <div style={{ minHeight: 22, fontSize: 12.5, fontWeight: 500, marginBottom: 14 }}>
        {isChecking && <span style={{ color: '#6b7280' }}>Checking...</span>}
        {isError && (
          <span style={{ color: dangerColor }}>
            {errorMessage || 'Incorrect code'}
            {attemptsLeft !== null ? ` · ${attemptsLeft} attempts left` : ''}
          </span>
        )}
        {status === 'idle' && pasteHint && <span style={{ color: '#6b7280' }}>{pasteHint}</span>}
      </div>

      {/* Bottom Utilities: Paste code + Resend timer */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingTop: 10,
          borderTop: '1px solid rgba(0,0,0,0.06)',
          fontSize: 12.5,
          opacity: isSuccess ? 0.35 : 1,
          transition: 'opacity 0.25s ease',
        }}
      >
        <button
          type="button"
          onClick={handlePasteClick}
          disabled={isChecking || isSuccess}
          style={{
            background: 'none',
            border: 'none',
            padding: '4px 6px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            color: cleanDigits.length === 0 ? '#111827' : '#6b7280',
            fontWeight: 500,
            cursor: isSuccess ? 'default' : 'pointer',
            fontSize: 12.5,
          }}
        >
          <span>📋</span>
          <span>Paste code</span>
        </button>

        {onResend ? (
          <button
            type="button"
            onClick={handleResendClick}
            disabled={countdown > 0 || isChecking || isSuccess}
            style={{
              background: 'none',
              border: 'none',
              padding: '4px 6px',
              color: countdown > 0 ? '#9ca3af' : '#111827',
              fontWeight: countdown > 0 ? 400 : 600,
              cursor: countdown > 0 ? 'default' : 'pointer',
              fontSize: 12.5,
            }}
          >
            {countdown > 0
              ? `Resend in 0:${String(countdown).padStart(2, '0')}`
              : 'Resend code'}
          </button>
        ) : (
          <span style={{ color: '#9ca3af', fontSize: 11.5 }}>
            {focused ? 'Type 6 digits' : 'Tap code to type'}
          </span>
        )}
      </div>
    </div>
  );
}

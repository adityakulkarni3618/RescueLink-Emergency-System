import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { io } from 'socket.io-client';
import { API_BASE_URL, SOCKET_URL } from './config/api';
import { COUNTRY_STANDARDS, detectDefaultCountryCode, getCountryStandard, setSelectedCountryCode } from './config/globalStandards';
import LanguageSwitcher from './components/LanguageSwitcher';
import AmbulanceStreamer from './components/AmbulanceStreamer';
import HospitalDashboard from './components/HospitalDashboard';
import UserDashboard from './components/UserDashboard';
import WarRoom from './components/WarRoom';
import FamilyDashboard from './components/FamilyDashboard';
import CustomAlert from './components/CustomAlert';
import axios from 'axios';
import PatientPortal from './components/PatientPortal';
import { MfaVerifyScreen } from './components/MfaVerifyScreen';
import FoldOtpVerification from './components/ui/FoldOtpVerification';
import {
  VelocityTiltCard,
  MagneticButton,
  TabPillGlide,
  ButtonToProgress,
} from './components/ui/MotionPrimitives';
import {
  FaceIdGlyph,
  FaceIdAuthModal,
  WaveSplashTransition,
} from './components/ui/FaceIdTransition';
import CorridorPanel from './components/CorridorPanel';
import SimulationDashboard from './components/SimulationDashboard';

const SERVER_URL = API_BASE_URL;


// Global fetch request interceptor for JWT auth and API URL qualification
const originalFetch = window.fetch;
window.fetch = async function (input, options = {}) {
  let url = typeof input === 'string' ? input : (input instanceof URL ? input.toString() : input?.url || '');
  if (url.startsWith('/api/')) {
    url = `${API_BASE_URL}${url}`;
  }
  const token = sessionStorage.getItem('rescuelink_token');
  if (token && url.includes(SERVER_URL)) {
    options.headers = options.headers || {};
    if (!options.headers['Authorization'] && !options.headers['authorization']) {
      options.headers['Authorization'] = `Bearer ${token}`;
    }
  }
  return originalFetch(url, options);
};

// Global axios request interceptor for JWT auth
axios.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('rescuelink_token');
  if (token && config.url && config.url.includes(SERVER_URL)) {
    config.headers = config.headers || {};
    if (!config.headers['Authorization'] && !config.headers['authorization']) {
      config.headers['Authorization'] = `Bearer ${token}`;
    }
  }
  return config;
}, (error) => {
  return Promise.reject(error);
});

/* ─── Animated scanline background ─────────────────────────────────────── */
const styles = `
  /* --- Universal responsive reset --- */
  *, *::before, *::after {
    box-sizing: border-box;
  }
  html, body {
    max-width: 100%;
    overflow-x: hidden;
  }
  .app-root {
    max-width: 100vw;
    overflow-x: hidden;
  }
  img, svg, canvas {
    max-width: 100%;
  }

  @keyframes scanline {
    0% { transform: translateY(-100%); }
    100% { transform: translateY(100vh); }
  }
  @keyframes pulse-glow {
    0%, 100% { opacity: 0.6; }
    50% { opacity: 1; }
  }
  @keyframes fadeSlideUp {
    from { opacity: 0; transform: translateY(30px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  @keyframes holo-rotate {
    from { transform: rotate(0deg); }
    to   { transform: rotate(360deg); }
  }
  @keyframes scan-pulse {
    0% { transform: scale(1); opacity: 1; box-shadow: 0 0 0 0 rgba(0, 255, 136, 0.7); }
    70% { transform: scale(1.1); opacity: 0.8; box-shadow: 0 0 0 10px rgba(0, 255, 136, 0); }
    100% { transform: scale(1); opacity: 1; box-shadow: 0 0 0 0 rgba(0, 255, 136, 0); }
  }
  .scan-pulse {
    display: inline-block;
    animation: scan-pulse 1.5s infinite;
  }
  @keyframes blink {
    0%, 49% { opacity: 1; }
    50%, 100% { opacity: 0; }
  }
  @keyframes logo-ring-spin {
    from { transform: rotate(0deg); }
    to   { transform: rotate(360deg); }
  }
  @keyframes logo-ring-spin-rev {
    from { transform: rotate(0deg); }
    to   { transform: rotate(-360deg); }
  }
  @keyframes logo-pulse-glow {
    0%, 100% { filter: drop-shadow(0 0 4px rgba(220,50,50,0.6)); }
    50%       { filter: drop-shadow(0 0 12px rgba(255,80,80,1)); }
  }
  .rescue-logo-wrap {
    position: relative;
    width: 52px;
    height: 52px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .rescue-logo-wrap svg.logo-main {
    animation: logo-pulse-glow 2.5s ease-in-out infinite;
  }
  .rescue-ring-outer {
    position: absolute;
    top: 0; left: 0;
    width: 52px; height: 52px;
    animation: logo-ring-spin 7s linear infinite;
  }
  .rescue-ring-inner {
    position: absolute;
    top: 4px; left: 4px;
    width: 44px; height: 44px;
    animation: logo-ring-spin-rev 4.5s linear infinite;
  }

  .role-card {
    animation: fadeSlideUp 0.6s ease forwards;
    opacity: 0;
    transition: border-color 0.4s ease, box-shadow 0.4s ease, opacity 0.4s ease;
    transform-style: preserve-3d;
  }
  .role-card:nth-child(1) { animation-delay: 0.2s; }
  .role-card:nth-child(2) { animation-delay: 0.4s; }

  .role-card:hover .card-glow {
    opacity: 1 !important;
  }
  .role-card:hover {
    border-color: rgba(0,200,255,0.6) !important;
    box-shadow: -15px 20px 35px rgba(0,0,0,0.45), inset 0 0 20px rgba(255,255,255,0.05);
  }
  .scanline {
    position: fixed;
    top: 0; left: 0; right: 0;
    height: 3px;
    background: linear-gradient(90deg, transparent, rgba(0,200,255,0.4), transparent);
    animation: scanline 6s linear infinite;
    pointer-events: none;
    z-index: 9999;
  }
  .cursor-blink {
    animation: blink 1s step-end infinite;
  }

  /* --- Theme Variables (Dark default; Light overridden cleanly below) --- */
  body[data-theme='dark-sky-breeze'] {
    --theme-accent: #00c8ff;
    --theme-accent-rgb: 0, 200, 255;
    --theme-accent-glow: rgba(0, 200, 255, 0.4);
    --theme-accent-hover: #33d6ff;
    --theme-bg: radial-gradient(ellipse at 50% 30%, #020813 0%, #000205 100%);
    --theme-card-bg: rgba(4, 12, 28, 0.85);
    --theme-text-primary: #e0eaff;
    --theme-text-secondary: rgba(160, 200, 255, 0.6);
    --theme-border: rgba(0, 200, 255, 0.25);
    --theme-border-hover: rgba(0, 200, 255, 0.55);
    --theme-success: #00ff88;
    --theme-warning: #ffb800;
    --theme-danger: #ff4444;
  }

  /* --- Global Reset & Overrides --- */
  body, .app-root {
    background: var(--theme-bg) !important;
    color: var(--theme-text-primary) !important;
    transition: background 0.3s ease, color 0.3s ease;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }

  /* Outer page backdrop containers (never override custom UI widgets or full-viewport map panes) */
  div[style*="radial-gradient" i]:not(.rl-custom-ui):not(.rl-custom-ui *),
  .app-root > div[style*="min-height: 100vh" i] {
    background: var(--theme-bg) !important;
  }

  /* Remove blurry text-shadows in light mode to make text clean and readable */
  [data-theme^='light'] div:not(.rl-custom-ui):not(.rl-custom-ui *),
  [data-theme^='light'] h1:not(.rl-custom-ui *),
  [data-theme^='light'] h2:not(.rl-custom-ui *),
  [data-theme^='light'] h3:not(.rl-custom-ui *),
  [data-theme^='light'] h4:not(.rl-custom-ui *),
  [data-theme^='light'] h5:not(.rl-custom-ui *),
  [data-theme^='light'] h6:not(.rl-custom-ui *),
  [data-theme^='light'] p:not(.rl-custom-ui *),
  [data-theme^='light'] span:not(.rl-custom-ui *),
  [data-theme^='light'] label:not(.rl-custom-ui *) {
    text-shadow: none !important;
  }

  /* Card Background & Border Overrides */
  *[style*="rgba(5, 15, 40" i],
  *[style*="rgba(5,15,40" i],
  *[style*="rgba(5, 20, 45" i],
  *[style*="rgba(5,20,45" i],
  *[style*="rgba(10, 22, 48" i],
  *[style*="rgba(10,22,48" i],
  *[style*="rgba(3, 10, 28" i],
  *[style*="rgba(3,10,28" i],
  *[style*="rgba(3, 8, 22" i],
  *[style*="rgba(3,8,22" i],
  *[style*="#050a1e" i],
  *[style*="#020611" i],
  *[style*="#010512" i],
  *[style*="#0a1526" i],
  *[style*="rgba(10, 20, 45" i],
  *[style*="rgba(10,20,45" i],
  *[style*="#0a1e3a" i],
  *[style*="#050d1a" i],
  .rl-card {
    background: var(--theme-card-bg) !important;
    border: 1px solid var(--theme-border) !important;
    color: var(--theme-text-primary) !important;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.15) !important;
    border-radius: 12px !important;
    backdrop-filter: blur(12px) !important;
    transition: all 0.3s ease !important;
  }

  .rl-card:hover {
    border-color: var(--theme-accent) !important;
    box-shadow: 0 10px 30px var(--theme-accent-glow) !important;
  }

  /* Inputs, Textareas, Selects (preserve custom UI inputs like OTP and SearchExpand) */
  input:not(.rl-custom-ui):not(.rl-custom-ui *):not([type="checkbox"]):not([type="radio"]):not([type="range"]),
  textarea:not(.rl-custom-ui):not(.rl-custom-ui *),
  select:not(.rl-custom-ui):not(.rl-custom-ui *),
  .rl-input {
    background: var(--theme-card-bg) !important;
    border: 1.5px solid var(--theme-border) !important;
    color: var(--theme-text-primary) !important;
    border-radius: 6px !important;
    padding: 10px 14px !important;
    font-size: 14px !important;
    outline: none !important;
    box-sizing: border-box !important;
    transition: all 0.2s ease !important;
  }
  input:not(.rl-custom-ui):not(.rl-custom-ui *):focus,
  textarea:not(.rl-custom-ui):not(.rl-custom-ui *):focus,
  select:not(.rl-custom-ui):not(.rl-custom-ui *):focus,
  .rl-input:focus {
    border-color: var(--theme-accent) !important;
    box-shadow: 0 0 0 3px var(--theme-accent-glow) !important;
  }

  /* Heading Elements (preserve standalone components inside .rl-custom-ui) */
  h1:not(.rl-custom-ui *),
  h2:not(.rl-custom-ui *),
  h3:not(.rl-custom-ui *),
  h4:not(.rl-custom-ui *),
  h5:not(.rl-custom-ui *),
  h6:not(.rl-custom-ui *) {
    color: var(--theme-text-primary) !important;
    font-family: 'Orbitron', 'Rajdhani', sans-serif !important;
  }

  /* Color redirections ONLY when inline style sets color (never when border/bg contains RGB) */
  [style*="color:" i][style*="0, 200, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  [style*="color:" i][style*="0,200,255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  [style*="color:" i][style*="0, 114, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *) {
    color: var(--theme-accent) !important;
  }

  [style*="color:" i][style*="255, 255, 255)"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  [style*="color:" i][style*="224, 234, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  [style*="color:" i][style*="224,234,255"]:not(.rl-custom-ui):not(.rl-custom-ui *) {
    color: var(--theme-text-primary) !important;
  }

  [style*="color:" i][style*="160, 200, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  [style*="color:" i][style*="160,200,255"]:not(.rl-custom-ui):not(.rl-custom-ui *) {
    color: var(--theme-text-secondary) !important;
  }

  [style*="color:" i][style*="0, 255, 136"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  [style*="color:" i][style*="0,255,136"]:not(.rl-custom-ui):not(.rl-custom-ui *) {
    color: var(--theme-success) !important;
  }
  [style*="color:" i][style*="255, 184, 0"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  [style*="color:" i][style*="255,184,0"]:not(.rl-custom-ui):not(.rl-custom-ui *) {
    color: var(--theme-warning) !important;
  }
  [style*="color:" i][style*="255, 68, 68"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  [style*="color:" i][style*="255,68,68"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  [style*="color:" i][style*="255, 51, 51"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  [style*="color:" i][style*="255,51,51"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  [style*="color:" i][style*="255, 30, 30"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  [style*="color:" i][style*="255,30,30"]:not(.rl-custom-ui):not(.rl-custom-ui *) {
    color: var(--theme-danger) !important;
  }

  /* --- Premium & Official Buttons (zero-specificity :where fallback so dedicated classes always win) --- */
  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not(.rl-link-btn):not(.rl-toggle-pill):not(.theme-switcher-btn):not([style*="background: none" i]):not([style*="background: transparent" i][style*="border: none" i])), .rl-btn-primary, .rl-btn-secondary {
    font-family: 'Orbitron', 'Rajdhani', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
    font-weight: 700 !important;
    text-transform: uppercase !important;
    letter-spacing: 0.05em !important;
    border-radius: 6px !important;
    padding: 10px 20px !important;
    font-size: 11px !important;
    cursor: pointer !important;
    transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1) !important;
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    gap: 8px !important;
    box-sizing: border-box !important;
    min-height: 38px !important;
    vertical-align: middle !important;
  }

  /* Compact icon buttons (close X, password eye, hamburger, stepper +/-) & text link buttons */
  .rl-icon-btn,
  button:where([style*="background: none" i]:not(.rl-custom-ui)),
  button:where([style*="background: transparent" i][style*="border: none" i]:not(.rl-custom-ui)) {
    background: transparent !important;
    border: none !important;
    box-shadow: none !important;
    min-height: auto !important;
    padding: 4px 8px !important;
    border-radius: 6px !important;
    text-transform: none !important;
    letter-spacing: normal !important;
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    line-height: 1 !important;
    transition: background 0.15s ease, color 0.15s ease, opacity 0.15s ease !important;
  }
  .rl-icon-btn:hover:not(:disabled),
  button:where([style*="background: none" i]:not(.rl-custom-ui)):hover:not(:disabled),
  button:where([style*="background: transparent" i][style*="border: none" i]:not(.rl-custom-ui)):hover:not(:disabled) {
    background: rgba(var(--theme-accent-rgb, 0, 200, 255), 0.12) !important;
    transform: none !important;
    box-shadow: none !important;
  }

  .rl-link-btn {
    background: transparent !important;
    border: none !important;
    box-shadow: none !important;
    min-height: auto !important;
    padding: 4px 6px !important;
    text-transform: none !important;
    letter-spacing: 0.02em !important;
    color: var(--theme-accent) !important;
    text-decoration: underline !important;
    text-underline-offset: 3px !important;
    cursor: pointer !important;
  }
  .rl-link-btn:hover:not(:disabled) {
    background: transparent !important;
    opacity: 0.85 !important;
    transform: none !important;
    box-shadow: none !important;
  }

  .rl-toggle-pill {
    min-height: 0 !important;
    padding: 0 2px !important;
    border-radius: 999px !important;
    box-shadow: none !important;
  }

  .rl-faceid-btn {
    width: 100%;
    min-height: 42px;
    padding: 10px 16px;
    border-radius: 8px;
    background: rgba(15, 23, 42, 0.85);
    border: 1px solid rgba(56, 189, 248, 0.35);
    color: #e2e8f0;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    font-size: 13px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    cursor: pointer;
    transition: background 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease, transform 0.15s ease;
  }
  .rl-faceid-btn:hover:not(:disabled) {
    background: rgba(30, 41, 59, 0.95);
    border-color: #22c55e;
    box-shadow: 0 0 16px rgba(34, 197, 94, 0.22);
    transform: translateY(-1px);
  }
  body[data-theme='light-sky-breeze'] .rl-faceid-btn {
    background: #ffffff !important;
    border: 1.5px solid #cbd5e1 !important;
    color: #0f172a !important;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06) !important;
  }
  body[data-theme='light-sky-breeze'] .rl-faceid-btn:hover:not(:disabled) {
    background: #f8fafc !important;
    border-color: #16a34a !important;
    color: #0f172a !important;
    box-shadow: 0 4px 12px rgba(22, 163, 74, 0.14) !important;
  }

  /* SOS Button override — must grow to fit content */
  button.sos-emergency-btn {
    height: auto !important;
    min-height: 70px !important;
    padding: 18px 20px !important;
    display: flex !important;
    align-items: center !important;
    justify-content: center !important;
    text-transform: none !important;
    background: linear-gradient(135deg, rgba(255,30,30,0.28), rgba(180,0,0,0.22)) !important;
    border: 2px solid #ff2222 !important;
    box-shadow: 0 0 20px rgba(255,30,30,0.3) !important;
  }

  /* Primary Button (Gradient background using active Accent theme color) */
  .rl-btn-primary,
  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not(.rl-link-btn):not(.rl-toggle-pill):not(.theme-switcher-btn)[style*="linear-gradient" i]:not(.sos-emergency-btn):not([style*="#ff" i]):not([style*="#dc2626" i]):not([style*="red" i]):not([style*="255, 68, 68"]):not([style*="255, 30, 30"])),
  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not(.rl-link-btn):not(.rl-toggle-pill):not(.theme-switcher-btn)[style*="0, 200, 255"]:not(.sos-emergency-btn):not([style*="background: none" i]):not([style*="background: transparent" i]):not([style*="rgba(0, 200, 255, 0."])),
  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not(.rl-link-btn):not(.rl-toggle-pill):not(.theme-switcher-btn)[style*="0, 255, 136"]:not(.sos-emergency-btn):not([style*="background: none" i]):not([style*="background: transparent" i]):not([style*="rgba(0, 255, 136, 0."])) {
    background: linear-gradient(135deg, var(--theme-accent) 0%, var(--theme-accent-hover) 100%) !important;
    color: #ffffff !important;
    border: none !important;
    box-shadow: 0 4px 12px var(--theme-accent-glow) !important;
  }
  .rl-btn-primary:hover,
  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not(.rl-link-btn):not(.rl-toggle-pill):not(.theme-switcher-btn)[style*="linear-gradient" i]:not(.sos-emergency-btn):not([style*="#ff" i]):not([style*="#dc2626" i]):not([style*="red" i])):hover:not(:disabled) {
    transform: translateY(-1px) scale(1.02) !important;
    box-shadow: 0 6px 18px var(--theme-accent-glow) !important;
    filter: brightness(1.1) !important;
  }

  /* Secondary Button (Bordered theme accent — preserves custom color chips/tabs & icon/link/toggle controls) */
  .rl-btn-secondary,
  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not(.rl-link-btn):not(.rl-toggle-pill):not(.sos-emergency-btn):not(.theme-switcher-btn):not([style*="background: none" i]):not([style*="background: transparent" i][style*="border: none" i]):not([style*="linear-gradient" i]):not([style*="red" i]):not([style*="255, 68, 68"]):not([style*="255, 51, 51"]):not([style*="220, 38, 38"]):not([style*="255, 107, 53"]):not([style*="255, 184, 0"]):not([style*="220, 30, 30"]):not([style*="background: rgb(0, 200, 255)"]):not([style*="rgba(0, 200, 255, 0."]):not([style*="rgba(0, 255, 136, 0."])) {
    background: var(--theme-card-bg) !important;
    color: var(--theme-accent) !important;
    border: 1.5px solid var(--theme-accent) !important;
    box-shadow: none !important;
  }
  .rl-btn-secondary:hover,
  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not(.rl-link-btn):not(.rl-toggle-pill):not(.theme-switcher-btn):not([style*="background: none" i]):not([style*="background: transparent" i][style*="border: none" i]):not([style*="linear-gradient" i]):not([style*="red" i]):not([style*="255, 68, 68"]):not([style*="255, 51, 51"]):not([style*="220, 38, 38"])):hover:not(:disabled) {
    background: var(--theme-accent) !important;
    color: #ffffff !important;
    transform: translateY(-1px) scale(1.02) !important;
    box-shadow: 0 4px 12px var(--theme-accent-glow) !important;
  }

  /* Danger Buttons (solid/primary danger buttons, NOT transparent close icons or tinted status pills) */
  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not([style*="background: none" i]):not([style*="background: transparent" i]):not([style*="220, 30, 30, 0."])[style*="red" i]),
  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not([style*="background: none" i]):not([style*="background: transparent" i]):not([style*="255, 68, 68, 0."])[style*="255, 68, 68"]:not([style*="background: rgba(255, 40, 40"])),
  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not([style*="background: none" i]):not([style*="background: transparent" i])[style*="255, 51, 51"]),
  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not([style*="background: none" i]):not([style*="background: transparent" i])[style*="220, 38, 38"]) {
    background: linear-gradient(135deg, var(--theme-danger) 0%, #bd2130 100%) !important;
    color: #ffffff !important;
    border: none !important;
    box-shadow: 0 4px 12px rgba(239, 68, 68, 0.2) !important;
  }
  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not([style*="background: none" i]):not([style*="background: transparent" i]):not([style*="220, 30, 30, 0."])[style*="red" i]):hover:not(:disabled),
  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not([style*="background: none" i]):not([style*="background: transparent" i]):not([style*="255, 68, 68, 0."])[style*="255, 68, 68"]:not([style*="background: rgba(255, 40, 40"])):hover:not(:disabled),
  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not([style*="background: none" i]):not([style*="background: transparent" i])[style*="255, 51, 51"]):hover:not(:disabled),
  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not([style*="background: none" i]):not([style*="background: transparent" i])[style*="220, 38, 38"]):hover:not(:disabled) {
    transform: translateY(-1px) scale(1.02) !important;
    box-shadow: 0 6px 18px rgba(239, 68, 68, 0.4) !important;
    filter: brightness(1.1) !important;
  }

  button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not(.rl-link-btn):not(.theme-switcher-btn)):active {
    transform: translateY(1px) scale(0.98) !important;
  }
  button:disabled {
    opacity: 0.55 !important;
    cursor: not-allowed !important;
    transform: none !important;
    box-shadow: none !important;
  }

  /* --- Global Action Bar UI Alignments & Fit --- */
  .global-buttons-container {
    position: fixed;
    top: 14px;
    right: 25px;
    z-index: 11000;
    display: flex;
    gap: 12px;
    align-items: center;
    background: var(--theme-card-bg);
    padding: 6px 14px;
    border-radius: 30px;
    border: 1px solid var(--theme-border);
    box-shadow: 0 4px 20px rgba(0,0,0,0.15);
  }

  @media (max-width: 768px) {
    .global-buttons-container {
      top: 10px !important;
      right: 10px !important;
      padding: 4px 8px !important;
      gap: 6px !important;
      flex-wrap: wrap !important;
      max-width: calc(100vw - 20px) !important;
      justify-content: flex-end !important;
    }
    .global-buttons-container button {
      padding: 6px 10px !important;
      font-size: 10px !important;
      height: 30px !important;
    }
    .global-btn-label { display: none !important; }
  }

  @media (max-width: 380px) {
    .global-buttons-container {
      gap: 4px !important;
      padding: 3px 6px !important;
    }
    .global-buttons-container button {
      padding: 5px 8px !important;
      font-size: 9px !important;
      height: 26px !important;
    }
  }

  /* When the emergency broadcast banner is showing, it wraps to 2 lines on
     narrow screens and grows taller — push the action bar down further so
     it never sits underneath the banner. */
  @media (max-width: 640px) {
    .global-buttons-container.gb-banner-active {
      top: 96px !important;
    }
  }
  @media (max-width: 380px) {
    .global-buttons-container.gb-banner-active {
      top: 110px !important;
    }
  }

  /* --- Page headers (Landing / Ambulance / Hospital portals) --- */
  .rl-page-header {
    flex-wrap: wrap;
    row-gap: 10px;
  }
  @media (max-width: 640px) {
    .rl-page-header {
      padding: 14px 16px !important;
    }
    .rl-page-header-right {
      text-align: left !important;
      width: 100%;
      display: flex !important;
      justify-content: flex-start !important;
    }
  }

  /* --- Two-button action rows collapse to stacked on narrow screens --- */
  .rl-two-btn-row {
    flex-wrap: wrap;
  }
  @media (max-width: 480px) {
    .rl-two-btn-row {
      flex-direction: column !important;
    }
    .rl-two-btn-row > button {
      width: 100% !important;
    }
  }

  /* --- Emergency broadcast banner: keep readable and non-overlapping on mobile --- */
  @media (max-width: 640px) {
    .rl-emergency-banner {
      flex-wrap: wrap !important;
      padding: 10px 14px !important;
    }
    .rl-emergency-banner button {
      margin-left: auto;
    }
  }

  /* --- Theme switcher: keep clear of screen edges on small phones --- */
  @media (max-width: 480px) {
    .theme-switcher-container {
      bottom: 14px !important;
      left: 14px !important;
    }
  }

  /* --- Role select & gateway cards: never overflow the viewport --- */
  @media (max-width: 480px) {
    .role-card {
      width: 100% !important;
      max-width: 320px !important;
    }
    .rl-gateway-card {
      width: 100% !important;
      max-width: 320px !important;
    }
    .rl-directory-panel {
      min-width: 0 !important;
      width: 100% !important;
    }
  }

  button.theme-switcher-btn,
  .theme-switcher-btn {
    background: var(--theme-card-bg) !important;
    border: 1.5px solid var(--theme-border) !important;
    box-shadow: 0 4px 12px rgba(0,0,0,0.3) !important;
    width: 38px !important;
    height: 38px !important;
    min-height: 38px !important;
    padding: 0 !important;
    border-radius: 50% !important;
    color: var(--theme-accent) !important;
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    cursor: pointer !important;
    transform: none !important;
    box-sizing: border-box !important;
    transition: border-color 0.2s ease, box-shadow 0.2s ease, background 0.2s ease !important;
  }
  .theme-switcher-btn svg {
    width: 18px !important;
    height: 18px !important;
    min-width: 18px !important;
    min-height: 18px !important;
    display: block !important;
    flex-shrink: 0 !important;
    stroke: currentColor !important;
  }
  .theme-switcher-btn:hover {
    border-color: var(--theme-accent) !important;
    box-shadow: 0 4px 16px var(--theme-accent-glow) !important;
    transform: scale(1.05) !important;
  }
  [data-theme^='light'] .theme-switcher-btn:hover {
    background: rgba(0, 0, 0, 0.05) !important;
  }

  /* ═══════════════════════════════════════════════════════════════════
     PLAIN OFFICIAL WHITE LIGHT THEME (body[data-theme='light-sky-breeze'])
     Matches Chromium serialized rgb(...) / rgba(...) and hex tokens.
     Clean white surfaces (#ffffff / #f8fafc), slate ink (#0f172a / #475569),
     neutral #e2e8f0 borders, official #1d4ed8 primary accent, zero blue wash.
     ═══════════════════════════════════════════════════════════════════ */
  body[data-theme='light-sky-breeze'] {
    --theme-accent: #1d4ed8;
    --theme-accent-rgb: 29, 78, 216;
    --theme-accent-glow: rgba(29, 78, 216, 0.14);
    --theme-accent-hover: #1e40af;
    --theme-bg: #f8fafc;
    --theme-card-bg: #ffffff;
    --theme-text-primary: #0f172a;
    --theme-text-secondary: #475569;
    --theme-border: #e2e8f0;
    --theme-border-hover: #cbd5e1;
    --theme-success: #15803d;
    --theme-warning: #b45309;
    --theme-danger: #dc2626;
    background: #f8fafc !important;
    background-image: none !important;
    color: #0f172a !important;
  }

  body[data-theme='light-sky-breeze'] .scanline {
    display: none !important;
  }

  body[data-theme='light-sky-breeze'] canvas.rl-particle-canvas {
    opacity: 0.05 !important;
  }

  /* Clean white headers & navigation bars (preserve custom color badges & primary buttons) */
  body[data-theme='light-sky-breeze'] header,
  body[data-theme='light-sky-breeze'] header[style],
  body[data-theme='light-sky-breeze'] .header-container,
  body[data-theme='light-sky-breeze'] div[style*="min-height: 70" i],
  body[data-theme='light-sky-breeze'] div[style*="min-height: 60" i],
  body[data-theme='light-sky-breeze'] div[style*="min-height: 64" i],
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="5, 20, 10"],
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="3, 10, 24"] {
    background: #ffffff !important;
    color: #0f172a !important;
    border-bottom: 1px solid #e2e8f0 !important;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06) !important;
  }

  body[data-theme='light-sky-breeze'] header :not(button):not(a):not([style*="color:" i]),
  body[data-theme='light-sky-breeze'] .header-container :not(button):not(a):not([style*="color:" i]) {
    color: #0f172a !important;
  }

  /* Outer shell & radial backdrop normalization (covers hex & rgb()) */
  body[data-theme='light-sky-breeze'] .warroom-shell,
  body[data-theme='light-sky-breeze'] div[style*="radial-gradient" i]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="2, 6, 17"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="3, 8, 18"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="5, 10, 30"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="5, 10, 20"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="5, 13, 26"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="2, 8, 18"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="2, 8, 20"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="1, 5, 18"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="2, 4, 11"]:not(.rl-custom-ui):not(.rl-oscilloscope-screen),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="2, 5, 15"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="4, 8, 20"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="4, 11, 24"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="4, 12, 28"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="4, 13, 26"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="3, 21, 38"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="5, 16, 37"]:not(.rl-custom-ui) {
    background: #f8fafc !important;
    background-image: none !important;
    color: #0f172a !important;
  }

  /* Sidebars & dropdown menus */
  body[data-theme='light-sky-breeze'] .sidebar,
  body[data-theme='light-sky-breeze'] .sidebar-container,
  body[data-theme='light-sky-breeze'] .ud-mobile-dropdown {
    background: #ffffff !important;
    border-color: #e2e8f0 !important;
    color: #0f172a !important;
  }
  body[data-theme='light-sky-breeze'] .sidebar-item {
    background: transparent !important;
    color: #475569 !important;
    border-color: transparent !important;
  }
  body[data-theme='light-sky-breeze'] .sidebar-item:hover {
    background: #f1f5f9 !important;
    color: #0f172a !important;
  }
  body[data-theme='light-sky-breeze'] .sidebar-item.active {
    background: #eff6ff !important;
    color: #1d4ed8 !important;
    border-left: 3px solid #1d4ed8 !important;
  }

  /* Dark cards / panels / modals / tables -> Pure crisp white */
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="5, 15, 40"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="5, 10, 28"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="5, 10, 25"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="5, 13, 28"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="5, 15, 35"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="5, 20, 40"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="5, 20, 45"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="5, 20, 50"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="6, 12, 28"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="7, 20, 38"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="7, 20, 46"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="7, 21, 46"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="7, 22, 44"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="8, 18, 42"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="8, 20, 42"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="8, 22, 43"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="9, 13, 26"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="9, 24, 48"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="10, 20, 40"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="10, 21, 38"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="10, 22, 48"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="10, 25, 60"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="10, 28, 54"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="10, 30, 58"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="11, 19, 43"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="11, 20, 38"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="12, 20, 40"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="12, 32, 59"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="15, 35, 75"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="10, 0, 20"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="12, 10, 30"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="15, 8, 4"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="25, 10, 5"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="25, 5, 5"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="0, 3, 12"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="0, 5, 15"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="0, 5, 20"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="0, 10, 20"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="0, 10, 30"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="0, 10, 35"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="0, 12, 24"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="2, 6, 18"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="2, 6, 20"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="2, 8, 22"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="2, 8, 25"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="3, 8, 20"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="3, 8, 22"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="3, 10, 24"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="3, 10, 25"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="3, 10, 28"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="4, 10, 24"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="4, 13, 26"]:not(.rl-custom-ui),
  body[data-theme='light-sky-breeze'] .rl-card,
  body[data-theme='light-sky-breeze'] .role-card,
  body[data-theme='light-sky-breeze'] .rl-gateway-card,
  body[data-theme='light-sky-breeze'] .rl-directory-panel,
  body[data-theme='light-sky-breeze'] table,
  body[data-theme='light-sky-breeze'] form:not(.rl-custom-ui):not(.rl-custom-ui *) {
    background: #ffffff !important;
    background-image: none !important;
    color: #0f172a !important;
    border-color: #e2e8f0 !important;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06) !important;
  }

  /* Subtle nested containers / cyan-wash boxes / dark translucent pills -> Clean off-white */
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="0, 0, 0, 0."]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="255, 255, 255, 0.0"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="160, 200, 255, 0.0"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="0, 200, 255, 0."]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="0, 100, 255, 0."]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] tr[style*="background" i][style*="0, 200, 255"],
  body[data-theme='light-sky-breeze'] tr[style*="background" i][style*="255, 255, 255"] {
    background: #f8fafc !important;
    border-color: #e2e8f0 !important;
  }

  /* Soft status container washes (green / amber / red) */
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="0, 255, 136, 0."]:not(.rl-custom-ui):not(.rl-custom-ui *) {
    background: #f0fdf4 !important;
    border-color: #bbf7d0 !important;
  }
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="255, 184, 0, 0."]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="255, 180, 0, 0."]:not(.rl-custom-ui):not(.rl-custom-ui *) {
    background: #fffbeb !important;
    border-color: #fde68a !important;
  }
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="255, 30, 30, 0."]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="255, 40, 40, 0."]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="255, 50, 50, 0."]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="255, 51, 51, 0."]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="255, 68, 68, 0."]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] div[style*="background" i][style*="220, 30, 30, 0."]:not(.rl-custom-ui):not(.rl-custom-ui *) {
    background: #fef2f2 !important;
    border-color: #fecaca !important;
  }

  /* Modal overlay backdrop (only fixed full-viewport containers) */
  body[data-theme='light-sky-breeze'] div[style*="position: fixed" i][style*="0, 0, 0, 0."],
  body[data-theme='light-sky-breeze'] div[style*="position: fixed" i][style*="5, 13, 26"],
  body[data-theme='light-sky-breeze'] div[style*="position: fixed" i][style*="0, 10, 30"],
  body[data-theme='light-sky-breeze'] div[style*="position: fixed" i][style*="0, 5, 15"],
  body[data-theme='light-sky-breeze'] div[style*="position: fixed" i][style*="0, 5, 20"] {
    background: rgba(15, 23, 42, 0.45) !important;
  }

  /* Pale / cyan / ice inline text normalization (matches Chromium rgb()/rgba()) */
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="224, 234, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="224, 229, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="224, 247, 252"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="234, 244, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="230, 255, 242"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="207, 232, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="203, 213, 225"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color: rgb(255, 255, 255)" i]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *) {
    color: #0f172a !important;
  }

  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="160, 200, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="160, 196, 214"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="142, 168, 186"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="125, 207, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="180, 210, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="180, 215, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="180, 220, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="190, 220, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="200, 240, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="210, 230, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="220, 230, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="220, 235, 255"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="255, 255, 255, 0."]:not(.rl-custom-ui):not(.rl-custom-ui *) {
    color: #475569 !important;
  }

  /* Neon cyan / green / amber / pale red inline colors -> crisp high-contrast official palette */
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="0, 200, 255"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="0, 229, 255"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *) {
    color: #1d4ed8 !important;
  }
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="0, 255, 136"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="0, 255, 102"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="184, 247, 212"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="136, 255, 136"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *) {
    color: #15803d !important;
  }
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="255, 184, 0"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="255, 170, 0"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="255, 204, 68"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="255, 234, 0"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *) {
    color: #b45309 !important;
  }
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="255, 136, 136"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="255, 184, 184"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="255, 204, 204"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="255, 102, 102"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="255, 68, 68"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="255, 51, 51"]:not(button):not(.rl-custom-ui):not(.rl-custom-ui *) {
    color: #dc2626 !important;
  }

  /* Clear hero title text-shadow glow on crisp white background */
  body[data-theme='light-sky-breeze'] h1[style*="text-shadow" i]:not(.rl-custom-ui *) {
    text-shadow: none !important;
    color: #0f172a !important;
  }

  /* Crisp official form controls */
  body[data-theme='light-sky-breeze'] input:not(.rl-custom-ui):not(.rl-custom-ui *):not([type="checkbox"]):not([type="radio"]):not([type="range"]),
  body[data-theme='light-sky-breeze'] select:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] textarea:not(.rl-custom-ui):not(.rl-custom-ui *) {
    background: #ffffff !important;
    color: #0f172a !important;
    border: 1px solid #cbd5e1 !important;
    box-shadow: none !important;
  }
  body[data-theme='light-sky-breeze'] input::placeholder,
  body[data-theme='light-sky-breeze'] textarea::placeholder {
    color: #94a3b8 !important;
  }

  /* Subtle gray inline text in Light Mode */
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="170, 170, 170"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="153, 153, 153"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="136, 136, 136"]:not(.rl-custom-ui):not(.rl-custom-ui *),
  body[data-theme='light-sky-breeze'] [style*="color:" i][style*="204, 204, 204"]:not(.rl-custom-ui):not(.rl-custom-ui *) {
    color: #475569 !important;
  }

  /* Secondary / neutral buttons & tabs in light mode (zero-specificity :where fallback) */
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not(.rl-link-btn):not(.rl-toggle-pill):not(.rl-btn-primary):not(.sos-emergency-btn):not(.theme-switcher-btn):not([style*="background: none" i]):not([style*="background: transparent" i][style*="border: none" i]):not([style*="linear-gradient" i]):not([style*="red" i]):not([style*="255, 68, 68"]):not([style*="255, 51, 51"]):not([style*="220, 38, 38"]):not([style*="220, 30, 30"]):not([style*="255, 40, 40"]):not([style*="255, 184, 0"]):not([style*="0, 200, 255"]):not([style*="0, 255, 136"]):not([style*="167, 139, 250"]):not([style*="128, 80, 255"])) {
    background: #ffffff !important;
    color: #0f172a !important;
    border-color: #cbd5e1 !important;
  }
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not(.rl-link-btn):not(.rl-toggle-pill):not(.rl-btn-primary):not(.sos-emergency-btn):not(.theme-switcher-btn):not([style*="background: none" i]):not([style*="background: transparent" i][style*="border: none" i]):not([style*="linear-gradient" i]):not([style*="red" i]):not([style*="255, 68, 68"]):not([style*="255, 51, 51"]):not([style*="220, 38, 38"])):hover:not(:disabled) {
    background: #f1f5f9 !important;
    color: #1d4ed8 !important;
    border-color: #93c5fd !important;
    box-shadow: 0 2px 6px rgba(15, 23, 42, 0.08) !important;
  }

  /* Icon & text-link buttons stay borderless and crisp in light mode */
  body[data-theme='light-sky-breeze'] .rl-icon-btn,
  body[data-theme='light-sky-breeze'] button:where([style*="background: none" i]:not(.rl-custom-ui)),
  body[data-theme='light-sky-breeze'] button:where([style*="background: transparent" i][style*="border: none" i]:not(.rl-custom-ui)) {
    background: transparent !important;
    border: none !important;
    color: #334155 !important;
    box-shadow: none !important;
  }
  body[data-theme='light-sky-breeze'] .rl-icon-btn[style*="255, 68, 68"],
  body[data-theme='light-sky-breeze'] button:where([style*="background: none" i][style*="255, 68, 68"]) {
    color: #dc2626 !important;
  }
  body[data-theme='light-sky-breeze'] .rl-link-btn {
    background: transparent !important;
    border: none !important;
    color: #1d4ed8 !important;
    box-shadow: none !important;
  }

  /* Active / Tinted Cyan, Green, Amber, Red, Purple Tabs & Pill Buttons in Light Mode */
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn)[style*="rgba(0, 200, 255, 0."]),
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn)[style*="rgba(0, 100, 255, 0."]),
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn)[style*="background: transparent" i][style*="0, 200, 255"]) {
    background: #eff6ff !important;
    color: #1d4ed8 !important;
    border-color: #1d4ed8 !important;
  }
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn)[style*="rgba(0, 255, 136, 0."]),
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn)[style*="background: transparent" i][style*="0, 255, 136"]) {
    background: #ecfdf5 !important;
    color: #15803d !important;
    border-color: #16a34a !important;
  }
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn)[style*="255, 184, 0"]),
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn)[style*="255, 180, 0"]) {
    background: #fffbeb !important;
    color: #b45309 !important;
    border-color: #d97706 !important;
  }
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn)[style*="rgba(220, 30, 30, 0."]),
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn)[style*="rgba(255, 40, 40, 0."]),
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn)[style*="rgba(255, 68, 68, 0."]) {
    background: #fef2f2 !important;
    color: #dc2626 !important;
    border-color: #dc2626 !important;
  }
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn)[style*="167, 139, 250"]),
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn)[style*="128, 80, 255"]) {
    background: #f5f3ff !important;
    color: #6d28d9 !important;
    border-color: #7c3aed !important;
  }

  /* TabPillGlide Light Mode Track & Pill */
  body[data-theme='light-sky-breeze'] .rl-tab-pill-glide {
    background: #f1f5f9 !important;
    border-color: #e2e8f0 !important;
  }
  body[data-theme='light-sky-breeze'] .rl-tab-pill-glide .rl-tab-pill-indicator {
    background: #ffffff !important;
    border: 1px solid #cbd5e1 !important;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08) !important;
  }

  /* Solid primary & danger buttons keep legible white text (including inside headers) */
  body[data-theme='light-sky-breeze'] .rl-btn-primary:not(.is-success),
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not(.rl-link-btn)[style*="linear-gradient" i]:not(.sos-emergency-btn):not([style*="red" i]):not([style*="255, 30, 30"]):not([style*="255, 68, 68"]):not([style*="255, 51, 51"]):not([style*="220, 38, 38"]):not([style*="#ff" i])) {
    background: #1d4ed8 !important;
    color: #ffffff !important;
    border-color: #1d4ed8 !important;
    box-shadow: 0 2px 6px rgba(29, 78, 216, 0.25) !important;
  }
  body[data-theme='light-sky-breeze'] .rl-btn-progress.is-success {
    background: #dcfce7 !important;
    color: #15803d !important;
    border: 1px solid #16a34a !important;
    box-shadow: none !important;
  }
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not(.rl-link-btn):not([style*="background: none" i]):not([style*="background: transparent" i]):not([style*="220, 30, 30, 0."])[style*="red" i]),
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not(.rl-link-btn):not([style*="background: none" i]):not([style*="background: transparent" i]):not([style*="255, 68, 68, 0."])[style*="255, 68, 68"]:not([style*="background: rgba(255, 40, 40"])),
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not(.rl-link-btn):not([style*="background: none" i]):not([style*="background: transparent" i])[style*="255, 51, 51"]),
  body[data-theme='light-sky-breeze'] button:where(:not(.rl-custom-ui):not(.rl-custom-ui *):not(.rl-icon-btn):not(.rl-link-btn):not([style*="background: none" i]):not([style*="background: transparent" i])[style*="220, 38, 38"]) {
    background: #dc2626 !important;
    color: #ffffff !important;
    border-color: #dc2626 !important;
  }
  body[data-theme='light-sky-breeze'] .rl-btn-primary *,
  body[data-theme='light-sky-breeze'] button[style*="linear-gradient" i]:not([style*="255, 107, 53"]) *,
  body[data-theme='light-sky-breeze'] button.sos-emergency-btn *,
  body[data-theme='light-sky-breeze'] button.sos-emergency-btn [style*="color:" i],
  body[data-theme='light-sky-breeze'] button[style*="red" i]:not(.rl-icon-btn):not([style*="220, 30, 30, 0."]) *,
  body[data-theme='light-sky-breeze'] button[style*="255, 68, 68"]:not(.rl-icon-btn):not([style*="255, 68, 68, 0."]):not([style*="rgba(255, 40, 40"]) *,
  body[data-theme='light-sky-breeze'] button[style*="255, 51, 51"]:not(.rl-icon-btn) *,
  body[data-theme='light-sky-breeze'] button[style*="220, 38, 38"]:not(.rl-icon-btn) * {
    color: #ffffff !important;
  }

  body[data-theme='light-sky-breeze'] button.sos-emergency-btn {
    background: #dc2626 !important;
    border: 2px solid #b91c1c !important;
    color: #ffffff !important;
    box-shadow: 0 4px 14px rgba(220, 38, 38, 0.25) !important;
  }
  body[data-theme='light-sky-breeze'] button.sos-emergency-btn:hover:not(:disabled) {
    background: #b91c1c !important;
  }

  /* Map & Recharts cleanly styled for plain white light theme */
  body[data-theme='light-sky-breeze'] .dark-map-tiles {
    filter: none !important;
  }
  body[data-theme='light-sky-breeze'] .leaflet-container {
    background: #e2e8f0 !important;
  }
  body[data-theme='light-sky-breeze'] .recharts-cartesian-axis-tick-value tspan {
    fill: #475569 !important;
  }
  body[data-theme='light-sky-breeze'] .recharts-cartesian-grid line {
    stroke: #e2e8f0 !important;
  }
  body[data-theme='light-sky-breeze'] .recharts-default-tooltip {
    background: #ffffff !important;
    border: 1px solid #cbd5e1 !important;
    color: #0f172a !important;
  }

  body[data-theme='light-sky-breeze'] .theme-switcher-btn {
    background: #ffffff !important;
    color: #1d4ed8 !important;
    border: 1px solid #cbd5e1 !important;
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.1) !important;
  }
  body[data-theme='light-sky-breeze'] .theme-switcher-btn:hover {
    background: #f1f5f9 !important;
  }

  /* Specific overrides for sidebar inputs and compact action buttons */
  .sidebar button:not(.sidebar-item):not(.rl-custom-ui):not(.rl-toggle-pill) {
    padding: 0 8px !important;
    height: 28px !important;
    min-height: 28px !important;
    border-radius: 4px !important;
    width: auto !important;
    text-transform: none !important;
    letter-spacing: normal !important;
  }

  .sidebar input {
    height: 28px !important;
    box-sizing: border-box !important;
    font-size: 10px !important;
  }

`;

// Three.js-style Particle Field using Canvas API
function ParticleCanvas() {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let animId;
    const resize = () => { canvas.width = window.innerWidth; canvas.height = window.innerHeight; };
    resize();
    window.addEventListener('resize', resize);
    const particles = Array.from({ length: 70 }, () => ({
      x: Math.random() * window.innerWidth, y: Math.random() * window.innerHeight,
      vx: (Math.random() - 0.5) * 0.35, vy: (Math.random() - 0.5) * 0.35,
      size: Math.random() * 9 + 3, opacity: Math.random() * 0.35 + 0.05,
      type: Math.random() > 0.6 ? 'cross' : Math.random() > 0.5 ? 'circle' : 'dot',
      color: Math.random() > 0.55 ? '#00c8ff' : Math.random() > 0.5 ? '#ff3333' : '#00ff88'
    }));
    const drawCross = (x, y, size, color, opacity) => {
      ctx.save(); ctx.globalAlpha = opacity; ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, size * 0.18);
      ctx.beginPath(); ctx.moveTo(x - size, y); ctx.lineTo(x + size, y); ctx.moveTo(x, y - size); ctx.lineTo(x, y + size); ctx.stroke(); ctx.restore();
    };
    const animate = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      particles.forEach(p => {
        p.x += p.vx; p.y += p.vy;
        if (p.x < -20) p.x = canvas.width + 20; if (p.x > canvas.width + 20) p.x = -20;
        if (p.y < -20) p.y = canvas.height + 20; if (p.y > canvas.height + 20) p.y = -20;
        if (p.type === 'cross') drawCross(p.x, p.y, p.size, p.color, p.opacity);
        else if (p.type === 'circle') { ctx.save(); ctx.globalAlpha = p.opacity; ctx.strokeStyle = p.color; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
        else { ctx.save(); ctx.globalAlpha = p.opacity; ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 0.3, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
      });
      animId = requestAnimationFrame(animate);
    };
    animate();
    return () => { cancelAnimationFrame(animId); window.removeEventListener('resize', resize); };
  }, []);
  return <canvas ref={canvasRef} className="rl-particle-canvas" style={{ position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none' }} />;
}

/* ─── Role Selector Screen ──────────────────────────────────────────────── */
function RoleSelector({ onSelect }) {
  const [typed, setTyped] = useState('');
  const full = 'RESCUELINK EMERGENCY CARE SYSTEM v2.0';



  useEffect(() => {
    let i = 0;
    const t = setInterval(() => {
      setTyped(full.slice(0, ++i));
      if (i >= full.length) clearInterval(t);
    }, 40);
    return () => clearInterval(t);
  }, []);

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      background: 'radial-gradient(ellipse at 50% 30%, #0a1e3a 0%, #050d1a 70%)',
      fontFamily: "'Rajdhani', sans-serif", padding: '20px',
      position: 'relative', overflow: 'hidden',
    }}>
      <style>{styles}</style>
      <ParticleCanvas />
      <div className="scanline" />

      {/* Grid overlay */}
      <div style={{
        position: 'absolute', inset: 0, opacity: 0.06, pointerEvents: 'none',
        backgroundImage: 'linear-gradient(rgba(0,200,255,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(0,200,255,0.5) 1px, transparent 1px)',
        backgroundSize: '40px 40px',
      }} />

      {/* Top corner accents */}
      {['top-left', 'top-right', 'bottom-left', 'bottom-right'].map((corner) => (
        <div key={corner} style={{
          position: 'absolute', pointerEvents: 'none',
          top: corner.includes('top') ? 20 : 'auto',
          bottom: corner.includes('bottom') ? 20 : 'auto',
          left: corner.includes('left') ? 20 : 'auto',
          right: corner.includes('right') ? 20 : 'auto',
          width: 40, height: 40,
          borderTop: corner.includes('top') ? '2px solid rgba(0,200,255,0.4)' : 'none',
          borderBottom: corner.includes('bottom') ? '2px solid rgba(0,200,255,0.4)' : 'none',
          borderLeft: corner.includes('left') ? '2px solid rgba(0,200,255,0.4)' : 'none',
          borderRight: corner.includes('right') ? '2px solid rgba(0,200,255,0.4)' : 'none',
        }} />
      ))}

      {/* Cross/plus emblem */}
      <div style={{ position: 'relative', marginBottom: 32 }}>
        <div style={{
          width: 80, height: 80,
          border: '2px solid rgba(255,60,60,0.6)',
          borderRadius: '50%',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 0 30px rgba(255,60,60,0.3), inset 0 0 20px rgba(255,60,60,0.1)',
        }}>
          <div style={{ position: 'relative', width: 36, height: 36 }}>
            <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 8, background: 'rgba(255,60,60,0.9)', transform: 'translateY(-50%)', borderRadius: 2 }} />
            <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 8, background: 'rgba(255,60,60,0.9)', transform: 'translateX(-50%)', borderRadius: 2 }} />
          </div>
        </div>
        <div style={{
          position: 'absolute', inset: -8,
          border: '1px solid rgba(0,200,255,0.2)',
          borderRadius: '50%',
          animation: 'holo-rotate 8s linear infinite',
          borderTop: '1px solid rgba(0,200,255,0.6)',
        }} />
      </div>

      {/* Title */}
      <div style={{ textAlign: 'center', marginBottom: 12 }}>
        <h1 style={{
          fontFamily: "'Orbitron', monospace", fontSize: 'clamp(18px, 4vw, 28px)',
          fontWeight: 900, letterSpacing: '0.15em',
          color: '#00c8ff',
          textShadow: '0 0 20px rgba(0,200,255,0.6)',
        }}>
          {typed}<span className="cursor-blink" style={{ color: '#00c8ff' }}>█</span>
        </h1>
        <p style={{ color: 'rgba(160,200,255,0.5)', fontSize: 13, letterSpacing: '0.3em', marginTop: 8, fontFamily: "'Share Tech Mono'" }}>
          NATIONAL HEALTH MISSION — EMERGENCY CONNECTIVITY
        </p>
      </div>

      {/* Status bar */}
      <div style={{
        display: 'flex', gap: 24, marginBottom: 48, padding: '8px 24px',
        border: '1px solid rgba(0,200,255,0.15)', borderRadius: 4,
        background: 'rgba(0,200,255,0.03)', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center'
      }}>
        {[['SYSTEM', 'ONLINE', '#00ff88'], ['NETWORK', 'ACTIVE', '#00c8ff'], ['ALERT', 'STANDBY', '#ffb800']].map(([label, val, color]) => (
          <div key={label} style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 10, color: 'rgba(160,200,255,0.4)', letterSpacing: '0.2em', fontFamily: "'Share Tech Mono'" }}>{label}</div>
            <div style={{ fontSize: 13, color, fontWeight: 700, fontFamily: "'Share Tech Mono'", animation: 'pulse-glow 2s ease infinite' }}>{val}</div>
          </div>
        ))}
        <LanguageSwitcher compact />
      </div>

      {/* Role cards */}
      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', justifyContent: 'center' }}>
        {[
          {
            role: 'user',
            emoji: '🧍',
            title: 'USER / PATIENT',
            subtitle: 'Emergency Requester',
            desc: 'AI triage, CPR guidance, ambulance marketplace, blood network, and family tracking.',
            color: '#00ff88',
            glow: 'rgba(0,255,136,0.25)',
          },
          {
            role: 'ambulance',
            emoji: '🚑',
            title: 'AMBULANCE UNIT',
            subtitle: 'Paramedic / Field Operator',
            desc: 'Live vitals streaming, green corridor requests, accident detection, and hospital comms.',
            color: '#ff6b35',
            glow: 'rgba(255,107,53,0.25)',
          },
          {
            role: 'hospital',
            emoji: '🏥',
            title: 'HOSPITAL COMMAND',
            subtitle: 'Emergency Physician / Doctor',
            desc: 'Bed management, ER queue, blood bank, insurance pre-approval, and insurance claims.',
            color: '#00c8ff',
            glow: 'rgba(0,200,255,0.25)',
          },
          {
            role: 'admin',
            emoji: '🏛️',
            title: 'WAR ROOM',
            subtitle: 'City Administrator / Government',
            desc: 'Predictive hotspot heatmap, mass casualty management, disaster mode, resource sharing.',
            color: '#cc00ff',
            glow: 'rgba(204,0,255,0.25)',
          },
          {
            role: 'family',
            emoji: '👨‍👩‍👧',
            title: 'FAMILY TRACKER',
            subtitle: 'Patient\'s Family / Guardian',
            desc: 'Read-only real-time tracking of your loved one. View ambulance location, vitals, and hospital status.',
            color: '#ffb800',
            glow: 'rgba(255,184,0,0.25)',
          },
        ].map(({ role, emoji, title, subtitle, desc, color, glow }) => (
          <VelocityTiltCard
            key={role}
            className="role-card"
            onClick={() => onSelect(role)}
            maxTilt={7}
            style={{
              width: 280, padding: '32px 28px',
              background: 'rgba(10,22,48,0.8)',
              border: `1px solid ${color}40`,
              borderRadius: 12,
              cursor: 'pointer',
              transition: 'border-color 0.3s ease, box-shadow 0.3s ease, background-color 0.3s ease',
              position: 'relative',
              overflow: 'hidden',
              backdropFilter: 'blur(10px)',
            }}
          >
            {/* Glow */}
            <div className="card-glow" style={{
              position: 'absolute', inset: 0,
              background: `radial-gradient(circle at 50% 50%, ${glow}, transparent 70%)`,
              opacity: 0, transition: 'opacity 0.3s ease',
            }} />

            <div style={{ position: 'relative', zIndex: 1 }}>
              <div style={{ fontSize: 48, marginBottom: 16, textAlign: 'center' }}>{emoji}</div>
              <div style={{
                fontFamily: "'Orbitron'", fontSize: 14, fontWeight: 700,
                color, letterSpacing: '0.1em', textAlign: 'center', marginBottom: 4,
              }}>{title}</div>
              <div style={{ fontSize: 12, color: 'rgba(160,200,255,0.5)', textAlign: 'center', letterSpacing: '0.1em', marginBottom: 16 }}>
                {subtitle}
              </div>
              <div style={{ fontSize: 14, color: 'rgba(160,200,255,0.7)', lineHeight: 1.6, textAlign: 'center' }}>
                {desc}
              </div>

              <MagneticButton
                type="button"
                onClick={(e) => { e.stopPropagation(); onSelect(role); }}
                style={{
                  width: '100%', marginTop: 24, padding: '12px',
                  background: `linear-gradient(135deg, ${color}22, ${color}44)`,
                  border: `1px solid ${color}66`,
                  borderRadius: 6, color, fontFamily: "'Orbitron'",
                  fontSize: 12, fontWeight: 700, letterSpacing: '0.15em',
                  cursor: 'pointer', transition: 'background 0.2s, border-color 0.2s, box-shadow 0.2s',
                }}
              >
                ENTER SYSTEM →
              </MagneticButton>
            </div>
          </VelocityTiltCard>
        ))}
      </div>

      <p style={{ marginTop: 40, color: 'rgba(0,255,136,0.5)', fontSize: 13, letterSpacing: '0.2em', fontFamily: "'Orbitron'", fontWeight: 'bold', textShadow: '0 0 10px rgba(0,255,136,0.3)' }}>
        AI-POWERED EMERGENCY DISPATCH — ZERO DELAY, ZERO COMPROMISE
      </p>

    </div>
  );
}

/* ─── MFA Setup Screen Component ────────────────────────────────────────── */
function MfaSetupScreen({ setupToken, pendingApproval = false, onComplete, onCancel }) {
  const [qrCode, setQrCode] = useState('');
  const [tempSecret, setTempSecret] = useState('');
  const [code, setCode] = useState('');
  const [backupCodes, setBackupCodes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const initSetup = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(`${SERVER_URL}/api/mfa/setup`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${setupToken}`,
            'Content-Type': 'application/json'
          }
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || 'Failed to initialize MFA setup');
        }
        setQrCode(data.qrCode);
        setTempSecret(data.tempSecret);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    initSetup();
  }, [setupToken]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const response = await fetch(`${SERVER_URL}/api/mfa/enable`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${setupToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ code, tempSecret })
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to enable MFA');
      }
      setBackupCodes(data.backupCodes || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      background: 'radial-gradient(ellipse at 50% 30%, #0a1e3a 0%, #050d1a 70%)',
      fontFamily: "'Rajdhani', sans-serif", padding: '20px',
      position: 'relative', overflow: 'hidden',
    }}>
      <style>{styles}</style>
      <ParticleCanvas />
      <div className="scanline" />

      <div style={{
        position: 'absolute', inset: 0, opacity: 0.06,
        backgroundImage: 'linear-gradient(rgba(0,200,255,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(0,200,255,0.5) 1px, transparent 1px)',
        backgroundSize: '40px 40px',
      }} />

      <div style={{
        width: '100%', maxWidth: 450, padding: '40px 32px',
        background: 'rgba(10,22,48,0.85)',
        border: '1px solid rgba(0,200,255,0.3)',
        borderRadius: 12, backdropFilter: 'blur(10px)',
        zIndex: 1, boxShadow: '0 20px 50px rgba(0,0,0,0.5)'
      }}>
        <h2 style={{
          fontFamily: "'Orbitron', sans-serif", fontSize: 24,
          color: '#00c8ff', textAlign: 'center', marginBottom: 8,
          textShadow: '0 0 10px rgba(0,200,255,0.4)', letterSpacing: '0.1em'
        }}>RESCUELINK</h2>
        <p style={{
          textAlign: 'center', color: 'rgba(160,200,255,0.5)',
          fontSize: 11, letterSpacing: '0.2em', marginBottom: 24,
          fontFamily: "'Share Tech Mono'"
        }}>MFA SETUP</p>

        {error && (
          <div style={{
            padding: 12, background: 'rgba(255,50,50,0.1)',
            border: '1px solid rgba(255,50,50,0.4)', borderRadius: 6,
            color: '#ff8888', marginBottom: 20, fontSize: 13,
            textAlign: 'center', fontFamily: "'Share Tech Mono'"
          }}>{error}</div>
        )}

        {backupCodes.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div style={{ padding: 12, background: pendingApproval ? 'rgba(255,184,0,0.12)' : 'rgba(0,255,136,0.1)', border: `1px solid ${pendingApproval ? 'rgba(255,184,0,0.45)' : 'rgba(0,255,136,0.4)'}`, borderRadius: 6, color: pendingApproval ? '#ffb800' : '#00ff88', fontSize: 13, textAlign: 'center' }}>
              {pendingApproval
                ? '✅ One-time 2FA scan complete! Your registration is still awaiting War Room Admin approval.'
                : '⚠️ WARNING: Save these recovery codes somewhere safe! They will not be shown again.'}
            </div>

            <div style={{
              display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, padding: 16,
              background: '#050f28', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 6
            }}>
              {backupCodes.map((c, index) => (
                <div key={index} style={{ fontFamily: "'Share Tech Mono'", fontSize: 14, color: '#fff', textAlign: 'center', padding: '6px', background: 'rgba(255,255,255,0.02)', borderRadius: 4 }}>
                  {c}
                </div>
              ))}
            </div>

            <button
              onClick={onComplete}
              style={{
                width: '100%', padding: '14px', background: 'linear-gradient(135deg, #00c8ff22, #00c8ff44)',
                border: '1px solid #00c8ff', borderRadius: 6,
                color: '#00c8ff', fontFamily: "'Orbitron'", fontSize: 13,
                fontWeight: 700, letterSpacing: '0.15em', cursor: 'pointer'
              }}
            >
              CONTINUE TO LOGIN
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 20, alignItems: 'center' }}>
            <p style={{ color: 'rgba(160,200,255,0.8)', fontSize: 14, textAlign: 'center', lineHeight: 1.5 }}>
              Scan this with Google Authenticator, Authy, or Microsoft Authenticator, then enter the 6-digit code below.
            </p>

            {qrCode ? (
              <img src={qrCode} alt="MFA QR Code" style={{ border: '4px solid #fff', borderRadius: 8, width: 180, height: 180 }} />
            ) : (
              <div style={{ width: 180, height: 180, background: '#050f28', border: '1px dashed #00c8ff', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#00c8ff' }}>Loading QR Code...</div>
            )}

            <div style={{ width: '100%' }}>
              <FoldOtpVerification
                value={code}
                onChange={(val) => { setCode(val); if (error) setError(''); }}
                status={loading ? 'checking' : backupCodes.length > 0 ? 'success' : error ? 'error' : 'idle'}
                errorMessage={error}
                autoTriggerLength={0}
                title="Confirm 6-digit code"
                subtitle="Enter code shown in your Authenticator app"
                variant="compact"
              />
            </div>

            <div style={{ display: 'flex', gap: 12, width: '100%' }}>
              <button
                type="submit"
                disabled={loading || !qrCode}
                style={{
                  flex: 1, padding: '14px', background: 'linear-gradient(135deg, #00ff8822, #00ff8844)',
                  border: '1px solid #00ff88', borderRadius: 6,
                  color: '#00ff88', fontFamily: "'Orbitron'", fontSize: 13,
                  fontWeight: 700, letterSpacing: '0.15em', cursor: 'pointer'
                }}
              >
                {loading ? 'ENABLING...' : 'ENABLE MFA'}
              </button>
              <button
                type="button"
                onClick={onCancel}
                style={{
                  flex: 1, padding: '14px', background: 'rgba(255,255,255,0.05)',
                  border: '1px solid rgba(255,255,255,0.15)', borderRadius: 6,
                  color: 'rgba(160,200,255,0.7)', fontFamily: "'Orbitron'", fontSize: 13,
                  fontWeight: 700, letterSpacing: '0.15em', cursor: 'pointer'
                }}
              >
                CANCEL
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

async function safeFetchJson(url, options = {}, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const rawText = await res.text();
    let data = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      data = { error: rawText && !rawText.trim().startsWith('<') ? rawText.slice(0, 140) : `HTTP ${res.status} (${res.statusText || 'Unexpected server response'})` };
    }
    return { res, data };
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('Server request timed out (cloud backend may be waking up from sleep). Please wait 10-20s and retry.');
    }
    throw new Error(err.message || 'Unable to reach backend server. Please check network or server URL.');
  } finally {
    clearTimeout(timer);
  }
}

/* ─── Login & Registration Screen Component with 2FA ───────────────────── */
function LoginScreen({ defaultRole, onLoginSuccess, onMfaSetup, onMfaVerify, onClose, defaultIsRegister }) {
  const { t } = useTranslation();
  const [serverStatus, setServerStatus] = useState('checking'); // 'checking' | 'online' | 'waking' | 'offline'
  const [guestLoading, setGuestLoading] = useState(false);

  const checkServerHealth = async () => {
    setServerStatus('checking');
    const urls = [`${SERVER_URL}/api/health`, `${SERVER_URL}/health`];
    for (const u of urls) {
      try {
        const { res } = await safeFetchJson(u, { method: 'GET' }, 12000);
        if (res.ok) {
          setServerStatus('online');
          return true;
        }
      } catch {
        // try fallback URL
      }
    }
    setServerStatus('waking');
    try {
      const { res } = await safeFetchJson(`${SERVER_URL}/api/health`, { method: 'GET' }, 25000);
      if (res.ok) {
        setServerStatus('online');
        return true;
      }
    } catch {
      // handled below
    }
    setServerStatus('offline');
    return false;
  };

  useEffect(() => {
    checkServerHealth();
  }, []);
  const [isRegister, setIsRegister] = useState(() => {
    const saved = localStorage.getItem(`draft_${defaultRole}_isRegister`);
    return saved !== null ? saved === 'true' : (defaultIsRegister || false);
  });
  const [isSignupSuccess, setIsSignupSuccess] = useState(false);
  
  useEffect(() => {
    localStorage.setItem(`draft_${defaultRole}_isRegister`, isRegister);
  }, [isRegister, defaultRole]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [familyMissionInput, setFamilyMissionInput] = useState('');
  const [faceIdPhase, setFaceIdPhase] = useState(null);
  const [faceIdNote, setFaceIdNote] = useState('');
  const faceIdCancelRef = useRef(false);
  const emailInputRef = useRef(null);

  // Forgot password flow states
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [recoveryMethod, setRecoveryMethod] = useState('email');
  const [recoveryContact, setRecoveryContact] = useState('');
  const [sentOtp, setSentOtp] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  // Paramedic signup fields
  const [vehicleNo, setVehicleNo] = useState('');
  const [driverName, setDriverName] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [type, setType] = useState('BLS');
  const [ambStationName, setAmbStationName] = useState('');
  const [ambLat, setAmbLat] = useState('');
  const [ambLng, setAmbLng] = useState('');

  // Hospital signup fields
  const [hospitalName, setHospitalName] = useState('');
  const [hospitalContact, setHospitalContact] = useState('');
  const [hospAddress, setHospAddress] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [totalBeds, setTotalBeds] = useState('50');
  const [icuBeds, setIcuBeds] = useState('10');
  const [ventilators, setVentilators] = useState('5');

  // Advanced Hospital Fields
  const [licenseNumber, setLicenseNumber] = useState('');
  const [departments, setDepartments] = useState([]);
  const [bayCapacity, setBayCapacity] = useState('5');
  const [adminEmail, setAdminEmail] = useState('');

  // Advanced Ambulance Fields
  const [hospitalId, setHospitalId] = useState('');
  const [equipmentChecklist, setEquipmentChecklist] = useState([]);
  const [crewMembers, setCrewMembers] = useState('');

  // Missing & New Patient Fields
  const [abhaAddress, setAbhaAddress] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [allergies, setAllergies] = useState('');
  const [chronicConditions, setChronicConditions] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('');
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [emergencyContactRelationship, setEmergencyContactRelationship] = useState('');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState('');
  const [insuranceProvider, setInsuranceProvider] = useState('');
  const [policyNumber, setPolicyNumber] = useState('');
  const [groupNumber, setGroupNumber] = useState('');
  const [consentToShareData, setConsentToShareData] = useState(false);
  const [patientCity, setPatientCity] = useState('');
  const [patientLat, setPatientLat] = useState('');
  const [patientLng, setPatientLng] = useState('');

  // New Ambulance Fields
  const [licenseExpiry, setLicenseExpiry] = useState('');
  const [isSystemStandard, setIsSystemStandard] = useState(true);
  const [oxygenCapacityLiters, setOxygenCapacityLiters] = useState('0');

  // New Hospital Fields
  const [traumaTier, setTraumaTier] = useState('Tier 3');
  const [accreditationId, setAccreditationId] = useState('');

  // List of active hospitals for dropdown selection
  const [hospitalsList, setHospitalsList] = useState([]);

  // Load draft values on mount
  useEffect(() => {
    try {
      const draft = localStorage.getItem(`draft_${defaultRole}_registration`);
      if (draft) {
        const d = JSON.parse(draft);
        if (d.email) setEmail(d.email);
        if (d.password) setPassword(d.password);
        if (d.driverName) setDriverName(d.driverName);
        if (d.vehicleNo) setVehicleNo(d.vehicleNo);
        if (d.contactInfo) setContactInfo(d.contactInfo);
        if (d.type) setType(d.type);
        if (d.hospitalName) setHospitalName(d.hospitalName);
        if (d.hospitalContact) setHospitalContact(d.hospitalContact);
        if (d.hospAddress) setHospAddress(d.hospAddress);
        if (d.lat) setLat(d.lat);
        if (d.lng) setLng(d.lng);
        if (d.ambStationName) setAmbStationName(d.ambStationName);
        if (d.ambLat) setAmbLat(d.ambLat);
        if (d.ambLng) setAmbLng(d.ambLng);
        if (d.totalBeds) setTotalBeds(d.totalBeds);
        if (d.icuBeds) setIcuBeds(d.icuBeds);
        if (d.ventilators) setVentilators(d.ventilators);
        if (d.licenseNumber) setLicenseNumber(d.licenseNumber);
        if (d.departments) setDepartments(d.departments);
        if (d.bayCapacity) setBayCapacity(d.bayCapacity);
        if (d.adminEmail) setAdminEmail(d.adminEmail);
        if (d.hospitalId) setHospitalId(d.hospitalId);
        if (d.equipmentChecklist) setEquipmentChecklist(d.equipmentChecklist);
        if (d.crewMembers) setCrewMembers(d.crewMembers);
        if (d.abhaAddress) setAbhaAddress(d.abhaAddress);
        if (d.bloodGroup) setBloodGroup(d.bloodGroup);
        if (d.allergies) setAllergies(d.allergies);
        if (d.chronicConditions) setChronicConditions(d.chronicConditions);
        if (d.dob) setDob(d.dob);
        if (d.gender) setGender(d.gender);
        if (d.emergencyContactName) setEmergencyContactName(d.emergencyContactName);
        if (d.emergencyContactRelationship) setEmergencyContactRelationship(d.emergencyContactRelationship);
        if (d.emergencyContactPhone) setEmergencyContactPhone(d.emergencyContactPhone);
        if (d.insuranceProvider) setInsuranceProvider(d.insuranceProvider);
        if (d.policyNumber) setPolicyNumber(d.policyNumber);
        if (d.groupNumber) setGroupNumber(d.groupNumber);
        if (d.consentToShareData) setConsentToShareData(d.consentToShareData);
        if (d.licenseExpiry) setLicenseExpiry(d.licenseExpiry);
        if (d.isSystemStandard !== undefined) setIsSystemStandard(d.isSystemStandard);
        if (d.oxygenCapacityLiters) setOxygenCapacityLiters(d.oxygenCapacityLiters);
        if (d.traumaTier) setTraumaTier(d.traumaTier);
        if (d.accreditationId) setAccreditationId(d.accreditationId);
      }
    } catch (e) {
      console.warn('Failed to parse draft registration values', e);
    }
  }, [defaultRole]);

  // Persist draft values on change
  useEffect(() => {
    const data = {
      email, password, driverName, vehicleNo, contactInfo, type, ambStationName, ambLat, ambLng,
      hospitalName, hospitalContact, hospAddress, lat, lng,
      totalBeds, icuBeds, ventilators, licenseNumber, departments, bayCapacity, adminEmail,
      hospitalId, equipmentChecklist, crewMembers, abhaAddress, bloodGroup, allergies,
      chronicConditions, dob, gender, emergencyContactName, emergencyContactRelationship,
      emergencyContactPhone, insuranceProvider, policyNumber, groupNumber, consentToShareData,
      licenseExpiry, isSystemStandard, oxygenCapacityLiters, traumaTier, accreditationId
    };
    localStorage.setItem(`draft_${defaultRole}_registration`, JSON.stringify(data));
  }, [
    email, password, driverName, vehicleNo, contactInfo, type, ambStationName, ambLat, ambLng,
    hospitalName, hospitalContact, hospAddress, lat, lng,
    totalBeds, icuBeds, ventilators, licenseNumber, departments, bayCapacity, adminEmail,
    hospitalId, equipmentChecklist, crewMembers, abhaAddress, bloodGroup, allergies,
    chronicConditions, dob, gender, emergencyContactName, emergencyContactRelationship,
    emergencyContactPhone, insuranceProvider, policyNumber, groupNumber, consentToShareData,
    licenseExpiry, isSystemStandard, oxygenCapacityLiters, traumaTier, accreditationId,
    defaultRole
  ]);

  // Clean draft function
  const clearDraft = () => {
    localStorage.removeItem(`draft_${defaultRole}_registration`);
    localStorage.removeItem(`draft_${defaultRole}_regQrCode`);
    localStorage.removeItem(`draft_${defaultRole}_regTempSecret`);
    localStorage.removeItem(`draft_${defaultRole}_isRegister`);
    setEmail('');
    setPassword('');
    setDriverName('');
    setVehicleNo('');
    setContactInfo('');
    setAmbStationName('');
    setAmbLat('');
    setAmbLng('');
    setHospitalName('');
    setHospitalContact('');
    setHospAddress('');
    setLat('');
    setLng('');
  };

  useEffect(() => {
    fetch(`${SERVER_URL}/api/hospitals`)
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) {
          setHospitalsList(data);
        }
      })
      .catch(err => {
        console.error('Failed to fetch hospitals list', err);
        setHospitalsList([]);
      });
  }, []);

  const [regQrCode, setRegQrCode] = useState(() => localStorage.getItem(`draft_${defaultRole}_regQrCode`) || '');
  const [regTempSecret, setRegTempSecret] = useState(() => localStorage.getItem(`draft_${defaultRole}_regTempSecret`) || '');
  const [regSetupToken, setRegSetupToken] = useState('');
  const [regStatus, setRegStatus] = useState('');
  const [regBackupCodes, setRegBackupCodes] = useState([]);
  const [locatingGps, setLocatingGps] = useState(false);
  const [regVerifyCode, setRegVerifyCode] = useState('');
  const [resetMfaOnReset, setResetMfaOnReset] = useState(false);

  const captureRegistrationGps = (target) => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by this browser. Enter coordinates manually.');
      return;
    }
    setLocatingGps(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const la = pos.coords.latitude.toFixed(6);
        const ln = pos.coords.longitude.toFixed(6);
        if (target === 'ambulance') {
          setAmbLat(la);
          setAmbLng(ln);
        } else if (target === 'user') {
          setPatientLat(la);
          setPatientLng(ln);
        } else {
          setLat(la);
          setLng(ln);
        }
        setLocatingGps(false);
      },
      (err) => {
        if (target !== 'auto') {
          setError(`GPS lookup failed (${err.message}). Please enter latitude & longitude manually.`);
        }
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // Auto-capture real-world device GPS when registering a user or ambulance unit
  useEffect(() => {
    if (!isRegister || !navigator.geolocation) return;
    if (defaultRole === 'ambulance' && (!ambLat || !ambLng)) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setAmbLat(prev => prev || pos.coords.latitude.toFixed(6));
          setAmbLng(prev => prev || pos.coords.longitude.toFixed(6));
        },
        () => {},
        { enableHighAccuracy: true, timeout: 8000 }
      );
    } else if (defaultRole === 'user' && (!patientLat || !patientLng)) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setPatientLat(prev => prev || pos.coords.latitude.toFixed(6));
          setPatientLng(prev => prev || pos.coords.longitude.toFixed(6));
        },
        () => {},
        { enableHighAccuracy: true, timeout: 8000 }
      );
    }
  }, [isRegister, defaultRole, ambLat, ambLng, patientLat, patientLng]);

  useEffect(() => {
    if (regQrCode) localStorage.setItem(`draft_${defaultRole}_regQrCode`, regQrCode);
    else localStorage.removeItem(`draft_${defaultRole}_regQrCode`);
  }, [regQrCode, defaultRole]);

  useEffect(() => {
    if (regTempSecret) localStorage.setItem(`draft_${defaultRole}_regTempSecret`, regTempSecret);
    else localStorage.removeItem(`draft_${defaultRole}_regTempSecret`);
  }, [regTempSecret, defaultRole]);

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const handleRequestOtp = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const { res, data } = await safeFetchJson(`${SERVER_URL}/api/auth/request-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: recoveryMethod, contact: recoveryContact })
      });
      if (res.ok) {
        setSentOtp(true);
        const codeHint = data.devOtp || data.mockOtp;
        setMessage(codeHint ? `${data.message} (DEV OTP: ${codeHint})` : data.message);
      } else {
        setError(data.error || 'Failed to send verification code');
      }
    } catch (err) {
      setError(err.message || 'Connection to auth server failed');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const { res, data } = await safeFetchJson(`${SERVER_URL}/api/auth/reset-password-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: recoveryMethod, contact: recoveryContact, otp: otpCode, newPassword, resetMfa: resetMfaOnReset })
      });
      if (res.ok) {
        setMessage(data.message || 'Password updated successfully! Redirecting to login...');
        setTimeout(() => {
          setIsForgotPassword(false);
          setSentOtp(false);
          setRecoveryContact('');
          setOtpCode('');
          setNewPassword('');
          setResetMfaOnReset(false);
          setError('');
          setMessage('');
        }, 2200);
      } else {
        setError(data.error || 'Password reset failed');
      }
    } catch (err) {
      setError(err.message || 'Connection to auth server failed');
    } finally {
      setLoading(false);
    }
  };

  const executePortalLogin = async () => {
    const payload = email.includes('@')
      ? { email, password, role: defaultRole }
      : { id: email, password, role: defaultRole };
    const { res: response, data } = await safeFetchJson(`${SERVER_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }, 28000);

    if (response.status === 403 && data.requiresMfaSetup) {
      return { status: 'mfa_setup', setupToken: data.setupToken, pendingApproval: Boolean(data.pendingApproval) };
    }
    if (!response.ok) {
      throw new Error(data.error || `Login failed (HTTP ${response.status})`);
    }
    if (data.requiresMFA) {
      return { status: 'mfa_verify', mfaToken: data.mfaToken };
    }

    let viewRole = 'user';
    if (data.user.role === 'doctor' || data.user.role === 'hospital_admin') {
      viewRole = 'hospital';
    } else if (data.user.role === 'paramedic') {
      viewRole = 'ambulance';
    } else if (data.user.role === 'city_admin') {
      viewRole = 'admin';
    } else if (data.user.role === 'family') {
      viewRole = 'family';
    } else if (data.user.role === 'patient') {
      viewRole = 'user';
    }

    // Role mismatch guard: enforce strict portal security access
    if (defaultRole === 'admin' && data.user.role !== 'city_admin') {
      return { status: 'error', message: '❌ Access Denied: This is the Admin Gateway. Only city administrators can sign in here.' };
    }
    if (defaultRole === 'hospital' && viewRole !== 'hospital') {
      return { status: 'error', message: '❌ Access Denied: This is the Hospital portal. Use the Hospital Gateway to sign in with hospital administrator credentials.' };
    }
    if (defaultRole === 'ambulance' && viewRole !== 'ambulance') {
      return { status: 'error', message: '❌ Access Denied: This is the Ambulance portal. Use the Ambulance Gateway to sign in as a paramedic.' };
    }

    return { status: 'success', viewRole, token: data.token, user: data.user };
  };

  const applyLoginOutcome = (outcome, withWaveSplash = false) => {
    if (outcome.status === 'mfa_setup') {
      if (onMfaSetup) onMfaSetup(outcome.setupToken, outcome.pendingApproval);
      return;
    }
    if (outcome.status === 'mfa_verify') {
      if (onMfaVerify) onMfaVerify(outcome.mfaToken);
      return;
    }
    if (outcome.status === 'error') {
      setError(outcome.message);
      return;
    }
    sessionStorage.setItem('rescuelink_token', outcome.token);
    sessionStorage.setItem('rescuelink_user', JSON.stringify(outcome.user));
    localStorage.removeItem('rescuelink_token');
    localStorage.removeItem('rescuelink_user');
    setServerStatus('online');
    onLoginSuccess(outcome.viewRole, outcome.token, outcome.user, '', { withWaveSplash });
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const outcome = await executePortalLogin();
      applyLoginOutcome(outcome, false);
    } catch (err) {
      setError(err.message || 'Invalid credentials');
    } finally {
      setLoading(false);
    }
  };

  const handleFaceIdContinue = async () => {
    setError('');
    setMessage('');
    faceIdCancelRef.current = false;
    setFaceIdNote('');
    setFaceIdPhase('scanning');

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    await sleep(950);
    if (faceIdCancelRef.current) return;

    if (!email.trim() || !password) {
      setFaceIdPhase(null);
      setMessage('Face ID scanner ready — enter your Portal ID and Password, then tap Continue with Face ID.');
      emailInputRef.current?.focus();
      return;
    }

    setFaceIdPhase('processing');
    setLoading(true);
    try {
      const [outcome] = await Promise.all([executePortalLogin(), sleep(650)]);
      if (faceIdCancelRef.current) return;

      if (outcome.status !== 'success') {
        setFaceIdPhase(null);
        applyLoginOutcome(outcome, false);
        return;
      }

      setFaceIdPhase('unlocked');
      await sleep(560);
      if (faceIdCancelRef.current) return;
      setFaceIdPhase(null);
      applyLoginOutcome(outcome, true);
    } catch (err) {
      if (!faceIdCancelRef.current) {
        setFaceIdPhase(null);
        setError(err.message || 'Invalid credentials');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      let endpoint = '';
      let payload = {};

      if (defaultRole === 'ambulance') {
        endpoint = '/api/auth/register-ambulance';
        payload = {
          vehicleNo, driverName, contactInfo, type, password, hospitalId,
          equipmentChecklist, crewMembers, licenseNumber, licenseExpiry,
          isSystemStandard, oxygenCapacityLiters,
          stationName: ambStationName, lat: ambLat, lng: ambLng
        };
      } else if (defaultRole === 'user') {
        // Patient registration
        endpoint = '/api/auth/register-patient';
        payload = { name: driverName, email, password, mobile: contactInfo, city: patientCity, lat: patientLat || undefined, lng: patientLng || undefined, abhaNumber: vehicleNo, abhaAddress, bloodGroup, allergies, chronicConditions, dob, gender, emergencyContactName, emergencyContactRelationship, emergencyContactPhone, insuranceProvider, policyNumber, groupNumber, consentToShareData };
      } else {
        endpoint = '/api/auth/register-hospital';
        payload = { name: hospitalName, contactInfo: hospitalContact, address: hospAddress, lat, lng, totalBeds, icuBeds, ventilators, password, licenseNumber, departments, bayCapacity, adminEmail, traumaTier, accreditationId };
      }

      const { res, data } = await safeFetchJson(`${SERVER_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }, 28000);
      if (!res.ok) throw new Error(data.error || `Registration failed (HTTP ${res.status})`);

      setRegQrCode(data.qrCode);
      setRegTempSecret(data.tempSecret);
      setRegSetupToken(data.setupToken || '');
      setRegStatus(data.status || '');
      setMessage(data.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleRegMfaVerify = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      // Step 2: verify and enable 2FA using registration setup token
      let setupToken = regSetupToken;
      if (!setupToken) {
        let payload = {};
        if (defaultRole === 'ambulance') {
          payload = { id: vehicleNo, password };
        } else if (defaultRole === 'user') {
          payload = { email, password };
        } else {
          const finalEmail = (adminEmail && adminEmail.trim().includes('@'))
            ? adminEmail.trim().toLowerCase()
            : `${hospitalName.replace(/\s+/g, '').toLowerCase()}@rescuelink.com`;
          payload = { email: finalEmail, password };
        }
        const { data: loginData } = await safeFetchJson(`${SERVER_URL}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }, 25000);
        setupToken = loginData.setupToken;
      }
      if (!setupToken) throw new Error('Failed to retrieve setup token');

      const { res: resEnable, data: enableData } = await safeFetchJson(`${SERVER_URL}/api/mfa/enable`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${setupToken}`
        },
        body: JSON.stringify({ code: regVerifyCode, tempSecret: regTempSecret })
      }, 25000);
      if (!resEnable.ok) throw new Error(enableData.error || 'Failed to verify 2FA token');

      const requiresAdminApproval = regStatus === 'PENDING_APPROVAL' || defaultRole === 'ambulance' || defaultRole === 'hospital';
      setMessage(
        requiresAdminApproval
          ? '2FA setup complete! Registration sent to War Room Admin for verification.'
          : '2FA setup complete! You can now log in securely.'
      );
      setRegBackupCodes(Array.isArray(enableData.backupCodes) ? enableData.backupCodes : []);
      clearDraft();
      setRegQrCode('');
      setRegTempSecret('');
      setRegSetupToken('');
      setRegVerifyCode('');
      setIsSignupSuccess(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const triggerGuestEmergencySOS = async () => {
    const promptedPhone = window.prompt("🚨 EMERGENCY SOS DISPATCH\n\nPlease enter your contact phone number to coordinate with the ambulance driver:", "");
    if (promptedPhone === null) return; // User cancelled prompt

    const cleanPhone = promptedPhone ? promptedPhone.trim() : '';
    const digitsOnly = cleanPhone.replace(/[^0-9]/g, '');
    if (!cleanPhone || digitsOnly.length < 10) {
      alert("❌ A valid contact phone number (at least 10 digits) is required for guest emergency dispatch.");
      return;
    }

    const promptedName = window.prompt("Please enter your name (Optional):", "Guest SOS Patient");

    setError('');
    setGuestLoading(true);
    try {
      const { res: response, data } = await safeFetchJson(`${SERVER_URL}/api/auth/guest-emergency`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleanPhone, name: promptedName })
      }, 25000);
      if (!response.ok) throw new Error(data.error || `Guest dispatch unavailable (HTTP ${response.status})`);

      sessionStorage.setItem('rescuelink_token', data.token);
      sessionStorage.setItem('rescuelink_user', JSON.stringify(data.user));
      sessionStorage.setItem('guest_auto_sos', 'true'); // Flag to auto-trigger dispatch on dashboard load
      localStorage.removeItem('rescuelink_token');
      localStorage.removeItem('rescuelink_user');
      onLoginSuccess('user', data.token, data.user);
    } catch (err) {
      setError(err.message || 'Failed to establish guest session');
    } finally {
      setGuestLoading(false);
    }
  };

  const openFamilyLiveTracker = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setError('');
    setGuestLoading(true);
    try {
      const { res: response, data } = await safeFetchJson(`${SERVER_URL}/api/auth/guest-emergency`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '9999999999', name: 'Family Guardian Viewer' })
      }, 25000);
      if (!response.ok) throw new Error(data.error || `Tracker unavailable (HTTP ${response.status})`);

      const cleanReqId = familyMissionInput.trim();
      if (cleanReqId) sessionStorage.setItem('family_reqId', cleanReqId);
      else sessionStorage.removeItem('family_reqId');
      sessionStorage.setItem('rescuelink_token', data.token);
      sessionStorage.setItem('rescuelink_user', JSON.stringify({ ...data.user, role: 'family' }));
      localStorage.removeItem('rescuelink_token');
      localStorage.removeItem('rescuelink_user');
      onLoginSuccess('family', data.token, { ...data.user, role: 'family' }, cleanReqId);
    } catch (err) {
      setError(err.message || 'Failed to start live family tracker');
    } finally {
      setGuestLoading(false);
    }
  };

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9999,
      display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
      background: 'rgba(5,13,26,0.92)', backdropFilter: 'blur(8px)',
      fontFamily: "'Rajdhani', sans-serif", padding: '40px 10px',
      overflowY: 'auto'
    }}>
      <div className="rl-card rl-modal-card" style={{ width: '100%', maxWidth: 480, padding: '28px 24px 32px 24px', position: 'relative', margin: 'auto' }}>
        <button type="button" className="rl-icon-btn" aria-label="Close login dialog" onClick={onClose} style={{ position: 'absolute', top: 16, right: 16, background: 'none', border: 'none', color: 'rgba(160,200,255,0.6)', fontSize: 20, cursor: 'pointer' }}>✕</button>

        <h2 style={{ fontFamily: "'Orbitron', sans-serif", fontSize: 22, color: '#00c8ff', textAlign: 'center', marginBottom: 4, letterSpacing: '0.1em' }}>
          {defaultRole ? `${defaultRole.toUpperCase()} GATEWAY` : 'RESCUELINK GATEWAY'}
        </h2>
        <p style={{ textAlign: 'center', color: 'rgba(160,200,255,0.4)', fontSize: 10, letterSpacing: '0.15em', marginBottom: 10, fontFamily: "'Share Tech Mono'" }}>
          {t('auth.secureProtocol')}
        </p>

        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
          marginBottom: 16, padding: '6px 10px', borderRadius: 6,
          background: serverStatus === 'online' ? 'rgba(0,255,136,0.08)' : serverStatus === 'offline' ? 'rgba(255,68,68,0.1)' : 'rgba(255,184,0,0.08)',
          border: `1px solid ${serverStatus === 'online' ? 'rgba(0,255,136,0.3)' : serverStatus === 'offline' ? 'rgba(255,68,68,0.35)' : 'rgba(255,184,0,0.35)'}`,
          fontSize: 10, fontFamily: "'Share Tech Mono'"
        }}>
          <span style={{ color: serverStatus === 'online' ? '#00ff88' : serverStatus === 'offline' ? '#ff8888' : '#ffd166' }}>
            {serverStatus === 'online' && '🟢 CLOUD BACKEND ONLINE'}
            {serverStatus === 'checking' && '🟡 CONNECTING TO BACKEND SERVER...'}
            {serverStatus === 'waking' && '🟡 WAKING RENDER SERVER (~20-40s COLD START)...'}
            {serverStatus === 'offline' && '🔴 BACKEND SERVER UNREACHABLE / TIMED OUT'}
          </span>
          {serverStatus !== 'online' && serverStatus !== 'checking' && (
            <button type="button" onClick={checkServerHealth} style={{ padding: '2px 8px', minHeight: 22, fontSize: 9, background: 'rgba(0,200,255,0.15)', border: '1px solid #00c8ff', color: '#00c8ff', borderRadius: 4, cursor: 'pointer' }}>
              RETRY
            </button>
          )}
        </div>

        {error && (
          <div style={{ padding: 10, background: 'rgba(255,50,50,0.1)', border: '1px solid rgba(255,50,50,0.4)', borderRadius: 6, color: '#ff8888', marginBottom: 16, fontSize: 12, textAlign: 'center', fontFamily: "'Share Tech Mono'" }}>{error}</div>
        )}
        {message && (
          <div style={{ padding: 10, background: 'rgba(0,255,136,0.1)', border: '1px solid rgba(0,255,136,0.4)', borderRadius: 6, color: '#00ff88', marginBottom: 16, fontSize: 12, textAlign: 'center', fontFamily: "'Share Tech Mono'" }}>{message}</div>
        )}

        {isSignupSuccess ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'center', textAlign: 'center' }}>
            <div style={{ fontSize: 48, marginBottom: 8 }}>{(regStatus === 'PENDING_APPROVAL' || defaultRole === 'ambulance' || defaultRole === 'hospital') ? '⏳' : '✅'}</div>
            <h3 style={{ fontFamily: "'Orbitron'", color: (regStatus === 'PENDING_APPROVAL' || defaultRole === 'ambulance' || defaultRole === 'hospital') ? '#ffb800' : '#00ff88', fontSize: 16, margin: '8px 0', fontWeight: 'bold' }}>
              {(regStatus === 'PENDING_APPROVAL' || defaultRole === 'ambulance' || defaultRole === 'hospital') ? 'PENDING WAR ROOM VERIFICATION' : 'REGISTRATION SUCCESSFUL'}
            </h3>
            <p style={{ color: 'rgba(160,200,255,0.8)', fontSize: 12, lineHeight: 1.5, marginBottom: 8 }}>
              {(regStatus === 'PENDING_APPROVAL' || defaultRole === 'ambulance' || defaultRole === 'hospital')
                ? 'Two-factor authentication is configured (one-time setup). Your credentials, license details, and physical GPS location are now in the War Room verification queue.'
                : 'Your two-factor authentication has been successfully configured.'}
            </p>
            {regBackupCodes.length > 0 && (
              <div style={{ width: '100%', padding: 12, background: 'rgba(255,184,0,0.08)', border: '1px solid rgba(255,184,0,0.35)', borderRadius: 8 }}>
                <div style={{ fontSize: 10, color: '#ffb800', fontFamily: "'Share Tech Mono'", marginBottom: 8 }}>
                  ⚠️ SAVE RECOVERY BACKUP CODES (IF YOU LOSE YOUR AUTHENTICATOR)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  {regBackupCodes.map((c, idx) => (
                    <div key={idx} style={{ fontFamily: "'Share Tech Mono'", fontSize: 12, color: '#fff', background: 'rgba(0,0,0,0.35)', padding: '4px 6px', borderRadius: 4 }}>
                      {c}
                    </div>
                  ))}
                </div>
              </div>
            )}
            <button
              onClick={() => {
                setIsSignupSuccess(false);
                setIsRegister(false);
                setRegBackupCodes([]);
                setRegStatus('');
                setMessage('');
                setError('');
              }}
              className="rl-btn-primary"
              style={{ width: '100%' }}
            >
              GO TO LOGIN
            </button>
          </div>
        ) : regQrCode ? (
          <form onSubmit={handleRegMfaVerify} style={{ display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'center' }}>
            <p style={{ color: 'rgba(160,200,255,0.8)', fontSize: 12, textAlign: 'center' }}>
              Scan this QR code with your authenticator app to enable mandatory 2FA security:
            </p>
            <img src={regQrCode} alt="2FA QR" style={{ border: '4px solid #fff', borderRadius: 8, width: 160, height: 160 }} />
            <div style={{ width: '100%' }}>
              <FoldOtpVerification
                value={regVerifyCode}
                onChange={(val) => { setRegVerifyCode(val); if (error) setError(''); }}
                status={loading ? 'checking' : isSignupSuccess ? 'success' : error ? 'error' : 'idle'}
                errorMessage={error}
                autoTriggerLength={0}
                title="Confirm 2FA Code"
                subtitle="Enter 6-digit code from Authenticator"
                variant="compact"
              />
            </div>
            <button type="submit" disabled={loading} className="rl-btn-primary" style={{ width: '100%' }}>
              {loading ? 'VERIFYING...' : 'COMPLETE SIGNUP →'}
            </button>
          </form>
        ) : isForgotPassword ? (
          <form onSubmit={sentOtp ? handleResetPassword : handleRequestOtp} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <h3 style={{ fontFamily: "'Orbitron'", fontSize: 13, color: '#00c8ff', marginBottom: 4, letterSpacing: '0.05em' }}>
              {sentOtp ? 'CONFIRM OTP & RESET PASSWORD' : 'PASSWORD RECOVERY'}
            </h3>
            <p style={{ color: 'rgba(160,200,255,0.6)', fontSize: 11, lineHeight: 1.4 }}>
              {sentOtp
                ? 'Type the 6-digit verification code sent to your contact info along with your new secure access passcode.'
                : 'Select verification channel and enter your contact details to receive a temporary recovery OTP.'}
            </p>

            {!sentOtp ? (
              <>
                <div style={{ display: 'flex', gap: 16, background: 'rgba(0,200,255,0.03)', border: '1px solid rgba(0,200,255,0.1)', padding: '10px 14px', borderRadius: 6 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer', color: '#fff' }}>
                    <input type="radio" checked={recoveryMethod === 'email'} onChange={() => { setRecoveryMethod('email'); setRecoveryContact(''); }} style={{ accentColor: '#00c8ff' }} />
                    Email / Reg No. / Plate
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer', color: '#fff' }}>
                    <input type="radio" checked={recoveryMethod === 'mobile'} onChange={() => { setRecoveryMethod('mobile'); setRecoveryContact(''); }} style={{ accentColor: '#00c8ff' }} />
                    Mobile Number (SMS)
                  </label>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>
                    {recoveryMethod === 'email' ? 'REGISTERED EMAIL / HOSPITAL REG NO. / VEHICLE NO.' : 'REGISTERED MOBILE PHONE NUMBER'}
                  </label>
                  <input
                    type="text"
                    value={recoveryContact}
                    onChange={(e) => setRecoveryContact(e.target.value)}
                    required
                    placeholder={recoveryMethod === 'email' ? 'e.g. admin@hospital.com or REG-1234' : 'e.g. +919876543210'}
                    className="rl-input"
                    style={{ width: '100%', boxSizing: 'border-box' }}
                  />
                </div>
                <button type="submit" disabled={loading} className="rl-btn-primary" style={{ width: '100%', marginTop: 8 }}>
                  {loading ? 'SENDING OTP...' : 'SEND VERIFICATION CODE →'}
                </button>
              </>
            ) : (
              <>
                <div style={{ width: '100%' }}>
                  <FoldOtpVerification
                    value={otpCode}
                    onChange={(val) => { setOtpCode(val); if (error) setError(''); }}
                    status={loading ? 'checking' : error ? 'error' : 'idle'}
                    errorMessage={error}
                    contactHint={recoveryContact}
                    onResend={() => handleRequestOtp({ preventDefault: () => {} })}
                    autoTriggerLength={0}
                    title="Enter recovery OTP"
                    subtitle="6-digit verification code sent via selected channel"
                    variant="compact"
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>NEW ACCESS PASSWORD</label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type={showNewPassword ? "text" : "password"}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      placeholder="••••••••"
                      className="rl-input"
                      style={{ width: '100%', boxSizing: 'border-box', paddingRight: '40px' }}
                    />
                    <button
                      type="button"
                      className="rl-icon-btn"
                      aria-label="Toggle new password visibility"
                      onClick={() => setShowNewPassword(!showNewPassword)}
                      style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'rgba(160,200,255,0.6)', cursor: 'pointer', fontSize: 14 }}
                    >
                      {showNewPassword ? '👁️' : '👁️‍🗨️'}
                    </button>
                  </div>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: '#ffb800', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={resetMfaOnReset}
                    onChange={(e) => setResetMfaOnReset(e.target.checked)}
                    style={{ width: 14, height: 14, accentColor: '#ffb800' }}
                  />
                  <span>Also reset lost/unscanned 2FA Authenticator (scan fresh QR once on next login)</span>
                </label>
                <button type="submit" disabled={loading} className="rl-btn-primary" style={{ width: '100%', marginTop: 8 }}>
                  {loading ? 'SAVING...' : 'VERIFY & RESET PASSWORD →'}
                </button>
              </>
            )}

            <button
              type="button"
              className="rl-link-btn"
              onClick={() => { setIsForgotPassword(false); setSentOtp(false); setError(''); setMessage(''); }}
              style={{ background: 'none', border: 'none', color: 'rgba(160,200,255,0.5)', fontSize: 11, cursor: 'pointer', marginTop: 4, textDecoration: 'underline' }}
            >
              {t('auth.backToLogin')}
            </button>
          </form>
        ) : (
          <>
            {/* Login / Register Toggle Tabs */}
            {defaultRole && defaultRole !== 'admin' && defaultRole !== 'family' && (
              <TabPillGlide
                tabs={[
                  { id: 'login', label: t('auth.login') },
                  { id: 'register', label: t('auth.registerNew') }
                ]}
                activeId={isRegister ? 'register' : 'login'}
                onSelect={(tabId) => setIsRegister(tabId === 'register')}
                containerStyle={{ marginBottom: 20, width: '100%' }}
                tabStyle={{ flex: 1, fontSize: 11, padding: '8px 0' }}
              />
            )}

            {!isRegister ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {defaultRole === 'family' && (
                  <div style={{
                    padding: 14, borderRadius: 10,
                    background: 'rgba(255,184,0,0.08)', border: '1px solid rgba(255,184,0,0.35)',
                    display: 'flex', flexDirection: 'column', gap: 10
                  }}>
                    <div style={{ fontFamily: "'Orbitron'", fontSize: 11, color: '#ffb800', fontWeight: 700, letterSpacing: '0.06em' }}>
                      📡 INSTANT READ-ONLY MISSION TRACKER
                    </div>
                    <input
                      type="text"
                      value={familyMissionInput}
                      onChange={(e) => setFamilyMissionInput(e.target.value)}
                      placeholder="Paste Mission ID (or leave blank to enter inside)"
                      className="rl-input"
                      style={{ width: '100%', boxSizing: 'border-box' }}
                    />
                    <MagneticButton
                      type="button"
                      disabled={guestLoading}
                      onClick={openFamilyLiveTracker}
                      className="rl-custom-ui rl-btn-primary"
                      style={{
                        width: '100%', padding: '10px 14px', borderRadius: 6,
                        background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
                        border: 'none', color: '#fff', fontFamily: "'Orbitron'",
                        fontSize: 11, fontWeight: 700, cursor: guestLoading ? 'wait' : 'pointer'
                      }}
                    >
                      {guestLoading ? '⏳ OPENING LIVE TRACKER...' : '👨‍👩‍👧 OPEN LIVE FAMILY TRACKER →'}
                    </MagneticButton>
                  </div>
                )}
              <form onSubmit={handleLoginSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>
                    {defaultRole === 'ambulance'
                      ? 'AMBULANCE VEHICLE PLATE NO.'
                      : defaultRole === 'hospital'
                        ? 'HOSPITAL REG NO. OR ADMIN EMAIL'
                        : defaultRole === 'user'
                          ? 'PATIENT EMAIL OR MOBILE NUMBER'
                          : defaultRole === 'family'
                            ? 'FAMILY GUARDIAN / PATIENT EMAIL'
                            : 'WAR ROOM ADMIN EMAIL'}
                  </label>
                  <input
                    ref={emailInputRef}
                    type="text"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={
                      defaultRole === 'ambulance'
                        ? 'e.g. KA-01-EQ-9999'
                        : defaultRole === 'hospital'
                          ? 'Reg No. (REG-1234) or user@gmail.com'
                          : defaultRole === 'user'
                            ? 'user@gmail.com or 9876543210'
                            : 'user@gmail.com'
                    }
                    required
                    className="rl-input"
                    style={{ width: '100%', boxSizing: 'border-box' }}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>{t('auth.password')}</label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      required
                      className="rl-input"
                      style={{ width: '100%', boxSizing: 'border-box', paddingRight: '40px' }}
                    />
                    <button
                      type="button"
                      className="rl-icon-btn"
                      aria-label="Toggle password visibility"
                      onClick={() => setShowPassword(!showPassword)}
                      style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'rgba(160,200,255,0.6)', cursor: 'pointer', fontSize: 14 }}
                    >
                      {showPassword ? '👁️' : '👁️‍🗨️'}
                    </button>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 2 }}>
                    <span
                      onClick={() => setIsForgotPassword(true)}
                      style={{ fontSize: 10, color: '#00c8ff', cursor: 'pointer', fontFamily: "'Share Tech Mono'" }}
                    >
                      {t('auth.forgotPassword')}
                    </span>
                  </div>
                </div>
                <ButtonToProgress
                  type="submit"
                  status={loading ? 'loading' : error ? 'error' : 'idle'}
                  idleLabel={t('auth.accessSystem')}
                  loadingLabel={t('auth.authenticating')}
                  errorLabel={t('auth.accessSystem')}
                  disabled={loading}
                  className="rl-btn-primary"
                  style={{ width: '100%', marginTop: 8 }}
                />
                <button
                  type="button"
                  onClick={handleFaceIdContinue}
                  disabled={loading || Boolean(faceIdPhase)}
                  className="rl-custom-ui rl-faceid-btn"
                >
                  <FaceIdGlyph size={18} color="#22c55e" />
                  <span>{t('auth.continueWithFaceId')}</span>
                </button>
                {defaultRole === 'user' && (
                  <button type="button" disabled={guestLoading} onClick={triggerGuestEmergencySOS} style={{ width: '100%', marginTop: 8, padding: '12px', background: 'linear-gradient(135deg, #ff3333, #aa0000)', border: '1px solid #ff4444', color: '#fff', borderRadius: 6, fontFamily: "'Orbitron'", fontSize: 12, fontWeight: 'bold', cursor: guestLoading ? 'wait' : 'pointer', boxShadow: '0 0 15px rgba(255,0,0,0.3)', letterSpacing: '0.05em' }}>
                    {guestLoading ? '⏳ STARTING EMERGENCY DISPATCH...' : `🚨 ${t('sos.guestEmergencyDispatch')}`}
                  </button>
                )}
              </form>
              </div>
            ) : (
              <form onSubmit={handleRegisterSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {defaultRole === 'ambulance' ? (
                  <>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>VEHICLE PLATE NUMBER</label>
                      <input type="text" value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} required placeholder="e.g. KA-01-EQ-9999" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>LEAD PARAMEDIC / DRIVER NAME</label>
                      <input type="text" value={driverName} onChange={(e) => setDriverName(e.target.value)} required placeholder="e.g. John Doe" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>CONTACT PHONE NUMBER</label>
                      <input type="text" value={contactInfo} onChange={(e) => setContactInfo(e.target.value)} required placeholder="e.g. 9876543210" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>BASE STATION / AREA LOCATION</label>
                      <input type="text" value={ambStationName} onChange={(e) => setAmbStationName(e.target.value)} required placeholder="e.g. Narayangaon Stand, Pune District" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, borderRadius: 6, border: '1px solid rgba(0,200,255,0.2)', background: 'rgba(0,200,255,0.04)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: 9, color: '#00c8ff', fontFamily: "'Share Tech Mono'" }}>STATION GPS COORDINATES (REQUIRED)</span>
                        <button type="button" onClick={() => captureRegistrationGps('ambulance')} disabled={locatingGps} style={{ background: 'rgba(0,200,255,0.15)', border: '1px solid #00c8ff', color: '#00c8ff', padding: '4px 8px', borderRadius: 4, fontSize: 9, cursor: 'pointer', fontFamily: "'Share Tech Mono'" }}>
                          {locatingGps ? 'LOCATING...' : '📍 USE CURRENT GPS'}
                        </button>
                      </div>
                      <div style={{ display: 'flex', gap: 10 }}>
                        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>LATITUDE</label>
                          <input type="text" value={ambLat} onChange={(e) => setAmbLat(e.target.value)} required placeholder="e.g. 19.1245" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                        </div>
                        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>LONGITUDE</label>
                          <input type="text" value={ambLng} onChange={(e) => setAmbLng(e.target.value)} required placeholder="e.g. 73.9678" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>AMBULANCE TYPE</label>
                      <select value={type} onChange={(e) => setType(e.target.value)} className="rl-input" style={{ width: '100%', background: 'rgba(5,15,40,0.85)' }}>
                        <option value="BLS">BLS (Basic Life Support)</option>
                        <option value="ALS">ALS (Advanced Life Support)</option>
                      </select>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>HOSPITAL AFFILIATION</label>
                      <select value={hospitalId} onChange={(e) => setHospitalId(e.target.value)} className="rl-input" style={{ width: '100%', background: 'rgba(5,15,40,0.85)' }}>
                        <option value="">No Affiliation (Independent)</option>
                        {hospitalsList.map(h => (
                          <option key={h.id} value={h.id}>{h.name}</option>
                        ))}
                      </select>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>ONBOARD EQUIPMENT</label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        {['Defibrillator', 'Ventilator', 'Oxygen Cylinder', 'ECG Monitor'].map(eq => {
                          const checked = equipmentChecklist.includes(eq);
                          return (
                            <label key={eq} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#e0eaff', cursor: 'pointer' }}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  if (checked) {
                                    setEquipmentChecklist(equipmentChecklist.filter(item => item !== eq));
                                  } else {
                                    setEquipmentChecklist([...equipmentChecklist, eq]);
                                  }
                                }}
                              />
                              {eq}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>CREW MEMBERS (COMMA SEPARATED)</label>
                      <input type="text" value={crewMembers} onChange={(e) => setCrewMembers(e.target.value)} placeholder="e.g. Paramedic John, Nurse Sarah" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>LEAD LICENSE NUMBER</label>
                        <input type="text" value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} placeholder="e.g. EMT-99211" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>LICENSE EXPIRY</label>
                        <input type="date" value={licenseExpiry} onChange={(e) => setLicenseExpiry(e.target.value)} className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>OXYGEN CAPACITY (LITERS)</label>
                      <input type="number" value={oxygenCapacityLiters} onChange={(e) => setOxygenCapacityLiters(e.target.value)} placeholder="e.g. 500" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: '#e0eaff', cursor: 'pointer', marginTop: 4 }}>
                      <input type="checkbox" checked={isSystemStandard} onChange={(e) => setIsSystemStandard(e.target.checked)} style={{ width: 14, height: 14, cursor: 'pointer', accentColor: '#00c8ff' }} />
                      <span>This vehicle is certified under Standard EMS vehicle safety metrics.</span>
                    </label>
                  </>
                ) : defaultRole === 'user' ? (
                  <>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>FULL NAME</label>
                      <input type="text" value={driverName} onChange={(e) => setDriverName(e.target.value)} required placeholder="e.g. Aditya Kulkarni" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>EMAIL ADDRESS</label>
                      <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="aditya@gmail.com" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>MOBILE PHONE NUMBER</label>
                      <input type="text" value={contactInfo} onChange={(e) => setContactInfo(e.target.value)} required placeholder="e.g. 9876543210" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: '#00c8ff', fontFamily: "'Share Tech Mono'" }}>CITY / RESIDENTIAL LOCATION (FOR EMERGENCY MAP PIN)</label>
                      <input type="text" value={patientCity} onChange={(e) => setPatientCity(e.target.value)} placeholder="e.g. Mumbai, Bengaluru, Pune" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, borderRadius: 6, border: '1px solid rgba(0,255,136,0.2)', background: 'rgba(0,255,136,0.04)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: 9, color: '#00ff88', fontFamily: "'Share Tech Mono'" }}>DEVICE GPS COORDINATES (AUTO-CAPTURED)</span>
                        <button type="button" onClick={() => captureRegistrationGps('user')} disabled={locatingGps} style={{ background: 'rgba(0,255,136,0.15)', border: '1px solid #00ff88', color: '#00ff88', padding: '4px 8px', borderRadius: 4, fontSize: 9, cursor: 'pointer', fontFamily: "'Share Tech Mono'" }}>
                          {locatingGps ? 'LOCATING...' : '📍 USE CURRENT GPS'}
                        </button>
                      </div>
                      <div style={{ display: 'flex', gap: 10 }}>
                        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>LATITUDE</label>
                          <input type="text" value={patientLat} onChange={(e) => setPatientLat(e.target.value)} placeholder="Auto-fetched from device" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                        </div>
                        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>LONGITUDE</label>
                          <input type="text" value={patientLng} onChange={(e) => setPatientLng(e.target.value)} placeholder="Auto-fetched from device" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>ABHA CARD NUMBER</label>
                        <input type="text" value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} placeholder="12-3456-7890-12" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>ABHA ADDRESS ID</label>
                        <input type="text" value={abhaAddress} onChange={(e) => setAbhaAddress(e.target.value)} placeholder="aditya@abdm" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>BLOOD GROUP</label>
                        <input type="text" value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)} placeholder="O+ve / B-ve" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>DATE OF BIRTH</label>
                        <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>KNOWN DRUG & METABOLIC ALLERGIES</label>
                      <input type="text" value={allergies} onChange={(e) => setAllergies(e.target.value)} placeholder="e.g. Penicillin, Peanuts" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>EXISTING CHRONIC MEDICAL CONDITIONS</label>
                      <input type="text" value={chronicConditions} onChange={(e) => setChronicConditions(e.target.value)} placeholder="e.g. Asthma, Diabetes" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>GENDER</label>
                      <select value={gender} onChange={(e) => setGender(e.target.value)} className="rl-input" style={{ width: '100%', background: 'rgba(5,15,40,0.85)' }}>
                        <option value="">Select Gender</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>

                    {/* Emergency Contact details */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: '#ffb800', fontFamily: "'Share Tech Mono'" }}>EMERGENCY CONTACT NAME (NEXT OF KIN)</label>
                      <input type="text" value={emergencyContactName} onChange={(e) => setEmergencyContactName(e.target.value)} placeholder="e.g. Jane Doe" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>RELATIONSHIP</label>
                        <input type="text" value={emergencyContactRelationship} onChange={(e) => setEmergencyContactRelationship(e.target.value)} placeholder="e.g. Spouse" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>CONTACT PHONE</label>
                        <input type="text" value={emergencyContactPhone} onChange={(e) => setEmergencyContactPhone(e.target.value)} placeholder="e.g. 9876543210" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                    </div>

                    {/* Insurance Info */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: '#00ff88', fontFamily: "'Share Tech Mono'" }}>INSURANCE PROVIDER</label>
                      <input type="text" value={insuranceProvider} onChange={(e) => setInsuranceProvider(e.target.value)} placeholder="e.g. Star Health" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>POLICY NUMBER</label>
                        <input type="text" value={policyNumber} onChange={(e) => setPolicyNumber(e.target.value)} placeholder="e.g. POL-12345" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>GROUP NUMBER</label>
                        <input type="text" value={groupNumber} onChange={(e) => setGroupNumber(e.target.value)} placeholder="e.g. GRP-6789" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: '#e0eaff', cursor: 'pointer', marginTop: 4 }}>
                      <input type="checkbox" checked={consentToShareData} onChange={(e) => setConsentToShareData(e.target.checked)} style={{ width: 14, height: 14, cursor: 'pointer', accentColor: '#00ff88' }} />
                      <span>I consent to share emergency EMR parameters under ABDM/HIPAA.</span>
                    </label>
                  </>
                ) : (
                  <>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>HOSPITAL FULL NAME</label>
                      <input type="text" value={hospitalName} onChange={(e) => setHospitalName(e.target.value)} required placeholder="e.g. City General Hospital" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>ADMINISTRATOR EMAIL</label>
                      <input type="email" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} required placeholder="admin@yourhospital.com" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>LICENSE / REGISTRATION NUMBER</label>
                      <input type="text" value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} required placeholder="e.g. REG-9910-HOSP" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>HOTLINE / PHONE NUMBER</label>
                      <input type="text" value={hospitalContact} onChange={(e) => setHospitalContact(e.target.value)} required placeholder="e.g. 022-2435-8910" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>PHYSICAL HOSPITAL ADDRESS</label>
                      <input type="text" value={hospAddress} onChange={(e) => setHospAddress(e.target.value)} required placeholder="e.g. Pune-Nashik Hwy, Narayangaon" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, borderRadius: 6, border: '1px solid rgba(0,255,136,0.2)', background: 'rgba(0,255,136,0.04)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: 9, color: '#00ff88', fontFamily: "'Share Tech Mono'" }}>HOSPITAL GPS COORDINATES (REQUIRED)</span>
                        <button type="button" onClick={() => captureRegistrationGps('hospital')} disabled={locatingGps} style={{ background: 'rgba(0,255,136,0.15)', border: '1px solid #00ff88', color: '#00ff88', padding: '4px 8px', borderRadius: 4, fontSize: 9, cursor: 'pointer', fontFamily: "'Share Tech Mono'" }}>
                          {locatingGps ? 'LOCATING...' : '📍 USE CURRENT GPS'}
                        </button>
                      </div>
                      <div style={{ display: 'flex', gap: 10 }}>
                        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>LATITUDE</label>
                          <input type="text" value={lat} onChange={(e) => setLat(e.target.value)} required placeholder="e.g. 19.1245" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                        </div>
                        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>LONGITUDE</label>
                          <input type="text" value={lng} onChange={(e) => setLng(e.target.value)} required placeholder="e.g. 73.9678" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>TOTAL BEDS</label>
                        <input type="number" value={totalBeds} onChange={(e) => setTotalBeds(e.target.value)} required className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>ICU BEDS</label>
                        <input type="number" value={icuBeds} onChange={(e) => setIcuBeds(e.target.value)} required className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>VENTILATORS</label>
                        <input type="number" value={ventilators} onChange={(e) => setVentilators(e.target.value)} required className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>AMBULANCE BAY CAPACITY</label>
                        <input type="number" value={bayCapacity} onChange={(e) => setBayCapacity(e.target.value)} required className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>SPECIALTY DEPARTMENTS</label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                        {['Trauma Care', 'Cardiology', 'Neurology', 'Pediatrics', 'ICU'].map(dept => {
                          const checked = departments.includes(dept);
                          return (
                            <label key={dept} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, color: '#e0eaff', cursor: 'pointer' }}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  if (checked) {
                                    setDepartments(departments.filter(item => item !== dept));
                                  } else {
                                    setDepartments([...departments, dept]);
                                  }
                                }}
                              />
                              {dept}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>TRAUMA CENTER TIER</label>
                        <select value={traumaTier} onChange={(e) => setTraumaTier(e.target.value)} className="rl-input" style={{ width: '100%', background: 'rgba(5,15,40,0.85)' }}>
                          <option value="Tier 1">Tier 1 (Comprehensive)</option>
                          <option value="Tier 2">Tier 2 (Major Trauma)</option>
                          <option value="Tier 3">Tier 3 (General ER)</option>
                        </select>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>NATIONAL ACCREDITATION ID</label>
                        <input type="text" value={accreditationId} onChange={(e) => setAccreditationId(e.target.value)} placeholder="e.g. NABH-9921" className="rl-input" style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                    </div>
                  </>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>ACCESS PASSWORD</label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      required
                      className="rl-input"
                      style={{ width: '100%', boxSizing: 'border-box', paddingRight: '40px' }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'rgba(160,200,255,0.6)', cursor: 'pointer', fontSize: 13 }}
                    >
                      {showPassword ? '👁️' : '👁️‍🗨️'}
                    </button>
                  </div>
                </div>
                <button type="submit" disabled={loading} className="rl-btn-primary" style={{ width: '100%', marginTop: 8 }}>
                  {loading ? 'REGISTERING...' : 'REGISTER & BUILD 2FA →'}
                </button>
              </form>
            )}
          </>
        )}
      </div>
      <FaceIdAuthModal
        phase={faceIdPhase}
        statusNote={faceIdNote}
        onCancel={() => {
          faceIdCancelRef.current = true;
          setFaceIdPhase(null);
          setLoading(false);
        }}
      />
    </div>
  );
}

/* ─── Ambulance Hub Landing Homepage (Pre-Auth) ────────────────────────── */
function AmbulanceLandingHomepage({ onLogin, onRegister, onBack }) {
  const { t } = useTranslation();
  const [ambulances, setAmbulances] = useState([]);
  const [loading, setLoading] = useState(true);
  const [regionCode, setRegionCode] = useState(() => detectDefaultCountryCode());
  const countryStd = getCountryStandard(regionCode);

  useEffect(() => {
    const fetchAmbulances = async () => {
      try {
        const res = await fetch(`${SERVER_URL}/api/ambulances`);
        if (res.ok) {
          const list = await res.json();
          setAmbulances(list);
        }
      } catch (err) {
        console.warn('[AMB WIDGET FETCH ERROR]', err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchAmbulances();
    const interval = setInterval(() => {
      if (document.hidden) return;
      fetchAmbulances();
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', flexDirection: 'column',
      background: 'radial-gradient(ellipse at 50% 10%, #150903 0%, #050201 80%)',
      fontFamily: "'Rajdhani', sans-serif", color: '#fff', position: 'relative', overflowX: 'hidden'
    }}>
      <style>{styles}</style>
      <ParticleCanvas />
      <div className="scanline" />

      {/* Main Header */}
      <header className="rl-page-header" style={{
        padding: '16px 24px', borderBottom: '1px solid rgba(255,107,53,0.25)',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        background: 'rgba(25,10,5,0.78)', backdropFilter: 'blur(10px)', zIndex: 10, gap: 12
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ fontSize: 24 }}>🚑</div>
          <div>
            <h1 style={{ fontFamily: "'Orbitron'", fontSize: 18, letterSpacing: '0.15em', color: '#ff6b35', margin: 0 }}>RESCUELINK</h1>
            <span style={{ fontSize: 9, letterSpacing: '0.2em', color: 'rgba(255,180,160,0.5)', fontFamily: "'Share Tech Mono'" }}>PARAMEDIC FLEET HUB • {countryStd.name.toUpperCase()}</span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <LanguageSwitcher compact />
          <select
            aria-label="Region"
            value={regionCode}
            onChange={(e) => { setRegionCode(e.target.value); setSelectedCountryCode(e.target.value); }}
            style={{ background: '#0b1426', border: '1px solid rgba(255,107,53,0.35)', borderRadius: 6, color: '#ffb888', fontSize: 11, padding: '6px 8px', cursor: 'pointer' }}
          >
            {COUNTRY_STANDARDS.map(c => <option key={c.code} value={c.code}>{c.flag} {c.code} ({c.ambulanceNumber})</option>)}
          </select>
          <button onClick={onBack} className="rl-btn-secondary rl-page-header-right" style={{ padding: '8px 14px', fontSize: 11 }}>
            {t('portals.mainPortal')}
          </button>
        </div>
      </header>

      {/* Hero / Action Panel */}
      <div style={{ display: 'flex', flex: 1, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '28px 16px', zIndex: 1 }}>
        <div className="rl-card" style={{ width: '100%', maxWidth: 680, padding: '28px 24px', textAlign: 'center', border: '1px solid rgba(255,107,53,0.35)', background: 'rgba(15,8,4,0.92)' }}>
          <div style={{ fontSize: 48, marginBottom: 10 }}>📟</div>
          <h2 style={{ fontFamily: "'Orbitron'", color: '#ff6b35', fontSize: 'clamp(17px, 3vw, 22px)', letterSpacing: '0.1em', margin: '0 0 10px' }}>{t('portals.ambulanceTitle')}</h2>
          <p style={{ color: 'rgba(255,200,180,0.78)', fontSize: 13.5, lineHeight: 1.55, marginBottom: 20 }}>
            {t('portals.ambulanceSubtitle')}
          </p>

          {/* 4-Step Operational Onboarding Pipeline */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8, marginBottom: 22, textAlign: 'left' }}>
            {[
              ['1. REGISTER', 'Submit Vehicle Plate & base GPS'],
              ['2. 2FA QR', 'One-time Authenticator scan'],
              ['3. WAR ROOM', 'Admin verifies license & approves'],
              ['4. GO LIVE', 'Sign in with Vehicle Plate No.']
            ].map(([step, hint]) => (
              <div key={step} style={{ padding: 10, borderRadius: 8, background: 'rgba(255,107,53,0.06)', border: '1px solid rgba(255,107,53,0.2)' }}>
                <div style={{ fontFamily: "'Orbitron'", fontSize: 10, color: '#ff8855', fontWeight: 700 }}>{step}</div>
                <div style={{ fontSize: 11, color: 'rgba(255,215,195,0.7)', marginTop: 3 }}>{hint}</div>
              </div>
            ))}
          </div>

          <div className="rl-two-btn-row" style={{ display: 'flex', gap: 14 }}>
            <button onClick={onLogin} className="rl-btn-primary" style={{ flex: 1, background: 'linear-gradient(135deg, #ff6b35 0%, #dd4b14 100%)', boxShadow: '0 4px 15px rgba(255,107,53,0.2)' }}>
              {t('portals.driverSignIn')}
            </button>
            <button onClick={onRegister} className="rl-btn-secondary" style={{ flex: 1, borderColor: '#ff6b35', color: '#ff6b35' }}>
              {t('portals.registerNewUnit')}
            </button>
          </div>
        </div>

        {/* Live status view */}
        <div className="rl-card" style={{ width: '100%', maxWidth: 880, marginTop: 28, padding: 22, textAlign: 'left' }}>
          <h3 style={{ fontFamily: "'Orbitron'", fontSize: 13, color: '#ff6b35', borderBottom: '1px solid rgba(255,107,53,0.2)', paddingBottom: 8, margin: '0 0 16px' }}>
            📡 LIVE VERIFIED AMBULANCE NETWORK ({ambulances.length})
          </h3>
          {loading ? (
            <div style={{ color: 'rgba(255,200,180,0.5)', fontSize: 12, fontFamily: "'Share Tech Mono'" }}>Pinging fleet transponders...</div>
          ) : ambulances.length === 0 ? (
            <div style={{ color: 'rgba(255,200,180,0.5)', fontSize: 12, fontFamily: "'Share Tech Mono'" }}>No verified ambulance units online yet. Register a unit above and approve it in War Room.</div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12 }}>
              {ambulances.map(a => (
                <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', padding: 12, background: 'rgba(255,255,255,0.02)', borderRadius: 8, border: '1px solid rgba(255,107,53,0.15)' }}>
                  <div>
                    <div style={{ fontFamily: "'Orbitron'", fontSize: 12, fontWeight: 'bold', color: '#ff6b35' }}>{a.vehicleNo}</div>
                    <div style={{ fontSize: 11, color: 'rgba(255,200,180,0.75)', marginTop: 2 }}>{a.driverName} · {a.type}</div>
                    <div style={{ fontSize: 10, color: 'rgba(255,200,180,0.5)', marginTop: 2 }}>{a.station_name || 'Verified Base'}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center' }}>
                    <span style={{
                      fontSize: 9, fontFamily: "'Share Tech Mono'", fontWeight: 'bold', padding: '3px 8px', borderRadius: 4,
                      background: !!a.is_active ? 'rgba(0,255,136,0.1)' : 'rgba(180,120,50,0.15)',
                      color: !!a.is_active ? '#00ff88' : '#ffb800',
                      border: `1px solid ${!!a.is_active ? '#00ff88' : '#ffb800'}`
                    }}>
                      {!!a.is_active ? 'ONLINE ✔' : 'OFF DUTY'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ─── Hospital Unit Landing Homepage (Pre-Auth) ─────────────────────────── */
function HospitalLandingHomepage({ onLogin, onRegister, onBack }) {
  const { t } = useTranslation();
  const [hospitals, setHospitals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [regionCode, setRegionCode] = useState(() => detectDefaultCountryCode());
  const countryStd = getCountryStandard(regionCode);

  useEffect(() => {
    const fetchHospitals = async () => {
      try {
        const res = await fetch(`${SERVER_URL}/api/hospitals`);
        if (res.ok) {
          const list = await res.json();
          setHospitals(list);
        }
      } catch (err) {
        console.warn('[HOSP WIDGET FETCH ERROR]', err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchHospitals();
    const interval = setInterval(() => {
      if (document.hidden) return;
      fetchHospitals();
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', flexDirection: 'column',
      background: 'radial-gradient(ellipse at 50% 10%, #031526 0%, #01050a 80%)',
      fontFamily: "'Rajdhani', sans-serif", color: '#fff', position: 'relative', overflowX: 'hidden'
    }}>
      <style>{styles}</style>
      <ParticleCanvas />
      <div className="scanline" />

      {/* Main Header */}
      <header className="rl-page-header" style={{
        padding: '16px 24px', borderBottom: '1px solid rgba(0,200,255,0.25)',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        background: 'rgba(5,20,40,0.78)', backdropFilter: 'blur(10px)', zIndex: 10, gap: 12
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ fontSize: 24 }}>🏥</div>
          <div>
            <h1 style={{ fontFamily: "'Orbitron'", fontSize: 18, letterSpacing: '0.15em', color: '#00c8ff', margin: 0 }}>RESCUELINK</h1>
            <span style={{ fontSize: 9, letterSpacing: '0.2em', color: 'rgba(160,200,255,0.5)', fontFamily: "'Share Tech Mono'" }}>MEDICAL COMMAND GATEWAY • {countryStd.ehrStandard}</span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <LanguageSwitcher compact />
          <select
            aria-label="Region"
            value={regionCode}
            onChange={(e) => { setRegionCode(e.target.value); setSelectedCountryCode(e.target.value); }}
            style={{ background: '#071426', border: '1px solid rgba(0,200,255,0.35)', borderRadius: 6, color: '#00c8ff', fontSize: 11, padding: '6px 8px', cursor: 'pointer' }}
          >
            {COUNTRY_STANDARDS.map(c => <option key={c.code} value={c.code}>{c.flag} {c.code} ({c.ehrStandard})</option>)}
          </select>
          <button onClick={onBack} className="rl-btn-secondary rl-page-header-right" style={{ padding: '8px 14px', fontSize: 11 }}>
            {t('portals.mainPortal')}
          </button>
        </div>
      </header>

      {/* Hero / Action Panel */}
      <div style={{ display: 'flex', flex: 1, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '28px 16px', zIndex: 1 }}>
        <div className="rl-card" style={{ width: '100%', maxWidth: 680, padding: '28px 24px', textAlign: 'center', border: '1px solid rgba(0,200,255,0.35)', background: 'rgba(4,10,24,0.92)' }}>
          <div style={{ fontSize: 48, marginBottom: 10 }}>🏢</div>
          <h2 style={{ fontFamily: "'Orbitron'", color: '#00c8ff', fontSize: 'clamp(17px, 3vw, 22px)', letterSpacing: '0.1em', margin: '0 0 10px' }}>{t('portals.hospitalTitle')}</h2>
          <p style={{ color: 'rgba(160,200,255,0.78)', fontSize: 13.5, lineHeight: 1.55, marginBottom: 20 }}>
            Synchronize ER trauma bay capacity, assign attending clinicians, lock ICU/OT/blood-bank readiness live with inbound paramedics, and export HL7 FHIR R4 + {countryStd.privacyStandard} handover bundles.
          </p>

          {/* 4-Step Activation Flow */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8, marginBottom: 22, textAlign: 'left' }}>
            {[
              ['1. REGISTER', 'Submit Reg No, GPS & bed counts'],
              ['2. 2FA QR', 'One-time Authenticator scan'],
              ['3. WAR ROOM', 'Authority verifies credentials'],
              ['4. ADMIT LIVE', 'Sign in with Reg No. or Email']
            ].map(([step, hint]) => (
              <div key={step} style={{ padding: 10, borderRadius: 8, background: 'rgba(0,200,255,0.06)', border: '1px solid rgba(0,200,255,0.2)' }}>
                <div style={{ fontFamily: "'Orbitron'", fontSize: 10, color: '#00c8ff', fontWeight: 700 }}>{step}</div>
                <div style={{ fontSize: 11, color: 'rgba(190,220,255,0.72)', marginTop: 3 }}>{hint}</div>
              </div>
            ))}
          </div>

          <div className="rl-two-btn-row" style={{ display: 'flex', gap: 14 }}>
            <button onClick={onLogin} className="rl-btn-primary" style={{ flex: 1, background: 'linear-gradient(135deg, #00c8ff 0%, #0072ff 100%)', boxShadow: '0 4px 15px rgba(0,200,255,0.2)' }}>
              {t('portals.commandSignIn')}
            </button>
            <button onClick={onRegister} className="rl-btn-secondary" style={{ flex: 1, borderColor: '#00c8ff', color: '#00c8ff' }}>
              {t('portals.registerClinic')}
            </button>
          </div>
        </div>

        {/* Live status view */}
        <div className="rl-card" style={{ width: '100%', maxWidth: 880, marginTop: 28, padding: 22, textAlign: 'left' }}>
          <h3 style={{ fontFamily: "'Orbitron'", fontSize: 13, color: '#00c8ff', borderBottom: '1px solid rgba(0,200,255,0.2)', paddingBottom: 8, margin: '0 0 16px' }}>
            🏥 ACTIVE TRAUMA CENTERS & ICU BEDS ({hospitals.length})
          </h3>
          {loading ? (
            <div style={{ color: 'rgba(160,200,255,0.5)', fontSize: 12, fontFamily: "'Share Tech Mono'" }}>Pinging trauma databases...</div>
          ) : hospitals.length === 0 ? (
            <div style={{ color: 'rgba(160,200,255,0.5)', fontSize: 12, fontFamily: "'Share Tech Mono'" }}>No verified clinics registered yet.</div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12 }}>
              {hospitals.map(h => (
                <div key={h.id} style={{ display: 'flex', justifyContent: 'space-between', padding: 12, background: 'rgba(255,255,255,0.02)', borderRadius: 8, border: '1px solid rgba(0,200,255,0.15)' }}>
                  <div>
                    <div style={{ fontFamily: "'Orbitron'", fontSize: 12, fontWeight: 'bold', color: '#00c8ff' }}>{h.name}</div>
                    <div style={{ fontSize: 11, color: 'rgba(160,200,255,0.75)', marginTop: 2 }}>ICU: {h.icu_beds || 0} · Vents: {h.ventilators || 0}</div>
                    <div style={{ fontSize: 10, color: 'rgba(160,200,255,0.5)', marginTop: 2 }}>{h.trauma_tier || 'Trauma ER'} {h.city ? `• ${h.city}` : ''}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center' }}>
                    <span style={{ fontSize: 9, fontFamily: "'Share Tech Mono'", color: '#00ff88', background: 'rgba(0,255,136,0.1)', padding: '3px 8px', borderRadius: 4, border: '1px solid #00ff88' }}>
                      ONLINE
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ─── RescueLink Landing Portal Homepage ──────────────────────────────── */
function LandingHomepage({ onSelectRole }) {
  const { t } = useTranslation();
  const [ambulances, setAmbulances] = useState([]);
  const [hospitals, setHospitals] = useState([]);
  const [loading, setLoading] = useState(false);
  const [directorySearch, setDirectorySearch] = useState('');
  const [regionCode, setRegionCode] = useState(() => detectDefaultCountryCode());
  const countryStd = getCountryStandard(regionCode);

  useEffect(() => {
    // Clear legacy local storage cache containing demo seed entities
    try {
      localStorage.removeItem('rescuelink_cached_ambulances');
      localStorage.removeItem('rescuelink_cached_hospitals');
    } catch (e) {}

    let isMounted = true;
    const fetchRegistry = async (retryCount = 0) => {
      try {
        const [resAmb, resHosp] = await Promise.all([
          fetch(`${SERVER_URL}/api/ambulances`),
          fetch(`${SERVER_URL}/api/hospitals`)
        ]);
        if (resAmb.ok) {
          const list = await resAmb.json();
          if (isMounted && Array.isArray(list)) {
            setAmbulances(list);
          }
        }
        if (resHosp.ok) {
          const list = await resHosp.json();
          if (isMounted && Array.isArray(list)) {
            setHospitals(list);
          }
        }
        // If empty result on initial load, retry after short delay for Render wake-up
        if ((!resAmb.ok || !resHosp.ok) && retryCount < 4) {
          setTimeout(() => {
            if (isMounted) fetchRegistry(retryCount + 1);
          }, 3000);
        }
      } catch (err) {
        console.warn('[WIDGET FETCH ERROR]', err.message);
        if (retryCount < 4) {
          setTimeout(() => {
            if (isMounted) fetchRegistry(retryCount + 1);
          }, 3000);
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    fetchRegistry();
    const interval = setInterval(() => {
      if (document.hidden) return;
      fetchRegistry();
    }, 15000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  const totalIcuBeds = hospitals.reduce((acc, h) => acc + (parseInt(h.icu_beds, 10) || 0), 0);
  const totalVents = hospitals.reduce((acc, h) => acc + (parseInt(h.ventilators, 10) || 0), 0);
  const q = directorySearch.trim().toLowerCase();
  const filteredAmbs = ambulances.filter(a => !q || `${a.vehicleNo || ''} ${a.driverName || ''} ${a.station_name || ''} ${a.type || ''}`.toLowerCase().includes(q));
  const filteredHosps = hospitals.filter(h => !q || `${h.name || ''} ${h.city || ''} ${h.state || ''} ${h.trauma_tier || ''}`.toLowerCase().includes(q));

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', flexDirection: 'column',
      background: 'radial-gradient(ellipse at 50% 10%, #081b33 0%, #030812 80%)',
      fontFamily: "'Rajdhani', sans-serif", color: '#fff', position: 'relative', overflowX: 'hidden'
    }}>
      <style>{styles}</style>
      <ParticleCanvas />
      <div className="scanline" />

      {/* Top Responsive Global Bar */}
      <header className="rl-page-header" style={{
        padding: '12px 20px', borderBottom: '1px solid rgba(0,200,255,0.18)',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12,
        background: 'rgba(3, 10, 24, 0.82)', backdropFilter: 'blur(10px)', zIndex: 10
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 20 }}>✚</span>
          <div>
            <div style={{ fontFamily: "'Orbitron'", fontSize: 13, fontWeight: 800, color: '#00c8ff', letterSpacing: '0.1em' }}>{t('landing.brandTitle')}</div>
            <div style={{ fontSize: 10, color: 'rgba(160,200,255,0.55)', fontFamily: "'Share Tech Mono'" }}>{t('landing.brandSubtitle')}</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <LanguageSwitcher compact />
          <select
            aria-label="Global Emergency Standard"
            value={regionCode}
            onChange={(e) => { setRegionCode(e.target.value); setSelectedCountryCode(e.target.value); }}
            style={{ background: '#071426', border: '1px solid rgba(0,200,255,0.35)', borderRadius: 6, color: '#00c8ff', fontSize: 11, padding: '6px 8px', cursor: 'pointer' }}
          >
            {COUNTRY_STANDARDS.map(c => (
              <option key={c.code} value={c.code}>{c.flag} {c.name} ({c.ambulanceNumber}/{c.universalEmergency})</option>
            ))}
          </select>
          <a
            href={`tel:${countryStd.ambulanceNumber}`}
            style={{
              padding: '6px 12px', borderRadius: 6, background: 'rgba(255,68,68,0.16)', border: '1px solid rgba(255,68,68,0.55)',
              color: '#ff6666', fontFamily: "'Orbitron'", fontSize: 10, fontWeight: 700, textDecoration: 'none', whiteSpace: 'nowrap'
            }}
          >
            📞 {countryStd.flag} {countryStd.ambulanceNumber} / {countryStd.universalEmergency}
          </a>
        </div>
      </header>

      {/* Centered cross emblem */}
      <div style={{ position: 'relative', width: 96, height: 96, margin: '40px auto 20px', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1 }}>
        <div style={{
          width: 80, height: 80,
          border: '2px solid rgba(255,60,60,0.6)',
          borderRadius: '50%',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 0 30px rgba(255,60,60,0.3), inset 0 0 20px rgba(255,60,60,0.1)',
        }}>
          <div style={{ position: 'relative', width: 36, height: 36 }}>
            <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 8, background: 'rgba(255,60,60,0.9)', transform: 'translateY(-50%)', borderRadius: 2 }} />
            <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 8, background: 'rgba(255,60,60,0.9)', transform: 'translateX(-50%)', borderRadius: 2 }} />
          </div>
        </div>
        <div style={{
          position: 'absolute', inset: 0,
          border: '1px solid rgba(0,200,255,0.2)',
          borderRadius: '50%',
          animation: 'holo-rotate 8s linear infinite',
          borderTop: '1px solid rgba(0,200,255,0.6)',
        }} />
      </div>

      {/* Hero section */}
      <div style={{ textShadow: '0 0 10px rgba(0,0,0,0.5)', padding: '6px 16px 36px', textAlign: 'center', zIndex: 1 }}>
        <h1 style={{
          fontFamily: "'Orbitron', monospace", fontSize: 'clamp(19px, 3.8vw, 30px)',
          fontWeight: 900, letterSpacing: '0.12em',
          color: '#00c8ff',
          textShadow: '0 0 20px rgba(0,200,255,0.6)',
          margin: '0 0 10px'
        }}>
          {t('landing.heroTitle')}
        </h1>
        <p style={{ color: 'rgba(180,215,255,0.75)', fontSize: 13.5, maxWidth: 760, margin: '0 auto 18px', lineHeight: 1.5 }}>
          {t('landing.heroSubtitle')}
        </p>

        {/* Live Telemetry & Compliance Bar */}
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10,
          maxWidth: 820, margin: '0 auto 28px', padding: '12px 16px',
          border: '1px solid rgba(0,200,255,0.18)', borderRadius: 10,
          background: 'rgba(0,200,255,0.04)'
        }}>
          {[
            [t('landing.telemetryFleet'), `${ambulances.length} UNITS`, '#ff6b35'],
            [t('landing.telemetryHospitals'), `${hospitals.length} ONLINE`, '#00c8ff'],
            [t('landing.telemetryIcu'), `${totalIcuBeds} BEDS • ${totalVents} VENT`, '#00ff88'],
            [t('landing.telemetryStandards'), `${countryStd.ehrStandard}`, '#a78bfa'],
            [t('landing.telemetryCompliance'), `${countryStd.privacyStandard}`, '#ffb800']
          ].map(([label, val, color]) => (
            <div key={label} style={{ textAlign: 'center', padding: '4px 6px' }}>
              <div style={{ fontSize: 9, color: 'rgba(160,200,255,0.55)', letterSpacing: '0.14em', fontFamily: "'Share Tech Mono'" }}>{label}</div>
              <div style={{ fontSize: 12.5, color, fontWeight: 700, fontFamily: "'Orbitron'", marginTop: 3 }}>{val}</div>
            </div>
          ))}
        </div>

        {/* Gateways Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 16, maxWidth: 1200, margin: '0 auto 36px' }}>
          {[
            { role: 'user', emoji: '🧍', title: t('landing.gateways.user.title'), desc: t('landing.gateways.user.desc'), color: '#00ff88', badge: t('landing.gateways.user.badge') },
            { role: 'ambulance', emoji: '🚑', title: t('landing.gateways.ambulance.title'), desc: t('landing.gateways.ambulance.desc'), color: '#ff6b35', badge: t('landing.gateways.ambulance.badge') },
            { role: 'hospital', emoji: '🏥', title: t('landing.gateways.hospital.title'), desc: t('landing.gateways.hospital.desc'), color: '#00c8ff', badge: t('landing.gateways.hospital.badge') },
            { role: 'admin', emoji: '🏛️', title: t('landing.gateways.admin.title'), desc: t('landing.gateways.admin.desc'), color: '#cc00ff', badge: t('landing.gateways.admin.badge') },
            { role: 'family', emoji: '👨‍👩‍👧', title: t('landing.gateways.family.title'), desc: t('landing.gateways.family.desc'), color: '#ffb800', badge: t('landing.gateways.family.badge') }
          ].map(g => (
            <VelocityTiltCard
              key={g.role}
              onClick={() => onSelectRole(g.role)}
              className="rl-card rl-gateway-card"
              maxTilt={6}
              style={{
                width: '100%', padding: 22, cursor: 'pointer', display: 'flex', flexDirection: 'column',
                alignItems: 'center', transition: 'border-color 0.25s, box-shadow 0.25s', border: `1px solid ${g.color}44`,
                background: 'rgba(6, 16, 38, 0.82)'
              }}
            >
              <span style={{ fontSize: 9, fontFamily: "'Share Tech Mono'", color: g.color, border: `1px solid ${g.color}55`, padding: '2px 8px', borderRadius: 10, marginBottom: 10 }}>{g.badge}</span>
              <div style={{ fontSize: 36, marginBottom: 10 }}>{g.emoji}</div>
              <h3 style={{ fontFamily: "'Orbitron'", fontSize: 13, color: g.color, letterSpacing: '0.08em', margin: '0 0 8px' }}>{g.title}</h3>
              <p style={{ fontSize: 12, color: 'rgba(180,210,255,0.72)', textAlign: 'center', margin: 0, lineHeight: 1.45, flex: 1 }}>{g.desc}</p>
              <MagneticButton
                type="button"
                className="rl-custom-ui"
                onClick={(e) => { e.stopPropagation(); onSelectRole(g.role); }}
                style={{
                  width: '100%', marginTop: 14, padding: '8px 12px',
                  background: `linear-gradient(135deg, ${g.color}22, ${g.color}38)`,
                  border: `1px solid ${g.color}66`, borderRadius: 6,
                  color: g.color, fontFamily: "'Orbitron'", fontSize: 10, fontWeight: 700,
                  letterSpacing: '0.1em', cursor: 'pointer'
                }}
              >
                {t('landing.enterPortal')}
              </MagneticButton>
            </VelocityTiltCard>
          ))}
        </div>

        {/* Directory Search Filter */}
        <div style={{ maxWidth: 1200, margin: '0 auto 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ fontFamily: "'Orbitron'", fontSize: 12, color: 'rgba(160,200,255,0.75)' }}>{t('landing.directoryTitle')}</div>
          <input
            type="text"
            value={directorySearch}
            onChange={(e) => setDirectorySearch(e.target.value)}
            placeholder={t('landing.directoryFilter')}
            style={{ width: '100%', maxWidth: 380, padding: '8px 12px', borderRadius: 6, background: 'rgba(5,15,40,0.9)', border: '1px solid rgba(0,200,255,0.25)', color: '#e0eaff', fontSize: 12, outline: 'none' }}
          />
        </div>

        {/* Live Registries split directories */}
        <div className="rl-directory-split" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 24, maxWidth: 1200, margin: '0 auto 36px', textAlign: 'left' }}>
          {/* Paramedic Fleet status directory */}
          <div className="rl-card rl-directory-panel" style={{ padding: 22 }}>
            <h3 style={{ fontFamily: "'Orbitron'", fontSize: 13.5, color: '#ff6b35', borderBottom: '1px solid rgba(255,107,53,0.3)', paddingBottom: 10, margin: '0 0 14px', letterSpacing: '0.08em' }}>
              📡 {t('landing.fleetDirectory')} ({filteredAmbs.length})
            </h3>
            {loading ? (
              <div style={{ color: 'rgba(160,200,255,0.4)', fontSize: 12, fontFamily: "'Share Tech Mono'" }}>Pinging fleet logs...</div>
            ) : filteredAmbs.length === 0 ? (
              <div style={{ color: 'rgba(160,200,255,0.5)', fontSize: 12, fontFamily: "'Share Tech Mono'" }}>No verified ambulance units online. Register a unit & approve via War Room.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 300, overflowY: 'auto' }}>
                {filteredAmbs.map(a => (
                  <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px', background: 'rgba(0,200,255,0.03)', borderRadius: 6, border: '1px solid rgba(0,200,255,0.12)', gap: 8 }}>
                    <div>
                      <div style={{ fontFamily: "'Orbitron'", fontSize: 12, fontWeight: 'bold', color: '#00c8ff' }}>{a.vehicleNo}</div>
                      <div style={{ fontSize: 11.5, color: 'rgba(180,210,255,0.75)' }}>Driver: {a.driverName} • {a.type} • {a.station_name || 'Verified'}</div>
                    </div>
                    <div style={{ textAlign: 'right', display: 'flex', alignItems: 'center' }}>
                      <span style={{ fontSize: 10, fontFamily: "'Share Tech Mono'", color: a.is_active ? '#00ff88' : '#ff3333', background: a.is_active ? 'rgba(0,255,136,0.1)' : 'rgba(255,51,51,0.1)', padding: '3px 8px', borderRadius: 4, border: `1px solid ${a.is_active ? '#00ff88' : '#ff3333'}` }}>
                        {a.is_active ? 'ACTIVE / READY' : 'ON BREAK'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Hospital Center capacity directory */}
          <div className="rl-card rl-directory-panel" style={{ padding: 22 }}>
            <h3 style={{ fontFamily: "'Orbitron'", fontSize: 13.5, color: '#00c8ff', borderBottom: '1px solid rgba(0,200,255,0.3)', paddingBottom: 10, margin: '0 0 14px', letterSpacing: '0.08em' }}>
              🏥 {t('landing.hospitalDirectory')} ({filteredHosps.length})
            </h3>
            {loading ? (
              <div style={{ color: 'rgba(160,200,255,0.4)', fontSize: 12, fontFamily: "'Share Tech Mono'" }}>Pinging trauma databases...</div>
            ) : filteredHosps.length === 0 ? (
              <div style={{ color: 'rgba(160,200,255,0.5)', fontSize: 12, fontFamily: "'Share Tech Mono'" }}>No verified trauma centers online.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 300, overflowY: 'auto' }}>
                {filteredHosps.map(h => (
                  <div key={h.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px', background: 'rgba(0,200,255,0.03)', borderRadius: 6, border: '1px solid rgba(0,200,255,0.12)', gap: 8 }}>
                    <div>
                      <div style={{ fontFamily: "'Orbitron'", fontSize: 12, fontWeight: 'bold', color: '#00c8ff' }}>{h.name}</div>
                      <div style={{ fontSize: 11.5, color: 'rgba(180,210,255,0.75)' }}>ICU: {h.icu_beds || 0} • Ventilators: {h.ventilators || 0} {h.city ? `• ${h.city}` : ''}</div>
                    </div>
                    <div style={{ textAlign: 'right', display: 'flex', alignItems: 'center' }}>
                      <span style={{ fontSize: 10, fontFamily: "'Share Tech Mono'", color: '#00ff88', background: 'rgba(0,255,136,0.1)', padding: '3px 8px', borderRadius: 4, border: '1px solid #00ff88' }}>
                        ONLINE
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Global Capabilities & Enterprise Architecture Strip */}
        <div style={{ maxWidth: 1200, margin: '0 auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 14, textAlign: 'left' }}>
          {[
            ['📍 ZERO-FALLBACK RADIUS DISPATCH', 'Deterministic 10 km ambulance & 20 km shortest-ETA hospital matching with instant automated re-offer on decline/cancel.'],
            ['🧠 AI TRIAGE & GREEN CORRIDOR', 'Real-time NEWS2 deterioration scoring paired with intersection signal preemption and mid-journey hospital rerouting.'],
            ['🌐 OFFLINE RURAL & MULTILINGUAL', 'English, Hindi & Marathi voice-to-SOS notes, offline SMS/USSD failover, and multi-country 112 / 911 / 999 helpline presets.'],
            ['🛡️ ENTERPRISE COMPLIANCE', 'One-time 2FA Authenticator, AES-256 PII vault, SHA-256 hash-chained Audit Ledger, and full War Room governance controls.']
          ].map(([title, desc]) => (
            <div key={title} className="rl-card" style={{ padding: 16, borderRadius: 10, background: 'rgba(6,16,38,0.65)', border: '1px solid rgba(0,200,255,0.14)' }}>
              <div style={{ fontFamily: "'Orbitron'", fontSize: 11, color: '#00ff88', fontWeight: 700, marginBottom: 6 }}>{title}</div>
              <div style={{ fontSize: 12, color: 'rgba(180,210,255,0.7)', lineHeight: 1.5 }}>{desc}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ─── Security Modal Component ───────────────────────────────────────────── */
function SecurityModal({ isOpen, onClose, token }) {
  const [mfaActive, setMfaActive] = useState(false);
  const [backupCodesCount, setBackupCodesCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  // Setup flow
  const [setupMode, setSetupMode] = useState(false);
  const [qrCode, setQrCode] = useState('');
  const [tempSecret, setTempSecret] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [newBackupCodes, setNewBackupCodes] = useState([]);

  // Disable flow
  const [disableMode, setDisableMode] = useState(false);
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    fetchMfaStatus();
  }, [isOpen]);

  const fetchMfaStatus = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${SERVER_URL}/api/auth/me`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch user data');

      const isMfa = !!data.totp_secret;
      setMfaActive(isMfa);
      if (isMfa) {
        const resCodes = await fetch(`${SERVER_URL}/api/mfa/backup-codes`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const codesData = await resCodes.json();
        setBackupCodesCount(codesData.remainingCount || 0);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSetupInit = async () => {
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch(`${SERVER_URL}/api/mfa/setup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed setup');
      setQrCode(data.qrCode);
      setTempSecret(data.tempSecret);
      setSetupMode(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyAndEnable = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${SERVER_URL}/api/mfa/enable`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ code: verifyCode, tempSecret })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Activation failed');

      setNewBackupCodes(data.backupCodes || []);
      setMfaActive(true);
      setSetupMode(false);
      setMessage('Two-factor authentication enabled successfully!');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDisableMfa = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${SERVER_URL}/api/mfa/disable`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ password, code: totpCode })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Deactivation failed');

      setMfaActive(false);
      setDisableMode(false);
      setPassword('');
      setTotpCode('');
      setMessage('Two-factor authentication disabled.');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const resetState = () => {
    setSetupMode(false);
    setDisableMode(false);
    setQrCode('');
    setTempSecret('');
    setVerifyCode('');
    setNewBackupCodes([]);
    setPassword('');
    setTotpCode('');
    setError('');
    setMessage('');
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 12000,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'rgba(5,13,26,0.85)', backdropFilter: 'blur(8px)',
      fontFamily: "'Rajdhani', sans-serif",
      padding: '16px', boxSizing: 'border-box', overflowY: 'auto'
    }}>
      <div style={{
        width: '100%', maxWidth: 500, padding: 32,
        background: 'rgba(10,22,48,0.95)',
        border: '1px solid rgba(0,200,255,0.4)',
        borderRadius: 12, boxShadow: '0 20px 50px rgba(0,0,0,0.6)',
        position: 'relative', maxHeight: '90vh', overflowY: 'auto',
        margin: 'auto'
      }}>
        <button
          type="button"
          className="rl-icon-btn"
          aria-label="Close Security Center"
          onClick={resetState}
          style={{
            position: 'absolute', top: 16, right: 16,
            background: 'none', border: 'none', color: 'rgba(160,200,255,0.6)',
            fontSize: 20, cursor: 'pointer', transition: 'color 0.2s'
          }}
          onMouseEnter={(e) => e.target.style.color = '#ff3333'}
          onMouseLeave={(e) => e.target.style.color = 'rgba(160,200,255,0.6)'}
        >
          ✕
        </button>

        <h3 style={{
          fontFamily: "'Orbitron', sans-serif", fontSize: 20,
          color: '#00c8ff', marginBottom: 6, letterSpacing: '0.1em'
        }}>SECURITY CENTER</h3>
        <p style={{
          color: 'rgba(160,200,255,0.5)', fontSize: 11,
          letterSpacing: '0.15em', marginBottom: 20, fontFamily: "'Share Tech Mono'"
        }}>IDENTITY AND ACCESS AUDITING</p>

        {error && (
          <div style={{
            padding: 12, background: 'rgba(255,50,50,0.1)',
            border: '1px solid rgba(255,50,50,0.4)', borderRadius: 6,
            color: '#ff8888', marginBottom: 16, fontSize: 13,
            textAlign: 'center', fontFamily: "'Share Tech Mono'"
          }}>{error}</div>
        )}

        {message && (
          <div style={{
            padding: 12, background: 'rgba(0,255,136,0.1)',
            border: '1px solid rgba(0,255,136,0.4)', borderRadius: 6,
            color: '#00ff88', marginBottom: 16, fontSize: 13,
            textAlign: 'center', fontFamily: "'Share Tech Mono'"
          }}>{message}</div>
        )}

        {setupMode && (
          <form onSubmit={handleVerifyAndEnable} style={{ display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'center' }}>
            <p style={{ color: 'rgba(160,200,255,0.8)', fontSize: 13, textAlign: 'center' }}>
              Scan the QR code below with your authenticator app (Google Authenticator, Duo, etc.) to set up 2FA:
            </p>
            {qrCode ? (
              <img src={qrCode} alt="MFA QR Code" style={{ border: '4px solid #fff', borderRadius: 8, width: 180, height: 180 }} />
            ) : (
              <div style={{ width: 180, height: 180, background: '#050f28', border: '1px dashed #00c8ff', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#00c8ff' }}>Loading...</div>
            )}

            <div style={{ width: '100%' }}>
              <FoldOtpVerification
                value={verifyCode}
                onChange={(val) => { setVerifyCode(val); if (error) setError(''); }}
                status={loading ? 'checking' : newBackupCodes.length > 0 ? 'success' : error ? 'error' : 'idle'}
                errorMessage={error}
                autoTriggerLength={0}
                title="Verify 2FA Setup"
                subtitle="Enter the 6-digit authenticator code"
                variant="compact"
              />
            </div>

            <div style={{ display: 'flex', gap: 12, width: '100%' }}>
              <button
                type="submit"
                disabled={loading}
                style={{
                  flex: 1, padding: 12, background: 'linear-gradient(135deg, #00ff8822, #00ff8844)',
                  border: '1px solid #00ff88', borderRadius: 6, color: '#00ff88',
                  fontFamily: "'Orbitron'", fontSize: 12, fontWeight: 700, cursor: 'pointer'
                }}
              >
                VERIFY & ENABLE
              </button>
              <button
                type="button"
                onClick={() => setSetupMode(false)}
                style={{
                  flex: 1, padding: 12, background: 'rgba(255,255,255,0.05)',
                  border: '1px solid rgba(255,255,255,0.15)', borderRadius: 6, color: 'rgba(160,200,255,0.7)',
                  fontFamily: "'Orbitron'", fontSize: 12, fontWeight: 700, cursor: 'pointer'
                }}
              >
                CANCEL
              </button>
            </div>
          </form>
        )}

        {disableMode && (
          <form onSubmit={handleDisableMfa} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p style={{ color: 'rgba(160,200,255,0.8)', fontSize: 13 }}>
              Enter your password and current verification code to disable Two-Factor Authentication:
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ fontSize: 11, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>PASSWORD</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                required
                style={{
                  padding: 12, background: 'rgba(5,15,40,0.6)',
                  border: '1px solid rgba(0,200,255,0.2)', borderRadius: 6,
                  color: '#fff', fontSize: 14, outline: 'none'
                }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ fontSize: 11, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>2FA VERIFICATION CODE</label>
              <input
                type="text"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="6-digit code"
                required
                style={{
                  padding: 12, background: 'rgba(5,15,40,0.6)',
                  border: '1px solid rgba(0,200,255,0.2)', borderRadius: 6,
                  color: '#fff', fontSize: 14, outline: 'none', textAlign: 'center', letterSpacing: '2px'
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: 12 }}>
              <button
                type="submit"
                disabled={loading}
                style={{
                  flex: 1, padding: 12, background: 'linear-gradient(135deg, #ff333322, #ff333344)',
                  border: '1px solid #ff3333', borderRadius: 6, color: '#ff8888',
                  fontFamily: "'Orbitron'", fontSize: 12, fontWeight: 700, cursor: 'pointer'
                }}
              >
                DISABLE MFA
              </button>
              <button
                type="button"
                onClick={() => setDisableMode(false)}
                style={{
                  flex: 1, padding: 12, background: 'rgba(255,255,255,0.05)',
                  border: '1px solid rgba(255,255,255,0.15)', borderRadius: 6, color: 'rgba(160,200,255,0.7)',
                  fontFamily: "'Orbitron'", fontSize: 12, fontWeight: 700, cursor: 'pointer'
                }}
              >
                CANCEL
              </button>
            </div>
          </form>
        )}

        {newBackupCodes.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ padding: 12, background: 'rgba(255,184,0,0.1)', border: '1px solid rgba(255,184,0,0.4)', borderRadius: 6, color: '#ffb800', fontSize: 12 }}>
              ⚠️ WARNING: Save these recovery codes now! You can use these codes to log in if you lose access to your authenticator app. They will not be shown again.
            </div>

            <div style={{
              display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, padding: 16,
              background: '#050f28', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 6
            }}>
              {newBackupCodes.map((c, index) => (
                <div key={index} style={{ fontFamily: "'Share Tech Mono'", fontSize: 14, color: '#fff', textAlign: 'center', padding: '6px', background: 'rgba(255,255,255,0.02)', borderRadius: 4 }}>
                  {c}
                </div>
              ))}
            </div>

            <button
              onClick={() => setNewBackupCodes([])}
              style={{
                padding: 12, background: 'linear-gradient(135deg, #00c8ff22, #00c8ff44)',
                border: '1px solid #00c8ff', borderRadius: 6, color: '#00c8ff',
                fontFamily: "'Orbitron'", fontSize: 12, fontWeight: 700, cursor: 'pointer'
              }}
            >
              I HAVE SAVED THEM
            </button>
          </div>
        )}

        {!setupMode && !disableMode && newBackupCodes.length === 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div style={{
              display: 'flex', alignItems: 'center', gap: 16, padding: 16,
              background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(160,200,255,0.1)',
              borderRadius: 8
            }}>
              <div style={{ fontSize: 32 }}>{mfaActive ? '🛡️' : '🔓'}</div>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: mfaActive ? '#00ff88' : '#ffb800' }}>
                  {mfaActive ? 'TWO-FACTOR ACTIVE' : 'TWO-FACTOR DISABLED'}
                </div>
                <div style={{ fontSize: 12, color: 'rgba(160,200,255,0.6)' }}>
                  {mfaActive
                    ? `Protected by Authenticator. Remaining backup codes: ${backupCodesCount}`
                    : 'Access is vulnerable. Enable authenticator app security.'}
                </div>
              </div>
            </div>

            {mfaActive ? (
              <button
                onClick={() => setDisableMode(true)}
                style={{
                  padding: 14, background: 'rgba(255,50,50,0.1)',
                  border: '1px solid #ff3333', borderRadius: 6, color: '#ff8888',
                  fontFamily: "'Orbitron'", fontSize: 13, fontWeight: 700, letterSpacing: '0.1em', cursor: 'pointer'
                }}
              >
                DISABLE TWO-FACTOR ACCESS
              </button>
            ) : (
              <button
                onClick={handleSetupInit}
                disabled={loading}
                style={{
                  padding: 14, background: 'linear-gradient(135deg, #00c8ff22, #00c8ff44)',
                  border: '1px solid #00c8ff', borderRadius: 6, color: '#00c8ff',
                  fontFamily: "'Orbitron'", fontSize: 13, fontWeight: 700, letterSpacing: '0.1em', cursor: 'pointer'
                }}
              >
                ENABLE MFA PROTECTION →
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ─── Main App ──────────────────────────────────────────────────────────── */
export default function App() {
  const [token, setToken] = useState(() => {
    // Purge legacy localStorage tokens to ensure explicit sessionStorage session handling
    localStorage.removeItem('rescuelink_token');
    localStorage.removeItem('rescuelink_user');
    localStorage.removeItem('rescueLinkRole');
    localStorage.removeItem('hospital_auth');

    const urlParams = new URLSearchParams(window.location.search);
    const urlToken = urlParams.get('token');
    if (urlToken) {
      sessionStorage.setItem('rescuelink_token', urlToken);
      return urlToken;
    }
    const savedToken = sessionStorage.getItem('rescuelink_token');
    const savedUser = sessionStorage.getItem('rescuelink_user');
    if (savedToken && savedUser) {
      return savedToken;
    }
    sessionStorage.removeItem('rescuelink_token');
    sessionStorage.removeItem('rescuelink_user');
    return null;
  });

  const [role, setRole] = useState(() => {
    const savedUserStr = sessionStorage.getItem('rescuelink_user');
    if (savedUserStr) {
      try {
        const u = JSON.parse(savedUserStr);
        let derivedRole = 'user';
        if (u.role === 'doctor' || u.role === 'hospital_admin') derivedRole = 'hospital';
        else if (u.role === 'paramedic') derivedRole = 'ambulance';
        else if (u.role === 'city_admin') derivedRole = 'admin';
        else if (u.role === 'family') derivedRole = 'family';
        else if (u.role === 'patient') derivedRole = 'user';
        sessionStorage.setItem('rescueLinkRole', derivedRole);
        return derivedRole;
      } catch (e) {}
    }
    const savedRole = sessionStorage.getItem('rescueLinkRole');
    return savedRole || null;
  });

  const [familyReqId, setFamilyReqId] = useState(() => new URLSearchParams(window.location.search).get('reqId') || sessionStorage.getItem('family_reqId') || '');
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [theme, setTheme] = useState(() => {
    const stored = localStorage.getItem('rescue_theme');
    if (stored === 'light-sky-breeze' || stored === 'dark-sky-breeze') return stored;
    // Migrate any old/removed theme ids to the two supported themes
    if (stored && stored.startsWith('light')) return 'light-sky-breeze';
    if (stored && stored.startsWith('dark')) return 'dark-sky-breeze';
    return 'dark-sky-breeze';
  });
  const [globalAlertData, setGlobalAlertData] = useState(null);
  const [emergencyBroadcast, setEmergencyBroadcast] = useState(null);
  const [showSecurityModal, setShowSecurityModal] = useState(false);
  const [loginTargetRole, setLoginTargetRole] = useState(null);
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [waveSplashPortal, setWaveSplashPortal] = useState(null);

  const [currentHash, setCurrentHash] = useState(() => window.location.hash);

  useEffect(() => {
    const handleHashChange = () => {
      setCurrentHash(window.location.hash);
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // MFA Setup and Verification States
  const [mfaSetupToken, setMfaSetupToken] = useState(null);
  const [mfaSetupPendingApproval, setMfaSetupPendingApproval] = useState(false);
  const [mfaVerifyToken, setMfaVerifyToken] = useState(null);

  useEffect(() => {
    const handleCustomAlert = (e) => {
      setGlobalAlertData(e.detail);
    };
    window.addEventListener('show-custom-alert', handleCustomAlert);
    return () => window.removeEventListener('show-custom-alert', handleCustomAlert);
  }, []);

  // Cold start warm-up: Ping the Render backend directly on page load to initiate wake-up sequence
  useEffect(() => {
    fetch(`${API_BASE_URL}/api/health`)
      .then(res => (res.ok ? res.json() : fetch(`${API_BASE_URL}/health`).then(r => r.json())))
      .then(data => console.log('[SERVER WARM-UP] Backend active:', data))
      .catch(err => console.warn('[SERVER WARM-UP] Warm-up ping initiated:', err.message));
  }, []);

  useEffect(() => {
    localStorage.setItem('rescue_theme', theme);
    document.body.setAttribute('data-theme', theme);
  }, [theme]);

  // Dynamic bookmarkable URL Hash Routing
  useEffect(() => {
    const handleHash = () => {
      const hash = window.location.hash.replace('#', '');
      const parsedRole = hash.split('/')[0];
      if (['user', 'ambulance', 'hospital', 'admin', 'family', 'corridor'].includes(parsedRole)) {
        setRole(parsedRole);
        sessionStorage.setItem('rescueLinkRole', parsedRole);
      } else if (!hash) {
        const savedRole = sessionStorage.getItem('rescueLinkRole');
        const savedToken = sessionStorage.getItem('rescuelink_token');
        if (savedRole && savedToken) {
          window.location.hash = savedRole;
          setRole(savedRole);
        } else {
          setRole(null);
          sessionStorage.removeItem('rescueLinkRole');
        }
      }
    };
    window.addEventListener('hashchange', handleHash);
    handleHash();
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);



  useEffect(() => {
    if (!role || !token) return;

    const newSocket = io(SOCKET_URL, {
      auth: { token },
      query: { role },
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 20000
    });

    setSocket(newSocket);
    newSocket.on('connect', () => {
      console.log('[SOCKET] Connected successfully to server');
      setConnected(true);
    });
    newSocket.on('disconnect', (reason) => {
      console.warn('[SOCKET] Disconnected from server:', reason);
      setConnected(false);
    });
    newSocket.on('emergency-broadcast-alert', (data) => {
      console.log('[SOCKET] Emergency broadcast received:', data.message);
      setEmergencyBroadcast(data.message);
    });
    newSocket.on('connect_error', (err) => {
      console.error('[SOCKET ERROR] Connection failed:', err.message);
      if (err.message?.toLowerCase().includes('unauthorized') || err.message?.toLowerCase().includes('expired')) {
        console.warn('[SOCKET] Session expired or unauthorized. Clearing storage and redirecting to login...');
        sessionStorage.removeItem('rescuelink_token');
        sessionStorage.removeItem('rescuelink_user');
        sessionStorage.removeItem('rescueLinkRole');
        localStorage.removeItem('rescuelink_token');
        localStorage.removeItem('rescuelink_user');
        localStorage.removeItem('rescueLinkRole');
        setToken(null);
        setRole(null);
      }
    });

    return () => newSocket.disconnect();
  }, [role, token]);

  const handleLoginSuccess = (viewRole, userToken, user, targetReqId = '', options = {}) => {
    if (options && options.withWaveSplash) {
      setWaveSplashPortal((viewRole || 'RescueLink').toUpperCase());
    }
    setToken(userToken);
    setRole(viewRole);
    if (viewRole === 'family') {
      setFamilyReqId(targetReqId || new URLSearchParams(window.location.search).get('reqId') || sessionStorage.getItem('family_reqId') || '');
    }
    setLoginTargetRole(null);
    setIsRegisterMode(false);
    setMfaSetupToken(null);
    setMfaSetupPendingApproval(false);
    setMfaVerifyToken(null);
    sessionStorage.setItem('rescueLinkRole', viewRole);
    sessionStorage.setItem('rescuelink_token', userToken);
    if (user) {
      sessionStorage.setItem('rescuelink_user', JSON.stringify(user));
    }
    localStorage.removeItem('rescuelink_token');
    localStorage.removeItem('rescuelink_user');
    localStorage.removeItem('rescueLinkRole');
    window.location.hash = viewRole;
  };

  const handleLogout = async () => {
    const tokenVal = sessionStorage.getItem('rescuelink_token');
    try {
      await fetch(`${SERVER_URL}/api/auth/logout`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${tokenVal}` }
      });
    } catch (err) {
      console.error('Logout failed:', err);
    }
    sessionStorage.clear();
    localStorage.clear();
    window.location.hash = '';
    setRole(null);
    setToken(null);
  };

  const handleSwitchRole = () => {
    sessionStorage.removeItem('rescuelink_token');
    sessionStorage.removeItem('rescuelink_user');
    sessionStorage.removeItem('rescueLinkRole');
    localStorage.removeItem('rescuelink_token');
    localStorage.removeItem('rescuelink_user');
    setToken(null);
    setRole(null);
    window.location.hash = 'select-role';
  };

  const ThemeSwitcher = () => (
    <div
      className="theme-switcher-container"
      style={{
        position: 'fixed', bottom: 25, right: 25, zIndex: 11000,
        display: 'flex', alignItems: 'center',
        background: 'transparent',
        border: 'none',
        padding: 0,
        boxShadow: 'none',
        backdropFilter: 'none',
        transition: 'all 0.3s ease',
        height: '38px',
        boxSizing: 'border-box'
      }}
    >
      {/* Sun/Moon Toggle */}
      <button
        type="button"
        className="rl-custom-ui theme-switcher-btn"
        aria-label={`Switch to ${theme.startsWith('dark') ? 'Light' : 'Dark'} Mode`}
        onClick={() => {
          setTheme(theme === 'dark-sky-breeze' ? 'light-sky-breeze' : 'dark-sky-breeze');
        }}
        title={`Switch to ${theme.startsWith('dark') ? 'Light' : 'Dark'} Mode`}
      >
        {theme.startsWith('dark') ? (
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="5"></circle>
            <line x1="12" y1="1" x2="12" y2="3"></line>
            <line x1="12" y1="21" x2="12" y2="23"></line>
            <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line>
            <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
            <line x1="1" y1="12" x2="3" y2="12"></line>
            <line x1="21" y1="12" x2="23" y2="12"></line>
            <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line>
            <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
          </svg>
        ) : (
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
          </svg>
        )}
      </button>
    </div>
  );

  if (mfaSetupToken) {
    return (
      <div className="app-root">
        <style>{styles}</style>
        <MfaSetupScreen
          setupToken={mfaSetupToken}
          pendingApproval={mfaSetupPendingApproval}
          onComplete={() => {
            setMfaSetupToken(null);
            setMfaSetupPendingApproval(false);
          }}
          onCancel={() => {
            setMfaSetupToken(null);
            setMfaSetupPendingApproval(false);
          }}
        />
        <ThemeSwitcher />
      </div>
    );
  }

  if (mfaVerifyToken) {
    return (
      <div className="app-root">
        <style>{styles}</style>
        <MfaVerifyScreen
          mfaToken={mfaVerifyToken}
          defaultRole={role}
          onLoginSuccess={handleLoginSuccess}
          onCancel={() => setMfaVerifyToken(null)}
          ParticleCanvas={ParticleCanvas}
        />
        <ThemeSwitcher />
      </div>
    );
  }

  if (!token || !role) {
    if (currentHash === '#select-role') {
      return (
        <div className="app-root">
          <style>{styles}</style>
          <RoleSelector onSelect={(selRole) => {
            sessionStorage.setItem('rescueLinkRole', selRole);
            setRole(selRole);
            setIsRegisterMode(false);
            setLoginTargetRole(selRole);
            window.location.hash = selRole;
          }} />
          <ThemeSwitcher />
        </div>
      );
    }

    if (currentHash === '#ambulance' || loginTargetRole === 'ambulance') {
      return (
        <div className="app-root">
          <style>{styles}</style>
          <AmbulanceLandingHomepage
            onLogin={() => { setIsRegisterMode(false); setLoginTargetRole('ambulance'); }}
            onRegister={() => { setIsRegisterMode(true); setLoginTargetRole('ambulance'); }}
            onBack={() => { window.location.hash = ''; setRole(null); setLoginTargetRole(null); setIsRegisterMode(false); }}
          />
          {loginTargetRole === 'ambulance' && (
            <LoginScreen
              defaultRole="ambulance"
              onLoginSuccess={handleLoginSuccess}
              onMfaSetup={(setupToken, isPending) => {
                setMfaSetupToken(setupToken);
                setMfaSetupPendingApproval(Boolean(isPending));
              }}
              onMfaVerify={(mfaToken) => setMfaVerifyToken(mfaToken)}
              onClose={() => { setLoginTargetRole(null); }}
              defaultIsRegister={isRegisterMode}
            />
          )}
          <ThemeSwitcher />
        </div>
      );
    }

    if (currentHash === '#hospital' || loginTargetRole === 'hospital') {
      return (
        <div className="app-root">
          <style>{styles}</style>
          <HospitalLandingHomepage
            onLogin={() => { setIsRegisterMode(false); setLoginTargetRole('hospital'); }}
            onRegister={() => { setIsRegisterMode(true); setLoginTargetRole('hospital'); }}
            onBack={() => { window.location.hash = ''; setRole(null); setLoginTargetRole(null); setIsRegisterMode(false); }}
          />
          {loginTargetRole === 'hospital' && (
            <LoginScreen
              defaultRole="hospital"
              onLoginSuccess={handleLoginSuccess}
              onMfaSetup={(setupToken, isPending) => {
                setMfaSetupToken(setupToken);
                setMfaSetupPendingApproval(Boolean(isPending));
              }}
              onMfaVerify={(mfaToken) => setMfaVerifyToken(mfaToken)}
              onClose={() => { setLoginTargetRole(null); }}
              defaultIsRegister={isRegisterMode}
            />
          )}
          <ThemeSwitcher />
        </div>
      );
    }

    return (
      <div className="app-root">
        <style>{styles}</style>
        <LandingHomepage onSelectRole={(selRole) => {
          setLoginTargetRole(selRole);
          window.location.hash = selRole;
        }} />
        {loginTargetRole && (
          <LoginScreen
            defaultRole={loginTargetRole}
            onLoginSuccess={handleLoginSuccess}
            onMfaSetup={(setupToken, isPending) => {
              setMfaSetupToken(setupToken);
              setMfaSetupPendingApproval(Boolean(isPending));
            }}
            onMfaVerify={(mfaToken) => setMfaVerifyToken(mfaToken)}
            onClose={() => { setLoginTargetRole(null); window.location.hash = ''; }}
            defaultIsRegister={isRegisterMode}
          />
        )}
        <ThemeSwitcher />
      </div>
    );
  }

  return (
    <div className="app-root">
      <style>{styles}</style>
      <div className="scanline" />

      <ThemeSwitcher />
      <SimulationDashboard />

      {role === 'user' && (
        <UserDashboard 
          socket={socket} 
          connected={connected} 
          onLogout={handleLogout}
          onSwitchRole={handleSwitchRole}
          onShowSecurity={() => setShowSecurityModal(true)}
        />
      )}
      {role === 'ambulance' && (
        <AmbulanceStreamer 
          socket={socket} 
          connected={connected} 
          onLogout={handleLogout}
          onSwitchRole={handleSwitchRole}
          onShowSecurity={() => setShowSecurityModal(true)}
        />
      )}
      {role === 'hospital' && (
        <HospitalDashboard 
          socket={socket} 
          connected={connected} 
          onLogout={handleLogout}
          onSwitchRole={handleSwitchRole}
          onShowSecurity={() => setShowSecurityModal(true)}
        />
      )}
      {role === 'admin' && (
        <WarRoom 
          socket={socket} 
          connected={connected} 
          onLogout={handleLogout}
          onSwitchRole={handleSwitchRole}
          onShowSecurity={() => setShowSecurityModal(true)}
        />
      )}
      {role === 'family' && (
        <FamilyDashboard 
          socket={socket} 
          connected={connected} 
          reqId={familyReqId} 
          onLogout={handleLogout}
          onSwitchRole={handleSwitchRole}
          onShowSecurity={() => setShowSecurityModal(true)}
        />
      )}
      {role === 'corridor' && (
        <CorridorPanel 
          socket={socket} 
          connected={connected} 
          mode="warroom"
          onBack={handleLogout}
        />
      )}

      {emergencyBroadcast && (
        <div className="rl-emergency-banner" style={{
          position: 'fixed', top: 0, left: 0, right: 0, zIndex: 99999,
          background: 'linear-gradient(90deg, #ff1e1e 0%, #b30000 100%)',
          borderBottom: '2px solid #ff3333', color: '#fff', padding: '12px 24px',
          display: 'flex', alignItems: 'center', gap: 16,
          boxShadow: '0 4px 20px rgba(255,0,0,0.4)', fontFamily: "'Orbitron', sans-serif"
        }}>
          <span style={{ fontSize: 20, animation: 'pulse-opacity 1s infinite', flexShrink: 0 }}>🚨</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.7)', fontWeight: 'bold', letterSpacing: '0.1em' }}>CRITICAL EMERGENCY BROADCAST FROM WAR ROOM</div>
            <div style={{ fontSize: 13, fontWeight: 900, marginTop: 2, wordBreak: 'break-word' }}>{emergencyBroadcast}</div>
          </div>
          <button
            onClick={() => setEmergencyBroadcast(null)}
            style={{ background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.3)', borderRadius: 4, color: '#fff', fontSize: 10, padding: '6px 12px', cursor: 'pointer', fontFamily: "'Orbitron'", fontWeight: 'bold', flexShrink: 0 }}
          >
            DISMISS
          </button>
        </div>
      )}

      {globalAlertData && (
        <CustomAlert
          title={globalAlertData.title}
          message={globalAlertData.message}
          onClose={() => setGlobalAlertData(null)}
        />
      )}

      <SecurityModal isOpen={showSecurityModal} onClose={() => setShowSecurityModal(false)} token={token} />
      <WaveSplashTransition
        active={Boolean(waveSplashPortal)}
        portalTitle={waveSplashPortal || 'RESCUELINK'}
        onComplete={() => setWaveSplashPortal(null)}
      />
    </div>
  );
}
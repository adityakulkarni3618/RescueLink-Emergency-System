# RescueLink Emergency System — Pilot Pitch One-Pager

## 1. The Problem

In semi-urban and urban corridors across India (e.g., Pune–Junnar / NH-60), emergency medical response fails at three handoff boundaries:
1. **Fragmented Dispatch & Language Barriers**: Panic-stricken callers must navigate English-only forms or verbal phone directions while seconds decide trauma survival.
2. **Blind Pre-Hospital Transit**: Receiving hospitals learn patient acuity only when the ambulance reaches the ER gate, causing ICU bed scramble, unprepared trauma teams, and preventable diversion.
3. **Corridor Friction**: Ambulances stall in intersection bottlenecks without dynamic route re-evaluation or trauma-center readiness visibility.

---

## 2. The Solution: RescueLink

RescueLink is a full-stack emergency coordination platform connecting **Citizens (Web + Expo Mobile)**, **Paramedics (Mobile + Tablet Console)**, **Hospital ER Teams**, and **City War Room Dispatchers** over an authenticated Node/Express + Socket.IO + PostgreSQL/Sequelize backbone:

- **One-Tap Multilingual SOS**: English, Hindi, and Marathi UI (`react-i18next` / `i18next`) plus Web Speech API SOS voice dictation (`en-IN`, `hi-IN`, `mr-IN`), Guest SOS bypass token issuance, and interactive CPR metronome guidance.
- **Deterministic Mission State Machine & Atomic Bed Reservation**: Server-validated progression (`AVAILABLE -> ASSIGNED -> EN_ROUTE_TO_PATIENT -> AT_SCENE -> PATIENT_ONBOARD -> AT_HOSPITAL -> HANDOVER_COMPLETE`) with PostgreSQL row-locked ICU/ventilator reservation and append-only SBAR clinical handover records.
- **Hospital Readiness & Dynamic Mid-Transit Rerouting**: Paramedics see real-time ER readiness status and can trigger hospital re-assignment with updated telemetry propagation.
- **Healthcare Security & Auditability**: Application-layer AES-256-GCM field encryption for PHI, RBAC + TOTP MFA, JWT-authenticated Socket.IO rooms, and cryptographic hash-chained audit logs.

---

## 3. Honest Capability Matrix: Real vs. Simulated

Per [`PILOT_READINESS.md`](../PILOT_READINESS.md) and [`REAL_INTEGRATIONS.md`](../REAL_INTEGRATIONS.md), RescueLink labels every subsystem transparently and enforces strict `UNAVAILABLE` fail-closed responses (HTTP `503`) in `APP_MODE=pilot|production` when external keys/hardware are absent:

| Capability | Current Status | Notes & Pilot Requirement |
|---|---|---|
| Core REST API, JWT/RBAC/MFA, Socket.IO Dispatch, State Machine | **REAL** | Verified in Postgres/SQLite test suites and Playwright multi-browser E2E |
| Atomic ICU Bed Locking & Append-Only SBAR Handover | **REAL** | Verified with concurrency & immutability Jest integration tests |
| AES-256-GCM PHI Encryption & Cryptographic Audit Chain | **REAL** | Application-layer field encryption + tamper detection verified |
| Prometheus `/metrics`, Sentry DSN Error Capture, OpenAPI Spec | **REAL** | Token-protected `/metrics`, conditional Sentry (`SENTRY_DSN`), 129 OpenAPI paths |
| Mobile/Browser GPS Streaming (`GPSProvider`) | **REAL (Device GPS)** | Uses explicit `expo-location` permissions; reports `LIVE`/`STALE`/`UNAVAILABLE` without coordinate fabrication |
| Routing & ETAs (`RoutingProvider`) | **REAL (Mapbox) / ESTIMATED (OSRM)** | Live traffic with `MAPBOX_TOKEN`; deterministic OSRM/Haversine fallback when unset |
| Medical Vitals Stream (`VitalsProvider`) | **SIMULATED (without hardware)** | HL7 ORU serial parser ready; requires physical monitor attached to `SERIAL_PORT_PATH` |
| Traffic Signal Preemption (`TrafficControllerAdapter`) | **SIMULATED** | Deterministic 8-state junction state machine (`corridorSimulator.js`); requires municipal SCATS/NTCIP gateway |
| Payments (Razorpay), Video (Daily.co), ABDM, SMS/WhatsApp | **UNAVAILABLE in strict mode without creds** | Verified to return `503 UNAVAILABLE` (no mock fallbacks) in `APP_MODE=pilot|production` |

---

## 4. Validated Engineering Evidence

All metrics below were directly executed against the repository:

- **Backend Unit & Integration Tests (Jest + SQLite)**:
  - Core baseline (`main` + E2E branch): **21/21 suites, 102/102 tests passing** (`26.2%` overall statements coverage; `89.81%` models, `76.56%` middleware, `47.85%` utils).
  - Additional verification across open feature PRs: Security & strict provider checks (**+14 tests**), Observability `/metrics` & Sentry (**+4 tests**), OpenAPI route & gating (**+3 tests**), Frontend i18n locale parity (**1/1 suite**).
- **Playwright Multi-Browser E2E (`e2e/tests/emergency-journey.spec.js`)**:
  - **1/1 passed (`42.2s` total, `24.9s` scenario runtime)** spanning concurrent Hospital, Ambulance, and Guest Patient browser contexts from Guest SOS -> Ambulance Dispatch Accept -> Hospital Admission & Physician Assignment -> Scene Arrival -> Patient Onboard Vitals.
- **Local Load & Concurrency Benchmark (`backend/tests/loadTest.js`, Windows x64, 16-core i5-13450HX, Node `v24.13.0`)**:
  - `GET /health` (200 reqs @ c=20): **p50 `5.36 ms`, p95 `30.70 ms`, p99 `32.20 ms`** (`2095.18 req/s`, `0` errors)
  - `GET /health/ready` (200 reqs @ c=20): **p50 `10.29 ms`, p95 `16.57 ms`, p99 `17.53 ms`** (`1807.58 req/s`, `0` errors)
  - `GET /api/provider-status` (200 reqs @ c=20): **p50 `3.85 ms`, p95 `6.01 ms`, p99 `7.61 ms`** (`4646.32 req/s`, `0` errors)
  - `POST /api/auth/guest-emergency` (100 reqs @ c=10): **p50 `72.09 ms`, p95 `79.96 ms`, p99 `87.55 ms`** (`135.82 req/s`, `0` errors)
  - **50 Concurrent Authenticated Socket.IO Clients**: **50/50 connected** (`0` errors, `0` unexpected drops over 8s hold, `350` `vitals-update` frames delivered; handshake **p50 `90.24 ms` / p99 `94.00 ms`**).
- **Mobile Readiness (`RescueLinkMobile`)**: `npx tsc --noEmit` (`0` errors) and `npx expo-doctor` (**21/21 checks passing**), with EAS preview APK build configuration ready.

---

## 5. Pilot Ask (60-Day Controlled Corridor Trial)

We are seeking a **60-day supervised pilot** with **1 Trauma / General Hospital**, **2 ALS/BLS Ambulances**, and a **university / district EMS sponsor** along a single regional highway corridor:
1. Hospital ER bed/readiness dashboard access + physician onboarding workshop.
2. Live ambulance tablet/Android APK drive-test along target route (validating cellular handoff & `GPSProvider` telemetry).
3. Signed hospital/university pilot evaluation letter and anonymized response-time baseline comparison (shadow-mode first, no interference with existing 108 protocols).

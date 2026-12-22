# RescueLink: Real-Time Emergency Care Coordination Platform

[![RescueLink CI Pipeline](https://github.com/adityakulkarni3618/RescueLink-Emergency-System/actions/workflows/ci.yml/badge.svg)](https://github.com/adityakulkarni3618/RescueLink-Emergency-System/actions/workflows/ci.yml)

RescueLink is an enterprise-grade emergency care platform designed to coordinate real-time patient telemetry, GPS ambulance dispatch, ABDM/FHIR clinical interoperability, and hospital resource allocation.

---

## 1. System Architecture

Below is the production architecture illustrating the flow from the ambulance edge to the Postgres-backed core API server and external national gateways (ABDM).

```mermaid
graph TD
    subgraph AmbulanceEdge["Ambulance Edge (PWA Client)"]
        A[Vitals IoT Bridge / Serial] -->|HL7 ORU| B(Ambulance Streamer App)
        B -->|Socket.io Telemetry| C[Nginx Proxy]
        B -.->|Offline Mode Caching| B
    end

    subgraph ApiGateway["API Gateway / Server Node"]
        C -->|Port 443 / TLS| D[Express Application Server]
        D -->|Rate Limiter & Helmet| E{Authentication / MFA / Guest SOS}
        E -->|Doctor / Admin / Paramedic Role| F[maskSensitiveData Middleware]
    end

    subgraph PersistenceLayer["Persistence Layer"]
        F -->|AES-256-GCM Cryptography| G[(PostgreSQL System of Record)]
        G -->|Append-Only Logs| H[(Immutable Audit Logs)]
    end

    subgraph ExternalNationalGateways["External National Gateways"]
        D -->|Green Corridor| I[Google Maps Directions API]
        D -->|Health Records Link| J[ABDM Gateway Callbacks]
    end
```

---

## 2. Implemented Features & Operational Checklist

- 🔄 **RescueLink Master System Flow & Parallel Multi-Channel Dispatch**: End-to-end automated emergency workflow executing parallel broadcast across candidate ambulances, continuous background hospital matching engine until bed reservation confirmation, and multi-channel system notifications (WebPush, SMS, WhatsApp queue).
- 📱 **RescueLink Mobile Edge Integration**: Full React Native mobile companion app integration supporting real-time GPS telemetry streaming, paramedic active incident intake, patient SOS tracking, and centralized API configuration (`RescueLinkMobile`).
- 🚨 **Guest Emergency Dispatch (Authentication Bypass)**: Instant SOS dispatch triggering geolocation capture and immediate ambulance routing without requiring password login.
- 🚥 **Emergency Green Corridor Coordination Layer**: Intelligent traffic signal preemption, multi-junction signal state machines (`NORMAL → ARMED → APPROACHING → PREEMPT_REQUESTED → PREEMPT_ACTIVE → AMBULANCE_PASSING → RESTORING → CLEARING → NORMAL`), Kalman-filtered ambulance telemetry, dynamic ETA calculation, automated traffic controller fallback, readiness scoring engine, and audit logging.
- 🚧 **Traffic-Aware Dynamic Alternate Corridor**: Real-time traffic obstruction detection ahead on remaining ambulance route, primary vs alternate route ETA comparison, safety-first recommendation engine (`SWITCH_ALTERNATE` vs `KEEP_PRIMARY`), human-in-the-loop control room confirmation, route versioning (`routeVersion`), and automatic corridor junction sequence rebuilding for the newly selected route.
- 📊 **Corridor Operational Panel & Simulator**: Live administrative green corridor dashboard featuring traffic signal overrides, junction readiness scores, ambulance telemetry simulation engine, state machine step progression, traffic intelligence ETA badges, and simulated traffic controller adapter integration.
- 📍 **Registered Profile Coordinate Map Pinning**: Dynamic position rendering for hospitals, ambulances, and user portals anchored directly to profile database latitude and longitude.
- 🔒 **Strict Portal Gateway Role Guards**: Role mismatch validation preventing cross-portal authentication attempts (e.g. blocking hospital credentials from logging into the Admin Gateway).
- 🚖 **Dual-Mode Radial & DB Registered Dispatch Engine**: Hybrid ambulance ranking system combining live socket units and registered database ambulances with offline notification queuing.
- 🔔 **Offline Paramedic & Hospital System Notification Queue**: In-memory and database notification queue ensuring offline dispatch alerts persist until paramedic/hospital reconnects.
- 🛡️ **War Room Verification Gate & Full Unit Authority**: Admin approval workflows for newly registered hospital/ambulance accounts (`is_active: false` until verified), complete **View Dossier**, **Edit Credentials/GPS/Beds**, **Targeted Socket + SMS Directives** (`/api/admin/message-unit`), **Hotline Call**, **Reset 2FA QR** (`/api/admin/reset-unit-mfa`), and **Suspend/Restore** governance in `VerificationPanel` & `RegistryPanel`.
- 🔐 **One-Time 2FA QR & Role-Specific Logins**: Deferred TOTP persistence until `/api/mfa/enable` verifies the scanned 6-digit Authenticator code (preventing pre-scan lockouts while resuming incomplete 2FA cleanly once), cross-synced passwords & 2FA across `User` / `Hospital` / `Ambulance`, and native login via **Ambulance Vehicle No.**, **Hospital Registration / License No.**, or **Patient Email/Mobile**.
- 🔑 **Expiring Email/Mobile OTP Password Recovery**: Cryptographic 6-digit OTP reset flow (10-min TTL, max 5 attempts) syncing updated password hashes across linked entity & user tables with optional 2FA Authenticator reset (`resetMfa`).
- 🌍 **Global Multi-Country Standards & All-Device Responsive UI**: Auto-detected & selectable country emergency presets (`globalStandards.js` — India `108/112` ABDM/DPDP, USA `911` HIPAA, UK `999`, EU `112` GDPR, UAE `998`, Singapore `995`, Australia `000`, Japan `119`) across upgraded Landing, Ambulance, Hospital, Patient, and War Room portals.
- 📱 **QR Emergency Health Passport**: Offline QR code generation for patient profile access during emergency intake.
- 🗺️ **Zero-Token Map Engine**: Leaflet maps with custom dark-mode styling for zero-API-key emergency visual rendering.
- ⚡ **Bandwidth-Safe Telemetry Throttling**: Restricts socket events to mission rooms (`mission_${reqId}`) and admin war room (`admin_warroom`), reducing cloud bandwidth egress by >90%.
- 💾 **SQLite, PostgreSQL & IndexedDB Offline Resilience**: Persistent database storage with automatic local SQLite fallback plus browser IndexedDB queues (`offlineQueue` for GPS/vitals + `intakeOfflineQueue` for on-scene clinical intake payloads in dead zones).
- 🧍 **Patient Emer-Health Profile Management**: Full patient portal backed by encrypted persistence for medical history, allergies, ABHA ID, and emergency contacts.
- 🚑 **Ambulance & Crew Management**: Paramedic license tracking, oxygen capacity monitoring, and standard vehicle safety compliance.
- 🌐 **Environment-Driven API Configuration**: Fully centralized API endpoint routing (`API_BASE_URL`) sourced dynamically from environment configurations with zero hardcoded deployment domains.
- 🩺 **AI Emergency Assessment, Smart Hospital Matching & Conversational Assistant**: Multi-factor clinical urgency scoring (`0-100` with vitals/NEWS2 & red flags via `/api/ai/copilot` — live Gemini AI when configured or deterministic clinical engine), capability-based hospital comparison (`/api/ai/predictive-hospital` scoring `ICU`, `VENTILATOR`, `OT`, `BLOOD` stock & real transit distance), and multi-turn conversational coordination assistant (`/api/ai/assistant` + tabbed UI in `AIEmergencyCopilot.js`).
- 🗺️ **Dynamic Emergency Corridor Geocoding**: Real-time OpenStreetMap Nominatim reverse-geocoding of mission coordinates for automatic municipal corridor region resolution.
- 🛡️ **DPDP Act 2023 & HIPAA Compliance**: Application-layer AES-256-GCM encryption for PHI/PII, dynamic consent revocation, and automated retention policies.
- 🏥 **Clean User-Registered Entity Registry**: Guaranteed production environment free of hardcoded seed entities (`City General`, `Apollo`, `Manipal`, `AMB-101` .. `AMB-105`), showing exclusively user-registered hospitals and ambulances from the Neon Cloud PostgreSQL database.
- 🔑 **Strict Multi-Factor Authentication & Account Verification Guards**: Mandated 2FA validation with role-based access controls and explicit 403 `PENDING_APPROVAL` guards that prevent unverified or pending accounts from entering active portals.
- 🧹 **Automatic Session Auto-Purge & Storage Isolation**: Session handling isolated to `sessionStorage` with on-mount auto-purging of legacy tokens to ensure clean state isolation across reloads.
- 🚑 **Real DB Indian Vehicle & Unit Preservation**: Native persistence and full API visibility for user-registered Indian vehicle numbers (including `MH12` regional vehicle formats) in the PostgreSQL database without synthetic filtering.
- 📜 **Incremental Schema Migrations (`001`–`015`)**: Sequential idempotent SQL migrations including corridor enum synchronization (`012_fix_emergency_corridor_enum.sql`), ambulance push subscriptions (`013`), per-hospital blood inventory (`014_add_hospital_blood_inventory.sql`), and real blood request persistence (`015_blood_requests_real_persistence.sql`).
- 🧪 **Backend Unit/Integration + Multi-Browser Playwright E2E Suite**: Automated backend Jest suite (**34 suites, 167 tests**) covering dispatch engines, AI emergency assessment/hospital matching/assistant, cross-tenant Patient/FHIR/Consent/Blood/Bed IDOR guards, DB-backed blood network, deterministic analytics, SMTP email OTP & ABDM push ([`backend/tests/tenantIdorAudit.test.js`](backend/tests/tenantIdorAudit.test.js), [`backend/tests/rbacBloodChaos.test.js`](backend/tests/rbacBloodChaos.test.js), [`backend/tests/realWorldUpgrades.test.js`](backend/tests/realWorldUpgrades.test.js), [`backend/tests/aiAssistantAndRecommendations.test.js`](backend/tests/aiAssistantAndRecommendations.test.js)) alongside multi-browser **Playwright SQLite E2E** verification ([`e2e/tests/emergency-journey.spec.js`](e2e/tests/emergency-journey.spec.js)) exercising Guest SOS → quick-menu drawer & `2D MAP | 3D ROAD TWIN` toggle → Ambulance Dispatch → Hospital Accept → On-Scene Intake & Vitals updates, plus CI & keep-alive workflows in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) and [`.github/workflows/keep-alive.yml`](.github/workflows/keep-alive.yml).
- 🩺 **On-Scene Arrival Questionnaire, Patient Auto-Hydration & Per-Hospital Blood/Insurance Matching**: Automatic DB hydration of registered patient blood group, allergies, family contact, and insurance on SOS (`request-ambulance`), unified `paramedic-arrived` / `ambulance-arrived` arrival sync, IndexedDB-queued paramedic arrival triage (`submit-onscene-intake`), and per-hospital `blood_inventory` tracking + RBAC API (`/api/hospitals/:id/blood-inventory`) + Hospital ER Blood Bank editor filtering verified 20 km hospitals by `ICU` / `VENTILATOR` / `OT` / `BLOOD` needs alongside eRaktKosh checks and live clinical guidance (`buildClinicalGuidance`).
- 📡 **Continuous 2-Way P2P Audio/Video Telemedicine**: `RTCPeerConnection` peer-to-peer audio and video calling over Socket.IO signaling (`VID` / `AUD` selector, mic mute, camera toggle, and War Room peer calling) with configurable STUN/TURN relays (`REACT_APP_ICE_SERVERS` in [`frontend/.env.example`](frontend/.env.example)) complementing credential-gated Daily.co / Jitsi fallback from en-route dispatch through hospital handover ([`VideoCall.js`](frontend/src/components/VideoCall.js)).
- 🧊 **Lazy-Loaded Interactive Three.js 3D Road Corridor Twin**: Code-split (`React.lazy` + `Suspense`) `2D MAP | 3D ROAD TWIN` visualizer ([`ThreeDAmbulanceCorridor.jsx`](frontend/src/components/ThreeDAmbulanceCorridor.jsx), [`LiveRouteMap.jsx`](frontend/src/components/LiveRouteMap.jsx)) cutting initial web bundle size while syncing across User, Ambulance, Hospital, and War Room dashboards with live traffic markers, `10 km` SOS radar ring, green corridor signal gantries, animated 3D ambulance beacons, and `CHASE` / `AERIAL` / `HOSPITAL` camera modes.
- ☁️ **Cloud Cold-Start Resilience & Timeout-Guarded Auth**: Immediate non-blocking HTTP binding on boot (`/health` + `/api/health`) gating slow Postgres `ALTER TABLE` model sync behind `DB_ALTER_SYNC=true`, aligned `frontend/vercel.json` proxy rewrites, `safeFetchJson` `AbortController` timeouts, and live cloud wake-up status banners in [`App.js`](frontend/src/App.js).
- 📈 **Observability & Measured Load Benchmarks**: Token-protected Prometheus `/metrics` endpoint (`prom-client` gauges/histograms for active sockets, active incidents, dispatch latency, and provider status), optional Sentry DSN error tracking (`@sentry/node`), and local REST + 50-socket concurrent benchmarks documented in [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md).
- 📖 **OpenAPI 3.0.3 API Specification**: Complete route documentation across all Express route modules served at `/api/docs` (production-gated) and exported to [`docs/openapi.json`](docs/openapi.json).
- 🌐 **Multilingual SOS, Patient Portal, CPR Guide & Voice Input (`en` / `hi` / `mr`)**: Localized English, Hindi, and Marathi patient workflows across web (`react-i18next`) and mobile (`i18next` + `LanguageSwitcher`), including Web Speech API SOS voice notes (`en-IN`, `hi-IN`, `mr-IN`). *(Marathi/Hindi translations carry `[needs native review]` pending native clinical review.)*
- 📲 **Expo SDK 57 Mobile Release & Honest `GPSProvider` Telemetry**: Clean TypeScript build (`npx tsc --noEmit`), EAS `preview` Android APK profile ([`RescueLinkMobile/eas.json`](RescueLinkMobile/eas.json)), and background geolocation with explicit permission UX and `LIVE` / `STALE` / `UNAVAILABLE` states (zero coordinate fabrication).
- 🛡️ **Strict Production Mode & CSP Hardening**: JWT verification on all socket registration handlers (`register-ambulance`, `register-hospital`, `register-admin`, `register-user`), strict `APP_MODE=pilot|production` gating returning `503 UNAVAILABLE` for unconfigured Razorpay/Daily.co/ABDM/WhatsApp providers, and hardened `nginx.conf` Content Security Policy.
- ✨ **Apple-Style GSAP Folding OTP & UI Physics Micro-Interactions**: Minimal monochrome split-capsule 6-digit OTP verification ([`FoldOtpVerification.js`](frontend/src/components/ui/FoldOtpVerification.js)) featuring spring-checking torsion, fold-at-dash green checkmark morph, and red `!` seam-split error state across 2FA login/setup, password recovery, and ABDM consent, complemented by 10 reusable GSAP physics primitives ([`MotionPrimitives.js`](frontend/src/components/ui/MotionPrimitives.js): `ToggleSquash`, `HoldToConfirmButton`, `MagneticButton`, `TabPillGlide`, `SkeletonHandoff`, `ButtonToProgress`, `OriginAwareMenu`, `SearchExpand`, `VelocityTiltCard`, `LiquidHeart`).

---

## 3. Tech Stack

- **Backend**: Node.js, Express, Socket.io, Sequelize ORM, PostgreSQL / SQLite, Gzip Compression, Swagger / OpenAPI 3.0.3, `prom-client`, `@sentry/node`.
- **Frontend**: React.js, GSAP (`FoldOtpVerification` & `MotionPrimitives`), `react-i18next`, Leaflet, Three.js (`3D Road Corridor Twin`), Mapbox GL, Recharts, Custom Glassmorphism UI System, Playwright (E2E).
- **Mobile**: React Native, Expo SDK 57, EAS Build, `i18next`, `expo-location` & `expo-task-manager`.
- **Database**: PostgreSQL (system of record), SQLite (automatic local/CI fallback), Redis (session & token blacklists).
- **Security**: AES-256-GCM application-layer encryption, TOTP Multi-factor authentication, DPDP Act 2023 dynamic consent control, Gitleaks secret scanning.
- **Deployments & CI**: Docker, `docker-compose`, GitHub Actions CI, Vercel (Frontend), Render (Backend Node API).

---

## 4. Git Branching & Feature Workflow Strategy

All new development work, bug fixes, and feature additions follow a strict git branching policy:
- **Sub-Branch Isolated Development**: Every new feature or fix is developed on a separate feature sub-branch (`feature/<feature-name>`).
- **Granular Commit History**: Code changes are committed in modular, single-responsibility commits.
- **Remote Synchronization**: Feature sub-branches are pushed directly to remote origin (`origin/feature/<feature-name>`).

---

## 5. Compliance, Engineering & Pitch Documentation Index

RescueLink documentation covers compliance, reliability benchmarks, APIs, and pilot readiness:
- **Database Schema**: [SCHEMA.md](SCHEMA.md)
- **Security Hardening & Threat Model**: [SECURITY.md](SECURITY.md)
- **Production Deployments**: [DEPLOYMENT.md](DEPLOYMENT.md)
- **Data Erasure & Purge Specifications**: [DATA_HANDLING.md](DATA_HANDLING.md)
- **DPDP Act 2023 Compliance**: [PRIVACY_POLICY.md](PRIVACY_POLICY.md)
- **ABDM Sandbox Integration Guide**: [docs/ABDM_INTEGRATION.md](docs/ABDM_INTEGRATION.md)
- **OpenAPI 3.0.3 Spec Export**: [docs/openapi.json](docs/openapi.json) (`/api/docs`)
- **Testing & Coverage Baseline**: [docs/TESTING.md](docs/TESTING.md)
- **Performance & Load Benchmarks**: [docs/PERFORMANCE.md](docs/PERFORMANCE.md)
- **Mobile EAS Release & GPS Guide**: [RescueLinkMobile/README.md](RescueLinkMobile/README.md)
- **Pitch One-Pager**: [docs/PITCH_ONEPAGER.md](docs/PITCH_ONEPAGER.md)
- **Global Deployment Strategy & Commercialization Roadmap**: [docs/GLOBAL_IMPACT_AND_STRATEGY.md](docs/GLOBAL_IMPACT_AND_STRATEGY.md)
- **90-Second Demo Script**: [docs/DEMO_SCRIPT_90S.md](docs/DEMO_SCRIPT_90S.md)
- **Technical Summary & Pilot Proposal**: [TECHNICAL_SUMMARY.md](TECHNICAL_SUMMARY.md)
- **Real-Time Architecture Specs**: [REALTIME_ARCHITECTURE.md](REALTIME_ARCHITECTURE.md)
- **Enterprise Roadmap**: [RescueLink_Enterprise_Roadmap.md](RescueLink_Enterprise_Roadmap.md)
- **Backend Production Readiness**: [BACKEND_PRODUCTION_READINESS.md](BACKEND_PRODUCTION_READINESS.md)
- **Bandwidth & Render Readiness**: [RENDER_BANDWIDTH_READINESS_REPORT.md](RENDER_BANDWIDTH_READINESS_REPORT.md) / [BANDWIDTH_AUDIT_REPORT.md](BANDWIDTH_AUDIT_REPORT.md)
- **Incident Response & Observability Runbook**: [RUNBOOK.md](RUNBOOK.md)
- **Interactive Demo Script & Guide**: [DEMO_GUIDE.md](DEMO_GUIDE.md)
- **Real vs Simulated Integrations Matrix**: [REAL_INTEGRATIONS.md](REAL_INTEGRATIONS.md)
- **Municipal Pilot Readiness Assessment**: [PILOT_READINESS.md](PILOT_READINESS.md)
- **End-to-End Real-World Validation Report**: [REAL_WORLD_VALIDATION_REPORT.md](REAL_WORLD_VALIDATION_REPORT.md)
- **Full Emergency Journey E2E Validation & System Proof**: [E2E_EMERGENCY_VALIDATION_REPORT.md](E2E_EMERGENCY_VALIDATION_REPORT.md)

---

## 6. Local Quickstart & Verification

### Interactive End-to-End Simulation Demo
```bash
cd backend
npm run demo
```

### Backend Verification & Test Suite
```bash
cd backend
npm install
npm test
```

### Frontend Verification, Locale Check & Build
```bash
cd frontend
npm install
CI=true npx react-scripts test --watchAll=false
npm run build
```

### End-to-End Browser Suite (Playwright + SQLite)
```bash
cd e2e
npm install
npx playwright test --reporter=list
```

### Mobile Companion Typecheck (`RescueLinkMobile`)
```bash
cd RescueLinkMobile
npm install
npx tsc --noEmit
npx expo-doctor
```

---

## 7. Real vs Simulated Capabilities

RescueLink enforces explicit data-provenance badges (`LIVE`, `SIMULATED`, `ESTIMATED`, `STALE`, `UNAVAILABLE`) so operators never mistake simulated demos for live hardware or telecom feeds. See [REAL_INTEGRATIONS.md](REAL_INTEGRATIONS.md) and [PILOT_READINESS.md](PILOT_READINESS.md) for full adapter specifications.

| Subsystem | Mode / Status | Provenance Tag | Production Requirement |
|---|---|---|---|
| **PostgreSQL Persistence & Migrations** | **Real** (Sequelize + SQLite fallback) | `LIVE` | Production `DATABASE_URL` |
| **Auth, TOTP MFA, AES-256-GCM & AuditLog** | **Real** | `LIVE` | Production `JWT_SECRET`, `ENCRYPTION_KEY` |
| **Dispatch, State Machine & Bed Locking** | **Real** (Atomic DB row locks + Socket.IO) | `LIVE` | Verified DB hospitals & ambulances |
| **Mobile / Browser GPS Telemetry** | **Real** (`HTML5 Geolocation` / `expo-location`) | `DEVICE` (`LIVE` / `STALE` / `UNAVAILABLE`) | Explicit device location permission |
| **Emergency Routing & ETA** | **Real / Fallback** (Mapbox / OSRM / Haversine) | `LIVE` / `ESTIMATED` | Mapbox token or OSRM endpoint |
| **Green Corridor Signal Preemption** | **Simulated** (`TrafficControllerAdapter`) | `SIMULATED` | Municipal NTCIP / SCATS / SCOOT gateway |
| **Patient Vitals Monitoring** | **Simulated / Bridge-Ready** (HL7 ORU parser) | `SIMULATED` / `DEVICE` | Physical serial/BLE monitor bridge |
| **ABDM, SMS/WhatsApp, Video, Payments** | **Sandbox / Credential-Gated** | `ABDM_SANDBOX` / `SIMULATED` / `UNAVAILABLE` | Production API keys (`APP_MODE=pilot\|production`) |

---

## 8. Screenshots

> Web dashboard captures generated via `cd e2e && npm run screenshots` against a local seeded SQLite backend (`dark-sky-breeze` theme). Mobile device capture (`docs/screenshots/mobile-app.png`) is pending physical Android test recording.

| View | Preview / Asset | Description |
|---|---|---|
| **Control Room War Room** | ![Control Room War Room](docs/screenshots/war-room.png) | Live map, incident ledger, fleet status & analytics panel |
| **Ambulance Paramedic Streamer** | ![Ambulance Paramedic Streamer](docs/screenshots/ambulance-streamer.png) | Real-time vitals stream, NEWS2 score & waveform classifier |
| **Hospital ER Dashboard** | ![Hospital ER Dashboard](docs/screenshots/hospital-dashboard.png) | Live vitals charts, tracking map, trauma checklist & directives |
| **Patient Guest SOS & Tracker** | ![Patient Guest SOS](docs/screenshots/patient-sos.png) | One-tap SOS dispatch, multilingual switcher & live ambulance tracking |
| **RescueLinkMobile Companion** | `docs/screenshots/mobile-app.png` *(pending physical device capture)* | React Native paramedic/driver/patient tracking views |

# RescueLink Enterprise Deployment Roadmap

## Executive Summary

RescueLink is a real-time emergency care coordination platform designed to eliminate the clinical information gap between pre-hospital ambulance care and the receiving hospital trauma bay.

This roadmap reflects the **current verified system state** (aligned with [README.md](README.md), [SCHEMA.md](SCHEMA.md), and [PILOT_READINESS.md](PILOT_READINESS.md)) and outlines the remaining external hardware, municipal, and carrier integrations required for live hospital and city pilots.

---

## Phase 1: Completed Core Platform & Persistence Architecture

The following subsystems are implemented and verified in the current codebase:

### 1. Database & System of Record
* **PostgreSQL System of Record**: Relational persistence managed via Sequelize ORM against PostgreSQL (Neon Cloud / AWS RDS) with versioned SQL migrations (`001_initial_schema.sql` through `012_fix_emergency_corridor_enum.sql`), documented in [SCHEMA.md](SCHEMA.md).
* **Automatic SQLite Local Fallback**: Resilient local SQLite persistence (`FORCE_SQLITE=true` or test/offline fallback) supporting automated integration testing and edge resilience.
* **Atomic Concurrency Control**: Database row-level locking (`concurrencyBedReservation.test.js`) preventing double-booking of hospital beds and ventilators, paired with an enforced server-side ambulance state machine (`ambulanceStateMachine.js`) and append-only SBAR clinical handovers (`handoverImmutability.test.js`).

### 2. Clinical Intelligence, Security & Compliance
* **NEWS2 Triage & Rule-Based CDS**: Real-time calculation of National Early Warning Scores (`0–20`) from SpO2, heart rate, blood pressure, respiratory rate, and temperature.
* **Application-Layer AES-256-GCM Encryption**: Field-level encryption (`backend/utils/encryption.js`) for PHI/PII (`patients.name`, `dob`, `abha_number`, `emergency_contact_*`, `users.mobile`, `users.totp_secret`, `incidents.pickup_address`).
* **Role-Based Access, Mandatory TOTP MFA & Masking**: Strict portal role guards, 15-minute JWT access tokens with rotated refresh tokens, mandatory 2FA for `doctor`, `hospital_admin`, and `city_admin`, and `maskSensitiveData` middleware.
* **Immutable Audit Trail & DPDP Consent Ledger**: Append-only `audit_logs` table (ORM update/delete hooks blocked) and cryptographic consent chain verification (`consentLedger.js`) aligned with DPDP Act 2023 and HIPAA guidelines.

### 3. Field Operations, Mobile Edge & Interoperability
* **Offline-First PWA & Mobile Companion (`RescueLinkMobile`)**: IndexedDB offline caching (`idb`), batch sync (`/api/sync/batch`), Web Speech API clinical voice dictation, QR Emergency Health Passport, and a React Native companion app for patients, drivers, and paramedics.
* **Parallel Dispatch & Bandwidth-Safe Telemetry**: Dual-mode radial + DB-registered ambulance dispatch, continuous hospital matching agent, offline notification queuing (`NotificationQueue`), and scoped Socket.IO mission rooms (`mission_<id>`).
* **HL7 FHIR v4.0.1 & ABDM Sandbox**: FHIR Document Bundle export (`fhirConverter.js`) and ABDM sandbox callbacks (`docs/ABDM_INTEGRATION.md`).
* **Honest Provider Abstraction Layer**: `APP_MODE=pilot|production` validation returning explicit `UNAVAILABLE` / `SIMULATED` / `ESTIMATED` / `STALE` / `LIVE` provenance labels (`REAL_INTEGRATIONS.md`).

---

## Phase 2: External Hardware, Municipal & Production Carrier Integrations

Because the core application, PostgreSQL schema, and security controls are already implemented, Phase 2 focuses exclusively on binding external real-world infrastructure for municipal/hospital pilots (see [PILOT_READINESS.md](PILOT_READINESS.md)):

### 1. Physical Medical Monitor IoT Hardware Binding
* **Action**: Connect physical multiparameter patient monitors (e.g., Philips IntelliVue, Mindray, GE Carescape) via serial/USB/BLE to `VitalsProvider` (`RealDeviceProvider` HL7 `ORU^R01` parser is already built in `backend/utils/vitalsProvider.js`).
* **Requirement**: On-ambulance hardware bridge validation and field sign-off.

### 2. Municipal Traffic Controller & Live Traffic Feeds
* **Action**: Bind `TrafficControllerAdapter` and `TrafficIntelligenceProvider` to municipal traffic management systems (NTCIP 1202 / SCATS / SCOOT gateways) and live traffic APIs to replace the current `SIMULATED` corridor controller.
* **Requirement**: Municipal Traffic Control Room API credentials and sandbox testing approval.

### 3. Production National, Telecom & Media Gateways
* **Action**: Supply production credentials for ABDM Production Gateway, Telecom SMPP v3.4 / Twilio (WhatsApp & SMS), Daily.co (telemedicine WebRTC), Razorpay (billing), and Google Maps / Mapbox Directions APIs.
* **Requirement**: Registered institutional/government credentials configured via environment secrets (`APP_MODE=pilot` or `APP_MODE=production`).

### 4. Horizontal Multi-Node Clustering
* **Action**: Enable multi-instance backend scaling using Redis (`ioredis` + `@socket.io/redis-adapter`) and managed PostgreSQL read/write pooling behind Nginx TLS termination (`DEPLOYMENT.md`).
* **Requirement**: Provisioned managed Redis and multi-replica container orchestration.

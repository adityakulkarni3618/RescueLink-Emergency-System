# RescueLink 90-Second Live Demo Script (`npm run demo`)

## Pre-Demo Setup (30 seconds before timer starts)

1. Terminal 1 — Start backend in demo mode:
   ```bash
   cd backend
   npm run dev
   ```
2. Terminal 2 — Start frontend:
   ```bash
   cd frontend
   npm start
   ```
3. Browser layout (3 side-by-side windows or tabs ready at `http://localhost:3000`):
   - **Window A**: Patient / Guest SOS Portal
   - **Window B**: Paramedic Hub (logged in as active ALS unit)
   - **Window C**: Hospital Command (logged in as verified Trauma Hospital)
4. Terminal 3 (ready to run after Hospital acceptance, Step 3 below):
   ```bash
   cd backend
   npm run demo
   ```
   *(Runs `scripts/corridorSimulator.js`, which picks the active `hospital_accepted` mission, queries OSRM for road waypoints, and streams GPS movement along the corridor.)*

---

## Timed 90-Second Flow

### `0:00 – 0:15` — Multilingual Citizen SOS & Voice Note
- **Click Path (Window A — Patient / Guest SOS)**:
  1. Switch language selector from `English` to `मराठी` (or `हिन्दी`) -> show instant UI translation, then switch back or keep Marathi.
  2. Click **`EMERGENCY SOS`** -> click **`GUEST EMERGENCY DISPATCH (NO LOGIN)`** -> confirm phone/name.
  3. *(Optional if signed in)* Show **`SOS EMERGENCY NOTES`** microphone button (`mr-IN` / `hi-IN` / `en-IN`).
- **Talking Point**:
  > "Emergencies don't wait for logins or English fluency. A bystander triggers Guest SOS in Marathi, Hindi, or English, emitting an authenticated location ping while opening the CPR metronome if needed."

---

### `0:15 – 0:35` — Paramedic Dispatch Acceptance & Live Vitals
- **Click Path (Window B — Paramedic Hub)**:
  1. Click **`ACCEPT DISPATCH`** on the incoming mission alert (`EN ROUTE TO PATIENT` appears).
  2. Click **`SIGNAL ARRIVAL AT SITE`** -> click **`PATIENT VITALS`** tab -> click **`PATIENT ONBOARD & MONITOR`**.
- **Talking Point**:
  > "Our nearest available unit receives the tiered dispatch over Socket.IO. Every transition is enforced by a server-side state machine, and once onboard, live NEWS2 triage and vitals stream straight to the ER."

---

### `0:35 – 0:55` — Hospital Admission, Atomic Bed Lock & Readiness
- **Click Path (Window C — Hospital Command)**:
  1. Click **`ACCEPT ADMISSION`** on the incoming admission card.
  2. Fill attending doctor (`Dr. Deshmukh`, `Trauma Surgery`) -> click **`CONFIRM TEAM & ADMIT`**.
  3. Toggle Hospital Readiness chips (e.g., **`OT PREPARED`**, **`VENTILATOR READY`**) -> highlight live bed decrement (`AVAILABLE -> RESERVED`).
- **Talking Point**:
  > "Acceptance uses PostgreSQL row-level locking so two dispatchers can never double-book the same ICU bed, while hospital readiness flips sync back to the ambulance in real time."

---

### `0:55 – 1:15` — Corridor Simulator (`npm run demo`) & Truth Badges
- **Action (Terminal 3)**: Run `npm run demo` inside `backend/`.
- **Click Path (Window B / C)**: Point to the moving ambulance marker along the OSRM route, the corridor junction state indicator, and the **`SIMULATED`** / **`ESTIMATED`** / **`LIVE`** telemetry badges (`GET /api/provider-status`).
- **Talking Point**:
  > "`npm run demo` replays real road geometry for the active mission. Notice our honesty badges: real device GPS is tagged `LIVE`, routing fallback is `ESTIMATED`, and municipal signal preemption is clearly marked `SIMULATED` until linked to city traffic hardware."

---

### `1:15 – 1:30` — Security, Observability & Pilot Close
- **Click Path / Terminal Mention**:
  - Show `/api/docs` (129 OpenAPI endpoints) and Prometheus `/metrics` (`50/50` sockets & `100+` automated tests passing).
- **Talking Point**:
  > "PHI stays AES-256-GCM encrypted with an immutable audit chain, unconfigured external gateways fail closed (`503 UNAVAILABLE`) in pilot mode, and our E2E + load suite is verified. We're ready for a 60-day supervised single-corridor pilot."

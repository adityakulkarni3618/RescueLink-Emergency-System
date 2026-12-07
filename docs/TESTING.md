# RescueLink Testing & Coverage Guide

## 1. Backend Unit & Integration Suite (Jest + SQLite)

Run the full backend test suite with coverage measured against an isolated local SQLite test database (`NODE_ENV=test`):

```bash
cd backend
npm test
# Or with coverage report:
npx jest --runInBand --coverage
```

### Measured Coverage Baseline (`feature/e2e-ci`)

Measured by executing `npx jest --runInBand --coverage` in `backend/`:

- **Test Suites**: 21 passed / 21 total
- **Tests**: 102 passed / 102 total
- **Runtime**: 88.949 s

| Scope | % Stmts | % Branch | % Funcs | % Lines |
|---|---:|---:|---:|---:|
| **All files** | **26.2%** | **17.83%** | **24.12%** | **27.54%** |
| `backend` (`server.js`) | 9.04% | 1.53% | 3.54% | 9.87% |
| `backend/middleware` | 76.56% | 67.74% | 100.00% | 77.04% |
| `backend/models` | 89.81% | 50.00% | 82.85% | 92.38% |
| `backend/routes` | 22.20% | 13.78% | 14.37% | 23.46% |
| `backend/scripts` | 42.59% | 18.18% | 33.33% | 42.59% |
| `backend/services` | 40.90% | 21.81% | 37.93% | 43.20% |
| `backend/utils` | 47.85% | 43.90% | 47.12% | 48.92% |

> **Why `backend/server.js` unit line coverage is low:** `server.js` hosts the real-time Socket.IO event graph (`sos-signal`, `accept-dispatch`, `request-hospital`, `hospital-accept`, vitals streaming) and background dispatch loops, which are exercised end-to-end by Playwright against a live HTTP + WebSocket server rather than mocked inside Jest.

---

## 2. End-to-End Browser Suite (Playwright + SQLite)

The E2E suite in [`e2e/`](../e2e/) launches a live backend (`e2e/start-test-backend.js`) seeded on a fresh SQLite database (`force: true`) and a frontend dev server (`e2e/start-test-frontend.js`), then drives three concurrent browser contexts (`Hospital`, `Ambulance`, `Guest Patient`):

1. **Hospital Login**: Authenticates as `hosp.e2e@rescuelink.com` and connects to `/socket.io`.
2. **Ambulance Login**: Authenticates as `KA01-E2E-001` (`ALS`) and registers on Socket.IO.
3. **Guest Emergency SOS**: Triggers guest SOS with geolocation `(18.5204, 73.8567)`.
4. **Ambulance Dispatch Accept**: Accepts the incoming dispatch alert (`ACCEPT DISPATCH`).
5. **Hospital Admission Accept**: Accepts admission and assigns `Dr. E2E Physician` (`Trauma Surgery`).
6. **Status & Vitals Streaming Update**: Signals arrival at site, switches to `PATIENT VITALS`, clicks `PATIENT ONBOARD & MONITOR`, and verifies telemetry UI updates across dashboards.

### Running Locally

```bash
cd e2e
npm install
npx playwright install chromium   # Required on first Linux/CI run
npx playwright test --reporter=list
```

Measured local run (`e2e/tests/emergency-journey.spec.js`): **1 passed (42.2s total, 24.9s test duration)**.

---

## 3. Continuous Integration (`.github/workflows/ci.yml`)

Every push and pull request runs:
- `test-backend`: Backend Jest suite + coverage report (Node 20.x, SQLite, cached `backend/node_modules`)
- `build-frontend`: Production React build (`npm run build`, cached `frontend/node_modules`)
- `e2e-playwright`: Full multi-browser SQLite E2E workflow
- `security-gitleaks`: Working-tree Gitleaks secret scan + non-blocking `npm audit` warnings for `backend`, `frontend`, and `RescueLinkMobile`

# RescueLink Performance & Load Test Report

All metrics below were measured locally against the RescueLink Express + Socket.IO server backed by SQLite (`NODE_ENV=test`, `FORCE_SQLITE=true`) using [`backend/tests/loadTest.js`](../backend/tests/loadTest.js). Raw artifacts are archived in [`docs/perf/`](./perf/).

## Hardware & Runtime Environment

- **CPU**: `13th Gen Intel(R) Core(TM) i5-13450HX` (16 logical cores)
- **RAM**: 23.71 GB
- **OS / Arch**: Windows (`win32` / `x64`)
- **Node.js**: `v24.13.0`
- **Target**: `http://127.0.0.1:5056` (local loopback, SQLite in-repo DB, single-process Node server)
- **Socket IP Rate Limit Override**: `SOCKET_MAX_CONN_PER_IP=150` during local loopback benchmark (default in production remains `5` connections per IP)
- **Timestamp**: `2026-12-06T16:45:28.601Z`

---

## Method

1. Started an isolated RescueLink server instance synced on SQLite (`sequelize.sync({ force: true })`).
2. Executed concurrent HTTP worker pools against 4 representative endpoints (health probe, DB readiness query, provider truth status, and guest emergency token issuance).
3. Obtained 50 real guest JWT tokens via `POST /api/auth/guest-emergency`, opened 50 simultaneous authenticated Socket.IO connections, held them open for `8000 ms`, and emitted `vitals-update` telemetry frames every `1000 ms`.
4. Scraped `/metrics` with `Authorization: Bearer <METRICS_TOKEN>` after load execution ([`docs/perf/metrics-sample.txt`](./perf/metrics-sample.txt)).

---

## Measured REST Latency & Throughput

| Endpoint | Requests | Concurrency | p50 (ms) | p95 (ms) | p99 (ms) | Mean (ms) | Max (ms) | Throughput (req/s) | Errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `GET /health` | 200 | 20 | 5.36 | 30.70 | 32.20 | 8.79 | 32.34 | 2095.18 | 0 |
| `GET /health/ready` | 200 | 20 | 10.29 | 16.57 | 17.53 | 10.72 | 17.68 | 1807.58 | 0 |
| `GET /api/provider-status` | 200 | 20 | 3.85 | 6.01 | 7.61 | 4.06 | 7.62 | 4646.32 | 0 |
| `POST /api/auth/guest-emergency` | 100 | 10 | 72.09 | 79.96 | 87.55 | 70.82 | 95.05 | 135.82 | 0 |

> Note: `POST /api/auth/guest-emergency` includes cryptographic guest token generation and persistence, accounting for its higher per-request cost (~72 ms median) compared to stateless reads (~3.85–10.29 ms median).

---

## Measured Concurrent Socket.IO Benchmark

- **Target Concurrent Sockets**: 50
- **Successfully Connected**: 50 / 50 (0 connection errors)
- **Unexpected Drops During 8s Hold**: 0
- **Vitals Frames Transmitted**: 350 (`vitals-update` across all 50 active sockets)
- **Socket Handshake Latency**:
  - **Min**: 86.88 ms
  - **Mean**: 89.73 ms
  - **p50**: 90.24 ms
  - **p95**: 92.89 ms
  - **p99 / Max**: 94.00 ms

---

## Raw Evidence Files

- [`docs/perf/loadtest-results.json`](./perf/loadtest-results.json)
- [`docs/perf/loadtest-output.txt`](./perf/loadtest-output.txt)
- [`docs/perf/metrics-sample.txt`](./perf/metrics-sample.txt)

---

## Reproducing Locally

Start a backend server with `SOCKET_MAX_CONN_PER_IP=150`, then run:

```bash
cd backend
LOADTEST_URL=http://127.0.0.1:5000 SOCKET_CONCURRENCY=50 node tests/loadTest.js
```

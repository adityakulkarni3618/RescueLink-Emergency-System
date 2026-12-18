# RescueLink Operational Incident Response Runbook

*This is a safety-critical document. Follow these steps sequentially if system outages occur during live dispatches.*

---

## 1. Initial Triage & Severity Definition

| Severity | Description | Action Time |
|---|---|---|
| **SEV-1 (Critical)** | Entire system down; Socket.io telemetry disconnects on multiple active ambulances. | **Immediate (Within 60s)** |
| **SEV-2 (High)** | Database connection loss, falling back to SQLite local writes. | Within 5 minutes |
| **SEV-3 (Medium)** | Remote telemedicine video links fail; fallback audio works. | Within 15 minutes |

---

## 2. SEV-1 Recovery Flow: Entire System Outage

```mermaid
graph TD
    A[Outage Detected] --> B[Check server container logs]
    B --> C{Error Type?}
    C -->|JWT/Encryption Error| D[Verify environment variables]
    C -->|Memory Exhaustion| E[Restart service or trigger container reload]
    C -->|Network / Port blocked| F[Verify firewall and Nginx ports 80/443]
```

### Action Steps:
1. **Connect to Application Node**:
   ```bash
   ssh admin@prod-node.rescuelink.in
   ```
2. **Inspect Docker Container Status**:
   ```bash
   docker ps -a
   ```
3. **Inspect Server Logs**:
   ```bash
   docker logs rescuelink-server-prod --tail 100
   ```
4. **Trigger Service Reload**:
   ```bash
   docker-compose -f docker-compose.prod.yml restart server
   ```

---

## 3. SEV-2 Recovery Flow: Database connection loss

When PostgreSQL disconnects, the server automatically routes incoming records to SQLite memory fallbacks (`/data/rescuelink.sqlite`).

### Recovery Steps:
1. Check PG connection health:
   ```bash
   pg_isready -h localhost -p 5432
   ```
2. Restart PostgreSQL database container/service:
   ```bash
   docker-compose -f docker-compose.prod.yml restart postgres
   ```
3. **Data Reconciliation**:
   Once PostgreSQL is online, trigger the data sync scripts to push SQLite records back to the main PostgreSQL cluster.

---

## 4. Alternate Routing Runbook (Driver/Paramedic Fallback)

If the server remains unresponsive after 5 minutes:
1. **Relay Instructions**: Paramedics must switch to standard radio (wireless static channels) or phone cellular communication to announce arrival/NEWS2 triage levels.
2. **Offline Mode**: Paramedics use the RescueLink PWA offline mode to queue incident notes locally. Telemetry syncs automatically once the network recovers.


---

## Observability & Alerting

### Prometheus Metrics (`GET /metrics`)
- Protected via `METRICS_TOKEN` environment variable.
- Clients must authenticate using either `Authorization: Bearer <METRICS_TOKEN>` or `x-metrics-token: <METRICS_TOKEN>`. Returns `503` if `METRICS_TOKEN` is unset, `401` if missing, `403` if invalid.
- Exported custom metrics:
  - `rescuelink_active_sockets` — Active connected Socket.IO clients gauge
  - `rescuelink_active_incidents` — Active non-completed emergency incidents gauge
  - `rescuelink_dispatch_latency_seconds` — Dispatch acceptance latency histogram (`acceptedAt - createdAt`)
  - `rescuelink_provider_status` — Provider readiness gauge (`provider`, `status` labels; `1`=LIVE, `0.5`=SIMULATED/ESTIMATED/SANDBOX, `0`=UNAVAILABLE)

### Sentry Error Tracking
- Controlled strictly via `SENTRY_DSN` environment variable.
- When `SENTRY_DSN` is unset/empty, Sentry initialization is skipped cleanly (no outbound telemetry).
- When `SENTRY_DSN` is set, unhandled Express route errors, `uncaughtException`, and `unhandledRejection` events are captured with request/source metadata.
- Optional overrides: `SENTRY_ENVIRONMENT` (defaults to `APP_MODE`) and `SENTRY_TRACES_SAMPLE_RATE` (defaults to `0.1`).

### Cloud Hosting Keep-Alive & Production Env Checklist
- **Render Keep-Alive**: Free-tier instances sleep after 15 minutes of inactivity. [`.github/workflows/keep-alive.yml`](.github/workflows/keep-alive.yml) pings `GET /health` every 10 minutes on schedule; for sub-5-minute SLA guarantees in a live pilot, pair with an external monitor (e.g., UptimeRobot) on `https://rescuelink-emergency-system-4d85.onrender.com/health` or upgrade the Render instance plan.
- **Strict Pilot Mode**: Flip `APP_MODE=pilot` in Render env vars before clinical trials so unconfigured external gateways return `503 UNAVAILABLE` cleanly rather than simulated fallbacks.
- **Cellular WebRTC NAT Traversal**: Set `REACT_APP_ICE_SERVERS` in Vercel to a JSON array of STUN + authenticated TURN servers so 4G/5G carrier NATs connect reliably during en-route video consults.

const { io } = require('socket.io-client');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { URL } = require('url');

const TARGET_URL = (process.env.LOADTEST_URL || 'http://127.0.0.1:5056').replace(/\/$/, '');
const SOCKET_CONCURRENCY = parseInt(process.env.SOCKET_CONCURRENCY || '50', 10);
const SOCKET_DURATION_MS = parseInt(process.env.SOCKET_DURATION_MS || '8000', 10);
const REST_REQUESTS = parseInt(process.env.REST_REQUESTS || '200', 10);
const REST_CONCURRENCY = parseInt(process.env.REST_CONCURRENCY || '20', 10);
const OUT_FILE = process.env.LOADTEST_OUT || '';

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return Number(sorted[Math.max(0, Math.min(sorted.length - 1, idx))].toFixed(2));
}

function summarizeLatencies(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    count: sorted.length,
    minMs: sorted.length ? Number(sorted[0].toFixed(2)) : 0,
    meanMs: sorted.length ? Number((sum / sorted.length).toFixed(2)) : 0,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    maxMs: sorted.length ? Number(sorted[sorted.length - 1].toFixed(2)) : 0
  };
}

function httpRequest(method, urlStr, bodyObj = null) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const transport = parsed.protocol === 'https:' ? https : http;
    const payload = bodyObj ? JSON.stringify(bodyObj) : null;
    const start = process.hrtime.bigint();

    const req = transport.request(
      {
        hostname: parsed.hostname,
        port: parsed.port,
        path: parsed.pathname + parsed.search,
        method,
        headers: payload
          ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
          : {}
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          const ms = Number(process.hrtime.bigint() - start) / 1e6;
          resolve({ status: res.statusCode, ms, body: raw });
        });
      }
    );

    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function benchmarkEndpoint(name, method, pathSuffix, totalRequests, concurrency, bodyObj = null) {
  const latencies = [];
  const errors = [];
  let nextIdx = 0;
  const startedAt = process.hrtime.bigint();

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= totalRequests) return;
      try {
        const res = await httpRequest(method, `${TARGET_URL}${pathSuffix}`, bodyObj);
        latencies.push(res.ms);
        if (res.status >= 400) {
          errors.push({ status: res.status });
        }
      } catch (err) {
        errors.push({ message: err.message });
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, totalRequests) }, () => worker()));
  const elapsedSec = Number(process.hrtime.bigint() - startedAt) / 1e9;
  const stats = summarizeLatencies(latencies);
  return {
    endpoint: `${method} ${pathSuffix}`,
    name,
    totalRequests,
    concurrency,
    elapsedSeconds: Number(elapsedSec.toFixed(3)),
    rps: Number((totalRequests / Math.max(elapsedSec, 0.001)).toFixed(2)),
    errorCount: errors.length,
    ...stats
  };
}

async function fetchGuestToken() {
  const res = await httpRequest('POST', `${TARGET_URL}/api/auth/guest-emergency`, {
    mobile: '9876543210',
    name: 'LoadTest User'
  });
  if (res.status >= 400) {
    throw new Error(`Guest token request failed (${res.status}): ${res.body}`);
  }
  const parsed = JSON.parse(res.body);
  return parsed.token;
}

async function runSocketLoad(targetCount, durationMs) {
  const tokens = await Promise.all(Array.from({ length: targetCount }, () => fetchGuestToken()));
  const connectLatencies = [];
  let connectedCount = 0;
  let disconnectCount = 0;
  let errorCount = 0;
  let vitalsFramesSent = 0;
  const clients = [];

  await new Promise((resolve) => {
    let settled = 0;
    const markSettled = () => {
      settled += 1;
      if (settled >= targetCount) resolve();
    };

    tokens.forEach((token, i) => {
      const t0 = process.hrtime.bigint();
      const socket = io(TARGET_URL, {
        auth: { token },
        query: { role: 'user' },
        transports: ['websocket', 'polling'],
        reconnection: false
      });

      let counted = false;
      socket.on('connect', () => {
        if (!counted) {
          counted = true;
          connectedCount += 1;
          connectLatencies.push(Number(process.hrtime.bigint() - t0) / 1e6);
          markSettled();
        }
      });

      socket.on('connect_error', () => {
        if (!counted) {
          counted = true;
          errorCount += 1;
          markSettled();
        }
      });

      socket.on('disconnect', () => {
        disconnectCount += 1;
      });

      clients.push({ socket, idx: i });
    });

    setTimeout(resolve, 15000);
  });

  // Stream telemetry frames across active sockets
  const interval = setInterval(() => {
    clients.forEach(({ socket, idx }) => {
      if (socket.connected) {
        socket.emit('vitals-update', {
          reqId: `LOAD-TEST-${idx}`,
          heartRate: 78 + (idx % 20),
          spo2: 97,
          systolic: 120,
          diastolic: 80,
          source: 'LOADTEST'
        });
        vitalsFramesSent += 1;
      }
    });
  }, 1000);

  await new Promise((r) => setTimeout(r, durationMs));
  clearInterval(interval);

  const disconnectsBeforeTeardown = disconnectCount;
  clients.forEach(({ socket }) => socket.disconnect());

  return {
    targetSockets: targetCount,
    connectedSockets: connectedCount,
    connectErrors: errorCount,
    unexpectedDisconnects: disconnectsBeforeTeardown,
    durationMs,
    vitalsFramesSent,
    handshakeLatency: summarizeLatencies(connectLatencies)
  };
}

async function runLoadTest() {
  console.log(`[LOAD TEST] Target: ${TARGET_URL}`);
  console.log(`[LOAD TEST] Host: ${os.cpus()[0]?.model || 'unknown'} (${os.cpus().length} cores, ${(os.totalmem() / 1024 ** 3).toFixed(1)} GB RAM, ${process.platform} ${process.arch}, Node ${process.version})`);

  const restResults = [];
  restResults.push(await benchmarkEndpoint('Liveness', 'GET', '/health', REST_REQUESTS, REST_CONCURRENCY));
  restResults.push(await benchmarkEndpoint('DB Readiness', 'GET', '/health/ready', REST_REQUESTS, REST_CONCURRENCY));
  restResults.push(await benchmarkEndpoint('Provider Truth', 'GET', '/api/provider-status', REST_REQUESTS, REST_CONCURRENCY));
  restResults.push(await benchmarkEndpoint('Guest SOS Auth', 'POST', '/api/auth/guest-emergency', Math.min(REST_REQUESTS, 100), Math.min(REST_CONCURRENCY, 10), {
    mobile: '9876543210',
    name: 'LoadTest Benchmark'
  }));

  console.log('\n[REST BENCHMARK RESULTS]');
  restResults.forEach((r) => {
    console.log(`- ${r.endpoint}: ${r.totalRequests} reqs @ c=${r.concurrency} -> p50=${r.p50Ms}ms p95=${r.p95Ms}ms p99=${r.p99Ms}ms (${r.rps} req/s, errors=${r.errorCount})`);
  });

  console.log(`\n[SOCKET BENCHMARK] Connecting ${SOCKET_CONCURRENCY} authenticated Socket.IO clients for ${SOCKET_DURATION_MS}ms...`);
  const socketResults = await runSocketLoad(SOCKET_CONCURRENCY, SOCKET_DURATION_MS);
  console.log(`[SOCKET RESULTS] Connected=${socketResults.connectedSockets}/${socketResults.targetSockets}, Errors=${socketResults.connectErrors}, Drops=${socketResults.unexpectedDisconnects}, Frames=${socketResults.vitalsFramesSent}, Handshake p50=${socketResults.handshakeLatency.p50Ms}ms p95=${socketResults.handshakeLatency.p95Ms}ms p99=${socketResults.handshakeLatency.p99Ms}ms`);

  const report = {
    timestamp: new Date().toISOString(),
    targetUrl: TARGET_URL,
    hardware: {
      cpuModel: os.cpus()[0]?.model || 'unknown',
      cpuCores: os.cpus().length,
      totalMemoryGB: Number((os.totalmem() / (1024 ** 3)).toFixed(2)),
      platform: process.platform,
      arch: process.arch,
      nodeVersion: process.version
    },
    restBenchmarks: restResults,
    socketBenchmark: socketResults
  };

  if (OUT_FILE) {
    const absOut = path.resolve(OUT_FILE);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    fs.writeFileSync(absOut, JSON.stringify(report, null, 2));
    console.log(`[LOAD TEST] Raw output saved to ${absOut}`);
  }

  return report;
}

if (require.main === module) {
  runLoadTest()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[LOAD TEST ERROR]', err);
      process.exit(1);
    });
}

module.exports = { runLoadTest };

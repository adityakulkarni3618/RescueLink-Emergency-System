const client = require('prom-client');

const register = new client.Registry();

// Collect Node.js runtime metrics only outside Jest unit tests to avoid lingering timers
if (process.env.NODE_ENV !== 'test') {
  client.collectDefaultMetrics({
    register,
    prefix: 'rescuelink_'
  });
}

const activeSocketsGauge = new client.Gauge({
  name: 'rescuelink_active_sockets',
  help: 'Current number of active connected Socket.IO clients',
  registers: [register]
});

const activeIncidentsGauge = new client.Gauge({
  name: 'rescuelink_active_incidents',
  help: 'Current number of non-completed emergency incidents in memory',
  registers: [register]
});

const dispatchLatencyHistogram = new client.Histogram({
  name: 'rescuelink_dispatch_latency_seconds',
  help: 'Time from SOS signal creation to ambulance dispatch acceptance in seconds',
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60],
  registers: [register]
});

const providerStatusGauge = new client.Gauge({
  name: 'rescuelink_provider_status',
  help: 'Provider operational state (1=LIVE, 0.5=SIMULATED/ESTIMATED/SANDBOX, 0=UNAVAILABLE)',
  labelNames: ['provider', 'status'],
  registers: [register]
});

function getProviderStatusSnapshot() {
  const { APP_MODE } = require('./config');
  const strictMode = ['pilot', 'production'].includes((process.env.APP_MODE || APP_MODE || '').toLowerCase());
  const dailyKey = process.env.DAILY_CO_API_KEY || process.env.DAILY_API_KEY;
  return {
    gpsProvider: {
      type: 'GPSProvider',
      status: 'LIVE',
      source: 'MobileBrowserGPSProvider',
      detail: 'HTML5 Mobile Geolocation Streamer'
    },
    routingProvider: {
      type: 'RoutingProvider',
      status: process.env.MAPBOX_TOKEN ? 'LIVE' : 'ESTIMATED',
      provider: process.env.MAPBOX_TOKEN ? 'Mapbox Traffic API' : 'OSRM / Haversine Engine',
      source: process.env.MAPBOX_TOKEN ? 'LIVE' : 'ESTIMATED'
    },
    vitalsProvider: {
      type: 'VitalsProvider',
      status: process.env.SERIAL_PORT_PATH ? 'LIVE' : 'SIMULATED',
      source: process.env.SERIAL_PORT_PATH ? 'DEVICE' : 'SIMULATED',
      detail: process.env.SERIAL_PORT_PATH ? `Serial Port ${process.env.SERIAL_PORT_PATH}` : 'SimulatorVitalsProvider'
    },
    trafficControllerAdapter: {
      type: 'TrafficControllerAdapter',
      status: process.env.CONTROLLER_MODE || 'SIMULATED',
      source: process.env.CONTROLLER_MODE === 'MUNICIPAL' ? 'MUNICIPAL_CONTROLLER' : 'SIMULATOR'
    },
    smsProvider: {
      type: 'WhatsAppService / SMPP',
      status: (process.env.SMPP_HOST || (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_ACCOUNT_SID.startsWith('AC'))) ? 'LIVE' : 'UNAVAILABLE',
      reason: (process.env.SMPP_HOST || (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_ACCOUNT_SID.startsWith('AC'))) ? null : 'Unconfigured telecom credentials'
    },
    abdmProvider: {
      type: 'ABDMService',
      status: (process.env.ABDM_CLIENT_ID && process.env.ABDM_CLIENT_ID !== 'SBX_000000') ? 'LIVE' : (strictMode ? 'UNAVAILABLE' : 'SANDBOX'),
      gateway: (process.env.ABDM_CLIENT_ID && process.env.ABDM_CLIENT_ID !== 'SBX_000000') ? 'ABDM Production Gateway' : 'ABDM Dev Sandbox'
    },
    razorpayProvider: {
      type: 'Razorpay',
      status: (process.env.RAZORPAY_KEY_ID && !process.env.RAZORPAY_KEY_ID.startsWith('rzp_test_mock') && !process.env.RAZORPAY_KEY_ID.includes('your_')) ? 'LIVE' : (strictMode ? 'UNAVAILABLE' : 'SIMULATED')
    },
    dailyProvider: {
      type: 'Daily.co WebRTC',
      status: (dailyKey && !['mock-daily-key-108', 'mock_daily_api_key', 'your_daily_co_key'].includes(dailyKey)) ? 'LIVE' : (strictMode ? 'UNAVAILABLE' : 'SIMULATED')
    },
    emailProvider: {
      type: 'Nodemailer SMTP',
      status: require('./mailer').isLiveConfigured() ? 'LIVE' : (strictMode ? 'UNAVAILABLE' : 'SIMULATED')
    },
    eraktKoshProvider: {
      type: 'eRaktKosh Blood API',
      status: (process.env.ERAKTKOSH_API_KEY && process.env.ERAKTKOSH_API_KEY !== 'MOCK_ERAKTKOSH_KEY') ? 'LIVE' : (strictMode ? 'UNAVAILABLE' : 'SIMULATED')
    }
  };
}

function statusToNumeric(status) {
  const s = String(status || '').toUpperCase();
  if (s === 'LIVE' || s === 'MUNICIPAL' || s === 'MUNICIPAL_CONTROLLER') return 1;
  if (s === 'UNAVAILABLE' || s === 'DOWN' || s === 'ERROR') return 0;
  return 0.5;
}

function refreshRuntimeGauges({ activeSockets = 0, activeRequests = {} } = {}) {
  activeSocketsGauge.set(Number(activeSockets) || 0);

  const activeCount = Object.values(activeRequests).filter(
    (r) => r && r.status !== 'completed' && r.status !== 'cancelled'
  ).length;
  activeIncidentsGauge.set(activeCount);

  providerStatusGauge.reset();
  const providers = getProviderStatusSnapshot();
  Object.entries(providers).forEach(([providerKey, info]) => {
    const statusLabel = info.status || 'UNKNOWN';
    providerStatusGauge.set({ provider: providerKey, status: statusLabel }, statusToNumeric(statusLabel));
  });
}

function observeDispatchLatency(seconds) {
  if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0) {
    dispatchLatencyHistogram.observe(seconds);
  }
}

function metricsAuthMiddleware(req, res, next) {
  const configuredToken = process.env.METRICS_TOKEN;
  if (!configuredToken) {
    return res.status(503).json({ error: 'Metrics endpoint disabled: METRICS_TOKEN is not configured.' });
  }

  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const headerToken = req.headers['x-metrics-token'] ? String(req.headers['x-metrics-token']).trim() : null;
  const provided = bearerToken || headerToken;

  if (!provided) {
    return res.status(401).json({ error: 'Unauthorized: Missing metrics token.' });
  }
  if (provided !== configuredToken) {
    return res.status(403).json({ error: 'Forbidden: Invalid metrics token.' });
  }
  return next();
}

module.exports = {
  register,
  activeSocketsGauge,
  activeIncidentsGauge,
  dispatchLatencyHistogram,
  providerStatusGauge,
  getProviderStatusSnapshot,
  refreshRuntimeGauges,
  observeDispatchLatency,
  metricsAuthMiddleware
};

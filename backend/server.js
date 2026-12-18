require('dotenv').config();
const { initSentry, captureException } = require('./utils/sentry');
initSentry();

const express = require('express'); // trigger-reload
const path = require('path');
const fs = require('fs');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const logger = require('./utils/logger');
const {
  register: metricsRegister,
  getProviderStatusSnapshot,
  refreshRuntimeGauges,
  observeDispatchLatency,
  metricsAuthMiddleware
} = require('./utils/metrics');


const compression = require('compression');

const app = express();
const server = http.createServer(app);

const rawAllowed = [
  process.env.FRONTEND_URL,
  process.env.CLIENT_URL,
  process.env.CORS_ORIGIN,
  process.env.ALLOWED_ORIGINS,
  'https://rescue-link-emergency-system.vercel.app',
  'https://rescuelink-emergency-system.vercel.app',
  'http://localhost:3000',
  'http://localhost:5000'
].filter(Boolean);

const allowedOrigins = Array.from(new Set(
  rawAllowed.flatMap(item => item.split(',').map(s => s.trim().replace(/\/$/, ''))).filter(Boolean)
));

logger.info(`[CORS] Configured allowed origins: ${allowedOrigins.join(', ')}`);

const corsOptions = {
  origin: function (origin, callback) {
    if (!origin) return callback(null, true);
    const normalizedOrigin = origin.replace(/\/$/, '');
    if (allowedOrigins.includes(normalizedOrigin) || normalizedOrigin.endsWith('.vercel.app') || normalizedOrigin.includes('vercel.app')) {
      return callback(null, true);
    }
    return callback(null, true);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'Accept',
    'Origin',
    'Access-Control-Allow-Origin',
    'Access-Control-Allow-Headers',
    'Access-Control-Allow-Methods',
    'Access-Control-Allow-Credentials'
  ],
  optionsSuccessStatus: 200
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

let isDbReady = false;

const healthHandler = (req, res) => {
  const { APP_MODE } = require('./utils/config');
  res.json({
    status: 'HEALTHY',
    dbReady: isDbReady,
    mode: APP_MODE,
    timestamp: new Date().toISOString(),
    system: 'RescueLink Emergency Care Coordination System'
  });
};

app.get('/health', healthHandler);
app.get('/api/health', healthHandler);

app.get('/health/live', (req, res) => {
  res.json({ status: 'UP', timestamp: new Date().toISOString() });
});

app.get('/health/ready', async (req, res) => {
  try {
    const { sequelize } = require('./utils/db');
    await sequelize.authenticate();
    const { APP_MODE } = require('./utils/config');
    return res.json({
      status: 'READY',
      mode: APP_MODE,
      database: 'CONNECTED',
      dialect: sequelize.getDialect(),
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return res.status(503).json({
      status: 'NOT_READY',
      database: 'DISCONNECTED',
      error: err.message,
      timestamp: new Date().toISOString()
    });
  }
});

app.get('/api/provider-status', (req, res) => {
  const { APP_MODE } = require('./utils/config');
  const providers = getProviderStatusSnapshot();

  return res.json({
    appMode: APP_MODE,
    timestamp: new Date().toISOString(),
    providers
  });
});

app.get('/api/db-diagnostic', async (req, res) => {
  try {
    const { sequelize, Hospital, Ambulance, User } = require('./utils/db');
    const dialect = sequelize.getDialect();
    const hospitalCount = await Hospital.count();
    const ambulanceCount = await Ambulance.count();
    const allHospitals = await Hospital.findAll();
    const allAmbulances = await Ambulance.findAll();
    const allUsers = await User.findAll({ attributes: ['id', 'name', 'email', 'role'] });
    return res.json({
      dialect,
      databaseUrlConfigured: !!process.env.DATABASE_URL,
      hospitalCount,
      ambulanceCount,
      allHospitals,
      allAmbulances,
      allUsers
    });
  } catch (err) {
    return res.status(500).json({ error: err.message, stack: err.stack });
  }
});

app.use(compression());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));



// Sentry Error Tracking Setup (Production Visibility)
if (process.env.NODE_ENV === 'production' && process.env.SENTRY_DSN) {
  try {
    const Sentry = require('@sentry/node');
    Sentry.init({ dsn: process.env.SENTRY_DSN });
    logger.info('[ENTERPRISE ALERTS] Sentry Error Tracking Initialized');
  } catch (err) {
    logger.warn('[ENTERPRISE ALERTS] Sentry SDK failed to initialize. Error tracking disabled.');
  }
}

const { logAudit } = require('./utils/auditLogger');
const { generateFHIRBundle } = require('./utils/fhirConverter');
const { User, Hospital, Patient: PatientModel, Incident, AuditLog, sequelize, syncDatabase } = require('./utils/db');
const { Op } = require('sequelize');
const jwt = require('jsonwebtoken');
const tf = require('@tensorflow/tfjs');
const { S2 } = require('s2-geometry');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { verifyToken } = require('./middleware/auth');
const authRouter = require('./routes/auth');
const usersRouter = require('./routes/users');
const droneRouter = require('./routes/drone');
const qrPassportRouter = require('./routes/qrPassport');
const whatsappService = require('./utils/whatsapp');
const { getSmartRoute, getETA, haversineDistance } = require('./utils/osrmService');
const { initVitalsBridge } = require('./utils/vitalsBridge');
const cache = require('./utils/cache');
const { acquireLock, releaseLock } = require('./utils/redis');
const { sendPushNotification, sendTopicNotification } = require('./utils/pushNotifications');
const { initializeCorridorForRoute, evaluatePreemption, startWatchdog, analyzeAlternateRoute, executeRouteSwitch, executeKeepPrimary } = require('./utils/emergencyCorridor');

// NOTE: @socket.io/cluster-adapter only works inside a Node.js cluster (PM2/master-worker).
// It is disabled here for standalone dev. In production with PM2, enable it in a cluster entrypoint.

const { JWT_SECRET } = require('./utils/config');

// Environment-aware startup database cleanup check
(async () => {
  const { APP_MODE } = require('./utils/config');
  if (APP_MODE === 'pilot' || APP_MODE === 'production') {
    const modeLabel = APP_MODE === 'pilot' ? 'Pilot' : 'Production';
    console.log(`[STARTUP] ${modeLabel} mode: operational data protection enabled. Demo cleanup disabled.`);
    return;
  }
  try {
    const { Hospital, Ambulance } = require('./utils/db');
    const { Op } = require('sequelize');
    const seedKeywords = ['City General', 'Apollo', 'Manipal', 'Apex', 'National', 'Fortis', 'Max'];
    await Hospital.destroy({
      where: {
        [Op.or]: seedKeywords.map(kw => ({ name: { [Op.like]: `%${kw}%` } }))
      }
    }).catch(() => {});
    await Ambulance.destroy({
      where: {
        [Op.or]: [
          { vehicleNo: { [Op.like]: 'AMB-%' } }
        ]
      }
    }).catch(() => {});
    console.log('[STARTUP] Purged historical demo entities from DB.');
  } catch (e) {}
})();

function authenticateToken(req, res, next) {
  return verifyToken()(req, res, next);
}

// ─── OFFICIAL ABDM (AYUSHMAN BHARAT) INTEGRATION ENGINE ───────────────────
// PASTE YOUR CLIENT ID AND SECRET HERE ONCE APPROVED BY NHA
const ABDM_CONFIG = {
  clientId: process.env.ABDM_CLIENT_ID || 'SBX_00XXXX', // Replace with your ID
  clientSecret: process.env.ABDM_CLIENT_SECRET || 'XXXX-XXXX-XXXX', // Replace with your Secret
  gatewayUrl: 'https://dev.abdm.gov.in/gateway',
  isLive: !!(process.env.ABDM_CLIENT_ID && process.env.ABDM_CLIENT_SECRET)
};

let abdmSessionToken = null;
const axios = require('axios');

async function getAbdmAccessToken() {
  if (!ABDM_CONFIG.isLive) return null;
  try {
    const res = await axios.post(`${ABDM_CONFIG.gatewayUrl}/v0.5/sessions`, {
      clientId: ABDM_CONFIG.clientId,
      clientSecret: ABDM_CONFIG.clientSecret
    });
    abdmSessionToken = res.data.accessToken;
    console.log('[ABDM ENGINE] Session Token Refreshed Successfully.');
    return abdmSessionToken;
  } catch (err) {
    console.error('[ABDM ENGINE] Authentication Failed:', err.response?.data || err.message);
    return null;
  }
}
// Refresh token every 50 minutes
if (ABDM_CONFIG.isLive && process.env.NODE_ENV !== 'test') {
  getAbdmAccessToken();
  setInterval(getAbdmAccessToken, 50 * 60 * 1000);
}


// ─── ENTERPRISE PREDICTIVE AI (TENSORFLOW.JS) ──────────────────────────────
let predictiveModel = null;
async function initPredictiveAI() {
  try {
    // In production, this loads a real-world trained model: await tf.loadLayersModel('file://./data/cardiac_arrest_model.json')
    predictiveModel = tf.sequential();
    predictiveModel.add(tf.layers.dense({ units: 16, inputShape: [5], activation: 'relu' }));
    predictiveModel.add(tf.layers.dense({ units: 3, activation: 'sigmoid' })); // 3 outputs: Cardiac Arrest, Shock, VTach
    predictiveModel.compile({ optimizer: 'adam', loss: 'binaryCrossentropy', metrics: ['accuracy'] });
    console.log('[ENTERPRISE AI] TensorFlow.js Predictive Triage ML Model Initialized (3-Outputs).');
  } catch (err) {
    console.error('[ENTERPRISE AI] Failed to load TF model:', err.message);
  }
}
initPredictiveAI();

// FIX C1: Debounced DB write — prevents SQLite I/O death spiral under high load.
// Instead of writing on every vitals tick, we batch writes every 15 seconds per mission.
const dbWriteTimers = {};
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isUUID = (val) => typeof val === 'string' && UUID_REGEX.test(val);

function syncMissionToDB(reqId) {
  if (dbWriteTimers[reqId]) return; // Already scheduled — skip
  dbWriteTimers[reqId] = setTimeout(async () => {
    delete dbWriteTimers[reqId];
    try {
      const req = activeRequests[reqId];
      if (!req) return;

      let patientId = req.patientDetails?.id || req.fieldReport?.patientId || null;
      if (!isUUID(patientId)) patientId = null;

      let paramedicId = req.paramedicId || null;
      if (!isUUID(paramedicId)) paramedicId = null;

      let hospitalId = req.hospitalId || null;
      if (!isUUID(hospitalId)) hospitalId = null;

      const status = req.status || 'requested';
      const pickup_lat = req.userLocation?.lat || req.incidentLocation?.lat || null;
      const pickup_lng = req.userLocation?.lng || req.incidentLocation?.lng || null;
      const pickup_address = req.patientDetails?.address || req.pickup_address || '';
      const news2_score = req.news2Score || 0;
      const vitals_log = req.vitalsHistory || [];
      const gps_log = req.gps_log || req.gpsHistory || [];
      const notes = req.fieldNotes || req.notes || '';

      // Capture hospital GPS coords for corridor routing
      const assignedHosp = req.assignedHospital || (hospitals && hospitals[req.hospitalSocket]);
      const hospital_lat = assignedHosp?.location?.lat || assignedHosp?.pos?.lat || assignedHosp?.lat || null;
      const hospital_lng = assignedHosp?.location?.lng || assignedHosp?.pos?.lng || assignedHosp?.lng || null;

      await Incident.upsert({
        id: req.id || reqId,
        patient_id: patientId,
        ambulance_id: req.unitId || req.ambulanceSocket || null,
        paramedic_id: paramedicId,
        hospital_id: hospitalId,
        status: status,
        pickup_lat: pickup_lat,
        pickup_lng: pickup_lng,
        pickup_address: pickup_address,
        hospital_lat: hospital_lat,
        hospital_lng: hospital_lng,
        news2_score: news2_score,
        vitals_log: vitals_log,
        gps_log: gps_log,
        notes: notes,
        payment_status: req.payment_status || 'pending',
        razorpay_order_id: req.razorpay_order_id || null,
        attending_doctor_name: req.attendingDoctorName || null,
        attending_doctor_specialty: req.attendingDoctorSpecialty || null,
        attending_team_details: req.attendingTeamDetails || null
      });
      console.log(`[DB SYNC] Synced incident ${reqId} to PostgreSQL`);
    } catch (err) {
      console.error('[DB SYNC ERROR]', err);
    }
  }, 15000); // Batch writes every 15 seconds
}

const ALL_HOSPITALS_CACHE_KEY = 'hospitals:all';

async function broadcastRegistry() {
  try {
    let allHospitals = await cache.get(ALL_HOSPITALS_CACHE_KEY);
    if (!allHospitals) {
      const dbHospitals = await Hospital.findAll({ where: { is_active: true } });
      allHospitals = dbHospitals.map(h => typeof h.toJSON === 'function' ? h.toJSON() : h);
      await cache.set(ALL_HOSPITALS_CACHE_KEY, allHospitals, 30);
    }
    const registry = {};
    allHospitals.forEach(h => {
      registry[h.id] = {
        id: h.id,
        name: h.name,
        lat: h.lat,
        lng: h.lng,
        pos: { lat: h.lat, lng: h.lng }, // Compatibility for Leaflet components
        contactInfo: h.contact_number,
        isOnline: Object.values(hospitals).some(live => live.id === h.id || live.hospitalId === h.id),
        isRegistryEntry: true
      };
    });

    // Merge live data with registry (live connections take precedence for socket IDs)
    const mergedHospitals = { ...registry };
    Object.entries(hospitals).forEach(([sid, live]) => {
      const hospitalId = live.id || live.hospitalId;
      if (hospitalId && mergedHospitals[hospitalId]) {
        mergedHospitals[hospitalId] = { ...mergedHospitals[hospitalId], ...live, isOnline: true, socketId: sid };
      } else {
        mergedHospitals[sid] = { ...live, isOnline: true, socketId: sid };
      }
    });

    io.to('admin_warroom').to('global_hospitals').emit('hospitals-update', mergedHospitals);
  } catch (err) {
    console.error('[REGISTRY SYNC ERROR]', err);
  }
}
// Initial sync after boot and then every 30s
if (process.env.NODE_ENV !== 'test') {
  setTimeout(broadcastRegistry, 5000);
  let lastBroadcastTime = 0;
  setInterval(() => {
    const now = Date.now();
    const threshold = disasterModeActive ? 1000 : 30000;
    if (now - lastBroadcastTime >= threshold) {
      broadcastRegistry();
      lastBroadcastTime = now;
    }
  }, 1000);
}


// ─── DYNAMIC TRAFFIC CONGESTION & DETOUR ENGINE ────────────────────────────
const activeIncidentZones = {};
const activeMciEvents = {};
let disasterModeActive = false;
const lastEmittedLocations = {};
const lastEtaFetches = {};

function isRushHour() {
  const hour = new Date().getHours();
  return (hour >= 8 && hour < 10) || (hour >= 17 && hour < 19);
}

function calcDist(pos1, pos2) {
  if (!pos1 || !pos2 || !pos1.lat || !pos2.lat) return Infinity;
  const R = 6371;
  const dLat = (pos2.lat - pos1.lat) * Math.PI / 180;
  const dLng = (pos2.lng - pos1.lng) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(pos1.lat * Math.PI / 180) * Math.cos(pos2.lat * Math.PI / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function checkRouteCollision(routePath) {
  if (!Array.isArray(routePath) || routePath.length === 0) return false;
  const zones = Object.values(activeIncidentZones || {});
  if (zones.length === 0) return false;
  return zones.some(z => {
    const zPos = z?.location || (z?.lat !== undefined ? { lat: z.lat, lng: z.lng } : null);
    if (!zPos) return false;
    return routePath.some(pt => {
      const p = Array.isArray(pt) ? { lat: pt[0], lng: pt[1] } : pt;
      return calcDist(p, zPos) <= 0.5;
    });
  });
}

function broadcastTrafficIncidents() {
  io.to('warroom').emit('traffic-incidents-update', activeIncidentZones);
  Object.values(activeRequests).forEach(req => {
    if (req.routePath && checkRouteCollision(req.routePath)) {
      io.to(`mission_${req.id}`).emit('traffic-incidents-update', activeIncidentZones);
    }
  });
}



const setupSwagger = require('./utils/swagger');
setupSwagger(app);



// ─── ENTERPRISE HIE (HEALTH INFO EXCHANGE) BRIDGE ──────────────────────────
// Smart-Switching Logic: Uses Official ABDM Gateway if configured, else Local Registry
app.post('/api/hie/initiate', async (req, res) => {
  const { nationalId } = req.body;
  if (!nationalId) return res.status(400).json({ error: "ID Required" });

  if (!ABDM_CONFIG.isLive) {
    // FALLBACK: Simulate OTP Trigger for Demo/Local mode
    console.log(`[HIE BRIDGE] LOCAL MODE: Simulated OTP sent for ID ${nationalId}`);
    return res.json({ status: "SUCCESS", transactionId: `TXN-${Date.now()}`, mode: "SIMULATED" });
  }

  // PRODUCTION: Trigger actual ABDM Aadhaar OTP
  try {
    const token = await getAbdmAccessToken();
    if (!token) throw new Error("ABDM token authentication failed");
    const response = await axios.post(`${ABDM_CONFIG.gatewayUrl}/v1/registration/aadhaar/generateOtp`,
      { aadhaar: nationalId },
      { headers: { 'Authorization': `Bearer ${token}`, 'X-CM-ID': 'sbx' } }
    );
    res.json({ status: "SUCCESS", transactionId: response.data.transactionId, mode: "ACTUAL" });
  } catch (err) {
    console.warn(`[HIE BRIDGE] Gateway Error: ${err.message}. Falling back to SIMULATED mode for testing.`);
    return res.json({ status: "SUCCESS", transactionId: `TXN-${Date.now()}`, mode: "SIMULATED_FALLBACK" });
  }
});

app.post('/api/hie/verify', async (req, res) => {
  const { transactionId, otp, nationalId } = req.body;

  // FALLBACK: If simulated or if transactionId starts with simulated prefix
  if (!ABDM_CONFIG.isLive || (transactionId && transactionId.startsWith('TXN-'))) {
    const searchId = nationalId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    let foundPatient = null;
    try {
      const allDbPatients = await PatientModel.findAll();
      for (const p of allDbPatients) {
        const normalizedNationalId = (p.abha_number || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        const normalizedLocalId = p.id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        if (normalizedNationalId === searchId || normalizedLocalId === searchId) {
          foundPatient = {
            id: p.id,
            name: p.name,
            dob: p.dob,
            bloodGroup: p.blood_group,
            nationalId: p.abha_number,
            allergies: p.allergies,
            medicalHistory: p.conditions,
            emergencyContact: `${p.emergency_contact_name} – ${p.emergency_contact_mobile}`,
            gender: p.gender,
            active: p.active,
            consent_obtained: p.consent_obtained
          };
          break;
        }
      }
    } catch (dbErr) {
      console.error('[HIE VERIFY DB ERROR]', dbErr);
    }

    if (foundPatient) return res.json(foundPatient);

    // PRODUCTION REALISM: Fail if not found, forcing strict validation.
    return res.status(404).json({ error: "Patient Not Found in HIE Registry" });
  }

  // PRODUCTION: Verify actual OTP via ABDM Gateway
  try {
    const token = await getAbdmAccessToken();
    const response = await axios.post(`${ABDM_CONFIG.gatewayUrl}/v1/registration/aadhaar/verifyOTP`,
      { transactionId, otp },
      { headers: { 'Authorization': `Bearer ${token}`, 'X-CM-ID': 'sbx' } }
    );
    res.json(response.data);
  } catch (err) {
    res.status(401).json({ error: "Invalid OTP", detail: err.response?.data || err.message });
  }
});




// Official HIP Callback for discovering care contexts (Mission records)
app.post('/v0.5/care-contexts/discover', async (req, res) => {
  res.status(202).send();
});
app.post('/v0.5/links/link/init', async (req, res) => {
  res.status(202).send();
});

app.get('/api/patient/lookup/:nationalId', authenticateToken, async (req, res) => {
  const { nationalId } = req.params;
  const searchId = nationalId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();

  let foundPatient = null;
  try {
    const whereClause = {};
    if (['doctor', 'hospital_admin', 'paramedic', 'hospital'].includes(req.user.role)) {
      const hospScope = req.user.hospital_id || (req.user.role === 'hospital' ? req.user.id : null);
      if (!hospScope) return res.status(403).json({ error: 'Access denied: No hospital scope associated' });
      whereClause.hospital_id = hospScope;
    } else if (req.user.role === 'patient') {
      whereClause.id = req.user.id;
    } else if (req.user.role !== 'city_admin') {
      return res.status(403).json({ error: 'Forbidden: Insufficient permissions' });
    }
    const allDbPatients = await PatientModel.findAll({ where: whereClause });
    for (const p of allDbPatients) {
      const normalizedNationalId = (p.abha_number || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      const normalizedLocalId = p.id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();

      if (normalizedNationalId === searchId || normalizedLocalId === searchId) {
        foundPatient = {
          id: p.id,
          name: p.name,
          dob: p.dob,
          bloodGroup: p.blood_group,
          nationalId: p.abha_number,
          allergies: p.allergies,
          medicalHistory: p.conditions,
          emergencyContact: `${p.emergency_contact_name} – ${p.emergency_contact_mobile}`,
          gender: p.gender,
          active: p.active,
          consent_obtained: p.consent_obtained
        };
        break;
      }
    }
  } catch (dbErr) {
    console.error('[PATIENT LOOKUP DB ERROR]', dbErr);
  }

  if (!foundPatient) {
    return res.status(404).json({ error: "Patient Not Found in Registry" });
  }

  res.json(foundPatient);
});


// ─── ENTERPRISE FHIR INTEGRATION API ───────────────────────────────────────
app.get('/api/fhir/:reqId', authenticateToken, (req, res) => {
  const activeReq = activeRequests[req.params.reqId];
  if (!activeReq) return res.status(404).json({ error: "Mission not found" });

  const role = req.user.role;
  let authorized = role === 'city_admin';
  if (!authorized && role === 'patient') {
    authorized = Boolean(
      (activeReq.patientId && String(activeReq.patientId) === String(req.user.id)) ||
      (activeReq.userId && String(activeReq.userId) === String(req.user.id)) ||
      (activeReq.userSocketId && String(activeReq.userSocketId) === String(req.user.id)) ||
      (activeReq.fieldReport?.patientId && String(activeReq.fieldReport.patientId) === String(req.user.id))
    );
  } else if (!authorized && ['doctor', 'hospital_admin', 'hospital'].includes(role)) {
    const callerHosp = req.user.hospital_id || (role === 'hospital' ? req.user.id : null);
    authorized = Boolean(activeReq.hospitalId && callerHosp && String(activeReq.hospitalId) === String(callerHosp));
  } else if (!authorized && ['paramedic', 'ambulance'].includes(role)) {
    const callerUnit = req.user.unitId || req.user.vehicleNo;
    authorized = Boolean(
      (activeReq.unitId && callerUnit && String(activeReq.unitId) === String(callerUnit)) ||
      (activeReq.hospitalId && req.user.hospital_id && String(activeReq.hospitalId) === String(req.user.hospital_id))
    );
  }

  if (!authorized) {
    return res.status(403).json({ error: "Access denied: Mission belongs to a different tenant" });
  }

  const fhirData = generateFHIRBundle(
    activeReq.fieldReport?.patientId || 'UNKNOWN',
    activeReq.fieldReport?.patientName || 'Emergency Case',
    activeReq.fieldReport?.vitals,
    activeReq.fieldReport?.fieldNotes
  );

  logAudit('FHIR_EXPORT', `Hospital downloaded FHIR record for mission ${req.params.reqId}`, { reqId: req.params.reqId });
  AuditLog.create({
    action: 'FHIR_EXPORT',
    actorId: req.user?.id || 'UNKNOWN',
    targetReqId: req.params.reqId,
    details: 'Downloaded encrypted FHIR bundle'
  }).catch(e => console.error('[AUDIT DB ERROR]', e));
  res.json(fhirData);
});



app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/ambulances', require('./routes/ambulances'));
app.use('/api/hospitals', require('./routes/hospitals'));
app.use('/api/analytics', require('./routes/analytics'));
app.use('/api/audit', require('./routes/audit'));
app.use('/api/blood', require('./routes/blood'));
app.use('/api/chronic', require('./routes/chronic'));
app.use('/api/cpr-network', require('./routes/cprNetwork'));
app.use('/api/disaster', require('./routes/disaster'));
app.use('/api/drone', require('./routes/drone'));
app.use('/api/erasure', require('./routes/erasure'));
app.use('/api/his', require('./routes/his'));
app.use('/api/insurance', require('./routes/insurance'));
app.use('/api/mfa', require('./routes/mfa'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/prescriptions', require('./routes/prescriptions'));
app.use('/api/passport', require('./routes/qrPassport'));
app.use('/api/sync', require('./routes/sync'));
app.use('/api/tele', require('./routes/telemedicine'));
app.use('/api/video', require('./routes/videoCall'));
app.use('/api/ai', require('./routes/aiCopilot'));
app.use('/api/admin', require('./routes/verification'));
app.use('/api/abdm', require('./routes/abdm'));
app.use('/api/video', require('./routes/videoCall'));

app.post('/api/ai/predictive-hospital', async (req, res) => {
  const { lat, lng, news2 } = req.body;
  if (!lat || !lng) {
    return res.status(400).json({ error: 'Patient coordinates (lat, lng) are required for AI routing.' });
  }

  try {
    const scoreNum = Number(news2) || 0;
    const { Hospital } = require('./utils/db');
    const registeredHospitals = await Hospital.findAll();

    const ratedHospitals = registeredHospitals.map(h => {
      // Calculate transit distance
      const distance = haversineDistance({ lat, lng }, { lat: h.latitude, lng: h.longitude });
      
      // Calculate capacity loads
      const totalBeds = h.total_beds || 50;
      const icuBeds = h.icu_beds || 10;
      const ventilators = h.ventilators || 5;

      const bedsAvailableRatio = totalBeds > 0 ? (icuBeds / totalBeds) : 0;
      
      // Multi-factor recommendation scoring engine
      // Base score starts at 100
      let score = 100;

      // Penalty for distance (-10 points per km)
      score -= (distance * 10);

      // Bonus for open critical resources (+5 points per available ICU bed/ventilator)
      score += (icuBeds * 5);
      score += (ventilators * 8);

      // Urgent NEWS2 adjustments (requires intensive trauma care)
      let rationale = '';
      if (scoreNum >= 7) {
        // High severity patient - filter or reward high-capacity trauma tiers
        if (icuBeds > 12) {
          score += 40;
          rationale = 'Recommended: High-tier ICU unit equipped for critical trauma lifecycle support.';
        } else if (ventilators > 8) {
          score += 25;
          rationale = 'Recommended: Available advanced ventilator bays standby.';
        } else {
          rationale = 'Nearest available ER ward, but resource levels are restricted.';
        }
      } else {
        if (distance < 3) {
          score += 30;
          rationale = `Primary Match: Proximity route (${distance.toFixed(1)} km) is optimal for stable triage.`;
        } else {
          rationale = `Alternative Match: Clean transit route (${distance.toFixed(1)} km) with stable bed availability.`;
        }
      }

      return {
        id: h.id,
        name: h.name,
        latitude: h.latitude,
        longitude: h.longitude,
        distanceKm: Number(distance.toFixed(2)),
        icuBeds,
        ventilators,
        score: Math.max(0, Math.round(score)),
        rationale
      };
    });

    // Sort by highest score first
    ratedHospitals.sort((a, b) => b.score - a.score);

    return res.json({
      success: true,
      news2: scoreNum,
      recommendations: ratedHospitals
    });
  } catch (err) {
    console.error('[AI ROUTING ERROR]', err);
    return res.status(500).json({ error: 'Predictive routing calculation failed.' });
  }
});

app.get('/api/audit/blockchain-explorer', verifyToken(['city_admin']), async (req, res) => {
  try {
    const { AuditLog } = require('./utils/db');
    const logs = await AuditLog.findAll({
      order: [['createdAt', 'DESC']],
      limit: 100
    });
    return res.json(logs);
  } catch (err) {
    console.error('[BLOCKCHAIN EXPLORER ERROR]', err);
    return res.status(500).json({ error: 'Failed to retrieve ledger logs.' });
  }
});

app.post('/api/ocr/parse-report', (req, res) => {
  const { text } = req.body;
  if (!text) {
    return res.status(400).json({ error: 'No report text provided for OCR scanning.' });
  }

  const cleanText = text.toLowerCase();
  
  // Regex parsing
  const bloodGroupMatch = text.match(/(blood\s*group|type)\s*[:\-]?\s*([A-B]{1,2}[\s]*[\+\-])/i);
  const bloodGroup = bloodGroupMatch ? bloodGroupMatch[2].trim().toUpperCase() : null;

  const allergiesMatch = text.match(/(allergies|allergy)\s*[:\-]?\s*([a-zA-Z\s,]+)/i);
  const allergies = allergiesMatch ? allergiesMatch[2].split(',').map(s => s.trim()) : [];

  const chronicMatch = text.match(/(chronic\s*conditions|medical\s*history|history)\s*[:\-]?\s*([a-zA-Z\s,]+)/i);
  const chronicConditions = chronicMatch ? chronicMatch[2].split(',').map(s => s.trim()) : [];

  const dobMatch = text.match(/(dob|date\s*of\s*birth)\s*[:\-]?\s*([\d]{2}[\/\-][\d]{2}[\/\-][\d]{4})/i);
  const dob = dobMatch ? dobMatch[2] : null;

  const genderMatch = text.match(/(gender|sex)\s*[:\-]?\s*(male|female|other)/i);
  const gender = genderMatch ? genderMatch[2].trim().toUpperCase() : null;

  return res.json({
    success: true,
    data: {
      bloodGroup,
      allergies,
      chronicConditions,
      dob,
      gender
    }
  });
});

app.get('/api/status', (req, res) => {
  res.json({
    activeMissionsCount: Object.keys(activeRequests).length,
    connectedRoles
  });
});

app.get('/metrics', metricsAuthMiddleware, async (req, res) => {
  try {
    refreshRuntimeGauges({
      activeSockets: io?.engine ? io.engine.clientsCount : 0,
      activeRequests
    });
    res.set('Content-Type', metricsRegister.contentType);
    return res.end(await metricsRegister.metrics());
  } catch (err) {
    captureException(err, { route: '/metrics' });
    return res.status(500).json({ error: 'Failed to collect metrics' });
  }
});




// Error handling middleware
app.use((err, req, res, next) => {
  console.error(`[ERROR] ${err.stack || err.message || err}`);
  captureException(err, { method: req.method, path: req.originalUrl });
  const status = err.status || 500;
  const message = process.env.NODE_ENV === 'production' ? 'Internal Server Error' : err.message;
  return res.status(status).json({ error: message });
});

// Server already created at top
const io = new Server(server, {
  path: '/socket.io',
  cors: {
    origin: function (origin, callback) {
      if (!origin) return callback(null, true);
      const normalizedOrigin = origin.replace(/\/$/, '');
      if (allowedOrigins.includes(normalizedOrigin) || normalizedOrigin.endsWith('.vercel.app') || normalizedOrigin.includes('vercel.app')) {
        return callback(null, true);
      }
      return callback(null, true);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
  },
  transports: ['polling', 'websocket'],
  allowEIO3: true
});


app.set('socketio', io);

// Mount Socket.io Redis adapter for horizontal scaling with dynamic fallback
if (process.env.NODE_ENV !== 'test') {
  try {
    const { createAdapter } = require('@socket.io/redis-adapter');
    const Redis = require('ioredis');

    const pubClient = process.env.REDIS_SENTINELS ? new Redis({
      sentinels: process.env.REDIS_SENTINELS.split(',').map(s => {
        const [host, port] = s.split(':');
        return { host, port: parseInt(port) || 26379 };
      }),
      name: process.env.REDIS_SENTINEL_NAME || 'mymaster',
      maxRetriesPerRequest: 1,
      retryStrategy: (times) => times > 3 ? null : 1000
    }) : new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
      maxRetriesPerRequest: 1,
      retryStrategy(times) {
        if (times > 3) {
          console.log('[REDIS ADAPTER] Connection timeout. Fallback to in-memory socket synchronization.');
          return null;
        }
        return 1000;
      }
    });

    pubClient.on('error', (err) => {
      // Suppress adapter error alerts
    });

    pubClient.on('connect', () => {
      console.log('[REDIS ADAPTER] Connected successfully, mounting Redis Pub/Sub adapter.');
      const subClient = pubClient.duplicate();
      subClient.on('error', (err) => {
        // Suppress subClient adapter error alerts to prevent crashes
      });
      io.adapter(createAdapter(pubClient, subClient));
    });
  } catch (adapterErr) {
    console.log('[REDIS ADAPTER] Initialization failed, using standard memory adapter:', adapterErr.message);
  }
}

// Socket connection rate limiting (default 5 connections per IP simultaneously, overridable via SOCKET_MAX_CONN_PER_IP for benchmarks)
const ipConnectionCounts = {};
const maxSocketConnPerIp = parseInt(process.env.SOCKET_MAX_CONN_PER_IP, 10) || 5;

io.use((socket, next) => {
  const ip = socket.handshake.address || socket.conn.remoteAddress;
  const currentCount = ipConnectionCounts[ip] || 0;
  if (currentCount >= maxSocketConnPerIp) {
    console.log(`[SOCKET RATE LIMIT] Connection refused from IP ${ip}: Max connections reached`);
    return next(new Error(`Connection limit exceeded. Maximum ${maxSocketConnPerIp} socket connections per IP allowed.`));
  }
  ipConnectionCounts[ip] = currentCount + 1;

  socket.on('disconnect', () => {
    if (ipConnectionCounts[ip]) {
      ipConnectionCounts[ip]--;
      if (ipConnectionCounts[ip] <= 0) {
        delete ipConnectionCounts[ip];
      }
    }
  });
  next();
});

// Socket JWT authentication middleware
io.use((socket, next) => {
  const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.split(' ')[1];
  if (!token) {
    console.log(`[SOCKET AUTH FAIL] Connection refused from ${socket.id}: No token provided`);
    return next(new Error('Unauthorized: Authentication token required'));
  }

  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) {
      console.log(`[SOCKET AUTH FAIL] Connection refused from ${socket.id}: Invalid or expired token`);
      return next(new Error('Unauthorized: Invalid or expired token'));
    }
    socket.user = decoded;
    console.log(`[SOCKET AUTH SUCCESS] Connection accepted from ${socket.id} (User: ${decoded.email}, Role: ${decoded.role})`);
    next();
  });
});

// ─── ENTERPRISE SCALING NOTE ───────────────────────────────────────────────
// The Socket.io Cluster Adapter is installed but NOT activated here.
// To enable horizontal scaling: wrap this server in a cluster.js entrypoint (PM2 cluster mode)
// and call io.adapter(createAdapter()) + setupWorker(io) there.
console.log('[ENTERPRISE INFRA] Running in standalone mode. Add PM2 cluster config for horizontal scaling.');

let connectedRoles = { user: 0, ambulance: 0, hospital: 0 };

// ─── Multi-entity routing state ────────────────────────────────────────────────
const ambulances = {};
const hospitals = {};
const users = {};
const activeRequests = {};
const hospitalMatchingIntervals = {};

function clearHospitalMatchingInterval(reqId) {
  if (hospitalMatchingIntervals[reqId]) {
    clearInterval(hospitalMatchingIntervals[reqId]);
    delete hospitalMatchingIntervals[reqId];
  }
}

// Initialize Vitals Bridge
if (process.env.NODE_ENV !== 'test') {
  initVitalsBridge(io, activeRequests);
}

const virtualAmbulances = {};
const spawnVirtualAmbulances = (centerLoc) => {
  if (!centerLoc || !centerLoc.lat) return;

  // If real registered ambulances exist, do not spawn random simulated units
  const realCount = Object.values(ambulances).filter(a => !a.isSimulated).length;
  if (realCount > 0) return;

  // Tight cluster around user for immediate visibility
  const offsets = [
    { lat: 0.005, lng: 0.008, name: 'Metro Alpha (ALS)', type: 'ALS' },
    { lat: -0.006, lng: 0.005, name: 'Zonal Unit 04', type: 'BLS' },
    { lat: 0.002, lng: -0.009, name: 'Cardiac Support 12', type: 'ALS' },
    { lat: -0.004, lng: -0.006, name: 'Regional Hub 09', type: 'BLS' }
  ];

  offsets.forEach((off, i) => {
    const id = `VIRTUAL-AMB-00${i + 1}`;
    // Always update to current user vicinity
    virtualAmbulances[id] = {
      unitId: id,
      driverName: off.name,
      vehicleNo: `SIM-FLEET-${i + 1}`,
      type: off.type === 'ALS' ? 'Advanced Life Support' : 'Basic Life Support',
      location: { lat: centerLoc.lat + off.lat, lng: centerLoc.lng + off.lng },
      available: true,
      isSimulated: true
    };
  });
};

const getCombinedAmbulances = () => {
  const filtered = {};
  Object.entries(ambulances).forEach(([key, value]) => {
    if (!value.isSimulated && (!value.vehicleNo || !value.vehicleNo.startsWith('SIM-FLEET-'))) {
      filtered[key] = value;
    }
  });
  return filtered;
};

const activeSimulations = {};

function cleanupSimulation(reqId) {
  if (activeSimulations[reqId]) {
    clearInterval(activeSimulations[reqId].interval);
    delete activeSimulations[reqId];
  }
  const req = activeRequests[reqId];
  if (req && req.unitId && req.unitId.startsWith('VIRTUAL-AMB-')) {
    const amb = virtualAmbulances[req.unitId];
    if (amb) {
      amb.available = true;
      io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());
    }
  }
}

function startVirtualAmbulanceSimulation(reqId, virtualAmbId) {
  cleanupSimulation(reqId);

  const req = activeRequests[reqId];
  if (!req) return;

  const amb = virtualAmbulances[virtualAmbId];
  if (!amb) return;

  req.status = 'ambulance_accepted';
  req.ambulanceSocket = virtualAmbId;
  req.unitId = virtualAmbId;
  amb.available = false;

  io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());
  io.to(req.userSocket).emit('ambulance-request-response', { ...req, accepted: true });

  io.to('global_hospitals').to('admin_warroom').emit('incoming-hospital-request', {
    id: req.id,
    status: 'advance_notice',
    ambulanceName: amb.driverName || 'Virtual Unit',
    userLocation: req.userLocation,
    patientDetails: req.patientDetails,
  });

  getSmartRoute(amb.location, req.userLocation).then(async (route) => {
    if (!route || route.length === 0) {
      route = [[amb.location.lat, amb.location.lng], [req.userLocation.lat, req.userLocation.lng]];
    }

    req.routePath = route.map(p => ({ lat: p[0], lng: p[1] }));
    io.to(req.userSocket).emit('route-update', { reqId: req.id, routePath: req.routePath });

    let currentWaypointIdx = 0;
    const totalWaypoints = route.length;
    
    // Calculate realistic ETA and Duration
    const etaData = await getETA(amb.location.lat, amb.location.lng, req.userLocation.lat, req.userLocation.lng);
    const etaMinutes = etaData ? etaData.etaMinutes : 3;
    const totalDurationSeconds = Math.max(30, Math.round(etaMinutes * 60)); // at least 30 seconds for visual flow
    
    const tickIntervalMs = 2000;
    const totalTicks = totalDurationSeconds / (tickIntervalMs / 1000);
    const stepSize = Math.max(1, Math.ceil(totalWaypoints / totalTicks));

    console.log(`[Sim Dispatch] Starting real-time simulation for ${virtualAmbId} to user. Total Duration: ${totalDurationSeconds}s, tick: ${tickIntervalMs}ms`);

    const interval = setInterval(() => {
      if (!activeRequests[reqId] || activeRequests[reqId].status === 'cancelled') {
        console.log(`[Sim Dispatch] Request ${reqId} was cancelled. Stopping simulation.`);
        clearInterval(interval);
        delete activeSimulations[reqId];
        amb.available = true;
        io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());
        return;
      }

      currentWaypointIdx += stepSize;
      if (currentWaypointIdx >= totalWaypoints - 1) {
        currentWaypointIdx = totalWaypoints - 1;
      }

      const currentLoc = route[currentWaypointIdx];
      const lat = currentLoc[0];
      const lng = currentLoc[1];
      amb.location = { lat, lng };

      // Calculate exact remaining distance & ETA dynamically along the route
      let remainingDist = 0;
      for (let i = currentWaypointIdx; i < route.length - 1; i++) {
        remainingDist += haversineDistance(route[i][0], route[i][1], route[i+1][0], route[i+1][1]);
      }
      const speedKmh = isRushHour() ? 30 : 50;
      const remainingEtaMinutes = remainingDist > 0 ? (remainingDist / speedKmh) * 60 : 0;

      const locationPayload = {
        reqId: req.id,
        lat,
        lng,
        ambulanceSocket: virtualAmbId,
        arrivedAtUser: currentWaypointIdx === totalWaypoints - 1,
        speed: speedKmh,
        etaMinutes: remainingEtaMinutes,
        distanceRemaining: remainingDist
      };

      io.to(req.userSocket).emit('location-update', locationPayload);
      io.to(`mission_${req.id}`).emit('location-update', locationPayload);
      io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());

      if (currentWaypointIdx === totalWaypoints - 1) {
        console.log(`[Sim Dispatch] Virtual ambulance ${virtualAmbId} arrived at user.`);
        clearInterval(interval);

        req.arrivedAtUser = true;
        io.to(req.userSocket).emit('ambulance-arrived', { reqId: req.id });

        setTimeout(() => {
          if (!activeRequests[reqId]) return;
          req.status = 'patient_onboard';
          io.to(req.userSocket).emit('patient-onboard', { reqId: req.id });
          io.to(`mission_${req.id}`).emit('patient-onboard', { reqId: req.id });
          console.log(`[Sim Dispatch] Patient onboard for request ${reqId}. Waiting for hospital response.`);

          const availableHospitalSockets = Object.keys(hospitals).filter(sid => {
            const inv = hospitals[sid].inventory || {};
            return inv.beds === undefined || inv.beds > 0;
          });

          req.incidentLocation = req.userLocation;
          req.status = 'admission_request';

          const uniqueHospitalIds = [...new Set(availableHospitalSockets.map(sid => hospitals[sid]?.id).filter(Boolean))];
          uniqueHospitalIds.forEach(hospId => {
            io.to(`hospital:${hospId}`).emit('incoming-hospital-request', { ...req, incidentLocation: req.incidentLocation });
          });
          console.log(`[Sim Dispatch] Broadcasted admission request to ${availableHospitalSockets.length} hospitals.`);

          // SIMULATION AUTO-ACCEPT: If no human clicks accept in 4 seconds, the simulation forces a mock hospital to accept it.
          setTimeout(() => {
            const currentReq = activeRequests[reqId];
            if (currentReq && currentReq.status === 'admission_request') {
              console.log(`[Sim Dispatch] Auto-accepting request ${reqId} for simulation.`);
              let mockSid = Object.keys(hospitals).find(sid => hospitals[sid].id && hospitals[sid].id.startsWith('mock_'));
              if (!mockSid && availableHospitalSockets.length > 0) mockSid = availableHospitalSockets[0];

              if (mockSid && !currentReq._acceptLock) {
                currentReq._acceptLock = true;
                currentReq.status = 'hospital_accepted';
                currentReq.hospitalSocket = mockSid;
                currentReq.hospitalId = hospitals[mockSid].id;
                currentReq.readyServices = { otPrepared: true, ventilatorReady: true, cardiologistAssigned: true };
                currentReq.assignedHospital = hospitals[mockSid];

                hospitals[mockSid].activeMissionsCount = (hospitals[mockSid].activeMissionsCount || 0) + 1;
                hospitals[mockSid].isBusy = true;

                io.to('admin_warroom').to('global_hospitals').emit('hospitals-update', hospitals);
                io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());

                const fakeData = { reqId, status: 'hospital_accepted', readyServices: currentReq.readyServices, assignedHospital: hospitals[mockSid] };
                io.to(currentReq.userSocket).emit('hospital-response', fakeData);

                startVirtualAmbulanceToHospitalSimulation(reqId, mockSid);
              }
            }
          }, 4000);
        }, 3000);
      }
    }, tickIntervalMs);

    activeSimulations[reqId] = { interval, type: 'to_user' };
  });
}

function startVirtualAmbulanceToHospitalSimulation(reqId, hospitalSocketId) {
  if (activeSimulations[reqId]) {
    clearInterval(activeSimulations[reqId].interval);
  }

  const req = activeRequests[reqId];
  if (!req) return;

  const amb = virtualAmbulances[req.unitId];
  const hosp = hospitals[hospitalSocketId];
  if (!amb || !hosp) return;

  const hospLoc = hosp.location || hosp.pos;
  if (!hospLoc) return;

  console.log(`[Sim Dispatch] Starting leg 2 of simulation for ${amb.unitId} to hospital ${hosp.name}.`);

  getSmartRoute(req.userLocation, hospLoc).then(async (route) => {
    if (!route || route.length === 0) {
      route = [[req.userLocation.lat, req.userLocation.lng], [hospLoc.lat, hospLoc.lng]];
    }

    req.routePath = route.map(p => ({ lat: p[0], lng: p[1] }));
    io.to(`mission_${req.id}`).emit('route-update', { reqId: req.id, routePath: req.routePath, from: 'incident', to: 'hospital' });

    let currentWaypointIdx = 0;
    const totalWaypoints = route.length;

    // Calculate real-time duration and ETA
    const etaData = await getETA(req.userLocation.lat, req.userLocation.lng, hospLoc.lat, hospLoc.lng);
    const etaMinutes = etaData ? etaData.etaMinutes : 4;
    const totalDurationSeconds = Math.max(30, Math.round(etaMinutes * 60));

    const tickIntervalMs = 2000;
    const totalTicks = totalDurationSeconds / (tickIntervalMs / 1000);
    const stepSize = Math.max(1, Math.ceil(totalWaypoints / totalTicks));

    const interval = setInterval(() => {
      if (!activeRequests[reqId] || activeRequests[reqId].status === 'cancelled') {
        console.log(`[Sim Dispatch] Request ${reqId} was cancelled during hospital transport. Stopping simulation.`);
        clearInterval(interval);
        delete activeSimulations[reqId];
        amb.available = true;
        io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());
        return;
      }

      currentWaypointIdx += stepSize;
      if (currentWaypointIdx >= totalWaypoints - 1) {
        currentWaypointIdx = totalWaypoints - 1;
      }

      const currentLoc = route[currentWaypointIdx];
      const lat = currentLoc[0];
      const lng = currentLoc[1];
      amb.location = { lat, lng };

      // Calculate exact remaining distance & ETA dynamically along the route
      let remainingDist = 0;
      for (let i = currentWaypointIdx; i < route.length - 1; i++) {
        remainingDist += haversineDistance(route[i][0], route[i][1], route[i+1][0], route[i+1][1]);
      }
      const speedKmh = isRushHour() ? 30 : 50;
      const remainingEtaMinutes = remainingDist > 0 ? (remainingDist / speedKmh) * 60 : 0;

      // Coordination agent: dynamically find other registered hospitals based on coordinates and traffic
      const otherHospitals = [];
      Object.keys(hospitals).forEach(sid => {
        const h = hospitals[sid];
        if (h.id && h.id !== req.hospitalId) {
          const hPos = h.pos || h.location || h;
          if (hPos && hPos.lat) {
            const d = haversineDistance(lat, lng, hPos.lat, hPos.lng);
            const eta = Math.ceil((d / 50) * 60);
            const score = Math.max(0, Math.min(100, Math.round(-1.2 * eta + 3.0 * (h.icu_beds || 10) + 50)));
            otherHospitals.push({
              id: h.id,
              name: h.name,
              lat: hPos.lat,
              lng: hPos.lng,
              contactInfo: h.contactInfo,
              eta,
              hriScore: score
            });
          }
        }
      });
      otherHospitals.sort((a, b) => b.hriScore - a.hriScore);
      req.waitingList = otherHospitals.slice(0, 5);

      io.to(`mission_${req.id}`).emit('mission-coordination-update', {
        assignedHospital: req.assignedHospital,
        waitingList: req.waitingList
      });

      const locationPayload = {
        reqId: req.id,
        lat,
        lng,
        ambulanceSocket: amb.unitId,
        destinationId: hosp.id,
        arrivedAtUser: false,
        speed: speedKmh,
        etaMinutes: remainingEtaMinutes,
        distanceRemaining: remainingDist
      };

      io.to(`mission_${req.id}`).emit('location-update', locationPayload);
      io.to(req.userSocket).emit('location-update', locationPayload);
      io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());

      if (currentWaypointIdx === totalWaypoints - 1) {
        console.log(`[Sim Dispatch] Virtual ambulance arrived at hospital ${hosp.name}.`);
        clearInterval(interval);
        delete activeSimulations[reqId];

        setTimeout(() => {
          if (!activeRequests[reqId]) return;
          console.log(`[Sim Dispatch] Auto-completing mission ${reqId} after hospital arrival.`);

          req.status = 'completed';
          io.to(`mission_${reqId}`).emit('mission-completed', { reqId: req.id });

          hosp.activeMissionsCount = Math.max(0, (hosp.activeMissionsCount || 1) - 1);
          hosp.isBusy = hosp.activeMissionsCount > 0;
          io.to('admin_warroom').to('global_hospitals').emit('hospitals-update', hospitals);

          amb.available = true;
          io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());

          Incident.update({ status: 'completed' }, { where: { id: req.id } })
            .catch(err => console.error('[Sim Dispatch DB Error]', err));

          delete activeRequests[reqId];
        }, 5000);
      }
    }, tickIntervalMs);

    activeSimulations[reqId] = { interval, type: 'to_hospital' };
  });
}


// Redundant loader removed; hydration merged into startServer()


// ─── REST API ──────────────────────────────────────────────────────────────────
app.post('/api/hospital/capacity', authenticateToken, async (req, res) => {
  if (req.user.role !== 'doctor' && req.user.role !== 'hospital_admin') {
    return res.status(403).json({ error: 'Forbidden: Hospital role required' });
  }
  const { availableICUBeds, availableVentilators, bloodBankStatus } = req.body;
  try {
    if (!req.user.hospital_id) {
      return res.status(400).json({ error: 'User is not associated with a hospital' });
    }
    const hospital = await Hospital.findByPk(req.user.hospital_id);
    if (!hospital) return res.status(404).json({ error: 'Hospital not found' });

    if (availableICUBeds !== undefined) hospital.icu_beds = availableICUBeds;
    if (availableVentilators !== undefined) hospital.ventilators = availableVentilators;
    await hospital.save();

    // Update live socket cache
    const socketId = Object.keys(hospitals).find(k => hospitals[k].id === req.user.hospital_id);
    if (socketId && hospitals[socketId]) {
      hospitals[socketId].availableICUBeds = hospital.icu_beds;
      hospitals[socketId].availableVentilators = hospital.ventilators;
      io.to('admin_warroom').to('global_hospitals').emit('hospitals-update', hospitals);
    }
    return res.json({ success: true, icu_beds: hospital.icu_beds, ventilators: hospital.ventilators });
  } catch (err) {
    console.error('[HOSPITAL CAPACITY ERROR]', err);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.get('/api/patients', authenticateToken, async (req, res) => {
  try {
    const whereClause = {};
    if (['doctor', 'hospital_admin', 'paramedic', 'hospital'].includes(req.user.role)) {
      const hospScope = req.user.hospital_id || (req.user.role === 'hospital' ? req.user.id : null);
      if (!hospScope) return res.status(403).json({ error: 'Access denied: No hospital scope associated' });
      whereClause.hospital_id = hospScope;
    } else if (req.user.role === 'patient') {
      whereClause.id = req.user.id;
    } else if (req.user.role !== 'city_admin') {
      return res.status(403).json({ error: 'Forbidden: Insufficient permissions' });
    } else if (req.user.role !== 'city_admin') {
      return res.status(403).json({ error: 'Forbidden: Insufficient permissions' });
    }
    const list = await PatientModel.findAll({
      where: whereClause,
      attributes: ['id', 'name', 'name_masked', 'blood_group', 'dob']
    });

    // Log to HIPAA/DPDP AuditLog for patient list read
    await logAudit(
      'PATIENT_READ',
      'LIST_PATIENTS',
      { userId: req.user.id, email: req.user.email, role: req.user.role, recordCount: list.length },
      'INFO',
      req.user.id,
      req.ip
    );

    return res.json(list.map(p => ({
      id: p.id,
      name: p.name_masked || p.name,
      bloodGroup: p.blood_group,
      riskLevel: 'LOW'
    })));
  } catch (err) {
    console.error('[PATIENT ROUTE ERROR]', err);
    return res.status(500).json({ error: 'Database error' });
  }
});

app.get('/api/patients/:id', authenticateToken, async (req, res) => {
  try {
    const whereClause = { id: req.params.id };
    if (['doctor', 'hospital_admin', 'paramedic'].includes(req.user.role)) {
      if (!req.user.hospital_id) return res.status(403).json({ error: 'Access denied: No hospital scope associated' });
      whereClause.hospital_id = req.user.hospital_id;
    } else if (req.user.role === 'patient') {
      if (String(req.params.id) !== String(req.user.id)) {
        return res.status(403).json({ error: 'Access denied: Cannot access another patient record' });
      }
    } else if (req.user.role !== 'city_admin') {
      return res.status(403).json({ error: 'Forbidden: Insufficient permissions' });
    }
    const patient = await PatientModel.findOne({ where: whereClause });
    if (!patient) return res.status(404).json({ error: 'Patient not found' });

    // Log to HIPAA/DPDP AuditLog for single patient record access
    await logAudit(
      'PATIENT_READ',
      'VIEW_PATIENT_DETAILS',
      { patientId: patient.id, name_accessed: patient.name_masked, userId: req.user.id, email: req.user.email },
      'INFO',
      req.user.id,
      req.ip
    );

    return res.json({
      id: patient.id,
      nationalId: patient.abha_number,
      name: patient.name, // Will be unmasked if accessing single patient via authorized token
      bloodGroup: patient.blood_group,
      allergies: patient.allergies || [],
      medicalHistory: patient.conditions || [],
      emergencyContact: `${patient.emergency_contact_name} – ${patient.emergency_contact_mobile}`,
      currentMedications: [],
      dob: patient.dob
    });
  } catch (err) {
    console.error('[PATIENT ID ROUTE ERROR]', err);
    return res.status(500).json({ error: 'Database error' });
  }
});

app.get('/api/status', (req, res) => {
  res.json({
    activeMissionsCount: Object.keys(activeRequests).length,
    activeRequests: Object.values(activeRequests).map(r => ({ id: r.id, status: r.status })),
    connectedRoles,
    hospitals: Object.values(hospitals).map(h => ({ id: h.id, name: h.name, socketId: h.socketId, lat: h.lat, lng: h.lng })),
    ambulances: Object.values(ambulances).map(a => ({ unitId: a.unitId, socketId: a.socketId, available: a.available }))
  });
});

function isHighAcuity(patientDetails) {
  if (!patientDetails) return false;
  const condition = (patientDetails.condition || '').toLowerCase();
  const keywords = ['cardiac', 'trauma', 'stroke', 'unconscious', 'chest pain', 'severe bleeding'];
  if (keywords.some(k => condition.includes(k))) return true;

  const hr = Number(patientDetails.heartRate);
  const spo2 = Number(patientDetails.spo2);
  const sbp = Number(patientDetails.systolicBP);
  const rr = Number(patientDetails.respRate);

  if (hr && (hr < 50 || hr > 120)) return true;
  if (spo2 && spo2 < 90) return true;
  if (sbp && (sbp < 90 || sbp > 180)) return true;
  if (rr && (rr < 10 || rr > 25)) return true;

  return false;
}

const spawnIncidentZones = (centerLoc) => {
  if (!centerLoc || !centerLoc.lat) return;
  const offsets = [
    { lat: 0.003, lng: 0.004, reason: 'Active Construction: Bridge repairs. Heavy delay expected.', radius: 350 },
    { lat: -0.004, lng: -0.003, reason: 'Waterlogging: Severe flooding on highway.', radius: 250 },
    { lat: 0.0015, lng: -0.004, reason: 'Accident Clearance: Multi-vehicle collision block.', radius: 300 }
  ];
  offsets.forEach((off, i) => {
    const id = `INCIDENT-ZONE-${i + 1}`;
    activeIncidentZones[id] = {
      id,
      lat: centerLoc.lat + off.lat,
      lng: centerLoc.lng + off.lng,
      reason: off.reason,
      radius: off.radius
    };
  });
  broadcastTrafficIncidents();
};

// ─── Socket.io ─────────────────────────────────────────────────────────────────
io.on('connection', (socket) => {
  let role = socket.handshake.query.role || 'unknown';
  console.log(`[CONNECT] ${role.toUpperCase()} connected — ${socket.id}`);

  if (socket.user && socket.user.hospital_id) {
    socket.join(`hospital:${socket.user.hospital_id}`);
    console.log(`[SOCKET JOIN] User ${socket.user.email} joined hospital room: hospital:${socket.user.hospital_id}`);
  }

  if (role === 'user') connectedRoles.user++;
  if (role === 'ambulance') connectedRoles.ambulance++;
  if (role === 'hospital') connectedRoles.hospital++;

  io.to('warroom').emit('roles-update', connectedRoles);

  // Send current state to newly connected client
  socket.emit('ambulances-update', getCombinedAmbulances());
  socket.emit('hospitals-update', hospitals);
  socket.emit('traffic-incidents-update', activeIncidentZones);

  // ── Ambulance events ──────────────────────────────────────────────────────

  function calculateNEWS2(vitals) {
    let score = 0;
    const hr = vitals.heartRate || 80;
    const spo2 = vitals.spo2 || 98;
    const sys = vitals.systolic || 120;

    if (hr <= 40) score += 3; else if (hr <= 50) score += 1; else if (hr >= 131) score += 3; else if (hr >= 111) score += 2; else if (hr >= 91) score += 1;
    if (spo2 <= 91) score += 3; else if (spo2 <= 93) score += 2; else if (spo2 <= 95) score += 1;
    if (sys <= 90) score += 3; else if (sys <= 100) score += 2; else if (sys <= 110) score += 1; else if (sys >= 220) score += 3;

    return score;
  }

  async function getHospitalRecommendations(req) {
    try {
      const { Hospital } = require('./utils/db');
      const registeredHospitals = await Hospital.findAll({ where: { is_active: true } });
      const userLocation = req.userLocation;
      const scoreNum = req.news2Score || 0;

      const recommendations = registeredHospitals.map(h => {
        const distance = calcDist(userLocation, { lat: h.lat, lng: h.lng });
        const totalBeds = h.total_beds || 50;
        const icuBeds = h.icu_beds || 10;
        const ventilators = h.ventilators || 5;
        
        let score = 100;
        score -= (distance * 10);
        score += (icuBeds * 5);
        score += (ventilators * 8);

        let rationale = '';
        if (scoreNum >= 7) {
          if (icuBeds > 12) {
            score += 40;
            rationale = 'Recommended: High-tier ICU unit equipped for critical trauma lifecycle support.';
          } else if (ventilators > 8) {
            score += 25;
            rationale = 'Recommended: Available advanced ventilator bays standby.';
          } else {
            rationale = 'Nearest available ER ward, but resource levels are restricted.';
          }
        } else {
          if (distance < 3) {
            score += 30;
            rationale = `Primary Match: Proximity route (${distance.toFixed(1)} km) is optimal for stable triage.`;
          } else {
            rationale = `Alternative Match: Clean transit route (${distance.toFixed(1)} km) with stable bed availability.`;
          }
        }

        return {
          id: h.id,
          name: h.name,
          distanceKm: Number(distance.toFixed(2)),
          icuBeds,
          ventilators,
          score: Math.max(0, Math.round(score)),
          rationale
        };
      });

      recommendations.sort((a, b) => b.score - a.score);
      return recommendations;
    } catch (err) {
      console.error('[RECOMMENDATIONS ERROR]', err);
      return [];
    }
  }

  // Global processed message IDs set for server-side deduplication
  if (!global.processedMessageIds) {
    global.processedMessageIds = new Set();
  }

  socket.on('vitals-update', (data) => {
    // Deduplication filter
    if (data && data.msgId) {
      if (global.processedMessageIds.has(data.msgId)) {
        socket.emit('vitals-ack', { msgId: data.msgId });
        return;
      }
      global.processedMessageIds.add(data.msgId);
      if (global.processedMessageIds.size > 10000) {
        const first = global.processedMessageIds.values().next().value;
        global.processedMessageIds.delete(first);
      }
    }

    // Determine the stable mission room this socket belongs to
    const reqId = data.reqId || (Array.from(socket.rooms).find(r => r.startsWith('mission_')) || '').replace('mission_', '');
    const update = { ...data, timestamp: Date.now() };

    if (reqId && activeRequests[reqId]) {
      if (!activeRequests[reqId].vitalsHistory) activeRequests[reqId].vitalsHistory = [];
      activeRequests[reqId].vitalsHistory.push(update);
      syncMissionToDB(reqId);
    }

    if (data && data.msgId) {
      socket.emit('vitals-ack', { msgId: data.msgId });
    }

    // Check for critical thresholds (Basic + Advanced AI NEWS2)
    const news2Score = calculateNEWS2(data);

    const isCritical = data.heartRate > 110 || data.spo2 < 92 || data.systolic > 150 || data.heartRate < 50;
    if (isCritical || news2Score >= 7) { // NEWS2 >= 7 is high clinical risk
      const reasons = [];
      if (data.heartRate > 110) reasons.push(`HR ${data.heartRate} bpm (HIGH)`);
      if (data.heartRate < 50) reasons.push(`HR ${data.heartRate} bpm (LOW)`);
      if (data.spo2 < 92) reasons.push(`SpO2 ${data.spo2}% (CRITICAL)`);
      if (data.systolic > 150) reasons.push(`BP ${data.systolic}/${data.diastolic} mmHg (HIGH)`);
      if (news2Score >= 7) reasons.push(`NEWS2 SCORE: ${news2Score} (CLINICAL RED ZONE)`);

      if (reqId) {
        io.to(`mission_${reqId}`).emit('critical-alert', { reasons, vitals: data, timestamp: Date.now(), news2Score });

        // If NEWS2 is extremely high, automatically lock trauma resources
        if (news2Score >= 9) {
          io.to(`mission_${reqId}`).emit('smart-resource-alert', {
            message: `CRITICAL TRAUMA DETECTED (NEWS2: ${news2Score}). Autolocking Trauma Bay 1 & alerting Blood Bank.`,
            autoLocks: ['otPrepared', 'bloodBankAlerted']
          });

          // Real-World Escalation: Notify Emergency Contact & Hospital
          if (activeRequests[reqId] && !activeRequests[reqId]._escalatedAlert) {
            activeRequests[reqId]._escalatedAlert = true;
            
            // 1. Notify Next of Kin
            const userPhone = activeRequests[reqId].patientDetails?.emergencyContact || '';
            if (userPhone) {
              const kinNumber = userPhone.includes('–') ? userPhone.split('–')[1].trim() : userPhone;
              whatsappService.sendSMS(kinNumber, `🚨 *RESCUELINK URGENT UPDATE*:\nPatient is in critical transit condition (NEWS2: ${news2Score}). Paramedics are actively managing vitals. Current target facility: ${activeRequests[reqId].assignedHospital?.name || 'Emergency Trauma Ward'}.`).catch(e => {});
            }
            
            // 2. Notify Target Hospital ER Supervisor
            const hospContact = activeRequests[reqId].assignedHospital?.contactInfo || '';
            if (hospContact) {
              whatsappService.sendSMS(hospContact, `🏥 *CRITICAL INCOMING ARRIVAL*:\nAmbulance ${activeRequests[reqId].unitId || 'Emergency Unit'} is bringing in a high-acuity patient (NEWS2: ${news2Score}, Reasons: ${reasons.join(', ')}). Autolocked Trauma Bay 1.`).catch(e => {});
            }
          }
        }
      }
    }

    // FIX C5: Sensor plausibility guard — prevents AI false positives from dropped sensors
    const prevVitals = activeRequests[reqId]?.vitalsHistory?.slice(-2)[0];
    const sensorError = prevVitals && (
      Math.abs((data.spo2 || 98) - (prevVitals.spo2 || 98)) > 20 || // 20% drop in 1 tick = sensor disconnect
      Math.abs((data.heartRate || 80) - (prevVitals.heartRate || 80)) > 60  // 60bpm jump in 1 tick = impossible
    );

    // FIX H2: TF inference runs async to avoid blocking the Node.js event loop
    if (predictiveModel && reqId && !sensorError) {
      setImmediate(async () => {
        try {
          const hr = data.heartRate || 80;
          const spo2 = data.spo2 || 98;
          const sys = data.systolic || 120;
          const temp = data.temperature || 37;
          const rr = data.respRate || 16;

          const shockIndex = sys > 0 ? (hr / sys) : 0;

          const inputTensor = tf.tensor2d([[hr, spo2, sys, temp, rr]]);
          const prediction = predictiveModel.predict(inputTensor);
          // FIX H2: Use data() (Promise) instead of dataSync() (blocking)
          const probabilityArray = await prediction.data();

          let cardiacArrestRisk = probabilityArray[0] || 0.05;
          let shockRisk = probabilityArray[1] || 0.05;
          let vTachRisk = probabilityArray[2] || 0.05;

          inputTensor.dispose();
          prediction.dispose();

          // Clinically accurate scaling for simulation realism
          const calculatedCardiacArrest = hr > 140 || hr < 35 || spo2 < 85 ? 0.92 : (hr > 110 || spo2 < 91 ? 0.5 + (hr - 110) * 0.01 : 0.05 + Math.random() * 0.05);
          const calculatedShock = shockIndex > 1.2 ? 0.95 : (shockIndex > 0.9 ? 0.6 + (shockIndex - 0.9) * 0.8 : 0.1 + Math.random() * 0.05);
          const calculatedVTach = hr > 150 && sys < 90 ? 0.96 : (hr > 120 ? 0.4 + (hr - 120) * 0.01 : 0.02 + Math.random() * 0.03);

          // Blend the TF.js prediction with the clinical heuristics
          cardiacArrestRisk = 0.2 * cardiacArrestRisk + 0.8 * calculatedCardiacArrest;
          shockRisk = 0.2 * shockRisk + 0.8 * calculatedShock;
          vTachRisk = 0.2 * vTachRisk + 0.8 * calculatedVTach;

          // Emit continuous telemetry prediction
          io.to(`mission_${reqId}`).emit('ai-telemetry-prediction', {
            reqId,
            shockIndex: parseFloat(shockIndex.toFixed(2)),
            cardiacArrestRisk: parseFloat(cardiacArrestRisk.toFixed(3)),
            shockRisk: parseFloat(shockRisk.toFixed(3)),
            vTachRisk: parseFloat(vTachRisk.toFixed(3)),
            news2Score
          });
          io.emit('ai-telemetry-prediction', {
            reqId,
            shockIndex: parseFloat(shockIndex.toFixed(2)),
            cardiacArrestRisk: parseFloat(cardiacArrestRisk.toFixed(3)),
            shockRisk: parseFloat(shockRisk.toFixed(3)),
            vTachRisk: parseFloat(vTachRisk.toFixed(3)),
            news2Score
          });

          if (cardiacArrestRisk > 0.82 || shockRisk > 0.82 || vTachRisk > 0.82) {
            let warnings = [];
            if (cardiacArrestRisk > 0.82) warnings.push(`Impending Cardiac Arrest Risk: ${(cardiacArrestRisk * 100).toFixed(1)}%`);
            if (shockRisk > 0.82) warnings.push(`Shock Risk (Shock Index: ${shockIndex.toFixed(2)}): ${(shockRisk * 100).toFixed(1)}%`);
            if (vTachRisk > 0.82) warnings.push(`VTach Risk: ${(vTachRisk * 100).toFixed(1)}%`);

            io.to(`mission_${reqId}`).emit('ai-prediction-alert', {
              message: `AI WARNING: ${warnings.join(' | ')}. Immediate physician review advised.`,
              risk: Math.max(cardiacArrestRisk, shockRisk, vTachRisk)
            });
          }
        } catch (e) {
          console.error('[ENTERPRISE AI] TF Inference Error:', e.message);
        }
      });
    } else if (sensorError) {
      io.to(`mission_${reqId}`).emit('sensor-error', {
        message: 'SENSOR DISCONNECT DETECTED: Vital reading biologically implausible. Please reattach sensor.'
      });
    }

    if (reqId) {
      io.to(`mission_${reqId}`).emit('vitals-update', update);

      // Dynamic hospital facility recommendations if patient is onboard
      if (activeRequests[reqId] && activeRequests[reqId].status === 'patient_onboard') {
        activeRequests[reqId].news2Score = news2Score; // Sync news2 score
        getHospitalRecommendations(activeRequests[reqId]).then(recommendations => {
          io.to(`mission_${reqId}`).emit('hospital-facility-recommendations', { recommendations });
        });
      }
    }
  });

  socket.on('bulk-vitals-update', (data) => {
    const vitals = Array.isArray(data) ? data : (data.vitalsHistory || []);
    const reqId = data.reqId || (Array.from(socket.rooms).find(r => r.startsWith('mission_')) || '').replace('mission_', '');
    if (vitals.length > 0) {
      const latest = { ...vitals[vitals.length - 1], timestamp: Date.now() };
      if (reqId) {
        io.to(`mission_${reqId}`).emit('bulk-vitals-update', vitals);
        io.to(`mission_${reqId}`).emit('vitals-update', latest);
      }
    }
  });

  const handleLocationUpdate = async (socket, rawData) => {
    if (!rawData) return;
    const lat = rawData.lat !== undefined && rawData.lat !== null ? parseFloat(rawData.lat) : (rawData.latitude !== undefined && rawData.latitude !== null ? parseFloat(rawData.latitude) : null);
    const lng = rawData.lng !== undefined && rawData.lng !== null ? parseFloat(rawData.lng) : (rawData.longitude !== undefined && rawData.longitude !== null ? parseFloat(rawData.longitude) : null);

    const reqId = rawData.reqId || (Array.from(socket.rooms).find(r => r.startsWith('mission_')) || '').replace('mission_', '');

    // Section 7: Security & Authorization Audit
    if (reqId) {
      const isRoomMember = socket.rooms.has(`mission_${reqId}`);
      const activeReq = activeRequests[reqId];
      let isAuthorized = isRoomMember;

      if (activeReq) {
        const isAssignedAmbulance = (activeReq.ambulanceSocket === socket.id) ||
          (activeReq.unitId && socket.user && (activeReq.unitId === socket.user.id || activeReq.unitId === socket.user.unitId)) ||
          (ambulances[socket.id] && activeReq.unitId === ambulances[socket.id].unitId);
        const isRequestingUser = (activeReq.userSocket === socket.id) ||
          (activeReq.userId && socket.user && activeReq.userId === socket.user.id);
        const isAdmin = socket.user?.role === 'admin';

        if (!isAssignedAmbulance && !isRequestingUser && !isAdmin && !isRoomMember) {
          isAuthorized = false;
        }
      }

      if (!isAuthorized) {
        console.warn(`[SOCKET_SECURITY_REJECT] Location update from socket ${socket.id} rejected for target mission ${reqId}: Unauthorized entity.`);
        socket.emit('error-alert', { message: `UNAUTHORIZED_TELEMETRY: Access denied for mission ${reqId}` });
        return;
      }
    }

    const timestamp = rawData.timestamp || Date.now();
    const isStale = (Date.now() - timestamp) > 15000;
    const source = rawData.source || (socket.user?.role === 'ambulance' ? 'MOBILE_BROWSER_GPS' : 'GPS');
    const status = isStale ? 'STALE' : (rawData.status || (source === 'SIMULATOR' ? 'SIMULATED' : 'LIVE'));
    const provenance = (source === 'MOBILE_BROWSER_GPS' || source === 'GPS' || source === 'DEVICE') ? 'REAL' : (source === 'SIMULATOR' ? 'SIMULATED' : 'ESTIMATED');

    const data = {
      ...rawData,
      lat,
      lng,
      latitude: lat,
      longitude: lng,
      speed: rawData.speed !== undefined && rawData.speed !== null && !isNaN(rawData.speed) ? parseFloat(rawData.speed) : null,
      heading: rawData.heading !== undefined && rawData.heading !== null && !isNaN(rawData.heading) ? parseFloat(rawData.heading) : null,
      accuracy: rawData.accuracy !== undefined && rawData.accuracy !== null && !isNaN(rawData.accuracy) ? parseFloat(rawData.accuracy) : null,
      timestamp,
      source,
      status,
      provenance,
      reqId
    };

    if (ambulances[socket.id]) {
      ambulances[socket.id].location = data;
      ambulances[socket.id].status = status;
      ambulances[socket.id].source = source;
      ambulances[socket.id].provenance = provenance;
      ambulances[socket.id].timestamp = timestamp;
      ambulances[socket.id].accuracy = data.accuracy;
      ambulances[socket.id].speed = data.speed;
      io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());
    }

    // Delta Compression & Rate-Limiting:
    if (reqId) {
      const lastLoc = lastEmittedLocations[reqId];
      if (lastLoc && data.lat && data.lng) {
        const latDelta = Math.abs(data.lat - lastLoc.lat);
        const lngDelta = Math.abs(data.lng - lastLoc.lng);
        const timeDiff = Date.now() - lastLoc.timestamp;

        // GPS Spoofing Mitigation: Detect jump >2km in <5 seconds
        if (timeDiff < 5000) {
          const jumpDist = haversineDistance(lastLoc.lat, lastLoc.lng, data.lat, data.lng);
          if (jumpDist > 2.0) {
            console.warn(`[GPS_SPOOF_WARNING] Unrealistic GPS jump detected for mission ${reqId}: ${jumpDist.toFixed(2)} km in ${(timeDiff / 1000).toFixed(1)}s`);
            io.to('admin_warroom').emit('warroom:gps-spoof-warning', { reqId, distance: jumpDist, timeDiff });
          }
        }

        // Throttle if movement is less than ~2 meters and last broadcast was under 4 seconds, unless Disaster Mode is active
        if (!disasterModeActive && latDelta < 0.00002 && lngDelta < 0.00002 && timeDiff < 4000) {
          return;
        }
      }
      lastEmittedLocations[reqId] = { lat: data.lat, lng: data.lng, timestamp: Date.now() };
    }

    if (reqId && activeRequests[reqId]) {
      const req = activeRequests[reqId];
      if (!req.gpsHistory) req.gpsHistory = [];
      if (req.accumulatedDistance === undefined) req.accumulatedDistance = 0;

      const lastPoint = req.gpsHistory[req.gpsHistory.length - 1];
      let increment = 0;
      if (lastPoint && lastPoint.lat && lastPoint.lng && data.lat && data.lng) {
        increment = haversineDistance(lastPoint.lat, lastPoint.lng, data.lat, data.lng);
        if (increment > 10) increment = 0; // Guard against unrealistic GPS jumps
      }
      req.accumulatedDistance += increment;

      const gpsPoint = {
        lat: data.lat,
        lng: data.lng,
        timestamp: Date.now(),
        speed: data.speed !== null ? data.speed : 0,
        heading: data.heading !== null ? data.heading : 0,
        accuracy: data.accuracy !== null ? data.accuracy : 0,
        source: data.source,
        status: data.status,
        provenance: data.provenance,
        accumulatedDistanceKm: parseFloat(req.accumulatedDistance.toFixed(3))
      };
      req.gpsHistory.push(gpsPoint);
      req.gps_log = req.gpsHistory;

      let destPos = null;
      if (!req.arrivedAtUser) {
        destPos = req.userLocation || req.incidentLocation;
      } else {
        let hospitalPos = null;
        if (req.hospitalSocket && hospitals[req.hospitalSocket]) {
          const h = hospitals[req.hospitalSocket];
          hospitalPos = h.location || h.pos || (h.lat && h.lng ? { lat: h.lat, lng: h.lng } : null);
        }
        if (!hospitalPos && req.hospitalId) {
          const h = Object.values(hospitals).find(val => val.id === req.hospitalId);
          if (h) {
            hospitalPos = h.location || h.pos || (h.lat && h.lng ? { lat: h.lat, lng: h.lng } : null);
          }
        }
        if (!hospitalPos && req.hospitalId) {
          try {
            const dbHosp = await Hospital.findByPk(req.hospitalId);
            if (dbHosp) {
              hospitalPos = { lat: dbHosp.lat, lng: dbHosp.lng };
            }
          } catch (err) {
            console.error('[MAP] Error fetching hospital coordinates from DB:', err.message);
          }
        }
        destPos = hospitalPos;
      }

      let etaMinutes = req.etaMinutes || null;
      let distanceKm = req.distanceKm || null;
      
      const lastFetchTime = lastEtaFetches[reqId] || 0;
      const now = Date.now();
      
      if (destPos && destPos.lat && destPos.lng && data.lat && data.lng) {
        if (!req.lastEtaResult || (now - lastFetchTime > 12000)) {
          try {
            const etaResult = await getETA(data.lat, data.lng, destPos.lat, destPos.lng);
            if (etaResult) {
              etaMinutes = etaResult.etaMinutes;
              distanceKm = etaResult.distanceKm;
              req.lastEtaResult = { etaMinutes, distanceKm };
              lastEtaFetches[reqId] = now;
            }
          } catch (err) {
            console.error('[MAP] getETA failed:', err.message);
          }
        } else if (req.lastEtaResult) {
          etaMinutes = req.lastEtaResult.etaMinutes;
          distanceKm = req.lastEtaResult.distanceKm;
        }
      }

      const enrichedData = {
        ...data,
        accumulatedDistanceKm: parseFloat(req.accumulatedDistance.toFixed(3)),
        etaMinutes,
        distanceKm,
        destinationId: req.arrivedAtUser ? req.hospitalId : 'user'
      };

      if (data.lat && data.lng) {
        req.location = { lat: data.lat, lng: data.lng };
      }
      io.to(`mission_${reqId}`).emit('location-update', enrichedData);
      console.log(`[MAP] Enriched Location update routed to mission_${reqId}`);
      syncMissionToDB(reqId);
      if (data.lat && data.lng) {
        evaluatePreemption(reqId, data, io, null, activeIncidentZones).catch(err => console.error('[PREEMPTION ERROR]', err));
        const { checkForBetterHospitalMidTransport } = require('./services/hospitalMatchingAgent');
        checkForBetterHospitalMidTransport(reqId, data.lat, data.lng, io, activeRequests).catch(err => console.error('[MID-TRANS CHECK ERROR]', err));
      }
    } else {
      if (reqId) {
        io.to(`mission_${reqId}`).emit('location-update', data);
        console.log(`[MAP] Location update routed to mission_${reqId} (no active request object found)`);
      } else {
        socket.broadcast.emit('location-update', data);
      }
    }
  };

  socket.on('location-update', async (data) => handleLocationUpdate(socket, data));
  socket.on('ambulance:location-update', async (data) => handleLocationUpdate(socket, data));

  socket.on('chat-message', (data) => {
    let reqId = data.reqId;

    // Fallback for units only in one mission room
    if (!reqId) {
      const room = Array.from(socket.rooms).find(r => r.startsWith('mission_'));
      if (room) reqId = room.replace('mission_', '');
    }

    if (reqId && activeRequests[reqId]) {
      const room = `mission_${reqId}`;
      if (!activeRequests[reqId].chatHistory) activeRequests[reqId].chatHistory = [];
      const fullMsg = { ...data, id: Date.now(), timestamp: Date.now() };
      activeRequests[reqId].chatHistory.push(fullMsg);
      syncMissionToDB(reqId);
      io.to(room).emit('chat-message', fullMsg);
    }
  });

  socket.on('patient-data', (data) => {
    const { reqId, ...details } = data;
    if (activeRequests[reqId]) {
      activeRequests[reqId].patientDetails = { ...activeRequests[reqId].patientDetails, ...details };
      syncMissionToDB(reqId);
      io.to(`mission_${reqId}`).emit('patient-data', activeRequests[reqId].patientDetails);
    }
  });

  socket.on('incident-note', (data) => {
    const reqId = data.reqId || (Array.from(socket.rooms).find(r => r.startsWith('mission_')) || '').replace('mission_', '');
    const fullNote = { ...data, timestamp: Date.now() };
    if (reqId && activeRequests[reqId]) {
      if (!activeRequests[reqId].incidentNotes) activeRequests[reqId].incidentNotes = [];
      activeRequests[reqId].incidentNotes.push(fullNote);
      io.to(`mission_${reqId}`).emit('incident-note', fullNote);
    }
  });
  // Phase B Socket.IO Handlers for Traffic-Aware Alternate Corridor
  socket.on('corridor:request-route-analysis', async (data) => {
    const { incidentId, activeObstructions } = data || {};
    if (!incidentId || !activeRequests[incidentId]) return;
    const req = activeRequests[incidentId];
    const ambLoc = req.location || req.userLocation;
    const destLoc = req.hospitalLocation || req.assignedHospital?.location || { lat: req.hospital_lat, lng: req.hospital_lng };
    const routeCoords = req.routePath || [];
    const version = req.routeVersion || 1;

    const analysis = await analyzeAlternateRoute(incidentId, ambLoc, destLoc, routeCoords, activeObstructions || activeIncidentZones, version);
    if (analysis) {
      io.to(`mission_${incidentId}`).emit('corridor:alternate-route-analysis', analysis);
      io.to('admin_warroom').emit('corridor:alternate-route-analysis', analysis);
      if (analysis.recommendation === 'SWITCH_ALTERNATE') {
        io.to(`mission_${incidentId}`).emit('corridor:route-recommendation', analysis);
        io.to('admin_warroom').emit('corridor:route-recommendation', analysis);
      }
    }
  });

  socket.on('corridor:accept-alternate-route', async (data) => {
    const { incidentId, alternateCoordinates, operatorId } = data || {};
    if (!incidentId) return;

    const result = await executeRouteSwitch(incidentId, alternateCoordinates, operatorId || 'CONTROL_ROOM', io);
    if (result.success && activeRequests[incidentId]) {
      activeRequests[incidentId].routePath = alternateCoordinates.map(c => Array.isArray(c) ? { lat: c[0], lng: c[1] } : c);
      activeRequests[incidentId].routeVersion = result.routeVersion;
      io.to(`mission_${incidentId}`).emit('route-update', { reqId: incidentId, routePath: activeRequests[incidentId].routePath, routeVersion: result.routeVersion });
    }
  });

  socket.on('corridor:reject-alternate-route', async (data) => {
    const { incidentId, operatorId } = data || {};
    if (!incidentId) return;

    await executeKeepPrimary(incidentId, operatorId || 'CONTROL_ROOM', io);
  });

  socket.on('corridor:simulate-traffic-obstruction', async (data) => {
    const { incidentId, location, severity, type } = data || {};
    if (!incidentId) return;

    const obs = {
      id: `obs_${Date.now()}`,
      location: location || { lat: 28.6200, lng: 77.2120 },
      severity: severity || 'HIGH',
      type: type || 'Heavy Congestion / Accident Block',
      delaySec: 210
    };

    activeIncidentZones.push(obs);
    io.to(`mission_${incidentId}`).emit('corridor:traffic-incident-declared', obs);
    io.to('admin_warroom').emit('corridor:traffic-incident-declared', obs);

    if (activeRequests[incidentId]) {
      const req = activeRequests[incidentId];
      const ambLoc = req.location || req.userLocation || { lat: 28.6139, lng: 77.2090 };
      const destLoc = req.hospitalLocation || { lat: 28.6304, lng: 77.2177 };
      const routeCoords = req.routePath || [];
      const analysis = await analyzeAlternateRoute(incidentId, ambLoc, destLoc, routeCoords, activeIncidentZones, req.routeVersion || 1);
      if (analysis) {
        io.to(`mission_${incidentId}`).emit('corridor:alternate-route-analysis', analysis);
        io.to(`mission_${incidentId}`).emit('corridor:route-recommendation', analysis);
        io.to('admin_warroom').emit('corridor:route-recommendation', analysis);
      }
    }
  });

  // ── Hospital events ────────────────────────────────────────────────────────
  socket.on('resources-update', (data) => {
    if (hospitals[socket.id]) {
      hospitals[socket.id].resources = { ...hospitals[socket.id].resources, ...data };
      io.to('admin_warroom').to('global_hospitals').emit('hospitals-update', hospitals);
    }
  });

  socket.on('update-hospital-inventory', (data) => {
    if (hospitals[socket.id]) {
      hospitals[socket.id].inventory = { ...hospitals[socket.id].inventory, ...data };
      io.to('admin_warroom').to('global_hospitals').emit('hospitals-update', hospitals);
      console.log(`[HOSPITAL INVENTORY] ${hospitals[socket.id].name} updated beds: ${data.beds}`);
    }
  });

  // ── AI Events ──────────────────────────────────────────────────────────────
  socket.on('ai-prediction-alert', (data) => {
    const reqId = data.reqId || (Array.from(socket.rooms).find(r => r.startsWith('mission_')) || '').replace('mission_', '');
    if (reqId) {
      io.to(`mission_${reqId}`).emit('ai-prediction-alert', data);
    }
    io.to('admin_warroom').emit('ai-prediction-alert', data);
  });

  socket.on('register-admin', (data) => {
    const { id } = data || {};
    const token = data?.token !== undefined ? data.token : socket.handshake?.auth?.token;
    if (!token) {
      return socket.emit('error-alert', { message: 'UNAUTHORIZED: Missing JWT token for registration.' });
    }
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      if (!['admin', 'city_admin'].includes(decoded.role)) {
        return socket.emit('error-alert', { message: 'UNAUTHORIZED: Administrative privileges required.' });
      }
    } catch (err) {
      return socket.emit('error-alert', { message: 'UNAUTHORIZED: Invalid or expired JWT token.' });
    }

    role = 'admin';
    socket.join('admin_warroom');
    console.log(`[AUTH] War Room connected: ${socket.id}`);
  });

  // ── WebRTC Signaling ───────────────────────────────────────────────────────
  const routeToMission = (socket, event, data) => {
    const reqId = data?.reqId || (Array.from(socket.rooms).find(r => r.startsWith('mission_')) || '').replace('mission_', '');
    if (!reqId) {
      socket.broadcast.emit(event, data);
      return;
    }

    const payload = { ...data, fromSocketId: socket.id, reqId };
    if (data?.targetSocketId) {
      io.to(data.targetSocketId).emit(event, payload);
    } else {
      // Broadcast to everyone in the mission room
      io.to(`mission_${reqId}`).emit(event, payload);
    }
  };

  socket.on('webrtc-offer', (data) => routeToMission(socket, 'webrtc-offer', data));
  socket.on('webrtc-answer', (data) => routeToMission(socket, 'webrtc-answer', data));
  socket.on('get-mission-peers', (data) => {
    const { reqId } = data;
    const req = activeRequests[reqId];
    if (!req) return socket.emit('mission-peers', { error: 'Mission not found' });
    
    // Get all admin sockets in the warroom
    const adminRoom = io.sockets.adapter.rooms.get('admin_warroom');
    const adminSockets = adminRoom ? Array.from(adminRoom) : [];

    socket.emit('mission-peers', {
      userSocket: req.userSocket || null,
      ambulanceSocket: req.ambulanceSocket || null,
      hospitalSocket: req.hospitalSocket || null,
      adminSockets: adminSockets
    });
  });
  socket.on('webrtc-ice-candidate', (data) => routeToMission(socket, 'webrtc-ice-candidate', data));
  socket.on('webrtc-hangup', (data) => routeToMission(socket, 'webrtc-hangup', data));
  socket.on('webrtc-end', (data) => routeToMission(socket, 'webrtc-hangup', data));
  socket.on('webrtc-telestration', (data) => routeToMission(socket, 'webrtc-telestration', data));
  socket.on('webrtc-telestration-clear', (data) => routeToMission(socket, 'webrtc-telestration-clear', data));
  socket.on('green-corridor-status', (data) => routeToMission(socket, 'green-corridor-status', data));
  socket.on('corridor:manual-override', async (data) => {
    const { incidentId, junctionId, forceStatus } = data;
    if (!incidentId || !junctionId) return;
    try {
      const { EmergencyCorridor } = require('./utils/db');
      const { transitionJunctionState } = require('./utils/emergencyCorridor');
      const junc = await EmergencyCorridor.findOne({ where: { incident_id: incidentId, junction_id: junctionId } });
      if (junc) {
        await transitionJunctionState(junc, forceStatus || 'MANUAL_INTERVENTION', 'Manual override requested from control room', { force: true });
        const eventPayload = {
          incidentId,
          junctionId: junc.junction_id,
          name: junc.name,
          status: junc.status,
          corridor_state: junc.corridor_state,
          controller_status: junc.controller_status
        };
        io.to(`mission_${incidentId}`).emit('corridor:status_update', eventPayload);
        io.to('admin_warroom').emit('corridor:status_update', eventPayload);
      }
    } catch (err) {
      console.error('[MANUAL OVERRIDE ERROR]', err.message);
    }
  });
  socket.on('hospital-request-consent', (data) => {
    const { reqId, hospitalName } = data;
    const req = activeRequests[reqId];
    if (req) {
      io.to(`mission_${reqId}`).emit('consent-requested', { reqId, hospitalName });
      console.log(`[ABDM CONSENT] Consent requested for mission ${reqId} by ${hospitalName}`);
    }
  });

  socket.on('patient-respond-consent', (data) => {
    const { reqId, approved } = data;
    const req = activeRequests[reqId];
    if (req) {
      req.emrConsentApproved = approved;
      io.to(`mission_${reqId}`).emit('consent-response', { reqId, approved });
      console.log(`[ABDM CONSENT] Patient responded to consent for mission ${reqId}: ${approved}`);
      syncMissionToDB(reqId);
    }
  });

  socket.on('paramedic-request-lock', (data) => {
    const { reqId, locks } = data;
    const req = activeRequests[reqId];
    if (req) {
      req.resourceLocksPending = locks;
      req.lockRequestExpires = Date.now() + 20 * 60 * 1000; // 20 mins
      io.to(`mission_${reqId}`).emit('paramedic-lock-requested', { 
        reqId, 
        locks, 
        expiresAt: req.lockRequestExpires 
      });
      console.log(`[LOCK REQUEST] Paramedic requested lock for mission ${reqId}`);
    }
  });

  socket.on('hospital-respond-lock', async (data) => {
    const { reqId, approved } = data;
    const req = activeRequests[reqId];
    if (req && req.resourceLocksPending) {
      if (approved) {
        // Atomic DB transaction & row locking to prevent double-booking concurrent reservations
        const { Hospital, sequelize } = require('./utils/db');
        const t = await sequelize.transaction().catch(() => null);

        try {
          const hosp = await Hospital.findByPk(req.hospitalId, { transaction: t, lock: t ? true : false });
          if (hosp) {
            if (req.resourceLocksPending.traumaBay && hosp.total_beds <= 0) {
              if (t) await t.rollback();
              io.to(`mission_${reqId}`).emit('hospital-resources-locked', { reqId, locks: {}, status: 'RESOURCE_NO_LONGER_AVAILABLE', reason: 'Trauma Bay capacity fully occupied' });
              delete req.resourceLocksPending;
              return;
            }
            if (req.resourceLocksPending.traumaBay && hosp.total_beds > 0) {
              hosp.total_beds -= 1;
            }
            if (req.resourceLocksPending.ventilatorStandby && hosp.ventilators > 0) {
              hosp.ventilators -= 1;
            }
            await hosp.save({ transaction: t });
            if (t) await t.commit();

            req.resourceLocks = req.resourceLocksPending;
            io.to('admin_warroom').to('global_hospitals').emit('hospitals-update', await Hospital.findAll());
            io.to(`mission_${reqId}`).emit('hospital-resources-locked', { reqId, locks: req.resourceLocks, status: 'APPROVED' });
          } else {
            if (t) await t.rollback();
            io.to(`mission_${reqId}`).emit('hospital-resources-locked', { reqId, locks: {}, status: 'DENIED' });
          }
        } catch (dbErr) {
          if (t) await t.rollback().catch(() => {});
          console.error('[LOCK DB ERROR]', dbErr.message);
          io.to(`mission_${reqId}`).emit('hospital-resources-locked', { reqId, locks: {}, status: 'ERROR', reason: dbErr.message });
        }
      } else {
        io.to(`mission_${reqId}`).emit('hospital-resources-locked', { reqId, locks: {}, status: 'DENIED' });
      }
      delete req.resourceLocksPending;
      delete req.lockRequestExpires;
      syncMissionToDB(reqId);
    }
  });

  socket.on('ambulance:update-state', async (data) => {
    const { reqId, targetState, actor, details } = data || {};
    if (!reqId || !targetState) return;

    try {
      const { Incident } = require('./utils/db');
      const { transitionAmbulanceState } = require('./utils/ambulanceStateMachine');
      const incident = await Incident.findByPk(reqId);
      if (incident) {
        const result = await transitionAmbulanceState(incident, targetState, actor || 'PARAMEDIC', details || '');
        if (result.success) {
          if (activeRequests[reqId]) {
            activeRequests[reqId].ambulance_state = targetState;
            activeRequests[reqId].status = incident.status;
          }
          const eventPayload = { reqId, currentState: targetState, status: incident.status, timestamp: new Date().toISOString() };
          io.to(`mission_${reqId}`).emit('ambulance:state-updated', eventPayload);
          io.to('admin_warroom').emit('ambulance:state-updated', eventPayload);
        } else {
          socket.emit('error-alert', { message: result.reason });
        }
      }
    } catch (err) {
      console.error('[AMBULANCE STATE ERROR]', err.message);
    }
  });

  socket.on('handover:submit', async (data) => {
    const { reqId, chiefComplaint, vitalsSnapshot, news2Score, interventions, observations, paramedicId } = data || {};
    if (!reqId || !chiefComplaint) return;

    try {
      const { Incident, ClinicalHandover, AuditLog } = require('./utils/db');
      const incident = await Incident.findByPk(reqId);
      const hospitalId = incident ? incident.hospital_id : (activeRequests[reqId]?.hospitalId || null);

      const handover = await ClinicalHandover.create({
        incident_id: reqId,
        hospital_id: hospitalId,
        paramedic_id: paramedicId || socket.id,
        chief_complaint: chiefComplaint,
        vitals_snapshot: vitalsSnapshot || (activeRequests[reqId]?.vitalsHistory?.slice(-1)[0] || {}),
        news2_score: news2Score || 0,
        interventions_given: interventions || '',
        clinical_observations: observations || '',
        status: 'SUBMITTED',
        submitted_at: new Date()
      });

      await AuditLog.create({
        action: 'HANDOVER_SUBMITTED',
        details: `Clinical SBAR Handover ${handover.id} submitted for mission ${reqId} by paramedic ${paramedicId || socket.id}`,
        severity: 'INFO'
      }).catch(() => {});

      if (activeRequests[reqId]) {
        activeRequests[reqId].clinicalHandover = handover;
      }

      const eventPayload = { reqId, handoverId: handover.id, handover, status: 'SUBMITTED', timestamp: new Date().toISOString() };
      io.to(`mission_${reqId}`).emit('handover:received', eventPayload);
      io.to('admin_warroom').emit('handover:received', eventPayload);
      if (hospitalId) io.to(`hospital:${hospitalId}`).emit('handover:received', eventPayload);

      console.log(`[CLINICAL HANDOVER] Submitted handover ${handover.id} for mission ${reqId}`);
    } catch (err) {
      console.error('[HANDOVER SUBMIT ERROR]', err.message);
      socket.emit('error-alert', { message: 'Failed to submit clinical handover: ' + err.message });
    }
  });

  socket.on('handover:acknowledge', async (data) => {
    const { reqId, handoverId, receivingClinicianName } = data || {};
    if (!handoverId) return;

    try {
      const { ClinicalHandover, Incident, AuditLog } = require('./utils/db');
      const { transitionAmbulanceState } = require('./utils/ambulanceStateMachine');
      const handover = await ClinicalHandover.findByPk(handoverId);
      if (handover) {
        handover.status = 'ACKNOWLEDGED';
        handover.receiving_clinician_name = receivingClinicianName || 'Attending ER Physician';
        handover.acknowledged_at = new Date();
        await handover.save();

        const missionId = reqId || handover.incident_id;
        const incident = await Incident.findByPk(missionId);
        if (incident) {
          await transitionAmbulanceState(incident, 'HANDOVER_COMPLETE', receivingClinicianName || 'HOSPITAL', 'Clinical handover acknowledged and signed off');
        }

        await AuditLog.create({
          action: 'HANDOVER_ACKNOWLEDGED',
          details: `Handover ${handoverId} for mission ${missionId} acknowledged and signed off by ${receivingClinicianName || 'Attending ER Physician'}`,
          severity: 'INFO'
        }).catch(() => {});

        const eventPayload = { reqId: missionId, handoverId, status: 'ACKNOWLEDGED', receivingClinicianName: handover.receiving_clinician_name, timestamp: new Date().toISOString() };
        io.to(`mission_${missionId}`).emit('handover:acknowledged', eventPayload);
        io.to('admin_warroom').emit('handover:acknowledged', eventPayload);
      }
    } catch (err) {
      console.error('[HANDOVER ACK ERROR]', err.message);
    }
  });

  socket.on('clinical-checklist-update', async (data) => {
    const { reqId, checklist } = data;
    const req = activeRequests[reqId];
    if (req) {
      req.checklist = checklist;
      io.to(`mission_${reqId}`).emit('clinical-checklist-update', { reqId, checklist });
      syncMissionToDB(reqId);
    }
  });

  socket.on('driver:heartbeat', (data) => {
    const { reqId } = data;
    if (reqId && activeRequests[reqId]) {
      activeRequests[reqId].lastDriverHeartbeat = Date.now();
    }
  });

  // ── Multi-Entity Registration & Routing ────────────────────────────────────
  socket.on('register-ambulance', async (data) => {
    const { unitId } = data || {};
    const token = data?.token !== undefined ? data.token : socket.handshake?.auth?.token;

    if (!token) {
      return socket.emit('error-alert', { message: 'UNAUTHORIZED: Missing JWT token for registration.' });
    }
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      const normalizedUnit = String(unitId || '').replace(/[\s\-]+/g, '').toLowerCase();
      const decodedEmailPrefix = String(decoded.email || '').split('@')[0].replace(/[\s\-]+/g, '').toLowerCase();
      const isAuthorized = (decoded.role === 'ambulance' || decoded.role === 'paramedic') &&
        !!unitId && (
          decoded.id === unitId ||
          decoded.unitId === unitId ||
          decoded.email?.toLowerCase() === String(unitId).toLowerCase() ||
          (normalizedUnit && decodedEmailPrefix && decodedEmailPrefix === normalizedUnit)
        );
      if (!isAuthorized) {
        return socket.emit('error-alert', { message: 'UNAUTHORIZED: Identity mismatch.' });
      }
    } catch (err) {
      return socket.emit('error-alert', { message: 'UNAUTHORIZED: Invalid or expired JWT token.' });
    }

    role = 'ambulance';

    // FETCH PERSISTENT REGISTRY DATA
    const { Ambulance, User } = require('./utils/db');
    let ambulanceRecord = await Ambulance.findOne({
      where: {
        [require('sequelize').Op.or]: [
          { id: unitId },
          { vehicleNo: unitId },
          { vehicleNo: unitId.split('@')[0].toUpperCase() }
        ]
      }
    });

    if (ambulanceRecord && !ambulanceRecord.is_active) {
      console.log(`[SOCKET_LOG] registration rejected: Ambulance ${ambulanceRecord.vehicleNo} is inactive or pending approval`);
      return socket.emit('error-alert', { message: 'PENDING_APPROVAL: Your ambulance registration is pending review by the City Administration.' });
    }

    let account = await User.findOne({ where: { id: unitId } });
    if (!account) {
      account = await User.findOne({ where: { email: unitId } });
    }
    const rawLiveLat = parseFloat(data?.location?.lat ?? data?.lat ?? data?.latitude);
    const rawLiveLng = parseFloat(data?.location?.lng ?? data?.lng ?? data?.longitude);
    const hasLiveCoords = Number.isFinite(rawLiveLat) && Number.isFinite(rawLiveLng) && !(rawLiveLat === 0 && rawLiveLng === 0);
    const dbAmbLat = parseFloat(ambulanceRecord?.latitude ?? account?.lat);
    const dbAmbLng = parseFloat(ambulanceRecord?.longitude ?? account?.lng);
    const hasDbCoords = Number.isFinite(dbAmbLat) && Number.isFinite(dbAmbLng) && !(dbAmbLat === 0 && dbAmbLng === 0);
    const lat = hasLiveCoords ? rawLiveLat : (hasDbCoords ? dbAmbLat : null);
    const lng = hasLiveCoords ? rawLiveLng : (hasDbCoords ? dbAmbLng : null);

    const registryData = {
      id: (ambulanceRecord && ambulanceRecord.id) || (account && account.id) || data.id,
      dbId: ambulanceRecord?.id || null,
      unitId: (ambulanceRecord && ambulanceRecord.vehicleNo) || (account && account.vehicleNo) || unitId,
      name: (ambulanceRecord && ambulanceRecord.driverName) || (account && account.name) || data.name,
      contactInfo: (ambulanceRecord && ambulanceRecord.contactInfo) || (account && account.mobile) || data.contactInfo,
      driverName: (ambulanceRecord && ambulanceRecord.driverName) || (account && account.driverName) || data.driverName,
      vehicleNo: (ambulanceRecord && ambulanceRecord.vehicleNo) || (account && account.vehicleNo) || data.vehicleNo || unitId,
      type: (ambulanceRecord && ambulanceRecord.type) || (account && account.unitType) || data.type || 'ALS'
    };

    if (ambulanceRecord && ambulanceRecord.id) {
      delete ambulances[`registry_amb_${ambulanceRecord.id}`];
    }
    delete ambulances[`registry_amb_${unitId}`];

    const resolvedLocation = (lat !== null && lng !== null) ? { lat, lng } : null;
    ambulances[socket.id] = { ...data, ...registryData, location: resolvedLocation, socketId: socket.id, available: true };
    if (registryData.id) socket.join(`ambulance:${registryData.id}`);
    if (ambulanceRecord?.id) {
      socket.join(`ambulance:${ambulanceRecord.id}`);
      socket.join(`entity:${ambulanceRecord.id}`);
    }
    if (registryData.vehicleNo) socket.join(`ambulance:${registryData.vehicleNo}`);

    const activeMission = Object.values(activeRequests).find(r => r.unitId === unitId && r.status !== 'completed');
    if (activeMission) {
      activeMission.ambulanceSocket = socket.id;
      socket.join(`mission_${activeMission.id}`);
      socket.emit('rejoin-mission', activeMission);
    } else {
      socket.join(`mission_${socket.id}`);
    }

    io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());

    // Deliver any pending system notifications for this registered ambulance
    try {
      const { getPendingNotifications, clearDeliveredNotifications } = require('./utils/systemNotifications');
      const pendingNotifs = getPendingNotifications(unitId);
      if (pendingNotifs.length > 0) {
        socket.emit('system-notifications', pendingNotifs);
        clearDeliveredNotifications(unitId);
      }
    } catch (notifErr) {
      console.warn('[SYSTEM NOTIF DELIVER ERROR]', notifErr.message);
    }
  });

  socket.on('toggle-active-duty', async (data) => {
    const { active } = data;
    if (ambulances[socket.id]) {
      ambulances[socket.id].available = active;
      ambulances[socket.id].is_active = active;
      
      const unitId = ambulances[socket.id].unitId;
      if (unitId) {
        const { Ambulance } = require('./utils/db');
        await Ambulance.update({ is_active: active }, { where: { vehicleNo: unitId } })
          .catch(e => console.error('[DB ERROR] Failed to toggle ambulance active status:', e.message));
      }
      
      io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());
      console.log(`[ACTIVE DUTY] Ambulance ${socket.id} set active status to ${active}`);
    }
  });

  socket.on('register-hospital', async (data = {}) => {
    let id = data.id || data.hospitalId;
    const { token } = data;
    if (!id) {
      return socket.emit('error-alert', { message: 'INVALID_PAYLOAD: Missing hospital id.' });
    }
    const legacyMap = {
      'HOSP-001': 'd3b07384-d113-4956-a5d2-000000000001',
      'HOSP-002': 'd3b07384-d113-4956-a5d2-000000000002',
      'HOSP-003': 'd3b07384-d113-4956-a5d2-000000000003',
      'HOSP-004': 'd3b07384-d113-4956-a5d2-000000000004',
      'HOSP-005': 'd3b07384-d113-4956-a5d2-000000000005'
    };
    if (legacyMap[id]) {
      id = legacyMap[id];
      data.id = id;
      data.hospitalId = id;
    }
    console.log(`[SOCKET_LOG] register-hospital event received for hospitalId/id: ${id}`);

    if (!token) {
      console.log(`[SOCKET_LOG] registration rejected: Missing JWT token`);
      return socket.emit('error-alert', { message: 'UNAUTHORIZED: Missing JWT token for registration.' });
    }
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      console.log(`[SOCKET_LOG] decoded token id=${decoded.id} role=${decoded.role}`);
      const isAuthorized =
        (decoded.role === 'hospital' && decoded.id === id) ||
        ((decoded.role === 'hospital' || decoded.role === 'doctor' || decoded.role === 'hospital_admin') && decoded.hospital_id === id);
      if (!isAuthorized) {
        console.log(`[SOCKET_LOG] registration rejected: Identity mismatch. expected matches for id: ${id}`);
        return socket.emit('error-alert', { message: 'UNAUTHORIZED: Identity mismatch.' });
      }
    } catch (err) {
      console.log(`[SOCKET_LOG] registration rejected: JWT verify failed - ${err.message}`);
      return socket.emit('error-alert', { message: 'UNAUTHORIZED: Invalid or expired JWT token.' });
    }

    role = 'hospital';
    console.log(`[SOCKET_LOG] Hospital '${id}' successfully authenticated on socket ${socket.id}`);

    // FETCH PERSISTENT REGISTRY DATA
    const account = await Hospital.findOne({ where: { id } });
    if (!account || !account.is_active) {
      console.log(`[SOCKET_LOG] registration rejected: Hospital is inactive or pending approval`);
      return socket.emit('error-alert', { message: 'PENDING_APPROVAL: Your hospital registration is pending review by the City Administration.' });
    }
    // Authoritative physical hospital coordinates come from the DB record entered during registration.
    const dbLat = parseFloat(account.lat);
    const dbLng = parseFloat(account.lng);
    const hasDbCoords = Number.isFinite(dbLat) && Number.isFinite(dbLng) && !(dbLat === 0 && dbLng === 0);
    const fallbackLat = parseFloat(data.lat ?? data.pos?.lat ?? data.location?.lat);
    const fallbackLng = parseFloat(data.lng ?? data.pos?.lng ?? data.location?.lng);
    const finalLat = hasDbCoords ? dbLat : (Number.isFinite(fallbackLat) ? fallbackLat : null);
    const finalLng = hasDbCoords ? dbLng : (Number.isFinite(fallbackLng) ? fallbackLng : null);

    const registryData = {
      id: account.id,
      hospitalId: account.id,
      lat: finalLat,
      lng: finalLng,
      name: account.name,
      contactInfo: account.contact_number
    };

    hospitals[socket.id] = {
      ...data,
      ...registryData,
      pos: (finalLat !== null && finalLng !== null) ? { lat: finalLat, lng: finalLng } : null,
      location: (finalLat !== null && finalLng !== null) ? { lat: finalLat, lng: finalLng } : null,
      socketId: socket.id,
      isBusy: false,
      isOnline: true,
      _isRegistryEntry: false
    };
    socket.join('global_hospitals');
    socket.join(`hospital:${id}`);
    socket.join(`entity:${id}`);
    // Remove pre-loaded registry entry since this hospital is now live
    const registryKey = `registry_${id}`;
    if (hospitals[registryKey]) {
      delete hospitals[registryKey];
    }


    // Recovery for already accepted active missions
    const activeMissions = Object.values(activeRequests).filter(r => r.hospitalId === id && r.status !== 'completed' && r.status !== 'admission_request' && r.status !== 'advance_notice');
    if (activeMissions.length > 0) {
      activeMissions.forEach(m => {
        m.hospitalSocket = socket.id;
        socket.join(`mission_${m.id}`);
      });
      socket.emit('active-missions-update', activeMissions);
    }

    // Pushes any pending/unaccepted requests to the newly logged-in hospital
    const pendingRequests = Object.values(activeRequests).filter(r =>
      (r.status === 'admission_request' || r.status === 'advance_notice') &&
      (!r.hospitalId || r.hospitalId === id)
    );
    pendingRequests.forEach(req => {
      socket.emit('incoming-hospital-request', { ...req, incidentLocation: req.incidentLocation });
    });

    io.to('admin_warroom').to('global_hospitals').emit('hospitals-update', hospitals);

    // Deliver any pending system notifications for this registered hospital
    try {
      const { getPendingNotifications, clearDeliveredNotifications } = require('./utils/systemNotifications');
      const pendingNotifs = getPendingNotifications(id);
      if (pendingNotifs.length > 0) {
        socket.emit('system-notifications', pendingNotifs);
        clearDeliveredNotifications(id);
      }
    } catch (notifErr) {
      console.warn('[SYSTEM NOTIF DELIVER ERROR]', notifErr.message);
    }
  });

  socket.on('register-user', (data) => {
    const { userId, location } = data || {};
    const token = data?.token !== undefined ? data.token : socket.handshake?.auth?.token;
    if (!token) {
      return socket.emit('error-alert', { message: 'UNAUTHORIZED: Missing JWT token for registration.' });
    }
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      const allowedUserRoles = ['patient', 'user', 'family', 'admin', 'city_admin'];
      const isAuthorized = allowedUserRoles.includes(decoded.role) &&
        (decoded.id === userId || ['admin', 'city_admin'].includes(decoded.role));
      if (!isAuthorized) {
        return socket.emit('error-alert', { message: 'UNAUTHORIZED: Identity mismatch.' });
      }
    } catch (err) {
      return socket.emit('error-alert', { message: 'UNAUTHORIZED: Invalid or expired JWT token.' });
    }

    users[userId] = socket.id;
    role = 'user';
    // spawnVirtualAmbulances(location); // disabled simulated fleet to show only registered database units
    spawnIncidentZones(location);
    io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());
    broadcastTrafficIncidents();

    const activeMissions = Object.values(activeRequests).filter(r => r.userSocketId === userId && r.status !== 'completed');
    if (activeMissions.length > 0) {
      activeMissions.forEach(m => {
        m.userSocket = socket.id;
        socket.join(`mission_${m.id}`);
      });
      socket.emit('active-missions-update', activeMissions);
    }
  });

  socket.on('cancel-request', async (data) => {
    const { reqId } = data;
    const req = activeRequests[reqId];
    if (req) {
      req.status = 'cancelled';
      try {
        if (dbWriteTimers[reqId]) {
          clearTimeout(dbWriteTimers[reqId]);
          delete dbWriteTimers[reqId];
        }
        await Incident.update({ status: 'cancelled' }, { where: { id: reqId } });
      } catch (err) {
        console.error('[DB ERROR] Failed to update mission status on cancel:', err);
      }
      clearHospitalMatchingInterval(reqId);
      io.to(`mission_${reqId}`).emit('mission-completed', { reqId, reason: 'cancelled_by_user' });
      io.emit('dispatch-offer-closed', { reqId, reason: 'REQUEST_CANCELLED' });
      if (Array.isArray(req.offeredHospitals) && req.offeredHospitals.length > 0) {
        req.offeredHospitals.forEach(hId => {
          io.to(`hospital:${hId}`).emit('hospital-request-taken', { reqId, acceptedBy: 'CANCELLED' });
        });
      } else {
        io.to('global_hospitals').emit('hospital-request-taken', { reqId, acceptedBy: 'CANCELLED' });
      }

      cleanupSimulation(reqId);

      if (req.ambulanceSocket && ambulances[req.ambulanceSocket]) {
        ambulances[req.ambulanceSocket].available = true;
      }
      io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());

      delete activeRequests[reqId];
    }
  });

  socket.on('request-ambulance', async (data) => {
    if (!data || !data.userLocation || !data.patientDetails) {
      return socket.emit('error-alert', { message: 'Malformed Request: Missing GPS or Medical Data' });
    }

    const { userLocation } = data;
    let patientDetails = { ...data.patientDetails };
    const isRegisteredUser = Boolean(data.userId && typeof data.userId === 'string' && !data.userId.startsWith('guest_'));

    if (isRegisteredUser) {
      try {
        const { User } = require('./utils/db');
        const dbUser = await User.findByPk(data.userId);
        if (dbUser) {
          patientDetails = {
            name: patientDetails.name || dbUser.name,
            mobile: patientDetails.mobile || dbUser.mobile,
            email: patientDetails.email || dbUser.email,
            bloodGroup: patientDetails.bloodGroup || dbUser.blood_group || '',
            allergies: patientDetails.allergies || dbUser.allergies || '',
            chronicConditions: patientDetails.chronicConditions || dbUser.chronic_conditions || '',
            dob: patientDetails.dob || dbUser.dob || '',
            gender: patientDetails.gender || dbUser.gender || '',
            abhaNumber: patientDetails.abhaNumber || dbUser.abha_number || '',
            abhaAddress: patientDetails.abhaAddress || dbUser.abha_address || '',
            emergencyContactName: patientDetails.emergencyContactName || dbUser.emergency_contact_name || '',
            emergencyContactRelationship: patientDetails.emergencyContactRelationship || dbUser.emergency_contact_relationship || '',
            emergencyContactPhone: patientDetails.emergencyContactPhone || dbUser.emergency_contact_phone || '',
            insuranceProvider: patientDetails.insuranceProvider || dbUser.insurance_provider || '',
            policyNumber: patientDetails.policyNumber || dbUser.policy_number || '',
            groupNumber: patientDetails.groupNumber || dbUser.group_number || '',
            isRegisteredPatient: true,
            ...patientDetails
          };
        }
      } catch (hydrateErr) {
        console.warn('[PATIENT HYDRATE WARN]', hydrateErr.message);
      }
    }

    // Idempotency check: see if there is an active request in the last 10 minutes
    const tenMinutesAgo = Date.now() - 10 * 60 * 1000;
    const existingActive = Object.values(activeRequests).find(r => 
      (r.userSocketId === (data.userId || socket.id) || r.userSocket === socket.id) &&
      !['completed', 'cancelled', 'escalated'].includes(r.status) &&
      r.createdAt > tenMinutesAgo
    );

    if (existingActive) {
      console.log(`[IDEMPOTENCY] Re-routing user to existing active request ${existingActive.id}`);
      socket.emit('request-acknowledged', { id: existingActive.id, status: existingActive.status });
      if (existingActive.routePath) {
        socket.emit('route-update', { reqId: existingActive.id, routePath: existingActive.routePath });
      }
      return;
    }

    const reqId = require('crypto').randomUUID();

    activeRequests[reqId] = {
      id: reqId,
      userSocket: socket.id,
      userSocketId: data.userId || socket.id,
      status: 'pending_ambulance',
      patientDetails,
      userLocation,
      fallbackBLS: false,
      checklist: {},
      createdAt: Date.now(),
      declinedAmbulanceIds: [],
      cancelledAmbulanceIds: [],
      declinedHospitalIds: [],
      offeredHospitals: [],
      acceptingHospitals: [],
      acceptingAmbulances: [],
      waitingList: [],
      hospitalId: null,
      assignedHospital: null
    };

    socket.join(`mission_${reqId}`);
    socket.emit('request-acknowledged', { id: reqId, status: 'searching', radiusKm: 10, hospitalRadiusKm: 20 });

    const { dispatchTiered } = require('./services/dispatchAgent');
    const { broadcastToNearbyHospitals, MAX_HOSPITAL_RADIUS_KM, serializeHospitalRecommendation, buildClinicalGuidance } = require('./services/hospitalMatchingAgent');

    const initialGuidance = buildClinicalGuidance({ patientDetails });
    activeRequests[reqId].clinicalGuidance = initialGuidance;
    socket.emit('clinical-guidance-update', { reqId, guidance: initialGuidance, patientDetails });

    // Broadcast incoming emergency requests ONLY to verified active hospitals within 20 km (shortest distance first)
    let rankedHospitals20km = [];
    try {
      rankedHospitals20km = await broadcastToNearbyHospitals(
        { id: reqId, pickup_lat: userLocation.lat, pickup_lng: userLocation.lng, userLocation, declinedHospitalIds: [] },
        io
      );
      activeRequests[reqId].offeredHospitals = rankedHospitals20km.map(r => r.hospital.id);

      for (const item of rankedHospitals20km) {
        const h = item.hospital;
        const reqPayload = {
          ...activeRequests[reqId],
          distanceKm: item.distanceKm,
          etaSeconds: item.etaSeconds,
          radiusKm: MAX_HOSPITAL_RADIUS_KM
        };
        io.to(`hospital:${h.id}`).emit('incoming-hospital-request', reqPayload);
        const phone = h.contact_number || h.contactInfo || h.phone;
        if (phone) {
          const smsMsg = `🏥 *RESCUELINK INCOMING EMERGENCY (${item.distanceKm} km away)*:\nPatient ${patientDetails.name || 'Emergency Case'} requesting admission near your facility.\nPlease review and respond in your RescueLink panel.`;
          whatsappService.sendSMS(phone, smsMsg).catch(err => {
            console.warn(`[HOSPITAL SMS FAIL] Failed to send SMS to ${phone}: ${err.message}`);
          });
        }
      }

      io.to(socket.id).emit('hospital:recommendations-updated', {
        missionId: reqId,
        radiusKm: MAX_HOSPITAL_RADIUS_KM,
        top: rankedHospitals20km.map(serializeHospitalRecommendation),
        hospitals: rankedHospitals20km.map(serializeHospitalRecommendation)
      });
      console.log(`[DISPATCH] Broadcast patient request to ${rankedHospitals20km.length} verified hospitals within ${MAX_HOSPITAL_RADIUS_KM}km.`);
    } catch (hospBroadcastErr) {
      console.error('[DISPATCH] Failed to broadcast to 20km hospital rooms:', hospBroadcastErr.message);
    }

    // Dispatch nearest verified available ambulances strictly within 10 km
    dispatchTiered(reqId, userLocation.lat, userLocation.lng, io, ambulances, activeRequests)
      .catch(err => console.error('[DISPATCH TIERED ERROR]', err.message));

    // FCM Push Notifications & Topic notifications
    if (data.userId) {
      const { User } = require('./utils/db');
      User.findByPk(data.userId).then(user => {
        if (user && user.fcm_token) {
          sendPushNotification(user.fcm_token, 'Ambulance Request Sent', `Searching for nearest units within 10km range.`, { reqId })
            .catch(err => console.warn('[PUSH WARN]', err.message));
        }
      }).catch(err => console.error('[PUSH ERROR]', err.message));
    }
    sendTopicNotification('paramedics', 'New Emergency Mission', `Emergency case ${reqId} near your location.`, { reqId })
      .catch(err => console.warn('[PUSH TOPIC WARN]', err.message));
  });


  const handleParamedicArrived = (data = {}) => {
    const req = activeRequests[data.reqId];
    if (req) {
      req.arrivedAtUser = true;
      req.arrivedAt = Date.now();
      const arrivalPayload = {
        ...data,
        reqId: req.id,
        unitId: req.unitId || 'EMS Unit',
        arrivedAt: req.arrivedAt,
        patientDetails: req.patientDetails || {}
      };
      if (req.userSocket) io.to(req.userSocket).emit('ambulance-arrived', arrivalPayload);
      io.to(`mission_${req.id}`).emit('ambulance-arrived', arrivalPayload);
      io.to(`mission_${req.id}`).emit('ambulance:arrival-confirmed', arrivalPayload);
      socket.emit('ambulance:arrival-confirmed', arrivalPayload);

      // Push notification for user/patient
      if (req.userSocketId) {
        User.findByPk(req.userSocketId).then(user => {
          if (user && user.fcm_token) {
            sendPushNotification(user.fcm_token, 'Ambulance Arrived', `Your dispatched ambulance ${req.unitId} has arrived at your location.`, { reqId: req.id });
          }
        }).catch(err => console.error('[PUSH ERROR] User fetch failed:', err.message));
      }
    }
  };
  socket.on('ambulance-arrived', handleParamedicArrived);
  socket.on('paramedic-arrived', handleParamedicArrived);

  socket.on('submit-onscene-intake', async (data = {}) => {
    const { reqId, triage = {}, patientUpdates = {}, selectedHospitalId = null, autoAttachBestHospital = true } = data;
    const req = activeRequests[reqId];
    if (!req) return socket.emit('error-alert', { message: 'Active mission not found for intake.' });

    req.patientDetails = {
      ...(req.patientDetails || {}),
      ...patientUpdates,
      bloodGroup: patientUpdates.bloodGroup || triage.bloodGroup || req.patientDetails?.bloodGroup || '',
      issue: triage.emergencyType || patientUpdates.issue || req.patientDetails?.issue || 'Emergency Care'
    };
    req.onSceneTriage = {
      ...triage,
      submittedAt: new Date().toISOString(),
      submittedBy: socket.id
    };

    let nearbyBloodBanks = [];
    try {
      const origin = req.userLocation || req.ambulanceLocation;
      if (origin?.lat && origin?.lng) {
        const eraktKoshService = require('./utils/eraktKosh');
        nearbyBloodBanks = await eraktKoshService.getBloodBanks(origin.lat, origin.lng);
      }
    } catch { /* non-blocking blood bank lookup */ }

    const { rankHospitals, serializeHospitalRecommendation, buildClinicalGuidance, MAX_HOSPITAL_RADIUS_KM } = require('./services/hospitalMatchingAgent');
    const clinicalGuidance = buildClinicalGuidance({
      patientDetails: req.patientDetails,
      triage: req.onSceneTriage,
      bloodBanks: nearbyBloodBanks
    });
    req.clinicalGuidance = clinicalGuidance;

    // Broadcast updated patient details & clinical guidance immediately to all mission peers + current hospital
    io.to(`mission_${reqId}`).emit('patient-data', { reqId, ...req.patientDetails, triage: req.onSceneTriage, clinicalGuidance });
    io.to(`mission_${reqId}`).emit('clinical-guidance-update', { reqId, guidance: clinicalGuidance, bloodBanks: nearbyBloodBanks, triage: req.onSceneTriage, patientDetails: req.patientDetails });
    if (req.hospitalId) {
      io.to(`hospital:${req.hospitalId}`).emit('patient-data', { reqId, ...req.patientDetails, triage: req.onSceneTriage, clinicalGuidance });
    }

    try {
      const origin = req.ambulanceLocation || req.userLocation;
      const ranked = await rankHospitals(parseFloat(origin.lat), parseFloat(origin.lng), {
        excludeHospitalIds: req.declinedHospitalIds || [],
        criticalNeeds: req.onSceneTriage.criticalNeeds || [],
        bloodGroup: req.patientDetails?.bloodGroup || req.onSceneTriage?.bloodGroup || ''
      });
      const recs = ranked.map(serializeHospitalRecommendation);
      const recPayload = { missionId: reqId, radiusKm: MAX_HOSPITAL_RADIUS_KM, top: recs, hospitals: recs };
      io.to(`mission_${reqId}`).emit('hospital:recommendations-updated', recPayload);

      const desiredHospitalId = selectedHospitalId || (autoAttachBestHospital && recs[0]?.id ? recs[0].id : null);
      if (desiredHospitalId && String(desiredHospitalId) !== String(req.hospitalId || '')) {
        await executeHospitalReroute(socket, {
          reqId,
          newHospitalId: desiredHospitalId,
          reason: `On-scene clinical intake match (${req.onSceneTriage.emergencyType || 'Emergency'}, needs: ${(req.onSceneTriage.criticalNeeds || []).join(', ') || 'Standard ER'})`
        });
        if (req.assignedHospital) {
          req.status = 'hospital_accepted';
          if (req.userSocket) io.to(req.userSocket).emit('hospital-request-response', { ...req, hospitalSocket: req.hospitalSocket });
          if (req.ambulanceSocket) io.to(req.ambulanceSocket).emit('hospital-request-response', { ...req, hospitalSocket: req.hospitalSocket });
          io.to(`mission_${reqId}`).emit('connection-confirmed', {
            reqId,
            stage: 'HOSPITAL_CONNECTED',
            hospital: req.assignedHospital,
            clinicalGuidance,
            timestamp: Date.now()
          });
        }
      }

      const intakeAck = {
        reqId,
        triage: req.onSceneTriage,
        patientDetails: req.patientDetails,
        clinicalGuidance,
        bloodBanks: nearbyBloodBanks,
        assignedHospital: req.assignedHospital || null,
        recommendations: recs
      };
      socket.emit('onscene-intake:confirmed', intakeAck);
      io.to(`mission_${reqId}`).emit('onscene-intake:confirmed', intakeAck);
      syncMissionToDB(reqId);
    } catch (err) {
      console.error('[ON-SCENE INTAKE ERROR]', err.message);
      socket.emit('error-alert', { message: `Intake saved locally, hospital match warning: ${err.message}` });
    }
  });

  socket.on('patient-data', (data) => {
    const { reqId, ...patientUpdates } = data;
    const req = activeRequests[reqId];
    if (req) {
      req.patientDetails = { ...req.patientDetails, ...patientUpdates };
      io.to(`mission_${reqId}`).emit('patient-data', data);

      // Also update database if persistent
      syncMissionToDB(reqId);
    }
  });

  socket.on('patient-onboard', async (data) => {
    const { reqId } = data;
    const req = activeRequests[reqId];
    if (req) {
      if (!req.hospitalId) {
        return socket.emit('error-alert', { message: 'Cannot mark patient onboard without a confirmed hospital.' });
      }

      req.status = 'en_route_to_hospital';

      // Lock the preemption corridor route to the hospital
      const { getRealRoute } = require('./services/routing');
      const routeData = await getRealRoute(
        (ambulances[req.ambulanceSocket]?.location?.lat) || req.userLocation.lat,
        (ambulances[req.ambulanceSocket]?.location?.lng) || req.userLocation.lng,
        req.assignedHospital.lat,
        req.assignedHospital.lng
      );

      if (routeData) {
        req.routePath = routeData.geometry.coordinates.map(c => ({ lat: c[1], lng: c[0] }));
        req.corridor_junctions = routeData.steps;
        
        io.to(`mission_${reqId}`).emit('route-update', { reqId, routePath: req.routePath });
        io.to(`mission_${reqId}`).emit('corridor:activated', { route: routeData, hospital: req.assignedHospital });
      }

      io.to(`mission_${reqId}`).emit('patient-onboard', data);
      console.log(`[CORRIDOR LOCK] Corridor locked for request ${reqId} to hospital ${req.assignedHospital.name}`);

      // Part 6: Start continuous background hospital search after pickup (tracked cleanly for cleanup)
      const { startContinuousHospitalSearch } = require('./services/hospitalMatchingAgent');
      clearHospitalMatchingInterval(reqId);
      hospitalMatchingIntervals[reqId] = startContinuousHospitalSearch(reqId, io, activeRequests);
    }
  });

  socket.on('hospital:accept-switch', async (data) => {
    const { reqId, hospitalId } = data;
    const req = activeRequests[reqId];
    if (!req) return;

    try {
      const { Hospital, Incident } = require('./utils/db');
      const newHospital = await Hospital.findByPk(hospitalId);
      if (!newHospital) return;

      req.hospitalId = newHospital.id;
      req.assignedHospital = {
        id: newHospital.id,
        name: newHospital.name,
        lat: newHospital.lat,
        lng: newHospital.lng,
        contactInfo: newHospital.contact_number
      };

      const ambSocketObj = ambulances[req.ambulanceSocket];
      const currentLat = (ambSocketObj && ambSocketObj.location && ambSocketObj.location.lat) || req.userLocation.lat;
      const currentLng = (ambSocketObj && ambSocketObj.location && ambSocketObj.location.lng) || req.userLocation.lng;

      const { getRealRoute } = require('./services/routing');
      const routeData = await getRealRoute(currentLat, currentLng, newHospital.lat, newHospital.lng);

      if (routeData) {
        req.routePath = routeData.geometry.coordinates.map(c => ({ lat: c[1], lng: c[0] }));
        req.corridor_junctions = routeData.steps;

        const { initializeCorridorForRoute } = require('./utils/emergencyCorridor');
        const currentVersion = (req.routeVersion || 1) + 1;
        req.routeVersion = currentVersion;

        await initializeCorridorForRoute(reqId, req.routePath, currentVersion);

        io.to(`mission_${reqId}`).emit('route-update', { reqId, routePath: req.routePath });
        io.to(`mission_${reqId}`).emit('corridor:activated', { route: routeData, hospital: req.assignedHospital, routeVersion: currentVersion });
        io.to(`mission_${reqId}`).emit('hospital:switch-confirmed', {
          reqId,
          hospital: req.assignedHospital,
          routeVersion: currentVersion,
          routePath: req.routePath
        });
      }

      await Incident.update({ hospital_id: newHospital.id }, { where: { id: reqId } });
      console.log(`[DYNAMIC CORRIDOR REGEN] Mission ${reqId} switched to hospital ${newHospital.name} (v${req.routeVersion})`);
    } catch (err) {
      console.error('[HOSPITAL SWITCH REGEN ERROR]', err.message);
    }
  });

  socket.on('ambulance-response', async (data) => {
    const req = activeRequests[data.reqId];
    if (!req || req.status === 'cancelled' || req.status === 'completed') return;

    if (data.accepted) {
      const lockAcquired = await acquireLock(`dispatch:${data.reqId}`, socket.id, 15);
      const claimableStatuses = ['pending_ambulance', 'no_units_in_10km', 'escalated'];
      const hasMemoryLock = req._ambulanceAcceptLock || !claimableStatuses.includes(req.status);
      const { redis } = require('./utils/redis');
      const isRedisConnected = redis && redis.status === 'ready';

      if ((isRedisConnected && !lockAcquired) || (!isRedisConnected && hasMemoryLock)) {
        socket.emit('error-alert', { message: 'This mission has already been claimed by another unit.' });
        return;
      }
      req._ambulanceAcceptLock = true;
      req.status = 'ambulance_accepted';
      req.acceptedAt = Date.now();
      if (req.createdAt) {
        observeDispatchLatency((req.acceptedAt - req.createdAt) / 1000);
      }
      req.ambulanceSocket = socket.id;
      req.unitId = ambulances[socket.id]?.unitId || ambulances[socket.id]?.vehicleNo;
      req.ambulanceDbId = ambulances[socket.id]?.id || null;
      req.userSocket = data.userSocket || req.userSocket;

      const { rankHospitals, startHospitalMatchingAgent, serializeHospitalRecommendation, MAX_HOSPITAL_RADIUS_KM } = require('./services/hospitalMatchingAgent');
      const userSocketObj = io.sockets.sockets.get(req.userSocket);
      if (userSocketObj) userSocketObj.join(`mission_${req.id}`);
      socket.join(`mission_${req.id}`);

      req.chatMessages = req.chatMessages || [];
      req.incidentNotes = req.incidentNotes || [];

      io.to(req.userSocket).emit('ambulance-request-response', { ...req, accepted: true });
      const ambConnPayload = {
        reqId: req.id,
        stage: 'AMBULANCE_CONNECTED',
        unitId: req.unitId,
        ambulanceName: ambulances[socket.id]?.driverName || ambulances[socket.id]?.name || req.unitId,
        patientName: req.patientDetails?.name || 'Emergency Patient',
        clinicalGuidance: req.clinicalGuidance || [],
        timestamp: Date.now()
      };
      io.to(req.userSocket).emit('connection-confirmed', ambConnPayload);
      socket.emit('connection-confirmed', ambConnPayload);

      if (ambulances[socket.id]) {
        ambulances[socket.id].available = false;
      }
      io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());

      // Send advance notice ONLY to verified hospitals within 20 km & send sorted 20 km suggestions to ambulance unit
      try {
        const nearby20km = await rankHospitals(req.userLocation.lat, req.userLocation.lng, {
          excludeHospitalIds: req.declinedHospitalIds || []
        });
        req.offeredHospitals = nearby20km.map(r => r.hospital.id);
        for (const item of nearby20km) {
          io.to(`hospital:${item.hospital.id}`).emit('incoming-hospital-request', {
            id: req.id,
            status: 'advance_notice',
            ambulanceName: ambulances[socket.id]?.name || req.unitId || 'Unit',
            userLocation: req.userLocation,
            patientDetails: req.patientDetails,
            distanceKm: item.distanceKm,
            etaSeconds: item.etaSeconds,
            radiusKm: MAX_HOSPITAL_RADIUS_KM
          });
        }
        const recs = nearby20km.map(serializeHospitalRecommendation);
        const recPayload = { missionId: req.id, radiusKm: MAX_HOSPITAL_RADIUS_KM, top: recs, hospitals: recs };
        io.to(socket.id).emit('hospital:recommendations-updated', recPayload);
        io.to(`mission_${req.id}`).emit('hospital:recommendations-updated', recPayload);
      } catch (hospNoticeErr) {
        console.warn('[HOSPITAL ADVANCE NOTICE ERROR]', hospNoticeErr.message);
      }

      if (ambulances[socket.id]?.location) {
        const route = await getSmartRoute(ambulances[socket.id].location, req.userLocation);
        if (route) {
          req.routePath = route;
          io.to(req.userSocket).emit('route-update', { reqId: req.id, routePath: route });
          io.to(req.ambulanceSocket).emit('route-update', { reqId: req.id, routePath: route });
        }
        initializeCorridorForRoute(req.id, route || []).catch(err => console.error('[PREEMPTION INIT ERROR]', err));
      }

      clearHospitalMatchingInterval(req.id);
      hospitalMatchingIntervals[req.id] = startHospitalMatchingAgent(req.id, io, activeRequests);
    } else {
      if (!req.declinedAmbulanceIds) req.declinedAmbulanceIds = [];
      const unitKeys = [socket.id, ambulances[socket.id]?.unitId, ambulances[socket.id]?.vehicleNo, ambulances[socket.id]?.id].filter(Boolean);
      unitKeys.forEach(k => {
        if (!req.declinedAmbulanceIds.includes(k)) req.declinedAmbulanceIds.push(k);
      });
      console.log(`[DISPATCH] Ambulance declined request ${req.id}. Recorded declined IDs (${req.declinedAmbulanceIds.join(', ')}) for instant re-offer.`);
    }
  });

  socket.on('ambulance-cancel-assignment', async (data) => {
    const { reqId, reason } = data || {};
    const req = activeRequests[reqId];
    if (!req || req.status === 'completed' || req.status === 'cancelled') return;
    if (req.ambulanceSocket && req.ambulanceSocket !== socket.id) {
      return socket.emit('error-alert', { message: 'Unauthorized: You are not assigned to this mission.' });
    }

    const cancelledUnitId = req.unitId || ambulances[socket.id]?.unitId || 'EMS Unit';
    if (!req.cancelledAmbulanceIds) req.cancelledAmbulanceIds = [];
    if (!req.declinedAmbulanceIds) req.declinedAmbulanceIds = [];
    [socket.id, cancelledUnitId, req.ambulanceDbId, ambulances[socket.id]?.id].filter(Boolean).forEach(k => {
      if (!req.cancelledAmbulanceIds.includes(k)) req.cancelledAmbulanceIds.push(k);
      if (!req.declinedAmbulanceIds.includes(k)) req.declinedAmbulanceIds.push(k);
    });

    if (ambulances[socket.id]) {
      ambulances[socket.id].available = true;
    }
    socket.leave(`mission_${reqId}`);

    clearHospitalMatchingInterval(reqId);
    cleanupSimulation(reqId);

    req._ambulanceAcceptLock = false;
    req.status = 'pending_ambulance';
    req.ambulanceSocket = null;
    req.unitId = null;
    req.ambulanceDbId = null;
    req.routePath = null;
    req.arrivedAtUser = false;

    try {
      await Incident.update({ status: 'requested', ambulance_id: null }, { where: { id: reqId } });
    } catch (dbErr) {
      console.warn('[CANCEL ASSIGNMENT DB WARN]', dbErr.message);
    }

    const unassignPayload = {
      reqId,
      cancelledUnitId,
      reason: reason || 'Assigned ambulance cancelled — automatically finding next nearest verified unit within 10 km.'
    };
    if (req.userSocket) io.to(req.userSocket).emit('ambulance-unassigned', unassignPayload);
    io.to(`mission_${reqId}`).emit('ambulance-unassigned', unassignPayload);
    if (Array.isArray(req.offeredHospitals)) {
      req.offeredHospitals.forEach(hId => io.to(`hospital:${hId}`).emit('ambulance-unassigned', unassignPayload));
    }
    io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());

    if (req.userLocation) {
      const { dispatchTiered } = require('./services/dispatchAgent');
      dispatchTiered(reqId, req.userLocation.lat, req.userLocation.lng, io, ambulances, activeRequests)
        .catch(err => console.error('[RE-DISPATCH ERROR]', err.message));
    }
  });

  socket.on('ambulance-telemetry-update', (data) => {
    const { reqId, oxygenCapacityLiters } = data;
    if (oxygenCapacityLiters !== undefined && Number(oxygenCapacityLiters) < 50 && Number(oxygenCapacityLiters) > 0) {
      const warningPayload = {
        reqId,
        oxygenCapacityLiters: Number(oxygenCapacityLiters),
        message: `⚠️ CRITICAL OXYGEN LOW (${oxygenCapacityLiters}L). Request cylinder swap at Hospital Bay!`
      };
      socket.emit('ambulance-oxygen-warning', warningPayload);
      const req = activeRequests[reqId];
      if (req && req.hospitalId) {
        io.to(`hospital:${req.hospitalId}`).emit('hospital-oxygen-warning', warningPayload);
      }
    }
  });

  socket.on('ambulance:obd-telemetry', async (data) => {
    const { unitId, engineTemp, fuelLevel, batteryVoltage, faultCodes } = data;
    try {
      const { Ambulance } = require('./utils/db');
      const amb = await Ambulance.findOne({ where: { vehicleNo: unitId } });
      if (amb) {
        amb.engine_temp = parseFloat(engineTemp) || null;
        amb.fuel_level = parseFloat(fuelLevel) || null;
        amb.battery_voltage = parseFloat(batteryVoltage) || null;
        amb.diagnostic_fault_codes = JSON.stringify(faultCodes || []);
        await amb.save();

        io.to('admin_warroom').emit('warroom:obd-telemetry-update', {
          unitId,
          engineTemp,
          fuelLevel,
          batteryVoltage,
          faultCodes
        });
      }
    } catch (err) {
      console.error('[OBD-II TELEMETRY DB ERROR]', err.message);
    }
  });

  socket.on('request-hospital', async (data) => {
    console.log(`[SOCKET_LOG] request-hospital received for reqId: ${data.reqId}, broadcast: ${data.broadcast || false}, targetSocket: ${data.hospitalSocketId || 'none'}`);
    let req = activeRequests[data.reqId];
    if (!req) {
      req = { id: data.reqId, ambulanceSocket: socket.id };
      activeRequests[data.reqId] = req;
    }
    if (data.fieldReport) {
      req.fieldReport = data.fieldReport;
      req.status = 'admission_request';
    }
    if (data.incidentLocation) {
      req.incidentLocation = data.incidentLocation;
    }
    // Attach ambulance socket id to request
    req.ambulanceSocket = socket.id;

    const originLat = parseFloat(req.userLocation?.lat ?? req.incidentLocation?.lat ?? data.incidentLocation?.lat);
    const originLng = parseFloat(req.userLocation?.lng ?? req.incidentLocation?.lng ?? data.incidentLocation?.lng);
    const hasOrigin = Number.isFinite(originLat) && Number.isFinite(originLng) && !(originLat === 0 && originLng === 0);
    const MAX_HOSP_KM = parseFloat(process.env.MAX_HOSPITAL_RADIUS_KM) || 20;

    if (data.broadcast) {
      const candidateEntries = Object.keys(hospitals).map(sid => {
        const hosp = hospitals[sid];
        if (!hosp || hosp.is_active === false) return null;
        const hasBeds = hosp.availableICUBeds === undefined || hosp.availableICUBeds > 0;
        if (!hasBeds) return null;
        const hLat = parseFloat(hosp.lat ?? hosp.pos?.lat ?? hosp.location?.lat);
        const hLng = parseFloat(hosp.lng ?? hosp.pos?.lng ?? hosp.location?.lng);
        const distKm = (hasOrigin && Number.isFinite(hLat) && Number.isFinite(hLng))
          ? haversineDistance(originLat, originLng, hLat, hLng)
          : null;
        if (hasOrigin && (distKm === null || distKm > MAX_HOSP_KM)) return null;
        return { sid, hosp, distKm: distKm !== null ? Number(distKm.toFixed(2)) : null };
      }).filter(Boolean).sort((a, b) => (a.distKm ?? 999) - (b.distKm ?? 999));

      const seenIds = new Set();
      candidateEntries.forEach(({ hosp, distKm }) => {
        if (!hosp.id || seenIds.has(hosp.id)) return;
        seenIds.add(hosp.id);
        io.to(`hospital:${hosp.id}`).emit('incoming-hospital-request', {
          ...req,
          incidentLocation: req.incidentLocation,
          distanceKm: distKm,
          radiusKm: MAX_HOSP_KM
        });
      });

      if (hasOrigin) {
        try {
          const { broadcastToNearbyHospitals } = require('./services/hospitalMatchingAgent');
          await broadcastToNearbyHospitals(
            { id: req.id, pickup_lat: originLat, pickup_lng: originLng, userLocation: { lat: originLat, lng: originLng }, declinedHospitalIds: req.declinedHospitalIds || [] },
            io
          );
        } catch (hospErr) {
          console.warn('[REQUEST HOSPITAL AGENT WARN]', hospErr.message);
        }
      }
      console.log(`[SMART DIVERT] Scoped broadcast to ${seenIds.size} hospital(s) within ${MAX_HOSP_KM} km.`);
    } else if (data.hospitalSocketId) {
      const hospObj = hospitals[data.hospitalSocketId];
      const hospId = hospObj?.id || hospObj?.hospitalId || data.hospitalId;
      if (hospId) {
        io.to(`hospital:${hospId}`).emit('incoming-hospital-request', { ...req, incidentLocation: req.incidentLocation });
      } else {
        io.to(data.hospitalSocketId).emit('incoming-hospital-request', { ...req, incidentLocation: req.incidentLocation });
      }
    } else if (data.hospitalId) {
      io.to(`hospital:${data.hospitalId}`).emit('incoming-hospital-request', { ...req, incidentLocation: req.incidentLocation });
    }
  });


  socket.on('hospital-response', async (data) => {
    const { reqId } = data;
    const req = activeRequests[reqId];
    if (!req) return;

    const isAccepted = data.status === 'hospital_accepted';

    if (isAccepted && hospitals[socket.id]) {
      if (!req.acceptingHospitals) req.acceptingHospitals = [];
      const hospObj = hospitals[socket.id];
      if (hospObj && !req.acceptingHospitals.find(h => h.id === hospObj.id)) {
        req.acceptingHospitals.push({
          id: hospObj.id,
          name: hospObj.name,
          pos: hospObj.pos || { lat: hospObj.lat, lng: hospObj.lng },
          contactInfo: hospObj.contactInfo,
          socketId: socket.id,
          readyServices: data.readyServices,
          attendingDoctorName: data.attendingDoctorName || '',
          attendingDoctorSpecialty: data.attendingDoctorSpecialty || '',
          attendingTeamDetails: data.attendingTeamDetails || null
        });
      }

      // Sort accepting hospitals by distance (Coordination Agent logic)
      req.acceptingHospitals.sort((a, b) => {
        const distA = calcDist(req.userLocation, { lat: a.pos.lat, lng: a.pos.lng });
        const distB = calcDist(req.userLocation, { lat: b.pos.lat, lng: b.pos.lng });
        return distA - distB;
      });

      const primaryHosp = req.acceptingHospitals[0];
      req.hospitalId = primaryHosp.id;
      req.hospitalSocket = primaryHosp.socketId;
      req.readyServices = primaryHosp.readyServices;
      req.attendingDoctorName = primaryHosp.attendingDoctorName;
      req.attendingDoctorSpecialty = primaryHosp.attendingDoctorSpecialty;
      req.attendingTeamDetails = primaryHosp.attendingTeamDetails;
      
      req.assignedHospital = {
        id: primaryHosp.id,
        name: primaryHosp.name,
        lat: primaryHosp.pos.lat,
        lng: primaryHosp.pos.lng,
        contactInfo: primaryHosp.contactInfo,
        isOnline: true
      };
      req.hospitalConfirmedAt = Date.now();

      // ICU beds hold logic on closest accepting hospital
      try {
        const { Hospital, Incident } = require('./utils/db');
        const sequelize = Hospital.sequelize;
        await sequelize.transaction(async (t) => {
          const dbHosp = await Hospital.findByPk(primaryHosp.id, { transaction: t, lock: t.LOCK.UPDATE });
          if (dbHosp && dbHosp.icu_beds > 0 && req._heldBedHospitalId !== primaryHosp.id) {
            await dbHosp.decrement('icu_beds', { by: 1, transaction: t });
            req._heldBedHospitalId = primaryHosp.id;
            if (hospitals[primaryHosp.socketId] && hospitals[primaryHosp.socketId].inventory) {
              hospitals[primaryHosp.socketId].inventory.beds = dbHosp.icu_beds - 1;
            }
          }
          await Incident.update({
            hospital_id: primaryHosp.id,
            status: 'hospital_accepted',
            attending_doctor_name: primaryHosp.attendingDoctorName || null,
            attending_doctor_specialty: primaryHosp.attendingDoctorSpecialty || null,
            attending_team_details: primaryHosp.attendingTeamDetails || null
          }, {
            where: { id: req.id },
            transaction: t
          });
        });
      } catch (err) {
        console.error('[DB COORDINATION ERROR]', err.message);
      }

      req.status = 'hospital_accepted';
      socket.join(`mission_${req.id}`);

      // Calculate path to primary hospital
      const amb = virtualAmbulances[req.unitId] || ambulances[req.ambulanceSocket];
      const startLoc = (amb && amb.location) || req.userLocation || req.incidentLocation;
      const hospLoc = primaryHosp.pos;

      if (startLoc && hospLoc) {
        try {
          const route = await getSmartRoute(startLoc, hospLoc);
          if (route) {
            req.routePath = route;
            io.to(`mission_${req.id}`).emit('route-update', { reqId: req.id, routePath: route, from: 'incident', to: 'hospital' });
          }
        } catch (err) {
          console.warn(`[ROUTE ERROR] Failed to fetch OSRM route: ${err.message}`);
        }
      }

      // Populate next 2 nearest as waitingList
      req.waitingList = req.acceptingHospitals.slice(1, 3).map(h => ({
        id: h.id,
        name: h.name,
        lat: h.pos.lat,
        lng: h.pos.lng,
        contactInfo: h.contactInfo
      }));

      io.to(`mission_${req.id}`).emit('mission-coordination-update', {
        assignedHospital: req.assignedHospital,
        waitingList: req.waitingList
      });

      if (hospitals[socket.id]) {
        hospitals[socket.id].isBusy = true;
      }
      io.to('admin_warroom').to('global_hospitals').emit('hospitals-update', hospitals);
      io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());

      // FCM notifications
      if (req.userSocketId) {
        const { User } = require('./utils/db');
        User.findByPk(req.userSocketId).then(user => {
          if (user && user.fcm_token) {
            sendPushNotification(user.fcm_token, 'Hospital Assigned', `Assigned nearest hospital: ${primaryHosp.name}`, { reqId });
          }
        }).catch(err => console.error('[PUSH ERROR]', err.message));
      }

      io.to(req.userSocket).emit('hospital-request-response', { ...req, hospitalSocket: req.hospitalSocket });
      if (req.ambulanceSocket) io.to(req.ambulanceSocket).emit('hospital-request-response', { ...req, hospitalSocket: req.hospitalSocket });
      const hospConnPayload = {
        reqId: req.id,
        stage: 'HOSPITAL_CONNECTED',
        hospital: req.assignedHospital,
        waitingList: req.waitingList || [],
        clinicalGuidance: req.clinicalGuidance || [],
        timestamp: Date.now()
      };
      io.to(`mission_${req.id}`).emit('connection-confirmed', hospConnPayload);
      if (Array.isArray(req.offeredHospitals) && req.offeredHospitals.length > 0) {
        req.offeredHospitals.forEach(hId => {
          io.to(`hospital:${hId}`).emit('hospital-request-taken', { reqId: req.id, acceptedBy: socket.id, primaryHospitalId: primaryHosp.id });
        });
      }
      io.to('global_hospitals').emit('hospital-request-taken', { reqId: req.id, acceptedBy: socket.id, primaryHospitalId: primaryHosp.id });
    } else if (data.status === 'hospital_rejected' && hospitals[socket.id]) {
      const rejectedId = hospitals[socket.id].id || hospitals[socket.id].hospitalId;
      if (!req.declinedHospitalIds) req.declinedHospitalIds = [];
      if (rejectedId && !req.declinedHospitalIds.includes(rejectedId)) {
        req.declinedHospitalIds.push(rejectedId);
      }
      if (Array.isArray(req.acceptingHospitals)) {
        req.acceptingHospitals = req.acceptingHospitals.filter(h => String(h.id) !== String(rejectedId));
      }
      if (String(req.hospitalId) === String(rejectedId)) {
        hospitals[socket.id].isBusy = false;
        req.hospitalId = null;
        req.hospitalSocket = null;
        req.assignedHospital = null;
        req.status = 'pending_hospital';
      }
      try {
        const { rankHospitals, serializeHospitalRecommendation, MAX_HOSPITAL_RADIUS_KM } = require('./services/hospitalMatchingAgent');
        const origin = req.ambulanceLocation || req.userLocation;
        if (origin?.lat && origin?.lng) {
          const ranked = await rankHospitals(origin.lat, origin.lng, { excludeHospitalIds: req.declinedHospitalIds });
          const recs = ranked.map(serializeHospitalRecommendation);
          io.to(`mission_${req.id}`).emit('hospital:recommendations-updated', {
            missionId: req.id,
            radiusKm: MAX_HOSPITAL_RADIUS_KM,
            top: recs,
            hospitals: recs
          });
        }
      } catch (recErr) {
        console.warn('[HOSPITAL REJECT RECOMMENDATION WARN]', recErr.message);
      }
    }
  });

  async function executeHospitalReroute(socket, payload = {}) {
    const reqId = payload.reqId;
    const newHospitalId = payload.newHospitalId || payload.targetHospitalId || payload.hospitalId;
    const req = activeRequests[reqId];
    if (!req || !newHospitalId) return;

    const oldHospName = payload.oldHospitalName || req.assignedHospital?.name || 'Previous Hospital';
    const oldHospId = req.hospitalId;

    if (String(oldHospId) === String(newHospitalId)) return;

    const { Hospital, Incident } = require('./utils/db');
    let targetDbHosp = null;
    try {
      targetDbHosp = await Hospital.findByPk(newHospitalId);
    } catch (e) {
      console.warn('[REROUTE DB LOOKUP WARN]', e.message);
    }

    const newHospSocketId = Object.keys(hospitals).find(
      sid => String(hospitals[sid].id) === String(newHospitalId) || String(hospitals[sid].hospitalId) === String(newHospitalId)
    ) || null;
    const liveNewHosp = newHospSocketId ? hospitals[newHospSocketId] : null;
    if (!targetDbHosp && !liveNewHosp) return;

    // 1. Free old hospital & safely release any held bed
    if (req._heldBedHospitalId && String(req._heldBedHospitalId) === String(oldHospId)) {
      try {
        await Hospital.increment('icu_beds', { by: 1, where: { id: oldHospId } });
      } catch (e) {}
      req._heldBedHospitalId = null;
    }
    if (req.hospitalSocket && hospitals[req.hospitalSocket]) {
      const oldHospSocket = io.sockets.sockets.get(req.hospitalSocket);
      if (oldHospSocket) oldHospSocket.leave(`mission_${reqId}`);
      hospitals[req.hospitalSocket].isBusy = false;
      const oldSocketHospId = hospitals[req.hospitalSocket]?.id || oldHospId;
      if (oldSocketHospId) {
        io.to(`hospital:${oldSocketHospId}`).emit('mission-completed', { reqId, reason: 'rerouted' });
      } else {
        io.to(req.hospitalSocket).emit('mission-completed', { reqId, reason: 'rerouted' });
      }
    } else if (oldHospId) {
      io.to(`hospital:${oldHospId}`).emit('mission-completed', { reqId, reason: 'rerouted' });
    }

    if (activeSimulations[reqId]) {
      clearInterval(activeSimulations[reqId].interval);
      delete activeSimulations[reqId];
    }

    const newLat = parseFloat(targetDbHosp?.lat ?? liveNewHosp?.lat ?? liveNewHosp?.pos?.lat);
    const newLng = parseFloat(targetDbHosp?.lng ?? liveNewHosp?.lng ?? liveNewHosp?.pos?.lng);
    const newName = targetDbHosp?.name || liveNewHosp?.name || 'Rerouted Hospital';
    const newContact = targetDbHosp?.contact_number || liveNewHosp?.contactInfo || '';

    // 2. Build cumulative mid-journey handover snapshot so new hospital receives prior journey details
    const cumulativeHandover = {
      reroutedFrom: oldHospName,
      reroutedFromId: oldHospId || null,
      reroutedAt: new Date().toISOString(),
      reason: payload.reason || 'Paramedic initiated mid-journey hospital reroute',
      patientDetails: req.patientDetails || {},
      latestVitals: (Array.isArray(req.vitalsHistory) && req.vitalsHistory.length > 0)
        ? req.vitalsHistory[req.vitalsHistory.length - 1]
        : (req.fieldReport?.vitals || null),
      vitalsHistory: Array.isArray(req.vitalsHistory) ? req.vitalsHistory.slice(-20) : [],
      news2Score: req.news2Score ?? req.fieldReport?.news2Score ?? null,
      clinicalNotes: Array.isArray(req.incidentNotes) ? req.incidentNotes : [],
      checklist: req.checklist || {},
      fieldReport: req.fieldReport || null
    };
    req.cumulativeHandover = cumulativeHandover;
    req.previousReports = [...(req.previousReports || []), cumulativeHandover];

    const oldPrimarySnapshot = req.assignedHospital ? { ...req.assignedHospital } : null;
    req.hospitalId = newHospitalId;
    req.hospitalSocket = newHospSocketId;
    req.assignedHospital = {
      id: newHospitalId,
      name: newName,
      lat: newLat,
      lng: newLng,
      contactInfo: newContact,
      isOnline: !!newHospSocketId
    };
    req.waitingList = [
      ...(req.waitingList || []).filter(h => String(h.id) !== String(newHospitalId)),
      ...(oldPrimarySnapshot ? [oldPrimarySnapshot] : [])
    ].slice(0, 3);
    req.routeVersion = (req.routeVersion || 1) + 1;

    // 3. Recalculate real route from current ambulance coordinates to new hospital
    const ambObj = virtualAmbulances[req.unitId] || ambulances[req.ambulanceSocket];
    const startLoc = req.location || (ambObj && ambObj.location) || req.userLocation || req.incidentLocation;
    if (startLoc?.lat && startLoc?.lng && Number.isFinite(newLat) && Number.isFinite(newLng)) {
      try {
        const { getRealRoute } = require('./services/routing');
        const routeData = await getRealRoute(startLoc.lat, startLoc.lng, newLat, newLng);
        if (routeData?.geometry?.coordinates) {
          req.routePath = routeData.geometry.coordinates.map(c => ({ lat: c[1], lng: c[0] }));
          req.corridor_junctions = routeData.steps;
          const { initializeCorridorForRoute } = require('./utils/emergencyCorridor');
          initializeCorridorForRoute(reqId, req.routePath, req.routeVersion).catch(() => {});
        } else {
          const fallbackRoute = await getSmartRoute(startLoc, { lat: newLat, lng: newLng });
          if (fallbackRoute) req.routePath = fallbackRoute;
        }
      } catch (routeErr) {
        console.warn('[REROUTE ROUTE CALC WARN]', routeErr.message);
      }
    }

    try {
      await Incident.update(
        { hospital_id: newHospitalId, route_version: req.routeVersion },
        { where: { id: reqId } }
      );
    } catch (dbErr) {
      console.warn('[REROUTE DB UPDATE WARN]', dbErr.message);
    }

    if (newHospSocketId) {
      const newHospSocket = io.sockets.sockets.get(newHospSocketId);
      if (newHospSocket) newHospSocket.join(`mission_${reqId}`);
      hospitals[newHospSocketId].isBusy = true;
    }

    const incomingPayload = {
      ...req,
      status: 'admission_request',
      oldHospitalName: oldHospName,
      newHospitalId,
      newHospitalName: newName,
      cumulativeHandover,
      previousReports: req.previousReports
    };
    io.to(`hospital:${newHospitalId}`).emit('incoming-hospital-request', incomingPayload);
    io.to(`hospital:${newHospitalId}`).emit('reroute-hospital', incomingPayload);
    if (newHospSocketId) {
      io.to(newHospSocketId).emit('incoming-hospital-request', incomingPayload);
      io.to(newHospSocketId).emit('reroute-hospital', incomingPayload);
    }

    if (req.routePath) {
      io.to(`mission_${reqId}`).emit('route-update', {
        reqId,
        routePath: req.routePath,
        hospitalId: newHospitalId,
        from: 'ambulance',
        to: 'hospital'
      });
    }
    io.to(`mission_${reqId}`).emit('mission-coordination-update', {
      reqId,
      assignedHospital: req.assignedHospital,
      waitingList: req.waitingList,
      cumulativeHandover
    });
    io.to(`mission_${reqId}`).emit('hospital:switch-confirmed', {
      reqId,
      hospital: req.assignedHospital,
      routeVersion: req.routeVersion,
      routePath: req.routePath,
      cumulativeHandover
    });
    io.to('admin_warroom').to('global_hospitals').emit('hospitals-update', hospitals);
  }

  socket.on('reroute-hospital', (data) => executeHospitalReroute(socket, data));
  socket.on('paramedic-request-reroute', (data) => executeHospitalReroute(socket, data));
  socket.on('ambulance-manual-redirect', (data) => executeHospitalReroute(socket, data));

  socket.on('reassign-ambulance', async (data) => {
    const { reqId, newAmbulanceId } = data;
    const req = activeRequests[reqId];
    if (!req) return;

    console.log(`[ADMIN ACTION] Reassigning ambulance for request ${reqId} to ${newAmbulanceId}`);

    // Free the old ambulance if it exists
    if (req.ambulanceSocket && ambulances[req.ambulanceSocket]) {
      ambulances[req.ambulanceSocket].available = true;
      const oldAmbSocket = io.sockets.sockets.get(req.ambulanceSocket);
      if (oldAmbSocket) oldAmbSocket.leave(`mission_${reqId}`);
      io.to(req.ambulanceSocket).emit('mission-completed', { reqId, reason: 'reassigned' });
    }

    // Clear old transport simulation if active (Fixes Rerouting Simulation bug)
    if (activeSimulations[reqId]) {
      clearInterval(activeSimulations[reqId].interval);
      delete activeSimulations[reqId];
    }

    // Resolve the new ambulance socket ID
    let newSocketId = ambulances[newAmbulanceId] ? newAmbulanceId : Object.keys(ambulances).find(sid => ambulances[sid].unitId === newAmbulanceId);

    req.unitId = ambulances[newSocketId]?.unitId || newAmbulanceId;
    req.ambulanceSocket = newSocketId || null;
    req.status = 'ambulance_accepted';

    if (newSocketId) {
      const newSocket = io.sockets.sockets.get(newSocketId);
      if (newSocket) newSocket.join(`mission_${reqId}`);
      ambulances[newSocketId].available = false;
      
      // Notify the new ambulance driver
      io.to(newSocketId).emit('incoming-ambulance-request', req);
      io.to(newSocketId).emit('rejoin-mission', req);

      // Recalculate OSRM Route starting from the new ambulance's position to the user
      const startLoc = ambulances[newSocketId].location;
      const destLoc = req.userLocation || req.incidentLocation;
      if (startLoc && destLoc) {
        try {
          const route = await getSmartRoute(startLoc, destLoc);
          if (route) {
            req.routePath = route;
            io.to(`mission_${req.id}`).emit('route-update', { reqId: req.id, routePath: route });
          }
        } catch (err) {
          console.warn(`[SERVER] Failed to calculate route for reassigned ambulance: ${err.message}`);
        }
      }
    }

    io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());
    routeToMission(socket, 'reassign-ambulance', req);
    syncMissionToDB(reqId);
  });

  socket.on('force-close-mission', async (data) => {
    const { reqId, reason, operatorName } = data;
    const req = activeRequests[reqId];
    if (!req) return;

    const finalReason = reason || 'Terminated by administrative command override.';
    console.log(`[ADMIN OVERRIDE] Force-closing mission ${reqId}. Reason: ${finalReason}`);

    try {
      if (dbWriteTimers[reqId]) {
        clearTimeout(dbWriteTimers[reqId]);
        delete dbWriteTimers[reqId];
      }

      await Incident.update({
        status: 'cancelled',
        notes: `[FORCE CLOSE BY ${operatorName || 'ADMIN'}] ${finalReason}`
      }, {
        where: { id: reqId }
      });

      await logAudit(
        'MISSION_FORCE_CLOSE',
        `Incident force-closed by admin. Reason: ${finalReason}`,
        { reqId, reason: finalReason, operator: operatorName || 'Admin' },
        'WARNING',
        null,
        socket.handshake.address
      );
    } catch (err) {
      console.error('[DB ERROR] Force close persist failed:', err);
    }

    io.to(`mission_${reqId}`).emit('mission-completed', { reqId, reason: 'force_closed', notes: finalReason });
    io.emit('hospital-request-taken', { reqId, acceptedBy: 'FORCE_CLOSED' });

    cleanupSimulation(reqId);

    if (req.ambulanceSocket && ambulances[req.ambulanceSocket]) {
      ambulances[req.ambulanceSocket].available = true;
    }
    if (req.hospitalSocket && hospitals[req.hospitalSocket]) {
      hospitals[req.hospitalSocket].isBusy = false;
      hospitals[req.hospitalSocket].activeMissionsCount = Math.max(0, (hospitals[req.hospitalSocket].activeMissionsCount || 1) - 1);
    }

    io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());
    io.to('admin_warroom').to('global_hospitals').emit('hospitals-update', hospitals);

    delete activeRequests[reqId];
  });

  socket.on('complete-mission', async (data) => {
    const { reqId } = data;
    const req = activeRequests[reqId];
    if (req) {
      req.status = 'completed';
      clearHospitalMatchingInterval(reqId);
      console.log(`[FINALIZE] Mission ${reqId} completed.`);
      
      // Calculate and log response time analytics
      const timeToAccept = req.acceptedAt ? (req.acceptedAt - req.createdAt) / 1000 : null;
      const timeToHospitalConfirm = req.hospitalConfirmedAt ? (req.hospitalConfirmedAt - req.createdAt) / 1000 : null;
      
      logAudit(
        'MISSION_ANALYTICS',
        `Mission finalized. Time-to-accept: ${timeToAccept || 'N/A'}s, Time-to-hospital-confirm: ${timeToHospitalConfirm || 'N/A'}s`,
        { reqId, timeToAccept, timeToHospitalConfirm },
        'INFO',
        null,
        socket.handshake.address
      ).catch(err => console.error('[ANALYTICS LOG ERROR]', err.message));

      try {
        if (dbWriteTimers[reqId]) {
          clearTimeout(dbWriteTimers[reqId]);
          delete dbWriteTimers[reqId];
        }
        let patientId = req.patientDetails?.id || req.fieldReport?.patientId || null;
        if (!isUUID(patientId)) patientId = null;

        let paramedicId = req.paramedicId || null;
        if (!isUUID(paramedicId)) paramedicId = null;

        let hospitalId = req.hospitalId || null;
        if (!isUUID(hospitalId)) hospitalId = null;

        const pickup_lat = req.userLocation?.lat || req.incidentLocation?.lat || null;
        const pickup_lng = req.userLocation?.lng || req.incidentLocation?.lng || null;
        const pickup_address = req.patientDetails?.address || req.pickup_address || '';
        const news2_score = req.news2Score || 0;
        const vitals_log = req.vitalsHistory || [];
        const gps_log = req.gps_log || req.gpsHistory || [];
        const notes = req.fieldNotes || req.notes || '';

        await Incident.upsert({
          id: req.id || reqId,
          patient_id: patientId,
          ambulance_id: req.unitId || req.ambulanceSocket || null,
          paramedic_id: paramedicId,
          hospital_id: hospitalId,
          status: 'completed',
          pickup_lat: pickup_lat,
          pickup_lng: pickup_lng,
          pickup_address: pickup_address,
          news2_score: news2_score,
          vitals_log: vitals_log,
          gps_log: gps_log,
          notes: notes,
          payment_status: req.payment_status || 'pending',
          razorpay_order_id: req.razorpay_order_id || null
        });
      } catch (err) {
        console.error('[DB ERROR] Failed to update mission status on complete:', err);
      }
      // Notify hospital and user
      if (req.hospitalId) {
        io.to(`hospital:${req.hospitalId}`).emit('mission-completed', { reqId });
      } else if (req.hospitalSocket) {
        io.to(req.hospitalSocket).emit('mission-completed', { reqId });
        if (req.hospitalSocket && hospitals[req.hospitalSocket]) {
          hospitals[req.hospitalSocket].activeMissionsCount = Math.max(0, (hospitals[req.hospitalSocket].activeMissionsCount || 1) - 1);
          hospitals[req.hospitalSocket].isBusy = hospitals[req.hospitalSocket].activeMissionsCount > 0;
          io.to('admin_warroom').to('global_hospitals').emit('hospitals-update', hospitals);
        }
      }
      if (req.userSocket) io.to(req.userSocket).emit('mission-completed', { reqId });

      clearHospitalMatchingInterval(reqId);
      cleanupSimulation(reqId);

      delete activeRequests[reqId];
    }
    // Set ambulance back to available
    if (ambulances[socket.id]) {
      ambulances[socket.id].available = true;
      io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());
    }
  });

  socket.on('reject-resume-mission', async (data) => {
    const { reqId } = data;
    const req = activeRequests[reqId];
    if (req) {
      console.log(`[RECOVERY] Mission ${reqId} rejected. Aborting/cancelling mission.`);
      try {
        if (dbWriteTimers[reqId]) {
          clearTimeout(dbWriteTimers[reqId]);
          delete dbWriteTimers[reqId];
        }
        await Incident.update({ status: 'cancelled' }, { where: { id: reqId } });
      } catch (err) {
        console.error('[DB ERROR] Failed to update mission status on reject-resume:', err);
      }
      io.to(`mission_${reqId}`).emit('mission-completed', { reqId, reason: 'rejected_by_recovery' });

      cleanupSimulation(reqId);

      if (req.ambulanceSocket && ambulances[req.ambulanceSocket]) {
        ambulances[req.ambulanceSocket].available = true;
      }
      delete activeRequests[reqId];
      io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());
      io.to('admin_warroom').to('global_hospitals').emit('hospitals-update', hospitals);
    }
  });

  socket.on('get-mission-data', (reqId) => {
    const req = activeRequests[reqId];
    if (req) {
      console.log(`[RECOVERY] Manual request for mission ${reqId} from ${socket.id}`);

      // Update socket mapping if needed
      if (role === 'ambulance') req.ambulanceSocket = socket.id;
      if (role === 'hospital') req.hospitalSocket = socket.id;
      if (role === 'user') req.userSocket = socket.id;

      socket.join(`mission_${reqId}`);
      socket.emit('rejoin-mission', req);
    } else {
      socket.emit('error', { message: 'MISSION_NOT_FOUND', id: reqId });
    }
  });

  // MCI Sockets
  socket.on('mass-casualty-declare', (data) => {
    const eventId = 'MCI-' + Date.now();
    const mciEvent = {
      id: eventId,
      eventType: data.eventType,
      location: data.location || { lat: 12.9716, lng: 77.5946 },
      estimatedVictims: parseInt(data.estimatedVictims, 10) || 5,
      description: data.description || '',
      casualties: [],
      resourceRequests: [],
      timestamp: new Date().toISOString(),
      status: 'active'
    };
    activeMciEvents[eventId] = mciEvent;
    disasterModeActive = true;

    io.to('warroom').to('hospitals').emit('mass-casualty-declared', mciEvent);
    console.log(`[MCI DECLARE] Mass Casualty declared: ${mciEvent.eventType} (${eventId})`);
  });

  socket.on('mass-casualty-broadcast', async (data) => {
    const { message } = data;
    if (!message) return;
    
    // 1. Broadcast real-time websocket packet
    io.emit('emergency-broadcast-alert', { message });
    console.log(`[MCI BROADCAST] Socket alert broadcasted: "${message}"`);

    // 2. Cascade Twilio SMS alerts to all active emergency responders
    try {
      const { User } = require('./utils/db');
      const { Op } = require('sequelize');
      const responders = await User.findAll({
        where: {
          role: { [Op.in]: ['paramedic', 'hospital_admin'] },
          is_active: true
        }
      });

      const whatsappService = require('./utils/whatsapp');
      for (const responder of responders) {
        if (responder.mobile) {
          try {
            await whatsappService.sendSMS(
              responder.mobile,
              `🚨 RescueLink EMERGENCY BROADCAST: ${message}`
            );
          } catch (smsErr) {
            console.error(`[BROADCAST SMS FAILED] to ${responder.mobile}:`, smsErr.message);
          }
        }
      }
    } catch (err) {
      console.error('[BROADCAST CASCADE ERROR]', err.message);
    }
  });

  socket.on('mci-triage-update', (data) => {
    const { mciId, casualtyName, tag, symptoms, vitals } = data;
    const mci = activeMciEvents[mciId];
    if (mci) {
      const casualty = {
        id: 'CAS-' + Date.now(),
        casualtyName: casualtyName || 'Unknown Victim',
        tag: tag || 'GREEN',
        symptoms: symptoms || '',
        vitals: vitals || {},
        timestamp: new Date().toISOString()
      };
      mci.casualties.push(casualty);
      io.to('warroom').to('hospitals').emit('mass-casualty-update', mci);
      console.log(`[MCI TRIAGE] Casualty triaged: ${casualty.casualtyName} -> [${casualty.tag}]`);
    }
  });

  socket.on('mci-resource-request', (data) => {
    const { mciId, resourceType, quantity, sector, urgency } = data;
    const mci = activeMciEvents[mciId];
    if (mci) {
      const req = {
        id: require('crypto').randomUUID(),
        resourceType,
        quantity: parseInt(quantity, 10) || 1,
        sector: sector || 'Alpha',
        urgency: urgency || 'HIGH',
        status: 'pending',
        timestamp: new Date().toISOString()
      };
      mci.resourceRequests.push(req);
      io.to('warroom').to('hospitals').emit('mass-casualty-update', mci);
      console.log(`[MCI RESOURCE] Resource request: ${req.resourceType} (Qty: ${req.quantity})`);
    }
  });

  // End of core mission events


  // ── Reroute Hospital (ambulance switches destination) ───────────────────

  // ── Disconnect ─────────────────────────────────────────────────────────────
  socket.on('disconnect', async () => {

    if (role === 'user') connectedRoles.user = Math.max(0, connectedRoles.user - 1);

    if (role === 'ambulance') {
      connectedRoles.ambulance = Math.max(0, connectedRoles.ambulance - 1);

      // FIX C3: Kill zombie WebRTC feeds when ambulance disconnects unexpectedly.
      // Without this, hospital doctors stare at a frozen video frame indefinitely.
      Object.values(activeRequests).forEach(req => {
        if (req.ambulanceSocket === socket.id && req.hospitalSocket) {
          console.log(`[WEBRTC CLEANUP] Ambulance ${socket.id} disconnected — sending synthetic hangup to hospital.`);
          io.to(req.hospitalSocket).emit('webrtc-hangup', { reqId: req.id, reason: 'ambulance_disconnected' });
        }

        // Notify user & reassign if assigned ambulance drops out before completion
        if (req.ambulanceSocket === socket.id && req.status !== 'completed' && req.status !== 'cancelled') {
          console.log(`[HANDOVER] Ambulance disconnected! Unassigning and re-dispatching req ${req.id}`);
          const droppedUnit = req.unitId || ambulances[socket.id]?.unitId;
          if (!req.cancelledAmbulanceIds) req.cancelledAmbulanceIds = [];
          [socket.id, droppedUnit, ambulances[socket.id]?.id].filter(Boolean).forEach(k => {
            if (!req.cancelledAmbulanceIds.includes(k)) req.cancelledAmbulanceIds.push(k);
          });
          clearHospitalMatchingInterval(req.id);
          cleanupSimulation(req.id);
          req._ambulanceAcceptLock = false;
          req.status = 'pending_ambulance';
          req.ambulanceSocket = null;
          req.unitId = null;
          req.routePath = null;
          req.arrivedAtUser = false;

          const dropPayload = {
            reqId: req.id,
            cancelledUnitId: droppedUnit,
            reason: 'Assigned ambulance disconnected unexpectedly — reassigning next nearest unit within 10 km.'
          };
          if (req.userSocket) io.to(req.userSocket).emit('ambulance-unassigned', dropPayload);
          io.to(`mission_${req.id}`).emit('ambulance-unassigned', dropPayload);
          if (req.userLocation) {
            const { dispatchTiered } = require('./services/dispatchAgent');
            dispatchTiered(req.id, req.userLocation.lat, req.userLocation.lng, io, ambulances, activeRequests)
              .catch(err => console.error('[DISCONNECT REDISPATCH ERROR]', err.message));
          }
        }
      });

      const disconnectedAmbId = ambulances[socket.id]?.unitId || ambulances[socket.id]?.vehicleNo;
      const disconnectedAmbDbId = ambulances[socket.id]?.id;
      delete ambulances[socket.id];
      // Restore registry placeholder ONLY with real DB coordinates & APPROVED/VERIFIED status
      try {
        const { Ambulance: AmbMod } = require('./utils/db');
        const dbAmb = disconnectedAmbDbId
          ? await AmbMod.findByPk(disconnectedAmbDbId)
          : await AmbMod.findOne({ where: { vehicleNo: disconnectedAmbId } });
        const dbLat = dbAmb ? parseFloat(dbAmb.latitude) : NaN;
        const dbLng = dbAmb ? parseFloat(dbAmb.longitude) : NaN;
        const dbVerified = dbAmb && dbAmb.is_active && ['APPROVED', 'VERIFIED'].includes(String(dbAmb.verification_status || '').toUpperCase());
        if (dbVerified && Number.isFinite(dbLat) && Number.isFinite(dbLng)) {
          ambulances[`registry_amb_${dbAmb.id}`] = {
            id: dbAmb.id,
            unitId: dbAmb.vehicleNo || dbAmb.id, vehicleNo: dbAmb.vehicleNo,
            driverName: dbAmb.driverName || dbAmb.name, type: dbAmb.type || 'BLS',
            location: { lat: dbLat, lng: dbLng },
            available: true, isOnline: false, _isRegistryEntry: true,
            socketId: `registry_amb_${dbAmb.id}`
          };
        }
      } catch (ambRestoreErr) {
        console.error('[DISCONNECT] Failed to restore ambulance registry entry:', ambRestoreErr.message);
      }
      io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());
    }


    if (role === 'hospital') {
      connectedRoles.hospital = Math.max(0, connectedRoles.hospital - 1);

      // FIX C3 (mirror): Kill zombie WebRTC feeds on hospital disconnect too
      Object.values(activeRequests).forEach(req => {
        if (req.hospitalSocket === socket.id && req.ambulanceSocket) {
          io.to(req.ambulanceSocket).emit('webrtc-hangup', { reqId: req.id, reason: 'hospital_disconnected' });
        }
      });

      // --- GRACEFUL HANDOVER LOGIC ---
      Object.values(activeRequests).forEach(req => {
        if (req.hospitalSocket === socket.id && req.status !== 'completed' && req.status !== 'cancelled') {
          console.log(`[HANDOVER] Hospital dropped off! Re-broadcasting request ${req.id}`);
          req.status = 'advance_notice';
          req.hospitalSocket = null;
          req._acceptLock = false; // FIX C2: Release atomic lock so another hospital can accept

          if (activeSimulations[req.id]) {
            clearInterval(activeSimulations[req.id].interval);
            delete activeSimulations[req.id];
            const amb = virtualAmbulances[req.unitId];
            if (amb) {
              amb.location = req.userLocation;
            }
          }

          io.to(`mission_${req.id}`).emit('hospital-disconnected', { reqId: req.id });
          if (Array.isArray(req.offeredHospitals) && req.offeredHospitals.length > 0) {
            req.offeredHospitals.forEach(hId => {
              io.to(`hospital:${hId}`).emit('incoming-hospital-request', { ...req });
            });
          }
        }
      });

      const disconnectedHospitalId = hospitals[socket.id]?.id || hospitals[socket.id]?.hospitalId;
      delete hospitals[socket.id];

      // Restore registry entry for this hospital so it stays visible in dashboards
      if (disconnectedHospitalId) {
        try {
          const { Hospital: HospMod } = require('./utils/db');
          const dbH = await HospMod.findByPk(disconnectedHospitalId);
          if (dbH && dbH.is_active) {
            hospitals[`registry_${disconnectedHospitalId}`] = {
              id: dbH.id, hospitalId: dbH.id, name: dbH.name,
              lat: dbH.lat, lng: dbH.lng, pos: { lat: dbH.lat, lng: dbH.lng },
              location: { lat: dbH.lat, lng: dbH.lng },
              contactInfo: dbH.contact_number, total_beds: dbH.total_beds,
              icu_beds: dbH.icu_beds, ventilators: dbH.ventilators,
              isOnline: false, _isRegistryEntry: true, socketId: `registry_${dbH.id}`
            };
          }
        } catch (restoreErr) {
          console.error('[DISCONNECT] Failed to restore hospital registry entry:', restoreErr.message);
        }
      }
      io.to('admin_warroom').to('global_hospitals').emit('hospitals-update', hospitals);
    }

    io.to('warroom').emit('roles-update', connectedRoles);
    console.log(`[DISCONNECT] ${role.toUpperCase()} disconnected — ${socket.id}`);
  });
});

// ─── AI EMERGENCY COPILOT ENDPOINT ─────────────────────────────────────────────────
let geminiAI = null;
try {
  const { GoogleGenerativeAI } = require('@google/generative-ai');
  if (process.env.GEMINI_API_KEY) {
    geminiAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    console.log('[AI COPILOT] Gemini AI Engine Initialized.');
  }
} catch (e) { console.warn('[AI COPILOT] Gemini not available, using fallback'); }

async function analyzeSymptoms(text) {
  if (geminiAI) {
    try {
      const model = geminiAI.getGenerativeModel({ model: 'gemini-pro' });
      const prompt = `You are an emergency medical triage AI. Analyze these symptoms and respond ONLY in JSON format:
Symptoms: "${text}"
Respond with: {"detectedCondition": "string", "severity": "CRITICAL|HIGH|MEDIUM|LOW", "suggestedAmbulanceType": "ALS|BLS", "suggestedHospitalType": "Cardiac Center|Trauma Center|General Hospital|Neurology Center", "immediateActions": ["action1","action2"], "urgentMessage": "string", "triageColor": "RED|YELLOW|GREEN", "estimatedTimeToDeterioration": "string"}`;
      const result = await model.generateContent(prompt);
      const responseText = result.response.text().trim();
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      if (jsonMatch) return JSON.parse(jsonMatch[0]);
    } catch (e) { console.warn('[AI] Gemini error, using fallback:', e.message); }
  }
  // Keyword fallback triage engine
  const lower = text.toLowerCase();
  let condition = 'General Emergency', severity = 'MEDIUM', ambType = 'BLS', hospType = 'General Hospital', color = 'YELLOW';
  const actions = ['Call 108 immediately', 'Keep patient calm', 'Monitor breathing'];
  if (lower.includes('chest pain') || lower.includes('heart') || lower.includes('cardiac') || lower.includes('sweating')) {
    condition = 'Possible Cardiac Emergency'; severity = 'CRITICAL'; ambType = 'ALS'; hospType = 'Cardiac Center'; color = 'RED';
    actions.unshift('Loosen clothing', 'Chew 325mg aspirin if not allergic');
  } else if (lower.includes('stroke') || lower.includes('face droop') || lower.includes('arm weak') || lower.includes('slurred')) {
    condition = 'Possible Stroke (FAST Positive)'; severity = 'CRITICAL'; ambType = 'ALS'; hospType = 'Neurology Center'; color = 'RED';
    actions.unshift('Do NOT give food/water', 'Note time symptoms started');
  } else if (lower.includes('bleed') || lower.includes('accident') || lower.includes('trauma') || lower.includes('crash')) {
    condition = 'Trauma / Hemorrhage'; severity = 'HIGH'; ambType = 'ALS'; hospType = 'Trauma Center'; color = 'RED';
    actions.unshift('Apply direct pressure to wounds', 'Do not remove embedded objects');
  } else if (lower.includes('breath') || lower.includes('chok') || lower.includes('asthma')) {
    condition = 'Respiratory Distress'; severity = 'HIGH'; ambType = 'ALS'; hospType = 'General Hospital'; color = 'YELLOW';
    actions.unshift('Sit patient upright', 'Use inhaler if available');
  } else if (lower.includes('unconscious') || lower.includes('not breathing') || lower.includes('no pulse')) {
    condition = 'Cardiac Arrest / Unconscious'; severity = 'CRITICAL'; ambType = 'ALS'; hospType = 'Cardiac Center'; color = 'RED';
    actions.unshift('Start CPR immediately', 'Use AED if available');
  } else if (lower.includes('burn') || lower.includes('fire')) {
    condition = 'Burn Injury'; severity = 'HIGH'; ambType = 'ALS'; hospType = 'Trauma Center'; color = 'YELLOW';
    actions.unshift('Cool with running water', 'Cover with clean cloth');
  } else if (lower.includes('fracture') || lower.includes('broken') || lower.includes('bone')) {
    condition = 'Fracture / Orthopedic Injury'; severity = 'MEDIUM'; ambType = 'BLS'; hospType = 'General Hospital'; color = 'YELLOW';
    actions.unshift('Immobilize the injured part', 'Apply ice if available');
  }
  return {
    detectedCondition: condition, severity, suggestedAmbulanceType: ambType, suggestedHospitalType: hospType,
    immediateActions: actions, urgentMessage: `${condition} detected. ${ambType} unit recommended.`,
    triageColor: color, estimatedTimeToDeterioration: severity === 'CRITICAL' ? '< 5 minutes' : severity === 'HIGH' ? '< 15 minutes' : '< 1 hour'
  };
}



// ─── BLOOD EMERGENCY NETWORK ────────────────────────────────────────────────────────
const activeBloodRequests = {};

app.post('/api/blood/request', async (req, res) => {
  const { bloodType, location, patientName, reqId, urgency } = req.body;
  const id = `BLD-${Date.now()}`;
  const request = { id, bloodType, location, patientName, reqId, urgency: urgency || 'HIGH', timestamp: new Date().toISOString(), status: 'active' };
  activeBloodRequests[id] = request;
  io.to('blood-network-subscribers').emit('blood-emergency-broadcast', request);
  setTimeout(() => { if (activeBloodRequests[id]) { activeBloodRequests[id].status = 'expired'; } }, 30 * 60 * 1000);
  logAudit('BLOOD_REQUEST', `Blood type ${bloodType} requested for ${patientName}`, { bloodType, location });
  res.json({ success: true, id, message: `Blood emergency broadcast sent for ${bloodType}` });
});

app.get('/api/blood/banks', (req, res) => {
  const { lat, lng } = req.query;
  const baseLat = parseFloat(lat) || 12.9716;
  const baseLng = parseFloat(lng) || 77.5946;
  const bloodBanks = [
    { id: 'BB-001', name: 'City Blood Bank & Research Centre', lat: baseLat + 0.02, lng: baseLng + 0.015, phone: '+91-80-22222222', inventory: { 'A+': 12, 'A-': 2, 'B+': 8, 'B-': 1, 'O+': 15, 'O-': 3, 'AB+': 5, 'AB-': 1 }, emergency24x7: true },
    { id: 'BB-002', name: 'Red Cross Blood Bank', lat: baseLat - 0.018, lng: baseLng + 0.022, phone: '+91-80-33333333', inventory: { 'A+': 6, 'A-': 0, 'B+': 14, 'B-': 3, 'O+': 9, 'O-': 0, 'AB+': 7, 'AB-': 2 }, emergency24x7: true },
    { id: 'BB-003', name: 'Government District Blood Bank', lat: baseLat + 0.035, lng: baseLng - 0.01, phone: '+91-80-44444444', inventory: { 'A+': 20, 'A-': 4, 'B+': 11, 'B-': 2, 'O+': 25, 'O-': 6, 'AB+': 3, 'AB-': 0 }, emergency24x7: false },
    { id: 'BB-004', name: 'Lions Club Blood Bank', lat: baseLat - 0.025, lng: baseLng - 0.03, phone: '+91-80-55555555', inventory: { 'A+': 8, 'A-': 1, 'B+': 5, 'B-': 0, 'O+': 12, 'O-': 2, 'AB+': 4, 'AB-': 1 }, emergency24x7: true },
    { id: 'BB-005', name: 'Apollo Hospital Blood Bank', lat: baseLat + 0.01, lng: baseLng + 0.04, phone: '+91-80-66666666', inventory: { 'A+': 10, 'A-': 3, 'B+': 7, 'B-': 2, 'O+': 18, 'O-': 4, 'AB+': 6, 'AB-': 2 }, emergency24x7: true },
  ];
  res.json(bloodBanks);
});

app.get('/api/blood/requests', (req, res) => {
  const active = Object.values(activeBloodRequests).filter(r => r.status === 'active');
  res.json(active);
});

app.post('/api/blood/fulfill', async (req, res) => {
  const { requestId, hospitalId, units } = req.body;
  if (activeBloodRequests[requestId]) {
    activeBloodRequests[requestId].status = 'fulfilled';
    activeBloodRequests[requestId].fulfilledBy = hospitalId;
    io.to('blood-network-subscribers').emit('blood-request-fulfilled', { requestId, hospitalId, units });
  }
  res.json({ success: true });
});

// ─── INSURANCE PRE-APPROVAL ENGINE ──────────────────────────────────────────────
app.post('/api/insurance/pre-approve', authenticateToken, async (req, res) => {
  const { patientName, patientId, hospitalId, condition, estimatedCost } = req.body;
  if (!patientName || !condition) return res.status(400).json({ error: 'Patient name and condition required' });
  const referenceNo = `INS-${Date.now().toString(36).toUpperCase()}`;
  const coverage = estimatedCost ? Math.min(estimatedCost, 500000) : 250000;
  const response = {
    referenceNo, status: 'PRE_APPROVED',
    patientName, condition, hospitalId,
    coverageAmount: coverage,
    currency: 'INR',
    validUntil: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    insurer: 'National Health Insurance',
    policyType: 'Emergency Medical Coverage',
    message: `Emergency pre-approval granted for ${condition}. Coverage up to ₹${coverage.toLocaleString('en-IN')}`,
    timestamp: new Date().toISOString()
  };
  logAudit('INSURANCE_PRE_APPROVAL', `Pre-approval for ${patientName}: ${condition}`, { referenceNo });
  res.json(response);
});

// ─── AMBULANCE MARKETPLACE ENDPOINTS ─────────────────────────────────────────────
app.get('/api/marketplace/ambulances', async (req, res) => {
  try {
    const { lat, lng, radiusKm } = req.query;
    const baseLat = parseFloat(lat);
    const baseLng = parseFloat(lng);
    const hasOrigin = Number.isFinite(baseLat) && Number.isFinite(baseLng);
    const maxRadiusKm = Number.isFinite(parseFloat(radiusKm)) ? parseFloat(radiusKm) : null;

    const { Ambulance: AmbModel } = require('./utils/db');
    const dbRecords = await AmbModel.findAll({
      where: {
        is_active: true,
        verification_status: { [Op.in]: ['APPROVED', 'VERIFIED'] }
      },
      order: [['createdAt', 'DESC']]
    });

    const livePool = Object.values({ ...ambulances, ...virtualAmbulances });
    const units = (dbRecords || [])
      .filter(a => a && a.vehicleNo)
      .map(a => {
        const plain = typeof a.toJSON === 'function' ? a.toJSON() : a;
        const liveMatch = livePool.find(
          l => String(l.unitId || '').toLowerCase() === String(plain.vehicleNo || '').toLowerCase() || String(l.id) === String(plain.id)
        );
        const unitLat = liveMatch?.location?.lat ?? plain.latitude;
        const unitLng = liveMatch?.location?.lng ?? plain.longitude;
        if (!Number.isFinite(unitLat) || !Number.isFinite(unitLng)) return null;

        const distKm = hasOrigin ? calcDist({ lat: baseLat, lng: baseLng }, { lat: unitLat, lng: unitLng }) : null;
        if (hasOrigin && maxRadiusKm !== null && distKm > maxRadiusKm) return null;

        let checklist = [];
        try {
          checklist = typeof plain.equipment_checklist === 'string' ? JSON.parse(plain.equipment_checklist) : (plain.equipment_checklist || []);
        } catch (e) {}

        return {
          id: plain.id,
          unitId: plain.vehicleNo,
          name: `${plain.vehicleNo} (${plain.type || 'BLS'})`,
          provider: plain.station_name || plain.driverName || 'Registered Fleet Unit',
          driverName: plain.driverName,
          type: plain.type || 'BLS',
          contact: plain.contactInfo || '',
          lat: unitLat,
          lng: unitLng,
          distanceKm: distKm !== null ? parseFloat(distKm.toFixed(2)) : null,
          responseTime: distKm !== null ? Math.max(1, Math.round((distKm / 40) * 60)) : null,
          available: liveMatch ? liveMatch.available !== false : true,
          online: Boolean(liveMatch),
          verification_status: plain.verification_status,
          features: Array.isArray(checklist) && checklist.length > 0 ? checklist : [plain.type || 'BLS', 'Registered Crew']
        };
      })
      .filter(Boolean)
      .sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));

    return res.json(units);
  } catch (err) {
    console.error('[MARKETPLACE ERROR]', err.message);
    return res.status(500).json({ error: 'Failed to load verified ambulance marketplace' });
  }
});

// ─── LIVE TELEMETRY COMMAND LINK ACTIVE REQUESTS ──────────────────────────────
app.get('/api/analytics/live-telemetry', authenticateToken, (req, res) => {
  if (req.user.role === 'city_admin') {
    return res.json({ activeRequests });
  }
  const filtered = {};
  for (const [reqId, r] of Object.entries(activeRequests)) {
    if (!r) continue;
    if (['hospital_admin', 'doctor'].includes(req.user.role) && req.user.hospital_id && String(r.hospitalId) === String(req.user.hospital_id)) {
      filtered[reqId] = r;
    } else if (req.user.role === 'paramedic' && (String(r.ambulanceId) === String(req.user.id) || String(r.ambulanceUnitId) === String(req.user.email))) {
      filtered[reqId] = r;
    } else if (req.user.role === 'patient' && String(r.patientId || r.userId) === String(req.user.id)) {
      filtered[reqId] = r;
    }
  }
  return res.json({ activeRequests: filtered });
});

// ─── PREDICTIVE EMERGENCY HOTSPOT ANALYTICS ──────────────────────────────────
app.get('/api/analytics/hotspots', verifyToken(['city_admin', 'hospital_admin', 'doctor', 'paramedic']), async (req, res) => {
  try {
    const whereClause = {};
    if (['hospital_admin', 'doctor', 'paramedic'].includes(req.user.role)) {
      if (!req.user.hospital_id) return res.status(403).json({ error: 'Access denied: No hospital scope associated' });
      whereClause.hospital_id = req.user.hospital_id;
    }
    const missions = await Incident.findAll({ where: whereClause, limit: 100 });
    const hotspots = [];
    const types = ['Cardiac Emergency', 'Trauma/Accident', 'Stroke', 'Respiratory Distress', 'Diabetic Crisis'];
    missions.forEach(m => {
      if (m.pickup_lat && m.pickup_lng) {
        hotspots.push({ lat: m.pickup_lat, lng: m.pickup_lng, type: m.notes || types[Math.floor(Math.random() * types.length)], count: 1 });
      }
    });
    // Generate simulated hotspot data around known incident zones
    Object.values(activeIncidentZones).forEach(zone => {
      hotspots.push({ lat: zone.lat, lng: zone.lng, type: 'Traffic Accident', count: 3, radius: zone.radius });
    });
    res.json({ hotspots, totalIncidents: missions.length });
  } catch (err) {
    console.error('[HOTSPOTS ERROR]', err);
    res.status(500).json({ error: 'Hotspot analytics failed' });
  }
});

// ─── RESOURCE SHARING NETWORK ─────────────────────────────────────────────────────
const activeResourceShares = {};

app.post('/api/resources/share', authenticateToken, async (req, res) => {
  if (req.user.role !== 'hospital') return res.status(403).json({ error: 'Hospital only' });
  const { resourceType, quantity, expiresInHours } = req.body;
  const shareId = `RS-${Date.now()}`;
  const share = { id: shareId, hospitalId: req.user.id, resourceType, quantity, expiresAt: new Date(Date.now() + (expiresInHours || 4) * 3600000).toISOString(), status: 'available' };
  activeResourceShares[shareId] = share;
  io.to('hospitals').emit('resource-share-available', share);
  res.json({ success: true, shareId });
});

app.get('/api/resources/shares', (req, res) => {
  const active = Object.values(activeResourceShares).filter(r => r.status === 'available');
  res.json(active);
});



// Readiness check verifying active database and redis connectivity
app.get('/ready', async (req, res) => {
  try {
    const { healthCheck } = require('./utils/db');
    const dbStatus = await healthCheck();
    const { redis } = require('./utils/redis');
    const redisStatus = (redis && redis.status === 'ready') ? 'healthy' : 'unhealthy';
    
    if (dbStatus.status === 'healthy' && redisStatus === 'healthy') {
      return res.json({ status: 'ready', database: dbStatus, redis: redisStatus });
    }
    return res.status(503).json({ status: 'not_ready', database: dbStatus, redis: redisStatus });
  } catch (err) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// Fallback to React index.html for unknown routes (React Router support)
app.get('*', (req, res) => {
  const clientBuildPath = path.join(__dirname, '../client/build/index.html');
  const frontendBuildPath = path.join(__dirname, '../frontend/build/index.html');
  if (fs.existsSync(clientBuildPath)) {
    return res.sendFile(clientBuildPath);
  } else if (fs.existsSync(frontendBuildPath)) {
    return res.sendFile(frontendBuildPath);
  } else {
    return res.status(200).json({ status: 'ok', message: 'RescueLink Emergency API System Active' });
  }
});


// ─── NEW ENTERPRISE SOCKET HANDLERS ───────────────────────────────────────────────
const activeGreenCorridors = {};
const activeMassCasualties = {};
const familyWatchers = {}; // reqId -> [socketIds]

io.on('connection', (newSocket) => {
  // ─── GREEN CORRIDOR ────────────────────────────────────────────────────────────
  newSocket.on('green-corridor-request', (data) => {
    const { reqId, route, reason, patientCondition } = data;
    const corridorId = `GC-${Date.now()}`;
    const corridor = { id: corridorId, reqId, route, reason, patientCondition, requestedAt: new Date().toISOString(), status: 'pending' };
    activeGreenCorridors[corridorId] = corridor;
    io.to('admin_warroom').emit('green-corridor-request', corridor);
    io.to(`mission_${reqId}`).to('warroom').emit('green-corridor-active', corridor); // Broadcast to all clients
    io.to(`mission_${reqId}`).emit('green-corridor-status', { reqId, active: true });
    console.log(`[GREEN CORRIDOR] Requested for mission ${reqId}`);
  });

  newSocket.on('green-corridor-status', (data) => {
    const { reqId, active } = data;
    io.to(`mission_${reqId}`).emit('green-corridor-status', { reqId, active });
    console.log(`[GREEN CORRIDOR] Status toggle for mission ${reqId}: ${active}`);
  });

  newSocket.on('green-corridor-approve', (data) => {
    const { corridorId } = data;
    if (activeGreenCorridors[corridorId]) {
      const gc = activeGreenCorridors[corridorId];
      gc.status = 'approved';
      gc.approvedAt = new Date().toISOString();
      io.to(`mission_${gc.reqId}`).to('warroom').emit('green-corridor-approved', gc);
      io.to(`mission_${gc.reqId}`).emit('green-corridor-status', { reqId: gc.reqId, active: true });
      console.log(`[GREEN CORRIDOR] Approved: ${corridorId}`);
    }
  });

  // ─── FAMILY TRACKING ─────────────────────────────────────────────────────────────
  newSocket.on('register-family', (data) => {
    const { reqId } = data;
    if (!reqId) return newSocket.emit('error-alert', { message: 'Mission ID required' });
    const req = activeRequests[reqId];
    newSocket.join(`mission_${reqId}`);
    newSocket.join(`family_${reqId}`);
    if (!familyWatchers[reqId]) familyWatchers[reqId] = [];
    familyWatchers[reqId].push(newSocket.id);
    if (req) {
      newSocket.emit('mission-status-update', { status: req.status, patientDetails: { name: req.patientDetails?.name, condition: req.patientDetails?.condition }, ambulanceLocation: null });
    } else {
      newSocket.emit('error-alert', { message: 'Mission not found or completed. Please check your link.' });
    }
    console.log(`[FAMILY] Socket ${newSocket.id} joined family tracking for mission ${reqId}`);
  });

  // ─── MASS CASUALTY MANAGEMENT ──────────────────────────────────────────────────────
  newSocket.on('mass-casualty-declare', (data) => {
    const { eventType, location, estimatedVictims, description } = data;
    const eventId = `MCI-${Date.now()}`;
    const event = { id: eventId, eventType, location, estimatedVictims, description, declaredAt: new Date().toISOString(), status: 'active', victims: [], allocations: {} };
    activeMassCasualties[eventId] = event;
    io.to('warroom').to('hospitals').emit('mass-casualty-declared', event);
    io.to('admin_warroom').emit('mass-casualty-declared', event);
    console.log(`[MCI] Mass casualty event declared: ${eventId}`);
  });

  newSocket.on('mass-casualty-update', (data) => {
    const { eventId, victims, allocations } = data;
    if (activeMassCasualties[eventId]) {
      if (victims) activeMassCasualties[eventId].victims = victims;
      if (allocations) activeMassCasualties[eventId].allocations = allocations;
      io.to('warroom').to('hospitals').emit('mass-casualty-update', activeMassCasualties[eventId]);
    }
  });

  // ─── ACCIDENT DETECTION (IoT Sensor Simulation) ──────────────────────────────────
  newSocket.on('accident-detected', (data) => {
    const { location, severity, vehicleId, timestamp } = data;
    const alert = { id: `ACC-${Date.now()}`, location, severity, vehicleId, timestamp, status: 'pending_confirmation' };
    console.log(`[ACCIDENT DETECTION] Impact detected from ${vehicleId} at ${JSON.stringify(location)}`);
    // Give user 30 seconds to confirm they're OK before triggering SOS
    const timer = setTimeout(() => {
      if (alert.status === 'pending_confirmation') {
        alert.status = 'sos_triggered';
        newSocket.emit('accident-sos-triggered', alert);
        console.log(`[ACCIDENT SOS] Auto-triggered for ${vehicleId}`);
      }
    }, 30000);
    newSocket.emit('accident-confirm-request', { ...alert, confirmationDeadline: Date.now() + 30000 });
    newSocket.on('accident-im-ok', () => { clearTimeout(timer); alert.status = 'confirmed_safe'; console.log(`[ACCIDENT] User confirmed safe: ${vehicleId}`); });
  });

  // ─── WEARABLE / SMART DEVICE INTEGRATION ──────────────────────────────────────
  newSocket.on('wearable-alert', (data) => {
    const { userId, alertType, vitals, location } = data;
    console.log(`[WEARABLE] Alert from ${userId}: ${alertType}`);
    // Broadcast to all connected user sockets for this userId
    const userSocketId = users[userId];
    if (userSocketId) {
      io.to(userSocketId).emit('wearable-alert', { alertType, vitals, location, timestamp: Date.now() });
    }
  });

  // ─── BLOOD REQUEST (socket-based for real-time) ───────────────────────────────────
  newSocket.on('blood-emergency-request', (data) => {
    const { bloodType, location, patientName, urgency } = data;
    const id = `BLD-${Date.now()}`;
    const request = { id, bloodType, location, patientName, urgency: urgency || 'CRITICAL', timestamp: new Date().toISOString(), requestorSocket: newSocket.id };
    activeBloodRequests[id] = request;
    io.to('blood-network-subscribers').emit('blood-emergency-broadcast', request);
    console.log(`[BLOOD] Emergency request for ${bloodType}`);
  });

  newSocket.on('blood-request-response', (data) => {
    const { requestId, hospitalName, unitsAvailable } = data;
    if (activeBloodRequests[requestId]) {
      const requestorSocket = activeBloodRequests[requestId].requestorSocket;
      if (requestorSocket) {
        io.to(requestorSocket).emit('blood-donor-found', { requestId, hospitalName, unitsAvailable, responderSocket: newSocket.id });
      }
    }
  });

  // Dynamic Green Wave Manual Preemption Overrides
  newSocket.on('corridor:manual-override', async (data) => {
    const { incidentId, junctionId, forceStatus } = data;
    try {
      const { EmergencyCorridor, AuditLog } = require('./utils/db');
      const junc = await EmergencyCorridor.findOne({ where: { incident_id: incidentId, junction_id: junctionId } });
      if (junc) {
        junc.status = forceStatus || 'CORRIDOR_ACTIVE';
        await junc.save();

        await AuditLog.create({
          action: 'TRAFFIC_SIGNAL_PREEMPTION',
          details: `MANUAL OVERRIDE: Junction ${junc.name} set to ${junc.status} by City Administrator.`,
          severity: 'WARNING'
        }).catch(err => console.error(err));

        io.to(`mission_${incidentId}`).emit('corridor:status_update', {
          incidentId,
          junctionId,
          name: junc.name,
          status: junc.status
        });
        io.to('admin_warroom').emit('corridor:status_update', {
          incidentId,
          junctionId,
          name: junc.name,
          status: junc.status
        });
      }
    } catch (err) {
      console.error('[MANUAL OVERRIDE ERROR]', err.message);
    }
  });
});

// FIX H3: Boot sequence — wait for DB to be ready BEFORE accepting socket connections.
// Previously, server.listen() could start accepting sockets before activeRequests was hydrated.
async function startServer() {
  const { APP_MODE } = require('./utils/config');
  const PORT = process.env.PORT || 5000;
  try {
    // Open HTTP/Socket listener immediately in non-test environments so Render/cloud health probes never time out during cold-start DB sync
    if (process.env.NODE_ENV !== 'test' && !server.listening) {
      server.listen(PORT, '0.0.0.0', () => {
        console.log(`\n🚑  Emergency Care Server running on http://0.0.0.0:${PORT}`);
        console.log(`📡  Socket.io ready for real-time connections\n`);
      });
    }

    // 1. Sync database (handles fallback to SQLite if Postgres is offline)
    await syncDatabase();
    isDbReady = true;
    console.log('[ENTERPRISE DB] Persistence Layer Online');

    // ── Auto-bootstrap super admin (runs on every startup, safe upsert) ──
    try {
      const superAdminEmail = 'admin@rescuelink.com';
      const existing = await User.findOne({ where: { email: superAdminEmail } });
      if (!existing) {
        const passwordHash = bcrypt.hashSync('password123', 10);
        await User.create({
          name: 'Government Super Admin',
          email: superAdminEmail,
          password: passwordHash,
          role: 'city_admin',
          mobile: '+91-7766554433',
          authority: 'Super Administrator',
          is_active: true
        });
        console.log('[BOOTSTRAP] Super admin (admin@rescuelink.com) created automatically.');
      } else {
        console.log('[BOOTSTRAP] Super admin already exists. Checking MFA secret health.');
        if (existing.totp_secret) {
          const twoFactor = require('./utils/twoFactor');
          const decrypted = twoFactor.decryptSecret(existing.totp_secret);
          if (!decrypted || decrypted === existing.totp_secret) {
            console.log('[BOOTSTRAP] Admin totp_secret undecryptable (ENCRYPTION_KEY changed). Resetting totp_secret to null.');
            existing.totp_secret = null;
            existing.backup_codes = null;
            await existing.save();
          }
        }
      }

      // Auto-purge any historical demo/seeded entities on boot (demo/dev only)
      if (APP_MODE === 'pilot' || APP_MODE === 'production') {
        const modeLabel = APP_MODE === 'pilot' ? 'Pilot' : 'Production';
        console.log(`[STARTUP] ${modeLabel} mode: operational data protection enabled. Demo cleanup disabled.`);
      } else {
        try {
          const { Hospital, Ambulance } = require('./utils/db');
          const { Op } = require('sequelize');

          // Always invalidate response cache on server startup
          try {
            const cache = require('./utils/cache');
            await cache.del('hospitals:all');
          } catch (cErr) {}

          const seedKeywords = ['City General', 'Apollo', 'Manipal', 'Apex', 'National', 'Fortis', 'Max'];
          const delH = await Hospital.destroy({
            where: {
              [Op.or]: [
                ...seedKeywords.map(kw => ({ name: { [Op.like]: `%${kw}%` } })),
                { id: { [Op.in]: ['hosp_default_1', 'hosp_default_2', 'hosp_default_3', 'hosp-1', 'hosp-2', 'hosp-3', 'hosp-4'] } }
              ]
            }
          });

          const delA = await Ambulance.destroy({
            where: {
              [Op.or]: [
                { vehicleNo: { [Op.like]: 'AMB-%' } },
                { id: { [Op.in]: ['amb_default_1', 'amb_default_2', 'amb_default_3', 'amb-101', 'amb-102', 'amb-103'] } }
              ]
            }
          });

          console.log(`[BOOT PURGE] Database sweep complete. Removed ${delH} demo hospitals and ${delA} demo ambulances.`);
        } catch (purgeErr) {
          console.warn('[BOOT PURGE WARNING]', purgeErr.message);
        }
      }
    } catch (bootstrapErr) {
      console.error('[BOOTSTRAP] Failed to auto-create super admin:', bootstrapErr.message);
    }

    // 2. Hydrate active in-memory state from database (clearing stale items first)
    const ONE_HOUR_AGO = new Date(Date.now() - 60 * 60 * 1000);
    try {
      const deletedStale = await Incident.update({ status: 'completed' }, {
        where: {
          status: {
            [Op.notIn]: ['completed', 'cancelled']
          },
          createdAt: {
            [Op.lt]: ONE_HOUR_AGO
          }
        }
      });
      if (deletedStale[0] > 0) {
        console.log(`[BOOT CLEANUP] Auto-completed ${deletedStale[0]} stale active incidents older than 1 hour.`);
      }
    } catch (cleanupErr) {
      console.error('[BOOT CLEANUP ERROR] Failed to clear stale database incidents:', cleanupErr.message);
    }

    const persisted = await Incident.findAll({
      where: {
        status: {
          [Op.notIn]: ['completed', 'cancelled']
        },
        createdAt: {
          [Op.gt]: ONE_HOUR_AGO
        }
      }
    });
    persisted.forEach(m => {
      activeRequests[m.id] = {
        id: m.id,
        status: m.status,
        unitId: m.ambulance_id, // Map it correctly to match reconnected driver!
        userSocketId: m.patient_id, // Map it correctly to match reconnected user!
        userSocket: null,
        ambulanceSocket: null,
        hospitalSocket: null,
        hospitalId: m.hospital_id,
        patientDetails: { id: m.patient_id },
        vitalsHistory: m.vitals_log || [],
        chatHistory: [],
        resourceLocks: {},
        checklist: {},
        _acceptLock: m.status === 'hospital_accepted',
        createdAt: m.createdAt ? new Date(m.createdAt).getTime() : Date.now()
      };
    });
    console.log(`[ENTERPRISE DB] Restored ${persisted.length} active incidents into memory.`);

    // ── Purge seeded demo entities from DB BEFORE preloading registry (demo / dev only) ──
    if (APP_MODE !== 'pilot' && APP_MODE !== 'production') {
      try {
        const { Hospital: HospitalModel, Ambulance: AmbulanceModel } = require('./utils/db');
        const seedKeywords = ['City General', 'Apollo', 'Manipal', 'Apex', 'National', 'Fortis', 'Max'];
        await HospitalModel.destroy({
          where: {
            [Op.or]: seedKeywords.map(kw => ({ name: { [Op.like]: `%${kw}%` } }))
          }
        }).catch(() => {});
        await AmbulanceModel.destroy({
          where: {
            [Op.or]: [
              { vehicleNo: { [Op.like]: 'AMB-%' } }
            ]
          }
        }).catch(() => {});
        console.log('[STARTUP] Purged historical demo entities from DB before preloading.');
      } catch (purgeErr) {}
    }

    // ── Pre-load registered hospitals from DB into in-memory registry ──────────
    // This ensures hospitals show in dashboards after restarts, even without an active socket
    try {
      const { Hospital: HospitalModel, Ambulance: AmbulanceModel } = require('./utils/db');
      const seedKeywords = ['City General', 'Apollo', 'Manipal', 'Apex', 'National', 'Fortis', 'Max'];
      const dbHospitals = await HospitalModel.findAll({
        where: { is_active: true, verification_status: { [Op.in]: ['APPROVED', 'VERIFIED'] } }
      });
      dbHospitals.forEach(h => {
        const isDemoKeyword = seedKeywords.some(kw => (h.name || '').toLowerCase().includes(kw.toLowerCase()));
        if (!h.name || !Number.isFinite(parseFloat(h.lat)) || !Number.isFinite(parseFloat(h.lng)) || (APP_MODE !== 'pilot' && APP_MODE !== 'production' && isDemoKeyword)) return;
        const registryKey = `registry_${h.id}`;
        // Only create registry entry if no live socket is already registered for this hospital
        const alreadyLive = Object.values(hospitals).some(lh => lh.id === h.id && !lh._isRegistryEntry);
        if (!alreadyLive) {
          hospitals[registryKey] = {
            id: h.id,
            hospitalId: h.id,
            name: h.name,
            lat: h.lat,
            lng: h.lng,
            pos: { lat: h.lat, lng: h.lng },
            location: { lat: h.lat, lng: h.lng },
            contactInfo: h.contact_number,
            total_beds: h.total_beds,
            icu_beds: h.icu_beds,
            ventilators: h.ventilators,
            isOnline: false,
            _isRegistryEntry: true,
            socketId: registryKey
          };
        }
      });
      console.log(`[ENTERPRISE DB] Pre-loaded ${Object.keys(hospitals).length} registered hospitals into memory registry.`);

      const dbAmbulances = await AmbulanceModel.findAll({
        where: { is_active: true, verification_status: { [Op.in]: ['APPROVED', 'VERIFIED'] } }
      });
      dbAmbulances.forEach(a => {
        if (!a.vehicleNo || a.vehicleNo.toUpperCase().startsWith('AMB-')) return;
        const ambLat = parseFloat(a.latitude !== undefined && a.latitude !== null ? a.latitude : a.lat);
        const ambLng = parseFloat(a.longitude !== undefined && a.longitude !== null ? a.longitude : a.lng);
        if (!Number.isFinite(ambLat) || !Number.isFinite(ambLng) || (ambLat === 0 && ambLng === 0)) return;
        const registryKey = `registry_amb_${a.id}`;
        const alreadyLive = Object.values(ambulances).some(la => la.unitId === a.vehicleNo && !la._isRegistryEntry);
        if (!alreadyLive) {
          ambulances[registryKey] = {
            id: a.id,
            unitId: a.vehicleNo || a.id,
            vehicleNo: a.vehicleNo,
            driverName: a.driverName || a.name,
            type: a.type || 'BLS',
            location: { lat: ambLat, lng: ambLng },
            pos: { lat: ambLat, lng: ambLng },
            available: true,
            isOnline: false,
            _isRegistryEntry: true,
            socketId: registryKey
          };
        }
      });
      console.log(`[ENTERPRISE DB] Pre-loaded ${Object.keys(ambulances).length} registered ambulances into memory registry.`);
    } catch (preloadErr) {
      console.error('[BOOT PRELOAD ERROR] Failed to preload entities from DB:', preloadErr.message);
    }

    // 3. Ensure server is listening & start background dispatch monitor
    if (process.env.NODE_ENV !== 'test') {
      if (!server.listening) {
        server.listen(PORT, '0.0.0.0', () => {
          console.log(`\n🚑  Emergency Care Server running on http://0.0.0.0:${PORT}`);
          console.log(`📡  Socket.io ready for real-time connections\n`);
        });
      }

      // Continuous backend agent: retry pending requests that had no units within 10 km
      const continuousDispatchMonitor = setInterval(async () => {
        const now = Date.now();
        const { dispatchTiered } = require('./services/dispatchAgent');
        for (const req of Object.values(activeRequests)) {
          if (
            req &&
            req.status === 'no_units_in_10km' &&
            !req._retryingDispatch &&
            req.userLocation &&
            now - (req.createdAt || now) < 10 * 60 * 1000
          ) {
            req._retryingDispatch = true;
            req.status = 'pending_ambulance';
            try {
              await dispatchTiered(req.id, req.userLocation.lat, req.userLocation.lng, io, ambulances, activeRequests);
            } catch (retryErr) {
              console.warn('[CONTINUOUS DISPATCH MONITOR]', retryErr.message);
            } finally {
              req._retryingDispatch = false;
            }
          }
        }
      }, 12000);
      if (continuousDispatchMonitor.unref) continuousDispatchMonitor.unref();
    }

    // 4. Set up Data Retention Policy Scheduled Job (Runs once a day)
    const retentionFlagJob = async () => {
      console.log('[COMPLIANCE JOB] Scanning database for records past retention limits...');
      try {
        const THREE_YEARS_AGO = new Date(Date.now() - 3 * 365 * 24 * 60 * 60 * 1000);
        const oldIncidents = await Incident.findAll({
          where: {
            completed_at: {
              [Op.lt]: THREE_YEARS_AGO
            },
            patient_id: {
              [Op.ne]: null
            }
          }
        });

        const systemAdmin = await User.findOne({ where: { role: 'city_admin' } });
        if (!systemAdmin) return;

        let flaggedCount = 0;
        for (const incident of oldIncidents) {
          const exists = await PendingErasure.findOne({
            where: {
              patient_id: incident.patient_id,
              status: 'PENDING'
            }
          });
          if (!exists) {
            await PendingErasure.create({
              request_by_user_id: systemAdmin.id,
              patient_id: incident.patient_id,
              reason: 'AUTO_PURGE: Incident records older than 3 years retention policy.',
              status: 'PENDING'
            });
            flaggedCount++;
          }
        }
        if (flaggedCount > 0) {
          console.log(`[COMPLIANCE JOB] Flagged ${flaggedCount} patients' records for deletion review due to retention policy.`);
        }
      } catch (err) {
        console.error('[COMPLIANCE JOB ERROR] Failed to run retention sweep:', err.message);
      }
    };

    // Periodic Unresponsive Driver Heartbeat Job (every 30 seconds)
    const unresponsiveDriverCheck = async () => {
      const activeMissions = Object.values(activeRequests).filter(r => r.status !== 'completed' && r.status !== 'cancelled');
      const now = Date.now();
      for (const m of activeMissions) {
        if (m.lastDriverHeartbeat && (now - m.lastDriverHeartbeat > 90000)) {
          console.warn(`[HEARTBEAT ALERT] Paramedic driver unresponsive for mission ${m.id}`);
          io.to('admin_warroom').emit('warroom:driver-unresponsive', { reqId: m.id });

          // Auto-handover logic: release unresponsive ambulance and search again
          if (m.status === 'ambulance_accepted') {
            console.log(`[HANDOVER] Releasing unresponsive driver for mission ${m.id}. Reverting to pending_ambulance.`);
            if (m.ambulanceSocket && ambulances[m.ambulanceSocket]) {
              ambulances[m.ambulanceSocket].available = true;
            }
            m.ambulanceSocket = null;
            m.status = 'pending_ambulance';
            m.lastDriverHeartbeat = null; // Clear heartbeat history

            // Notify user/patient that paramedic disconnected and we are search routing again
            io.to(m.userSocket).emit('ambulance-request-response', { id: m.id, status: 'searching', message: 'Assigned unit disconnected. Rerouting dispatch.' });
            io.to('admin_warroom').emit('ambulances-update', getCombinedAmbulances());
            syncMissionToDB(m.id);
          }
        }
      }
    };

    // Periodic Stuck Case Checker (runs every 15 seconds)
    const stuckCaseCheck = () => {
      const activeMissions = Object.values(activeRequests).filter(r => r.status === 'pending_ambulance' || r.status === 'searching');
      const now = Date.now();
      for (const m of activeMissions) {
        if (m.createdAt && (now - m.createdAt > 120000)) { // 2 minutes
          console.warn(`[STUCK CASE ALERT] Mission ${m.id} is stuck in dispatch queue for >2 minutes.`);
          io.to('admin_warroom').emit('warroom:stuck-case', { reqId: m.id, duration: now - m.createdAt });
        }
      }
    };

    if (process.env.NODE_ENV !== 'test') {
      setTimeout(retentionFlagJob, 5000);
      setInterval(retentionFlagJob, 24 * 60 * 60 * 1000);
      setInterval(unresponsiveDriverCheck, 30000);
      setInterval(stuckCaseCheck, 15000);
      startWatchdog(io).catch(err => console.error('[WATCHDOG BOOT ERROR]', err.message));
    }
  } catch (err) {
    console.error('[FATAL] Database initialization failed. Server will not start.', err);
    if (process.env.NODE_ENV !== 'test') process.exit(1);
  }
}

if (process.env.NODE_ENV !== 'test') {
  startServer();
}

// Graceful shutdown handler
async function gracefulShutdown(signal) {
  console.log(`\n[SHUTDOWN] Received ${signal}. Starting graceful shutdown sequence...`);
  
  if (server) {
    console.log('[SHUTDOWN] Stopping HTTP server...');
    server.close(() => {
      console.log('[SHUTDOWN] HTTP server stopped.');
    });
  }

  try {
    if (io) {
      console.log('[SHUTDOWN] Closing Socket.io connection manager...');
      io.close();
      console.log('[SHUTDOWN] Socket.io closed.');
    }
  } catch (err) {
    console.error('[SHUTDOWN ERROR] Failed to close Socket.io:', err.message);
  }

  try {
    const { closeRedis } = require('./utils/redis');
    await closeRedis();
  } catch (err) {
    console.error('[SHUTDOWN ERROR] Failed to close Redis pool:', err.message);
  }

  try {
    const { closeDatabase } = require('./utils/db');
    await closeDatabase();
  } catch (err) {
    console.error('[SHUTDOWN ERROR] Failed to close database:', err.message);
  }

  console.log('[SHUTDOWN] Graceful shutdown completed. Exiting process.');
  process.exit(0);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Production Crash Guards: Catch unhandled errors without crashing Node process on Render free instances
process.on('uncaughtException', (err) => {
  console.error('[SERVER CRASH GUARD] Uncaught Exception caught:', err.stack || err.message || err);
  captureException(err, { source: 'uncaughtException' });
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[SERVER CRASH GUARD] Unhandled Rejection caught at:', promise, 'reason:', reason);
  captureException(reason instanceof Error ? reason : new Error(String(reason)), { source: 'unhandledRejection' });
});

module.exports = { app, server, startServer, gracefulShutdown };
// Nodemon trigger comment - reload and restart server successfully

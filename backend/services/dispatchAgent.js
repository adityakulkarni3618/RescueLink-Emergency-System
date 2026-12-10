const { getRealRoute } = require('./routing');
const { haversineDistance } = require('../utils/maps');
const whatsappService = require('../utils/whatsapp');
const { createSystemNotification } = require('../utils/systemNotifications');
const { Ambulance } = require('../utils/db');
const { Op } = require('sequelize');

const MAX_DISPATCH_RADIUS_KM = parseFloat(process.env.MAX_DISPATCH_RADIUS_KM) || 10; // Default 10 km Uber-style dispatch radius

function normalizeUnitKey(val) {
  return String(val || '').trim().toLowerCase();
}

async function rankAmbulancesByRealETA(pickupLat, pickupLng, liveAmbulancesList = [], maxCandidates = 15, excludeIds = []) {
  const excludedSet = new Set((excludeIds || []).map(normalizeUnitKey).filter(Boolean));
  const isExcluded = (amb) => {
    const keys = [amb.dbId, amb.id, amb.unitId, amb.vehicleNo, amb.socketId].map(normalizeUnitKey).filter(Boolean);
    return keys.some(k => excludedSet.has(k));
  };

  // 1. Fetch all DB ambulances so we strictly include ONLY active & verified units and block any PENDING/REJECTED units
  let verifiedDbAmbulances = [];
  const blockedDbKeys = new Set();
  try {
    const records = await Ambulance.findAll();
    for (const r of (records || [])) {
      const amb = typeof r.toJSON === 'function' ? r.toJSON() : r;
      const status = String(amb.verification_status || '').toUpperCase();
      const isApproved = (amb.is_active === true || amb.is_active === 1) && ['APPROVED', 'VERIFIED'].includes(status);
      if (isApproved) {
        verifiedDbAmbulances.push(amb);
      } else {
        if (amb.id) blockedDbKeys.add(normalizeUnitKey(amb.id));
        if (amb.vehicleNo) blockedDbKeys.add(normalizeUnitKey(amb.vehicleNo));
      }
    }
  } catch (err) {
    console.error('[DISPATCH AGENT DB FETCH ERROR]', err.message);
  }

  // 2. Combine verified DB registered units + verified live socket units
  const combinedMap = new Map();

  for (const amb of verifiedDbAmbulances) {
    const latNum = parseFloat(amb.latitude);
    const lngNum = parseFloat(amb.longitude);
    const hasCoords = Number.isFinite(latNum) && Number.isFinite(lngNum) && !(latNum === 0 && lngNum === 0);
    const key = normalizeUnitKey(amb.vehicleNo || amb.id);
    combinedMap.set(key, {
      unitId: amb.vehicleNo || amb.id,
      driverName: amb.driverName || 'Registered Paramedic',
      vehicleNo: amb.vehicleNo,
      contactInfo: amb.contactInfo,
      type: amb.type || 'BLS',
      location: hasCoords ? { lat: latNum, lng: lngNum } : null,
      available: true,
      isOffline: true,
      dbId: amb.id
    });
  }

  // Overlay live online socket ambulances (blocked if DB says unapproved/pending)
  for (const liveAmb of liveAmbulancesList) {
    if (!liveAmb || !liveAmb.location) continue;
    const liveKeys = [liveAmb.dbId, liveAmb.id, liveAmb.unitId, liveAmb.vehicleNo].map(normalizeUnitKey).filter(Boolean);
    if (liveKeys.some(k => blockedDbKeys.has(k))) continue;

    const key = normalizeUnitKey(liveAmb.vehicleNo || liveAmb.unitId || liveAmb.id);
    const existing = combinedMap.get(key);
    combinedMap.set(key, {
      ...existing,
      ...liveAmb,
      isOffline: false,
      socketId: liveAmb.socketId || liveAmb.id
    });
  }

  // 3. Strictly filter candidates within 10 km operating radius (never fabricate missing coords or bypass radius)
  const candidatesWithDist = [];
  for (const amb of combinedMap.values()) {
    if (!amb.available || !amb.location) continue;
    if (isExcluded(amb)) continue;
    const latNum = parseFloat(amb.location.lat);
    const lngNum = parseFloat(amb.location.lng);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum) || (latNum === 0 && lngNum === 0)) continue;
    const distKm = haversineDistance(pickupLat, pickupLng, latNum, lngNum);
    if (distKm <= MAX_DISPATCH_RADIUS_KM) {
      candidatesWithDist.push({ amb: { ...amb, location: { lat: latNum, lng: lngNum } }, distKm });
    }
  }

  if (candidatesWithDist.length === 0) {
    console.log(`[DISPATCH AGENT] 0 verified available ambulances within ${MAX_DISPATCH_RADIUS_KM}km radius.`);
    return [];
  }

  const withEta = await Promise.all(candidatesWithDist.map(async ({ amb, distKm }) => {
    const route = await getRealRoute(amb.location.lat, amb.location.lng, pickupLat, pickupLng);
    return {
      ambulance: amb,
      etaSeconds: route ? route.durationSeconds : Math.round((distKm / 40) * 3600),
      distanceKm: Number(distKm.toFixed(2))
    };
  }));

  return withEta
    .sort((a, b) => (a.etaSeconds - b.etaSeconds) || (a.distanceKm - b.distanceKm))
    .slice(0, maxCandidates);
}

async function waitForClaimOrTimeout(requestId, activeRequests, timeoutMs, tierUnitKeys = []) {
  return new Promise((resolve) => {
    const start = Date.now();
    const interval = setInterval(() => {
      const req = activeRequests[requestId];
      if (!req || req.status === 'cancelled' || req.status === 'completed') {
        clearInterval(interval);
        resolve(null);
        return;
      }
      if (['ambulance_accepted', 'ambulance_assigned', 'patient_onboard', 'en_route_to_hospital'].includes(req.status)) {
        clearInterval(interval);
        resolve(req);
        return;
      }
      if (tierUnitKeys.length > 0 && Array.isArray(req.declinedAmbulanceIds)) {
        const declinedSet = new Set(req.declinedAmbulanceIds.map(normalizeUnitKey));
        if (tierUnitKeys.every(k => declinedSet.has(normalizeUnitKey(k)))) {
          clearInterval(interval);
          resolve(null);
          return;
        }
      }
      if (Date.now() - start >= timeoutMs) {
        clearInterval(interval);
        resolve(null);
      }
    }, 250);
  });
}

async function dispatchTiered(requestId, pickupLat, pickupLng, io, ambulances, activeRequests, options = {}) {
  const reqObj = activeRequests[requestId];
  if (!reqObj || reqObj.status === 'cancelled' || reqObj.status === 'completed') return null;

  const excludeIds = [
    ...(reqObj.declinedAmbulanceIds || []),
    ...(reqObj.cancelledAmbulanceIds || []),
    ...(options.excludeIds || [])
  ];

  const liveAmbulanceList = ambulances ? Object.values(ambulances) : [];
  const ranked = await rankAmbulancesByRealETA(pickupLat, pickupLng, liveAmbulanceList, 15, excludeIds);
  const TIER_SIZE = 3;
  const TIER_TIMEOUT_MS = options.tierTimeoutMs || 15000;
  let offset = 0;
  const offeredSockets = new Set();

  console.log(`[DISPATCH TIER START] Request ${requestId}: ${ranked.length} verified candidate(s) within ${MAX_DISPATCH_RADIUS_KM}km`);

  while (offset < ranked.length) {
    const currentReq = activeRequests[requestId];
    if (!currentReq || ['cancelled', 'completed', 'ambulance_accepted', 'ambulance_assigned'].includes(currentReq.status)) {
      break;
    }

    const tier = ranked.slice(offset, offset + TIER_SIZE);
    if (tier.length === 0) break;

    if (io && currentReq.userSocket) {
      io.to(currentReq.userSocket).emit('dispatch-status-update', {
        reqId: requestId,
        status: 'searching',
        radiusKm: MAX_DISPATCH_RADIUS_KM,
        tierCandidateCount: tier.length,
        totalCandidatesInRadius: ranked.length,
        message: `Dispatching request to ${tier.length} nearest verified ambulance(s) within ${MAX_DISPATCH_RADIUS_KM} km...`
      });
    }

    console.log(`[DISPATCH TIER] Request ${requestId}: Notifying Tier (Size: ${tier.length}, Offset: ${offset})`);
    const tierKeys = [];
    for (const { ambulance, etaSeconds, distanceKm } of tier) {
      tierKeys.push(ambulance.unitId || ambulance.vehicleNo || ambulance.dbId);
      // 1. Socket notification if online
      if (ambulance.socketId && io) {
        offeredSockets.add(ambulance.socketId);
        io.to(ambulance.socketId).emit('incoming-ambulance-request', {
          ...activeRequests[requestId],
          etaSeconds,
          distanceKm
        });
        console.log(`[SOCKET DISPATCH] Sent incoming-ambulance-request to live socket ${ambulance.socketId}`);
      }

      // 2. System Notification (stored for offline panel login)
      const recipientId = ambulance.vehicleNo || ambulance.unitId || ambulance.dbId;
      createSystemNotification(
        recipientId,
        'ambulance',
        '🚨 EMERGENCY DISPATCH REQUEST',
        `Urgent dispatch ${distanceKm} km away (${pickupLat.toFixed(4)}, ${pickupLng.toFixed(4)}).`,
        { ...activeRequests[requestId], etaSeconds, distanceKm }
      );

      // Also create notification for dbId if distinct
      if (ambulance.dbId && ambulance.dbId !== recipientId) {
        createSystemNotification(
          ambulance.dbId,
          'ambulance',
          '🚨 EMERGENCY DISPATCH REQUEST',
          `Urgent dispatch ${distanceKm} km away (${pickupLat.toFixed(4)}, ${pickupLng.toFixed(4)}).`,
          { ...activeRequests[requestId], etaSeconds, distanceKm }
        );
      }

      // 3. SMS Notification to registered phone number
      if (ambulance.contactInfo) {
        const patientName = activeRequests[requestId]?.patientDetails?.name || 'Emergency Case';
        const smsMsg = `🚨 *RESCUELINK EMERGENCY ALERT*:\nDispatch request ${distanceKm} km from your location (${pickupLat.toFixed(4)}, ${pickupLng.toFixed(4)}).\nPatient: ${patientName}.\nPlease respond in your RescueLink panel immediately.`;
        whatsappService.sendSMS(ambulance.contactInfo, smsMsg).catch(err => {
          console.warn(`[DISPATCH SMS FAIL] Failed to send SMS to ${ambulance.contactInfo}: ${err.message}`);
        });
      }
    }

    const accepted = await waitForClaimOrTimeout(requestId, activeRequests, TIER_TIMEOUT_MS, tierKeys);
    if (accepted) {
      console.log(`[DISPATCH TIER SUCCESS] Request ${requestId} claimed by ambulance: ${accepted.unitId}`);
      // Close pending dispatch offers on all other units immediately (Uber/Ola parity)
      if (io) {
        for (const sockId of offeredSockets) {
          if (sockId !== accepted.ambulanceSocket) {
            io.to(sockId).emit('dispatch-offer-closed', {
              reqId: requestId,
              reason: 'CLAIMED_BY_ANOTHER_UNIT',
              claimedBy: accepted.unitId
            });
          }
        }
      }
      return accepted;
    }

    offset += TIER_SIZE;
  }

  // Close leftover offers if timed out or cancelled
  if (io) {
    for (const sockId of offeredSockets) {
      io.to(sockId).emit('dispatch-offer-closed', {
        reqId: requestId,
        reason: activeRequests[requestId]?.status === 'cancelled' ? 'REQUEST_CANCELLED' : 'OFFER_EXPIRED'
      });
    }
  }

  const finalReq = activeRequests[requestId];
  if (!finalReq || finalReq.status === 'cancelled' || finalReq.status === 'completed') {
    return null;
  }

  console.log(`[DISPATCH TIER EXHAUSTED] No ambulance accepted request ${requestId} within ${MAX_DISPATCH_RADIUS_KM}km.`);
  const driverContacts = ranked.map(r => ({
    driverName: r.ambulance.driverName || 'Paramedic Unit',
    contactInfo: r.ambulance.contactInfo || 'Not Listed',
    vehicleNo: r.ambulance.vehicleNo || r.ambulance.unitId || 'EMS Unit',
    distanceKm: r.distanceKm
  }));
  if (io) {
    io.to('admin_warroom').emit('warroom:no-ambulance-accepted', {
      requestId,
      radiusKm: MAX_DISPATCH_RADIUS_KM,
      candidateCount: ranked.length,
      driverContacts
    });
  }

  if (ranked.length === 0) {
    finalReq.status = 'no_units_in_10km';
    if (io && finalReq.userSocket) {
      io.to(finalReq.userSocket).emit('dispatch-status-update', {
        reqId: requestId,
        status: 'no_units_in_10km',
        radiusKm: MAX_DISPATCH_RADIUS_KM,
        message: `No verified ambulances available within ${MAX_DISPATCH_RADIUS_KM} km right now. Monitoring nearby units...`
      });
    }
  } else {
    const { Incident } = require('../utils/db');
    await Incident.update({ status: 'cancelled' }, { where: { id: requestId } }).catch(() => {});
    finalReq.status = 'escalated';
    if (io && finalReq.userSocket) {
      io.to(finalReq.userSocket).emit('ambulance-request-response', {
        id: requestId,
        status: 'escalated',
        radiusKm: MAX_DISPATCH_RADIUS_KM,
        message: `No unit within ${MAX_DISPATCH_RADIUS_KM} km accepted yet. War Room Command notified for manual override.`
      });
    }
  }
  return null;
}

module.exports = {
  MAX_DISPATCH_RADIUS_KM,
  rankAmbulancesByRealETA,
  dispatchTiered
};

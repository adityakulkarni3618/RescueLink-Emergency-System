const { Hospital } = require('../utils/db');
const { getRealRoute } = require('./routing');
const { haversineDistance } = require('../utils/maps');
const { Op } = require('sequelize');

const MAX_HOSPITAL_RADIUS_KM = parseFloat(process.env.MAX_HOSPITAL_RADIUS_KM) || 20;

const calcDist = (pos1, pos2) => {
  if (!pos1 || !pos2) return 999;
  const lat1 = pos1.lat !== undefined ? pos1.lat : pos1[0];
  const lng1 = pos1.lng !== undefined ? pos1.lng : pos1[1];
  const lat2 = pos2.lat !== undefined ? pos2.lat : pos2[0];
  const lng2 = pos2.lng !== undefined ? pos2.lng : pos2[1];
  return haversineDistance(lat1, lng1, lat2, lng2);
};

async function rankHospitals(pickupLat, pickupLng, options = {}) {
  const maxRadiusKm = Number.isFinite(options.maxRadiusKm) ? options.maxRadiusKm : MAX_HOSPITAL_RADIUS_KM;
  const excludeSet = new Set((options.excludeHospitalIds || []).map(id => String(id)));

  const registeredHospitals = await Hospital.findAll({
    where: {
      is_active: true,
      verification_status: { [Op.in]: ['APPROVED', 'VERIFIED'] }
    }
  });

  const withinRadius = (registeredHospitals || []).filter(h => {
    if (!h) return false;
    if (excludeSet.has(String(h.id))) return false;
    const hLat = parseFloat(h.lat);
    const hLng = parseFloat(h.lng);
    if (!Number.isFinite(hLat) || !Number.isFinite(hLng) || (hLat === 0 && hLng === 0)) return false;
    const straightKm = haversineDistance(pickupLat, pickupLng, hLat, hLng);
    return straightKm <= maxRadiusKm;
  });

  const ranked = await Promise.all(withinRadius.map(async (h) => {
    const hLat = parseFloat(h.lat);
    const hLng = parseFloat(h.lng);
    const straightKm = haversineDistance(pickupLat, pickupLng, hLat, hLng);
    const route = await getRealRoute(pickupLat, pickupLng, hLat, hLng);
    const distanceKm = route ? (route.distanceMeters / 1000) : straightKm;
    const durationSeconds = route ? route.durationSeconds : Math.round((straightKm / 40) * 3600);

    const icuBeds = Number.isFinite(Number(h.icu_beds)) ? Number(h.icu_beds) : 0;
    const ventilators = Number.isFinite(Number(h.ventilators)) ? Number(h.ventilators) : 0;
    const totalBeds = Number.isFinite(Number(h.total_beds)) ? Number(h.total_beds) : 0;
    const readinessScore = Math.max(0, Math.round(100 - (distanceKm * 4) + (icuBeds * 3) + (ventilators * 5)));

    return {
      hospital: h,
      distanceKm: Number(distanceKm.toFixed(2)),
      straightDistanceKm: Number(straightKm.toFixed(2)),
      etaSeconds: durationSeconds,
      score: readinessScore,
      icuBeds,
      ventilators,
      totalBeds
    };
  }));

  // Strictly prioritize shortest distance/ETA first as required for primary connection
  return ranked.sort((a, b) => (a.distanceKm - b.distanceKm) || (a.etaSeconds - b.etaSeconds) || (b.icuBeds - a.icuBeds));
}

async function broadcastToNearbyHospitals(request, io = null, options = {}) {
  const pickupLat = request.pickup_lat || request.userLocation?.lat;
  const pickupLng = request.pickup_lng || request.userLocation?.lng;
  if (!Number.isFinite(parseFloat(pickupLat)) || !Number.isFinite(parseFloat(pickupLng))) return [];

  const ranked = await rankHospitals(parseFloat(pickupLat), parseFloat(pickupLng), {
    excludeHospitalIds: request.declinedHospitalIds || options.excludeHospitalIds || []
  });
  const { notifyEntity } = require('../utils/systemNotifications');

  for (const { hospital, distanceKm, etaSeconds } of ranked) {
    await notifyEntity(hospital, 'incoming-case-availability-check', {
      requestId: request.id,
      pickupLat: parseFloat(pickupLat),
      pickupLng: parseFloat(pickupLng),
      distanceKm,
      etaSeconds
    }, io);
  }
  return ranked;
}

function serializeHospitalRecommendation(r) {
  return {
    hospitalId: r.hospital.id,
    id: r.hospital.id,
    name: r.hospital.name,
    address: r.hospital.address || r.hospital.city || '',
    lat: r.hospital.lat,
    lng: r.hospital.lng,
    etaSeconds: r.etaSeconds,
    distanceKm: r.distanceKm,
    score: r.score,
    icuBeds: r.icuBeds,
    ventilators: r.ventilators,
    totalBeds: r.totalBeds
  };
}

async function checkContinuousHospitalSearch(missionId, io, activeRequests) {
  const req = activeRequests ? activeRequests[missionId] : null;
  if (!req || ['hospital_confirmed', 'closed', 'cancelled'].includes(req.status)) {
    return false;
  }

  try {
    const currentLat = (req.ambulanceLocation?.lat) || req.userLocation?.lat;
    const currentLng = (req.ambulanceLocation?.lng) || req.userLocation?.lng;
    if (!Number.isFinite(parseFloat(currentLat)) || !Number.isFinite(parseFloat(currentLng))) return true;

    const ranked = await rankHospitals(parseFloat(currentLat), parseFloat(currentLng), {
      excludeHospitalIds: req.declinedHospitalIds || []
    });

    if (io) {
      const recommendations = ranked.map(serializeHospitalRecommendation);
      const payload = {
        missionId,
        radiusKm: MAX_HOSPITAL_RADIUS_KM,
        top: recommendations,
        hospitals: recommendations
      };
      io.to(`mission_${missionId}`).emit('hospital:recommendations-updated', payload);
      if (req.ambulanceSocket) {
        io.to(req.ambulanceSocket).emit('hospital:recommendations-updated', payload);
      }
    }

    if (req.status === 'en_route_to_hospital' && req.hospitalId && req.assignedHospital) {
      const currentRoute = await getRealRoute(currentLat, currentLng, req.assignedHospital.lat, req.assignedHospital.lng);
      const currentEta = currentRoute ? currentRoute.durationSeconds : (req.confirmed_eta_seconds || 600);
      const better = ranked.find(r =>
        String(r.hospital.id) !== String(req.hospitalId) && r.etaSeconds < currentEta * 0.85
      );

      if (better && io) {
        console.log(`[CONTINUOUS HOSPITAL SEARCH] Better option found: ${better.hospital.name} for mission ${missionId}`);
        io.to(`mission_${missionId}`).emit('hospital:better-option-found', {
          currentHospital: req.hospitalId,
          suggestedHospital: {
            id: better.hospital.id,
            name: better.hospital.name,
            lat: better.hospital.lat,
            lng: better.hospital.lng,
            icuBeds: better.icuBeds,
            ventilators: better.ventilators,
            distanceKm: better.distanceKm
          },
          etaSaved: currentEta - better.etaSeconds
        });
      }
    }
  } catch (err) {
    console.error('[CONTINUOUS HOSPITAL SEARCH ERROR]', err.message);
  }
  return true;
}

function startContinuousHospitalSearch(missionId, io, activeRequests, checkIntervalMs = 45000) {
  checkContinuousHospitalSearch(missionId, io, activeRequests);
  const interval = setInterval(() => {
    checkContinuousHospitalSearch(missionId, io, activeRequests);
  }, checkIntervalMs);
  return interval;
}

function startHospitalMatchingAgent(missionId, io, activeRequests, intervalMs = 15000) {
  const interval = setInterval(async () => {
    const req = activeRequests[missionId];
    if (!req || ['hospital_confirmed', 'closed', 'cancelled', 'completed'].includes(req.status)) {
      clearInterval(interval);
      return;
    }
    try {
      const origin = req.ambulanceLocation || req.userLocation;
      if (!origin || !Number.isFinite(parseFloat(origin.lat)) || !Number.isFinite(parseFloat(origin.lng))) return;
      const ranked = await rankHospitals(parseFloat(origin.lat), parseFloat(origin.lng), {
        excludeHospitalIds: req.declinedHospitalIds || []
      });

      const hasBeds = ranked.some(r => r.icuBeds > 0 || r.ventilators > 0);
      if (!hasBeds) {
        console.warn(`[CAPACITY EXHAUSTED] No hospitals within ${MAX_HOSPITAL_RADIUS_KM}km with available ICU beds/ventilators for mission ${missionId}`);
        io.to('admin_warroom').emit('warroom:no-hospital-capacity', { missionId, radiusKm: MAX_HOSPITAL_RADIUS_KM });
      }

      const recommendations = ranked.map(serializeHospitalRecommendation);
      const payload = {
        missionId,
        radiusKm: MAX_HOSPITAL_RADIUS_KM,
        top: recommendations,
        hospitals: recommendations
      };
      io.to(`mission_${missionId}`).emit('hospital:recommendations-updated', payload);
      if (req.ambulanceSocket) {
        io.to(req.ambulanceSocket).emit('hospital:recommendations-updated', payload);
      }
    } catch (err) {
      console.error('[HOSPITAL AGENT ERROR]', err.message);
    }
  }, intervalMs);
  return interval;
}

async function checkForBetterHospitalMidTransport(missionId, currentLat, currentLng, io, activeRequests) {
  const req = activeRequests[missionId];
  if (!req || req.status !== 'en_route_to_hospital' || !req.hospitalId) return;

  const currentRoute = await getRealRoute(currentLat, currentLng, req.assignedHospital.lat, req.assignedHospital.lng);
  if (!currentRoute) return;

  if (!req.confirmed_eta_seconds) {
    req.confirmed_eta_seconds = currentRoute.durationSeconds;
  }
  const originalEta = req.confirmed_eta_seconds;
  const delayRatio = currentRoute.durationSeconds / originalEta;

  if (delayRatio > 1.25 || (currentRoute.durationSeconds - originalEta) > 300) {
    const alternatives = await rankHospitals(currentLat, currentLng);
    const better = alternatives.find(a => 
      a.hospital.id !== req.hospitalId && a.etaSeconds < currentRoute.durationSeconds * 0.85
    );
    if (better) {
      console.log(`[REROUTE SUGGESTION] Suggesting alternative hospital ${better.hospital.name} (ETA: ${better.etaSeconds}s) for mission ${missionId}`);
      io.to(`mission_${missionId}`).emit('corridor:reroute-suggested', {
        currentEtaSeconds: currentRoute.durationSeconds,
        alternative: { 
          hospitalId: better.hospital.id,
          hospitalName: better.hospital.name, 
          etaSeconds: better.etaSeconds,
          distanceKm: better.distanceKm
        }
      });
      io.to(`hospital:${req.hospitalId}`).emit('mission:possible-reroute-pending', { missionId });
    }
  }
}

module.exports = {
  MAX_HOSPITAL_RADIUS_KM,
  serializeHospitalRecommendation,
  rankHospitals,
  broadcastToNearbyHospitals,
  checkContinuousHospitalSearch,
  startContinuousHospitalSearch,
  startHospitalMatchingAgent,
  checkForBetterHospitalMidTransport
};

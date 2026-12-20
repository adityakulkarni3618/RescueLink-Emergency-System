const express = require('express');
const router = express.Router();
const eraktKoshService = require('../utils/eraktKosh');
const { haversineDistance } = require('../utils/maps');
const { verifyToken } = require('../middleware/auth');
const { Hospital, BloodRequest, AuditLog } = require('../utils/db');
const { Op } = require('sequelize');

function parseInventory(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function formatDbRequest(row) {
  return {
    id: row.id,
    bloodType: row.blood_type,
    patientName: row.patient_name || 'Emergency Patient',
    urgency: row.urgency || 'CRITICAL',
    units: row.units || 1,
    status: row.status || 'pending',
    hospitalId: row.hospital_id || null,
    fulfilledBy: row.fulfilled_by_hospital_id || null,
    location: row.location || null,
    timestamp: row.createdAt ? new Date(row.createdAt).getTime() : Date.now()
  };
}

/**
 * @route GET /api/blood/banks
 * @desc Query verified DB hospital blood_inventory plus live/gated eRaktKosh entries
 */
router.get('/banks', async (req, res) => {
  const queryLat = req.query.lat !== undefined ? parseFloat(req.query.lat) : null;
  const queryLng = req.query.lng !== undefined ? parseFloat(req.query.lng) : null;
  const radiusKm = parseFloat(req.query.radiusKm) || 25;

  try {
    const dbHospitals = await Hospital.findAll({
      where: {
        is_active: true,
        verification_status: { [Op.in]: ['APPROVED', 'VERIFIED'] }
      }
    });

    const verifiedBanks = [];
    for (const h of dbHospitals || []) {
      const inv = parseInventory(h.blood_inventory);
      const totalUnits = Object.values(inv).reduce((sum, v) => sum + (Number(v) || 0), 0);
      if (totalUnits <= 0) continue;

      const hLat = parseFloat(h.lat);
      const hLng = parseFloat(h.lng);
      let distanceKm = null;
      if (Number.isFinite(queryLat) && Number.isFinite(queryLng) && Number.isFinite(hLat) && Number.isFinite(hLng)) {
        distanceKm = Number(haversineDistance(queryLat, queryLng, hLat, hLng).toFixed(2));
        if (distanceKm > radiusKm) continue;
      }

      verifiedBanks.push({
        id: h.id,
        name: `${h.name} Blood Bank`,
        phone: h.contact_number || 'N/A',
        lat: Number.isFinite(hLat) ? hLat : null,
        lng: Number.isFinite(hLng) ? hLng : null,
        distanceKm,
        emergency24x7: true,
        source: 'VERIFIED_HOSPITAL_DB',
        inventory: inv
      });
    }

    let externalBanks = [];
    if (Number.isFinite(queryLat) && Number.isFinite(queryLng)) {
      const extResult = await eraktKoshService.getBloodBanks(queryLat, queryLng, radiusKm);
      if (Array.isArray(extResult)) {
        externalBanks = extResult;
      } else if (extResult && Array.isArray(extResult.banks)) {
        externalBanks = extResult.banks;
      }
    }

    const combined = [...verifiedBanks, ...externalBanks].sort((a, b) => {
      if (a.source === 'VERIFIED_HOSPITAL_DB' && b.source !== 'VERIFIED_HOSPITAL_DB') return -1;
      if (a.source !== 'VERIFIED_HOSPITAL_DB' && b.source === 'VERIFIED_HOSPITAL_DB') return 1;
      return (a.distanceKm ?? 999) - (b.distanceKm ?? 999);
    });

    return res.json(combined);
  } catch (err) {
    console.error('[BLOOD ROUTE] Error fetching blood banks:', err.message);
    return res.status(500).json({ error: 'Failed to search blood banks' });
  }
});

/**
 * @route GET /api/blood/requests
 * @desc Retrieve active persisted emergency blood requests from DB
 */
router.get('/requests', async (req, res) => {
  try {
    const rows = await BloodRequest.findAll({
      where: { status: { [Op.ne]: 'cancelled' } },
      order: [['createdAt', 'DESC']],
      limit: 50
    });
    return res.json((rows || []).map(formatDbRequest));
  } catch (err) {
    console.error('[BLOOD ROUTE] Error fetching blood requests:', err.message);
    return res.status(500).json({ error: 'Failed to fetch blood requests' });
  }
});

/**
 * @route POST /api/blood/request
 * @desc Create and persist an emergency blood request and broadcast live
 */
router.post('/request', async (req, res) => {
  const { bloodType, location, patientName, urgency, hospitalId, units } = req.body;
  if (!bloodType || !patientName || !urgency) {
    return res.status(400).json({ error: 'Blood type, patient name, and urgency are required' });
  }

  try {
    const record = await BloodRequest.create({
      hospital_id: hospitalId || req.user?.hospital_id || null,
      requester_id: req.user?.id || null,
      patient_name: patientName,
      blood_type: bloodType,
      units: Number(units) > 0 ? Number(units) : 1,
      urgency,
      status: 'active',
      location: location && Number.isFinite(Number(location.lat)) && Number.isFinite(Number(location.lng))
        ? { lat: Number(location.lat), lng: Number(location.lng) }
        : null
    });

    const formatted = {
      ...formatDbRequest(record),
      bloodType,
      patientName,
      urgency
    };

    const io = req.app.get('socketio');
    if (io) {
      io.to('blood-network-subscribers').emit('blood-emergency-broadcast', formatted);
      io.emit('blood-emergency-broadcast', formatted);
    }

    if (req.user) {
      await AuditLog.create({
        user_id: req.user.id,
        action: 'BLOOD_EMERGENCY_REQUEST',
        resource: 'BloodRequest',
        resource_id: record.id,
        ip_address: req.ip || req.connection?.remoteAddress,
        details: { bloodType, patientName, urgency }
      }).catch(() => {});
    }

    return res.status(201).json(formatted);
  } catch (err) {
    console.error('[BLOOD ROUTE] Error creating blood request:', err.message);
    return res.status(500).json({ error: 'Failed to broadcast blood request' });
  }
});

/**
 * @route POST /api/blood/fulfill
 * @desc Mark an emergency blood request as fulfilled in DB
 */
router.post('/fulfill', verifyToken(['hospital_admin', 'doctor', 'city_admin', 'hospital']), async (req, res) => {
  const { requestId, hospitalId, units } = req.body;
  if (!requestId) {
    return res.status(400).json({ error: 'requestId is required' });
  }

  try {
    const row = await BloodRequest.findByPk(requestId);
    if (!row) {
      return res.status(404).json({ error: 'Blood request not found' });
    }

    row.status = 'fulfilled';
    row.fulfilled_by_hospital_id = hospitalId || req.user.hospital_id || req.user.id;
    await row.save();

    const io = req.app.get('socketio');
    if (io) {
      io.to('blood-network-subscribers').emit('blood-request-fulfilled', {
        requestId: row.id,
        hospitalId: row.fulfilled_by_hospital_id,
        units: units || row.units
      });
    }

    return res.json({ success: true, request: formatDbRequest(row) });
  } catch (err) {
    console.error('[BLOOD ROUTE] Error fulfilling blood request:', err.message);
    return res.status(500).json({ error: 'Failed to fulfill blood request' });
  }
});

module.exports = router;

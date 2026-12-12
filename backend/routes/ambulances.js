const express = require('express');
const router = express.Router();
const { Ambulance, AuditLog } = require('../utils/db');
const { verifyToken } = require('../middleware/auth');
const bcrypt = require('bcryptjs');
const { canAccessAmbulance, sanitizeEntity } = require('../utils/rbac');

async function findAmbulanceByPkOrUser(idOrUuid) {
  if (!idOrUuid) return null;
  let amb = await Ambulance.findByPk(idOrUuid);
  if (!amb) {
    const { User, sequelize } = require('../utils/db');
    const { Op } = require('sequelize');
    const user = await User.findByPk(idOrUuid);
    const searchVal = user ? (user.email ? user.email.split('@')[0] : user.name) : String(idOrUuid);
    const cleanSearch = searchVal.replace(/[\s\-]+/g, '').toLowerCase();

    try {
      amb = await Ambulance.findOne({
        where: sequelize.where(
          sequelize.fn('LOWER', sequelize.fn('REPLACE', sequelize.col('vehicleNo'), '-', '')),
          cleanSearch
        )
      });
    } catch (e) {
      amb = await Ambulance.findOne({ where: { vehicleNo: searchVal.toUpperCase() } });
    }

    if (!amb && user) {
      amb = await Ambulance.findOne({
        where: { driverName: user.name }
      });
    }
  }
  if (!amb && typeof idOrUuid === 'string') {
    const cleanRaw = idOrUuid.replace(/[\s\-]+/g, '').toLowerCase();
    const { sequelize } = require('../utils/db');
    try {
      amb = await Ambulance.findOne({
        where: sequelize.where(
          sequelize.fn('LOWER', sequelize.fn('REPLACE', sequelize.col('vehicleNo'), '-', '')),
          cleanRaw
        )
      });
    } catch (e) {
      amb = await Ambulance.findOne({ where: { vehicleNo: idOrUuid.toUpperCase() } });
    }
  }
  return amb;
}

const SEED_AMBULANCE_PREFIXES = ['AMB-'];

/**
 * @route GET /api/ambulances/all
 * @desc Get ALL ambulances including pending, rejected, and suspended (City Admin War Room only)
 */
router.get('/all', verifyToken(['city_admin']), async (req, res) => {
  try {
    const list = await Ambulance.findAll({
      order: [['createdAt', 'DESC']],
      raw: true
    });
    return res.json((list || []).map(a => {
      const hasMfa = Boolean(a.totp_secret);
      const safe = sanitizeEntity(a);
      safe.mfa_configured = hasMfa;
      return safe;
    }));
  } catch (err) {
    console.error('[AMBULANCES API] Fetch all error:', err.message);
    return res.status(500).json({ error: 'Failed to fetch all ambulances' });
  }
});

/**
 * @route GET /api/ambulances
 * @desc Get all registered ambulances
 */
router.get('/', async (req, res) => {
  try {
    let list = await Ambulance.findAll({
      order: [['createdAt', 'DESC']],
      raw: true
    });

    if (!list) {
      list = [];
    }

    // Strict Filter: Never return hardcoded demo or unapproved ambulances
    list = list.filter(a => {
      if (!a || !a.vehicleNo) return false;
      const vNo = String(a.vehicleNo).toUpperCase();
      if (SEED_AMBULANCE_PREFIXES.some(pfx => vNo.startsWith(pfx.toUpperCase()))) return false;
      const verifiedStatus = String(a.verification_status || '').toUpperCase();
      return (a.is_active === true || a.is_active === 1) && ['APPROVED', 'VERIFIED'].includes(verifiedStatus);
    }).map(sanitizeEntity);

    return res.json(list);
  } catch (err) {
    console.error('[AMBULANCES API] Fetch error:', err.message);
    return res.status(500).json({ error: 'Failed to fetch ambulances' });
  }
});

/**
 * @route POST /api/ambulances/register
 * @desc Public/Manual registration portal for ambulances
 */
router.post('/register', async (req, res) => {
  const { vehicleNo, type, driverName, contactInfo, password, ownerId, lat, lng, latitude, longitude, stationName, station_name } = req.body;
  if (!vehicleNo || !driverName || !password) {
    return res.status(400).json({ error: 'Vehicle number, Driver Name, and Password are required' });
  }

  const parsedLat = parseFloat(latitude !== undefined ? latitude : lat);
  const parsedLng = parseFloat(longitude !== undefined ? longitude : lng);
  if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng) || (parsedLat === 0 && parsedLng === 0)) {
    return res.status(400).json({ error: 'Valid base station location (lat, lng) is required' });
  }

  try {
    const existing = await Ambulance.findOne({ where: { vehicleNo } });
    if (existing) {
      return res.status(400).json({ error: 'Ambulance vehicle number is already registered' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const ambulance = await Ambulance.create({
      vehicleNo,
      type: type || 'BLS',
      driverName,
      contactInfo: contactInfo || '',
      password: hashedPassword,
      ownerId: ownerId || null,
      latitude: parsedLat,
      longitude: parsedLng,
      station_name: stationName || station_name || 'Base Station',
      is_active: false,
      verification_status: 'PENDING'
    });

    console.log(`[REGISTRY] New ambulance registered manually: ${ambulance.vehicleNo} (${ambulance.id})`);
    return res.status(201).json({
      message: 'Ambulance registered successfully',
      id: ambulance.id,
      vehicleNo: ambulance.vehicleNo
    });
  } catch (err) {
    console.error('[AMBULANCES API] Registration failed:', err.message);
    return res.status(500).json({ error: 'Ambulance registration failed' });
  }
});

/**
 * @route PUT /api/ambulances/:id/settings
 * @desc Update ambulance settings (driver profile, availability, capability)
 */
router.put('/:id/settings', verifyToken(['paramedic', 'ambulance', 'hospital_admin', 'city_admin']), async (req, res) => {
  const { 
    driverName, type, contactInfo, is_active, vehicleNo, hospitalId, 
    equipmentChecklist, crewMembers, licenseNumber, licenseExpiry, 
    isSystemStandard, oxygenCapacityLiters,
    stationName, station_name, latitude, lat, longitude, lng, verification_status
  } = req.body;
  try {
    const amb = await findAmbulanceByPkOrUser(req.params.id);
    if (!amb) {
      return res.status(404).json({ error: 'Ambulance not found' });
    }
    if (!canAccessAmbulance(req.user, amb)) {
      return res.status(403).json({ error: 'Access denied: Cannot modify another ambulance unit' });
    }

    const oldVehicleNo = amb.vehicleNo;

    if (driverName) amb.driverName = driverName;
    if (type) amb.type = type;
    if (contactInfo) amb.contactInfo = contactInfo;
    if (is_active !== undefined && req.user.role === 'city_admin') amb.is_active = is_active;
    else if (is_active !== undefined && req.user.role !== 'city_admin' && amb.verification_status === 'APPROVED') amb.is_active = is_active;
    if (vehicleNo) amb.vehicleNo = vehicleNo;
    if (hospitalId !== undefined) amb.hospital_id = hospitalId || null;
    if (equipmentChecklist !== undefined) amb.equipment_checklist = JSON.stringify(equipmentChecklist || []);
    if (crewMembers !== undefined) amb.crew_members = JSON.stringify(crewMembers || []);
    if (licenseNumber !== undefined) amb.license_number = licenseNumber || null;
    if (licenseExpiry !== undefined) amb.license_expiry = licenseExpiry || null;
    if (isSystemStandard !== undefined) amb.is_system_standard = isSystemStandard;
    if (oxygenCapacityLiters !== undefined) amb.oxygen_capacity_liters = parseInt(oxygenCapacityLiters) || 0;
    if (stationName !== undefined || station_name !== undefined) amb.station_name = stationName ?? station_name;
    const parsedLat = latitude !== undefined ? parseFloat(latitude) : (lat !== undefined ? parseFloat(lat) : undefined);
    const parsedLng = longitude !== undefined ? parseFloat(longitude) : (lng !== undefined ? parseFloat(lng) : undefined);
    if (Number.isFinite(parsedLat)) amb.latitude = parsedLat;
    if (Number.isFinite(parsedLng)) amb.longitude = parsedLng;
    if (verification_status !== undefined && req.user.role === 'city_admin') {
      amb.verification_status = verification_status;
    }

    await amb.save();
    console.log(`[REGISTRY] Ambulance details updated: ${amb.vehicleNo}`);

    if (req.user.role === 'city_admin') {
      await AuditLog.create({
        user_id: req.user.id,
        action: 'UPDATE_AMBULANCE',
        resource: 'Ambulance',
        resource_id: amb.id,
        details: { updatedFields: Object.keys(req.body), vehicleNo: amb.vehicleNo }
      }).catch(() => {});
    }

    // Sync details to associated User table record if exists
    const { User } = require('../utils/db');
    const normalizedEmail = `${oldVehicleNo.replace(/[\s\-]+/g, '').toLowerCase()}@rescuelink.com`;
    const assocUser = await User.findOne({ where: { email: normalizedEmail } });
    if (assocUser) {
      if (driverName) assocUser.name = driverName;
      if (contactInfo) assocUser.mobile = contactInfo;
      if (is_active !== undefined) assocUser.is_active = is_active;
      if (vehicleNo && vehicleNo !== oldVehicleNo) {
        assocUser.email = `${vehicleNo.replace(/[\s\-]+/g, '').toLowerCase()}@rescuelink.com`;
      }
      await assocUser.save();
    }

    return res.json(sanitizeEntity(amb));
  } catch (err) {
    console.error('[AMBULANCES API] Settings update error:', err.message);
    return res.status(500).json({ error: 'Failed to update settings' });
  }
});

/**
 * @route PUT /api/ambulances/:id/push-subscription
 * @desc Store Web Push subscription for ambulance entity
 */
router.put('/:id/push-subscription', verifyToken(['paramedic', 'ambulance', 'city_admin']), async (req, res) => {
  const { subscription } = req.body;
  if (!subscription) {
    return res.status(400).json({ error: 'Push subscription object is required' });
  }
  try {
    const amb = await findAmbulanceByPkOrUser(req.params.id);
    if (!amb) {
      return res.status(404).json({ error: 'Ambulance not found' });
    }
    if (!canAccessAmbulance(req.user, amb)) {
      return res.status(403).json({ error: 'Access denied: Cannot update push subscription for another ambulance' });
    }
    amb.push_subscription = typeof subscription === 'string' ? subscription : JSON.stringify(subscription);
    await amb.save();
    console.log(`[PUSH SUBSCRIPTION] Saved push subscription for Ambulance ${amb.vehicleNo || amb.id}`);
    return res.json({ success: true, message: 'Push subscription updated successfully' });
  } catch (err) {
    console.error('[PUSH SUBSCRIPTION ERROR]', err.message);
    return res.status(500).json({ error: 'Failed to update push subscription' });
  }
});

/**
 * @route DELETE /api/ambulances/:id
 * @desc Delete an ambulance and its associated paramedic user (Admin only)
 */
router.delete('/:id', verifyToken(['city_admin']), async (req, res) => {
  try {
    const { User } = require('../utils/db');
    const amb = await Ambulance.findByPk(req.params.id);
    if (!amb) {
      return res.status(404).json({ error: 'Ambulance not found' });
    }

    // Delete associated paramedic user
    const normalizedEmail = `${amb.vehicleNo.replace(/[\s\-]+/g, '').toLowerCase()}@rescuelink.com`;
    await User.destroy({ where: { email: normalizedEmail } });

    // Delete ambulance
    await amb.destroy();

    // Audit Log
    await AuditLog.create({
      user_id: req.user.id,
      action: 'DELETE_AMBULANCE',
      resource: 'Ambulance',
      resource_id: req.params.id,
      ip_address: req.ip || req.connection.remoteAddress,
      details: { vehicleNo: amb.vehicleNo }
    });

    return res.json({ success: true, message: 'Ambulance and paramedic user deleted successfully' });
  } catch (err) {
    console.error('[AMBULANCES API] Delete failed:', err.message);
    return res.status(500).json({ error: 'Failed to delete ambulance' });
  }
});

/**
 * @route POST /api/ambulances/:id/change-password
 * @desc Change the login password for an ambulance unit (self or city_admin)
 */
router.post('/:id/change-password', verifyToken(['paramedic', 'ambulance', 'city_admin']), async (req, res) => {
  try {
    const amb = await findAmbulanceByPkOrUser(req.params.id);
    if (!amb) return res.status(404).json({ error: 'Ambulance not found' });
    if (!canAccessAmbulance(req.user, amb)) {
      return res.status(403).json({ error: 'Access denied: Cannot change password for another ambulance' });
    }

    const { currentPassword, newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    if (req.user.role !== 'city_admin') {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required' });
      }
      const valid = await bcrypt.compare(currentPassword, amb.password);
      if (!valid) return res.status(401).json({ error: 'Current password is incorrect' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    amb.password = hashedPassword;
    await amb.save();

    const { User } = require('../utils/db');
    const normalizedEmail = `${amb.vehicleNo.replace(/[\s\-]+/g, '').toLowerCase()}@rescuelink.com`;
    const linkedDriver = await User.findOne({ where: { email: normalizedEmail } }).catch(() => null);
    if (linkedDriver) {
      linkedDriver.password = hashedPassword;
      await linkedDriver.save().catch(() => {});
    }

    await AuditLog.create({
      user_id: amb.id,
      action: 'CHANGE_AMBULANCE_PASSWORD',
      resource: 'Ambulance',
      resource_id: amb.id,
      ip_address: req.ip || req.connection.remoteAddress,
      details: { vehicleNo: amb.vehicleNo }
    });

    return res.json({ message: 'Ambulance password updated successfully' });
  } catch (err) {
    console.error('[AMBULANCES API] change-password error:', err.message);
    return res.status(500).json({ error: 'Failed to change ambulance password' });
  }
});

/**
 * @route PUT /api/ambulances/:id/suspend
 * @desc Suspend an ambulance unit (city_admin only)
 */
router.put('/:id/suspend', verifyToken(['city_admin']), async (req, res) => {
  try {
    const amb = await Ambulance.findByPk(req.params.id);
    if (!amb) return res.status(404).json({ error: 'Ambulance not found' });

    amb.is_active = false;
    await amb.save();

    await AuditLog.create({
      user_id: req.user.id,
      action: 'SUSPEND_AMBULANCE',
      resource: 'Ambulance',
      resource_id: amb.id,
      ip_address: req.ip || req.connection.remoteAddress,
      details: { vehicleNo: amb.vehicleNo, reason: req.body.reason || 'Admin action' }
    });

    return res.json({ message: 'Ambulance suspended successfully', is_active: false });
  } catch (err) {
    console.error('[AMBULANCES API] suspend error:', err.message);
    return res.status(500).json({ error: 'Failed to suspend ambulance' });
  }
});

/**
 * @route PUT /api/ambulances/:id/restore
 * @desc Restore a suspended ambulance unit (city_admin only)
 */
router.put('/:id/restore', verifyToken(['city_admin']), async (req, res) => {
  try {
    const amb = await Ambulance.findByPk(req.params.id);
    if (!amb) return res.status(404).json({ error: 'Ambulance not found' });

    amb.is_active = true;
    await amb.save();

    await AuditLog.create({
      user_id: req.user.id,
      action: 'RESTORE_AMBULANCE',
      resource: 'Ambulance',
      resource_id: amb.id,
      ip_address: req.ip || req.connection.remoteAddress,
      details: { vehicleNo: amb.vehicleNo }
    });

    return res.json({ message: 'Ambulance restored successfully', is_active: true });
  } catch (err) {
    console.error('[AMBULANCES API] restore error:', err.message);
    return res.status(500).json({ error: 'Failed to restore ambulance' });
  }
});

/**
 * @route GET /api/ambulances/:id
 * @desc Get ambulance by ID
 */
router.get('/:id', async (req, res) => {
  try {
    const amb = await findAmbulanceByPkOrUser(req.params.id);
    if (!amb) {
      return res.status(404).json({ error: 'Ambulance not found' });
    }
    // Return plain JSON so all snake_case fields (equipment_checklist, crew_members, etc.) are included
    return res.json(sanitizeEntity(amb));
  } catch (err) {
    console.error('[AMBULANCES API] Fetch single error:', err.message);
    return res.status(500).json({ error: 'Failed to fetch ambulance' });
  }
});

module.exports = router;

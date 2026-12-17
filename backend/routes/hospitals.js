const express = require('express');
const router = express.Router();
const { Hospital, AuditLog } = require('../utils/db');
const { verifyToken } = require('../middleware/auth');
const cache = require('../utils/cache');
const { canAccessHospital, sanitizeEntity } = require('../utils/rbac');

const ALL_HOSPITALS_CACHE_KEY = 'hospitals:all';

const SEED_HOSPITAL_KEYWORDS = ['City General', 'Apollo', 'Manipal', 'Apex', 'National', 'Fortis', 'Max', 'Aditya K Hospital'];

/**
 * @route GET /api/hospitals
 * @desc Get all hospitals (Registered tenant list)
 */
router.get('/', async (req, res) => {
  try {
    let hospitals = await Hospital.findAll({
      order: [['createdAt', 'DESC']]
    });

    if (!hospitals) {
      hospitals = [];
    }

    const LEGACY_SEED_IDS = ['hosp_default_1', 'hosp_default_2', 'hosp_default_3', 'hosp-1', 'hosp-2', 'hosp-3', 'hosp-4'];
    const plainHospitals = hospitals
      .map(h => (typeof h.toJSON === 'function' ? h.toJSON() : h))
      .filter(h => {
        if (!h || !h.id) return false;
        if (LEGACY_SEED_IDS.includes(h.id)) return false;
        const verifiedStatus = String(h.verification_status || '').toUpperCase();
        return (h.is_active === true || h.is_active === 1) && ['APPROVED', 'VERIFIED'].includes(verifiedStatus);
      })
      .map(sanitizeEntity);

    return res.json(plainHospitals);
  } catch (err) {
    console.error('[HOSPITALS API] Fetch hospitals error:', err.message);
    return res.status(500).json({ error: 'Failed to fetch hospitals' });
  }
});

/**
 * @route GET /api/hospitals/purge-demo-entities
 * @desc Purge historical demo/seeded entities from database
 */
router.get('/purge-demo-entities', verifyToken(['city_admin']), async (req, res) => {
  try {
    const { Ambulance } = require('../utils/db');
    const { Op } = require('sequelize');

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

    try {
      await cache.del(ALL_HOSPITALS_CACHE_KEY);
    } catch (cErr) {}

    const remainingHospitals = await Hospital.findAll({ order: [['createdAt', 'DESC']] });
    const remainingAmbulances = await Ambulance.findAll({ order: [['createdAt', 'DESC']] });

    return res.json({
      success: true,
      message: `Purged ${delH} demo hospitals and ${delA} demo ambulances.`,
      remainingHospitals,
      remainingAmbulances
    });
  } catch (err) {
    console.error('[PURGE ROUTE ERROR]', err.message);
    return res.status(500).json({ error: err.message });
  }
});

/**
 * @route GET /api/hospitals/all
 * @desc Get all hospitals including inactive ones (Admin only)
 */
router.get('/all', verifyToken(['city_admin']), async (req, res) => {
  try {
    const hospitals = await Hospital.findAll({
      order: [['createdAt', 'DESC']]
    });
    return res.json((hospitals || []).map(sanitizeEntity));
  } catch (err) {
    console.error('[HOSPITALS API] Fetch all hospitals error:', err.message);
    return res.status(500).json({ error: 'Failed to fetch all hospitals' });
  }
});

/**
 * @route GET /api/hospitals/:id
 * @desc Get details of a single hospital
 */
router.get('/:id', async (req, res) => {
  const cacheKey = `hospitals:${req.params.id}`;
  try {
    const cached = await cache.get(cacheKey);
    if (cached) {
      return res.json(sanitizeEntity(cached));
    }

    const hospital = await Hospital.findByPk(req.params.id);
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital not found' });
    }

    const hospitalData = sanitizeEntity(hospital);
    await cache.set(cacheKey, hospitalData, 60); // Cache for 60 seconds
    return res.json(hospitalData);
  } catch (err) {
    console.error('[HOSPITALS API] Fetch hospital by ID error:', err.message);
    return res.status(500).json({ error: 'Failed to fetch hospital details' });
  }
});

/**
 * @route POST /api/hospitals
 * @desc Onboard a new Hospital (Tenant creation) - Admin only
 */
router.post('/', verifyToken(['city_admin']), async (req, res) => {
  const { name, city, state, lat, lng, contact_number, total_beds, icu_beds, ventilators } = req.body;
  if (!name) {
    return res.status(400).json({ error: 'Hospital name is required' });
  }

  try {
    const hospital = await Hospital.create({
      name,
      city,
      state,
      lat: lat || 0.0,
      lng: lng || 0.0,
      contact_number,
      total_beds: total_beds || 0,
      icu_beds: icu_beds || 0,
      ventilators: ventilators || 0,
      is_active: true
    });

    // Invalidate caches
    await cache.del(ALL_HOSPITALS_CACHE_KEY);

    // Write to AuditLog
    await AuditLog.create({
      user_id: req.user.id,
      action: 'ONBOARD_HOSPITAL',
      resource: 'Hospital',
      resource_id: hospital.id,
      ip_address: req.ip || req.connection.remoteAddress,
      details: { name: hospital.name, city: hospital.city }
    });

    console.log(`[TENANT] Onboarded new hospital tenant: ${hospital.name} (${hospital.id})`);
    return res.status(201).json(hospital);
  } catch (err) {
    console.error('[HOSPITALS API] Error creating hospital tenant:', err.message);
    return res.status(500).json({ error: 'Failed to onboard hospital tenant' });
  }
});

/**
 * @route PUT /api/hospitals/:id
 * @desc Update hospital tenant details (staff or admin)
 */
router.put('/:id', verifyToken(['hospital_admin', 'city_admin']), async (req, res) => {
  try {
    const hospital = await Hospital.findByPk(req.params.id);
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital not found' });
    }

    // Verify tenant authorization (hospital admins can only update their own hospital)
    if (req.user.role === 'hospital_admin' && req.user.hospital_id !== req.params.id) {
      return res.status(403).json({ error: 'Access denied: Cannot manage other hospitals' });
    }

    const { 
      name, city, state, lat, lng, contact_number, total_beds, icu_beds, ventilators, is_active,
      license_number, departments, bay_capacity, trauma_tier, accreditation_id,
      address, email, verification_status
    } = req.body;

    if (name) hospital.name = name;
    if (city !== undefined) hospital.city = city;
    if (state !== undefined) hospital.state = state;
    if (address !== undefined) hospital.address = address;
    if (email !== undefined && req.user.role === 'city_admin') hospital.email = email;
    if (lat !== undefined && Number.isFinite(parseFloat(lat))) hospital.lat = parseFloat(lat);
    if (lng !== undefined && Number.isFinite(parseFloat(lng))) hospital.lng = parseFloat(lng);
    if (contact_number !== undefined) hospital.contact_number = contact_number;
    if (total_beds !== undefined) hospital.total_beds = parseInt(total_beds, 10) || 0;
    if (icu_beds !== undefined) hospital.icu_beds = parseInt(icu_beds, 10) || 0;
    if (ventilators !== undefined) hospital.ventilators = parseInt(ventilators, 10) || 0;
    if (is_active !== undefined && req.user.role === 'city_admin') {
      hospital.is_active = is_active;
      const { User } = require('../utils/db');
      await User.update({ is_active }, { where: { hospital_id: hospital.id } });
    }
    if (verification_status !== undefined && req.user.role === 'city_admin') {
      hospital.verification_status = verification_status;
    }

    if (license_number !== undefined) hospital.license_number = license_number;
    if (departments !== undefined) hospital.departments = Array.isArray(departments) ? JSON.stringify(departments) : departments;
    if (bay_capacity !== undefined) hospital.bay_capacity = bay_capacity;
    if (trauma_tier !== undefined) hospital.trauma_tier = trauma_tier;
    if (accreditation_id !== undefined) hospital.accreditation_id = accreditation_id;

    await hospital.save();

    // Invalidate caches
    await cache.del(ALL_HOSPITALS_CACHE_KEY);
    await cache.del(`hospitals:${req.params.id}`);

    await AuditLog.create({
      user_id: req.user.id,
      action: 'UPDATE_HOSPITAL',
      resource: 'Hospital',
      resource_id: hospital.id,
      ip_address: req.ip || req.connection.remoteAddress,
      details: { updatedFields: Object.keys(req.body) }
    });

    console.log(`[TENANT] Updated hospital tenant: ${hospital.name} (${hospital.id})`);
    return res.json(hospital);
  } catch (err) {
    console.error('[HOSPITALS API] Error updating hospital:', err.message);
    return res.status(500).json({ error: 'Failed to update hospital details' });
  }
});

/**
 * @route PUT /api/hospitals/:id/push-subscription
 * @desc Store Web Push subscription for hospital entity
 */
router.put('/:id/push-subscription', verifyToken(['hospital_admin', 'doctor', 'city_admin']), async (req, res) => {
  if (!canAccessHospital(req.user, req.params.id)) {
    return res.status(403).json({ error: 'Access denied: Cannot update push subscription for another hospital' });
  }
  const { subscription } = req.body;
  if (!subscription) {
    return res.status(400).json({ error: 'Push subscription object is required' });
  }
  try {
    const hospital = await Hospital.findByPk(req.params.id);
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital not found' });
    }
    hospital.push_subscription = typeof subscription === 'string' ? subscription : JSON.stringify(subscription);
    await hospital.save();
    console.log(`[PUSH SUBSCRIPTION] Saved push subscription for Hospital ${hospital.id}`);
    return res.json({ success: true, message: 'Push subscription updated successfully' });
  } catch (err) {
    console.error('[PUSH SUBSCRIPTION ERROR]', err.message);
    return res.status(500).json({ error: 'Failed to update push subscription' });
  }
});


/**
 * @route PUT /api/hospitals/:id/suspend
 * @desc Suspend a hospital (set is_active = false, city_admin only)
 */
router.put('/:id/suspend', verifyToken(['city_admin']), async (req, res) => {
  try {
    const hospital = await Hospital.findByPk(req.params.id);
    if (!hospital) return res.status(404).json({ error: 'Hospital not found' });

    hospital.is_active = false;
    await hospital.save();
    await cache.del(ALL_HOSPITALS_CACHE_KEY);
    await cache.del(`hospitals:${req.params.id}`);

    await AuditLog.create({
      user_id: req.user.id,
      action: 'SUSPEND_HOSPITAL',
      resource: 'Hospital',
      resource_id: hospital.id,
      ip_address: req.ip || req.connection.remoteAddress,
      details: { name: hospital.name, reason: req.body.reason || 'Admin action' }
    });

    return res.json({ message: 'Hospital suspended successfully', is_active: false });
  } catch (err) {
    console.error('[HOSPITALS API] suspend error:', err.message);
    return res.status(500).json({ error: 'Failed to suspend hospital' });
  }
});

/**
 * @route PUT /api/hospitals/:id/restore
 * @desc Restore a suspended hospital (city_admin only)
 */
router.put('/:id/restore', verifyToken(['city_admin']), async (req, res) => {
  try {
    const hospital = await Hospital.findByPk(req.params.id);
    if (!hospital) return res.status(404).json({ error: 'Hospital not found' });

    hospital.is_active = true;
    await hospital.save();
    await cache.del(ALL_HOSPITALS_CACHE_KEY);
    await cache.del(`hospitals:${req.params.id}`);

    await AuditLog.create({
      user_id: req.user.id,
      action: 'RESTORE_HOSPITAL',
      resource: 'Hospital',
      resource_id: hospital.id,
      ip_address: req.ip || req.connection.remoteAddress,
      details: { name: hospital.name }
    });

    return res.json({ message: 'Hospital restored successfully', is_active: true });
  } catch (err) {
    console.error('[HOSPITALS API] restore error:', err.message);
    return res.status(500).json({ error: 'Failed to restore hospital' });
  }
});

/**
 * @route POST /api/hospitals/:id/change-password
 * @desc Change the login password of the hospital's admin user account
 */
router.post('/:id/change-password', verifyToken(['hospital_admin', 'city_admin']), async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    const { User } = require('../utils/db');
    const bcrypt = require('bcryptjs');

    // Find the hospital admin user for this hospital
    let adminUser;
    if (req.user.role === 'city_admin') {
      // City admin can target any hospital admin; find by hospital_id
      adminUser = await User.findOne({ where: { hospital_id: req.params.id, role: 'hospital_admin' } });
    } else {
      // hospital_admin can only change their own password
      adminUser = await User.findByPk(req.user.id);
      if (adminUser.hospital_id !== req.params.id) {
        return res.status(403).json({ error: 'Access denied: Hospital mismatch' });
      }
    }

    if (!adminUser) return res.status(404).json({ error: 'Hospital admin account not found' });

    // Self change requires current password
    if (req.user.role === 'hospital_admin') {
      if (!currentPassword) return res.status(400).json({ error: 'Current password is required' });
      const valid = await bcrypt.compare(currentPassword, adminUser.password);
      if (!valid) return res.status(401).json({ error: 'Current password is incorrect' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    adminUser.password = hashedPassword;
    await adminUser.save();

    const hospRecord = await Hospital.findByPk(req.params.id).catch(() => null);
    if (hospRecord) {
      hospRecord.password = hashedPassword;
      await hospRecord.save().catch(() => {});
    }

    await AuditLog.create({
      user_id: req.user.id,
      action: 'CHANGE_HOSPITAL_PASSWORD',
      resource: 'Hospital',
      resource_id: req.params.id,
      ip_address: req.ip || req.connection.remoteAddress,
      details: { adminEmail: adminUser.email }
    });

    return res.json({ message: 'Hospital admin password updated successfully' });
  } catch (err) {
    console.error('[HOSPITALS API] change-password error:', err.message);
    return res.status(500).json({ error: 'Failed to change hospital password' });
  }
});



/**
 * @route POST /api/hospitals/register
 * @desc Public/Manual registration portal for hospitals
 */
router.post('/register', async (req, res) => {
  const { name, city, state, lat, lng, contact_number, total_beds, icu_beds, ventilators, address } = req.body;
  if (!name) {
    return res.status(400).json({ error: 'Hospital name is required' });
  }

  let parsedLat = parseFloat(lat);
  let parsedLng = parseFloat(lng);
  if ((!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) && address) {
    const { geocodeAddress } = require('../utils/geocoder');
    const coords = await geocodeAddress(address);
    if (coords) {
      parsedLat = coords.lat;
      parsedLng = coords.lng;
    }
  }

  if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng) || (parsedLat === 0 && parsedLng === 0)) {
    return res.status(400).json({ error: 'Valid hospital physical coordinates (lat, lng or address) are required' });
  }

  try {
    const hospital = await Hospital.create({
      name,
      city,
      state,
      address: address || null,
      lat: parsedLat,
      lng: parsedLng,
      contact_number,
      total_beds: total_beds || 50,
      icu_beds: icu_beds || 10,
      ventilators: ventilators || 5,
      is_active: false,
      verification_status: 'PENDING'
    });

    await cache.del(ALL_HOSPITALS_CACHE_KEY);
    console.log(`[REGISTRY] New hospital registered manually: ${hospital.name} (${hospital.id})`);
    return res.status(201).json(hospital);
  } catch (err) {
    console.error('[HOSPITALS API] Registration failed:', err.message);
    return res.status(500).json({ error: 'Hospital registration failed' });
  }
});

/**
 * @route GET /api/hospitals/:id/doctors
 * @desc Get all doctors associated with the hospital
 */
router.get('/:id/doctors', verifyToken(['hospital_admin', 'doctor', 'city_admin']), async (req, res) => {
  if (!canAccessHospital(req.user, req.params.id)) {
    return res.status(403).json({ error: 'Access denied: Cannot view doctors of another hospital' });
  }
  try {
    const { User } = require('../utils/db');
    const doctors = await User.findAll({
      where: { hospital_id: req.params.id, role: 'doctor', is_active: true },
      attributes: ['id', 'name', 'email', 'mobile', 'specialty', 'is_on_duty', 'doctor_status']
    });
    return res.json(doctors);
  } catch (err) {
    console.error('[HOSPITALS API] Get doctors failed:', err.message);
    return res.status(500).json({ error: 'Failed to fetch doctors list' });
  }
});

/**
 * @route POST /api/hospitals/:id/doctors
 * @desc Add/register a new doctor to the hospital
 */
router.post('/:id/doctors', verifyToken(['hospital_admin', 'city_admin']), async (req, res) => {
  if (!canAccessHospital(req.user, req.params.id)) {
    return res.status(403).json({ error: 'Access denied: Cannot add doctors to another hospital' });
  }
  const { name, email, password, specialty, mobile } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email, and password are required' });
  }

  try {
    const { User, DoctorHospital } = require('../utils/db');
    const existing = await User.findOne({ where: { email: email.toLowerCase() } });
    if (existing) {
      return res.status(400).json({ error: 'Email account already registered' });
    }

    const bcrypt = require('bcryptjs');
    const passwordHash = await bcrypt.hash(password, 10);

    const doctorUser = await User.create({
      name,
      email: email.toLowerCase(),
      password: passwordHash,
      role: 'doctor',
      mobile: mobile || '',
      hospital_id: req.params.id,
      specialty: specialty || 'General Medicine',
      is_on_duty: true,
      doctor_status: 'AVAILABLE',
      is_active: true
    });

    if (DoctorHospital) {
      await DoctorHospital.create({
        doctorId: doctorUser.id,
        hospitalId: req.params.id
      });
    }

    console.log(`[STAFF] New doctor registered: ${doctorUser.email} for hospital ${req.params.id}`);
    return res.status(201).json({
      id: doctorUser.id,
      name: doctorUser.name,
      email: doctorUser.email,
      specialty: doctorUser.specialty
    });
  } catch (err) {
    console.error('[HOSPITALS API] Invite doctor failed:', err.message);
    return res.status(500).json({ error: 'Failed to add doctor to hospital registry' });
  }
});

/**
 * @route PUT /api/hospitals/:id/doctors/:doctorId
 * @desc Update a doctor's shift/duty status
 */
router.put('/:id/doctors/:doctorId', verifyToken(['hospital_admin', 'doctor', 'city_admin']), async (req, res) => {
  if (!canAccessHospital(req.user, req.params.id)) {
    return res.status(403).json({ error: 'Access denied: Cannot update doctors of another hospital' });
  }
  if (req.user.role === 'doctor' && String(req.user.id) !== String(req.params.doctorId)) {
    return res.status(403).json({ error: 'Access denied: Doctors can only update their own duty status' });
  }
  const { isOnDuty, doctorStatus } = req.body;

  try {
    const { User } = require('../utils/db');
    const doctor = await User.findOne({
      where: { id: req.params.doctorId, hospital_id: req.params.id, role: 'doctor' }
    });

    if (!doctor) {
      return res.status(404).json({ error: 'Doctor not found at this hospital' });
    }

    if (isOnDuty !== undefined) doctor.is_on_duty = isOnDuty;
    if (doctorStatus !== undefined) doctor.doctor_status = doctorStatus;

    await doctor.save();

    console.log(`[STAFF] Updated doctor ${doctor.name} status: duty=${doctor.is_on_duty}, status=${doctor.doctor_status}`);
    return res.json({
      id: doctor.id,
      name: doctor.name,
      is_on_duty: doctor.is_on_duty,
      doctor_status: doctor.doctor_status
    });
  } catch (err) {
    console.error('[HOSPITALS API] Update doctor status failed:', err.message);
    return res.status(500).json({ error: 'Failed to update doctor status' });
  }
});

/**
 * @route GET /api/hospitals/:id/beds
 * @desc Get bed tracking layouts for a hospital
 */
router.get('/:id/beds', verifyToken(['hospital_admin', 'doctor', 'city_admin']), async (req, res) => {
  if (!canAccessHospital(req.user, req.params.id)) {
    return res.status(403).json({ error: 'Access denied: Cannot view bed layout of another hospital' });
  }
  try {
    const hospital = await Hospital.findByPk(req.params.id);
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital not found' });
    }
    let beds = [];
    if (hospital.bed_statuses) {
      try {
        beds = JSON.parse(hospital.bed_statuses);
      } catch (e) {
        beds = [];
      }
    }
    if (beds.length === 0) {
      // Default beds structure
      beds = Array.from({ length: 12 }, (_, i) => ({
        id: i + 1,
        status: i % 3 === 0 ? 'OCCUPIED' : i % 4 === 0 ? 'RESERVED' : 'AVAILABLE',
        label: `Bed ${(i + 1).toString().padStart(2, '0')}`
      }));
      hospital.bed_statuses = JSON.stringify(beds);
      await hospital.save();
    }
    return res.json(beds);
  } catch (err) {
    console.error('[HOSPITALS API] Get beds error:', err.message);
    return res.status(500).json({ error: 'Failed to fetch bed layout' });
  }
});

/**
 * @route PUT /api/hospitals/:id/beds
 * @desc Update bed tracking layouts for a hospital
 */
router.put('/:id/beds', verifyToken(['hospital_admin', 'doctor', 'city_admin']), async (req, res) => {
  if (!canAccessHospital(req.user, req.params.id)) {
    return res.status(403).json({ error: 'Access denied: Cannot update bed layout of another hospital' });
  }
  const { beds } = req.body;
  if (!Array.isArray(beds)) {
    return res.status(400).json({ error: 'Beds must be an array' });
  }
  try {
    const hospital = await Hospital.findByPk(req.params.id);
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital not found' });
    }
    hospital.bed_statuses = JSON.stringify(beds);
    await hospital.save();
    return res.json({ success: true, beds });
  } catch (err) {
    console.error('[HOSPITALS API] Update beds error:', err.message);
    return res.status(500).json({ error: 'Failed to save bed layout' });
  }
});

const STANDARD_BLOOD_GROUPS = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];

function parseBloodInventory(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * @route GET /api/hospitals/:id/blood-inventory
 * @desc Get blood bank unit inventory for a verified hospital
 */
router.get('/:id/blood-inventory', verifyToken(['hospital_admin', 'doctor', 'paramedic', 'city_admin']), async (req, res) => {
  try {
    const hospital = await Hospital.findByPk(req.params.id);
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital not found' });
    }
    const existing = parseBloodInventory(hospital.blood_inventory);
    const inventory = {};
    for (const bg of STANDARD_BLOOD_GROUPS) {
      inventory[bg] = Number.isFinite(Number(existing[bg])) ? Math.max(0, Number(existing[bg])) : 0;
    }
    inventory.updatedAt = existing.updatedAt || null;
    return res.json({ hospitalId: hospital.id, hospitalName: hospital.name, inventory });
  } catch (err) {
    console.error('[HOSPITALS API] Get blood inventory error:', err.message);
    return res.status(500).json({ error: 'Failed to fetch blood inventory' });
  }
});

/**
 * @route PUT /api/hospitals/:id/blood-inventory
 * @desc Update verified hospital on-site blood bank unit inventory (Hospital owner or City Admin only)
 */
router.put('/:id/blood-inventory', verifyToken(['hospital_admin', 'doctor', 'city_admin']), async (req, res) => {
  if (!canAccessHospital(req.user, req.params.id)) {
    return res.status(403).json({ error: 'Access denied: Cannot update blood inventory of another hospital' });
  }
  const incoming = req.body?.inventory || req.body || {};
  try {
    const hospital = await Hospital.findByPk(req.params.id);
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital not found' });
    }
    const sanitized = { updatedAt: new Date().toISOString() };
    for (const bg of STANDARD_BLOOD_GROUPS) {
      const val = Number(incoming[bg]);
      sanitized[bg] = Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
    }
    hospital.blood_inventory = JSON.stringify(sanitized);
    await hospital.save();
    try { await cache.del(ALL_HOSPITALS_CACHE_KEY); } catch {}
    return res.json({ success: true, hospitalId: hospital.id, inventory: sanitized });
  } catch (err) {
    console.error('[HOSPITALS API] Update blood inventory error:', err.message);
    return res.status(500).json({ error: 'Failed to save blood inventory' });
  }
});

/**
 * @route DELETE /api/hospitals/:id
 * @desc Delete a hospital and its associated users (Admin only)
 */
router.delete('/:id', verifyToken(['city_admin']), async (req, res) => {
  try {
    const hospital = await Hospital.findByPk(req.params.id);
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital not found' });
    }

    const { User } = require('../utils/db');
    // Delete associated hospital users
    await User.destroy({ where: { hospital_id: hospital.id } });
    
    // Delete hospital
    await hospital.destroy();

    // Invalidate caches
    await cache.del(ALL_HOSPITALS_CACHE_KEY);

    // Audit Log
    await AuditLog.create({
      user_id: req.user.id,
      action: 'DELETE_HOSPITAL',
      resource: 'Hospital',
      resource_id: req.params.id,
      ip_address: req.ip || req.connection.remoteAddress,
      details: { name: hospital.name }
    });

    return res.json({ success: true, message: 'Hospital and associated users deleted successfully' });
  } catch (err) {
    console.error('[HOSPITALS API] Delete failed:', err.message);
    return res.status(500).json({ error: 'Failed to delete hospital' });
  }
});

module.exports = router;

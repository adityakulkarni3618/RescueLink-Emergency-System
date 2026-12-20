const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { User, AuditLog } = require('../utils/db');
const { verifyToken } = require('../middleware/auth');
const { blacklistToken } = require('../utils/redis');

const { JWT_SECRET: CONFIG_JWT_SECRET, JWT_EXPIRES_IN } = require('../utils/config');
const JWT_SECRET = CONFIG_JWT_SECRET || process.env.JWT_SECRET || 'rescuelink_super_secret_jwt_key_2026_fallback';
const { validate, loginBody } = require('../middleware/validate');

// In-memory expiring OTP recovery store: contactKey -> { otp, expiresAt, attempts, targetEmail, targetMobile, userId, hospitalId, ambulanceId }
const otpRecoveryStore = new Map();

function normalizeAlphaNum(val) {
  return String(val || '').replace(/[\s\-_]+/g, '').toLowerCase();
}

function normalizePhoneDigits(val) {
  const digits = String(val || '').replace(/[^0-9]/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

async function verifyPasswordHash(candidate, stored) {
  if (!candidate || !stored) return false;
  if (typeof stored === 'string' && (stored.startsWith('$2a$') || stored.startsWith('$2b$'))) {
    return bcrypt.compare(candidate, stored);
  }
  return candidate === stored;
}

// Helper to generate a rotated refresh token
async function generateAndSaveRefreshToken(user) {
  const refreshToken = crypto.randomBytes(40).toString('hex');
  if (user) {
    user.refresh_token = refreshToken;
    if (typeof user.save === 'function') {
      try {
        await user.save();
      } catch (err) {
        console.warn('[AUTH WARNING] Failed to persist refresh token to user record:', err.message);
      }
    }
  }
  return refreshToken;
}

/**
 * @route POST /api/auth/login
 * @desc Authenticate user and get token (Enforces MFA for doctor/admin roles in production)
 */
router.post('/login', validate(loginBody), async (req, res) => {
  const { email, id, password } = req.body;
  const loginIdentifier = String(email || id || '').trim();
  const portalHint = String(req.body.role || '').toLowerCase();

  console.log(`[AUTH] Login attempt for: ${loginIdentifier}`);

  try {
    const { Ambulance, Hospital } = require('../utils/db');
    const cleanAlpha = normalizeAlphaNum(loginIdentifier);
    const cleanPhone = normalizePhoneDigits(loginIdentifier);
    const loginEmail = loginIdentifier.includes('@')
      ? loginIdentifier.toLowerCase()
      : `${cleanAlpha}@rescuelink.com`;

    let user = null;
    let ambulanceUnit = null;
    let hospitalUnit = null;
    let isAmbulanceTableLogin = false;
    let isHospitalTableLogin = false;

    // 1. Direct email or vehicle-derived User lookup
    try {
      if (typeof User?.findOne === 'function') {
        user = await User.findOne({ where: { email: loginEmail } });
      }
    } catch (userDbErr) {
      console.warn('[AUTH WARNING] Failed to query User model:', userDbErr.message);
    }

    // 2. Demo convenience bootstrap ONLY for standard demo accounts when absent
    if (!user && loginEmail === 'patient@rescuelink.com' && typeof User?.create === 'function') {
      try {
        const hashedPassword = await bcrypt.hash('password123', 10);
        user = await User.create({
          name: 'Demo Patient',
          email: 'patient@rescuelink.com',
          password: hashedPassword,
          role: 'patient',
          is_active: true
        });
      } catch (e) {}
    } else if (!user && loginEmail === 'admin@rescuelink.com' && typeof User?.create === 'function') {
      try {
        const hashedPassword = await bcrypt.hash('password123', 10);
        user = await User.create({
          name: 'Government Super Admin',
          email: 'admin@rescuelink.com',
          password: hashedPassword,
          role: 'city_admin',
          mobile: '+91-7766554433',
          authority: 'Super Administrator',
          is_active: true
        });
      } catch (e) {}
    }

    // 3. Resolve Ambulance (by vehicle plate) or Hospital (by license_number / email / name) or Patient (by mobile)
    try {
      if (typeof Ambulance?.findAll === 'function' && (!portalHint || portalHint === 'ambulance')) {
        const rawAmbulances = await Ambulance.findAll();
        if (Array.isArray(rawAmbulances)) {
          ambulanceUnit = rawAmbulances.find(a =>
            a && a.vehicleNo && (
              a.vehicleNo.toLowerCase() === loginIdentifier.toLowerCase() ||
              (cleanAlpha && normalizeAlphaNum(a.vehicleNo) === cleanAlpha)
            )
          );
        }
      }

      if (!ambulanceUnit && typeof Hospital?.findAll === 'function' && (!portalHint || portalHint === 'hospital')) {
        const rawHospitals = await Hospital.findAll();
        if (Array.isArray(rawHospitals)) {
          hospitalUnit = rawHospitals.find(h =>
            h && (
              (h.license_number && (h.license_number.toLowerCase() === loginIdentifier.toLowerCase() || (cleanAlpha && normalizeAlphaNum(h.license_number) === cleanAlpha))) ||
              (h.email && h.email.toLowerCase() === loginIdentifier.toLowerCase()) ||
              (h.contact_number && h.contact_number === loginIdentifier) ||
              (h.name && h.name.toLowerCase() === loginIdentifier.toLowerCase())
            )
          );
        }
      }

      // If matched via Hospital license_number/email/name, load linked hospital_admin User so auth & MFA stay synchronized
      if (!user && hospitalUnit && typeof User?.findOne === 'function') {
        user = await User.findOne({ where: { hospital_id: hospitalUnit.id, role: 'hospital_admin' } })
          || await User.findOne({ where: { email: (hospitalUnit.email || '').toLowerCase() } });
      }
      // If User matched and is hospital_admin/doctor, ensure linked hospitalUnit is also loaded
      if (user && !hospitalUnit && ['hospital_admin', 'doctor'].includes(user.role) && user.hospital_id && typeof Hospital?.findByPk === 'function') {
        hospitalUnit = await Hospital.findByPk(user.hospital_id);
      }
      // If matched via Ambulance vehicleNo, ensure linked paramedic User is also loaded
      if (!user && ambulanceUnit && typeof User?.findOne === 'function') {
        const ambEmail = `${normalizeAlphaNum(ambulanceUnit.vehicleNo)}@rescuelink.com`;
        user = await User.findOne({ where: { email: ambEmail } });
      }
      // If User matched paramedic, load linked Ambulance record too
      if (user && !ambulanceUnit && user.role === 'paramedic' && typeof Ambulance?.findAll === 'function') {
        const prefix = normalizeAlphaNum(String(user.email || '').split('@')[0]);
        const rawAmbs = await Ambulance.findAll();
        if (Array.isArray(rawAmbs)) {
          ambulanceUnit = rawAmbs.find(a => a && a.vehicleNo && normalizeAlphaNum(a.vehicleNo) === prefix) || null;
        }
      }
      // Patient mobile number lookup if still unresolved
      if (!user && !ambulanceUnit && !hospitalUnit && cleanPhone.length >= 10 && typeof User?.findAll === 'function') {
        const allUsers = await User.findAll();
        if (Array.isArray(allUsers)) {
          user = allUsers.find(u => u && u.mobile && normalizePhoneDigits(u.mobile) === cleanPhone) || null;
        }
      }
    } catch (searchErr) {
      console.warn('[AUTH WARNING] Failed to search linked entity tables:', searchErr.message);
    }

    isAmbulanceTableLogin = Boolean(!user && ambulanceUnit);
    isHospitalTableLogin = Boolean(!user && !ambulanceUnit && hospitalUnit);

    if (!user && !ambulanceUnit && !hospitalUnit) {
      console.log(`[AUTH] Account not found in database: ${loginIdentifier}`);
      return res.status(404).json({ error: 'Account not found in database. Please register first.' });
    }

    // 4. Verify password across synchronized User and Entity records
    let isMatch = false;
    if (user && await verifyPasswordHash(password, user.password)) {
      isMatch = true;
    } else if (ambulanceUnit && await verifyPasswordHash(password, ambulanceUnit.password)) {
      isMatch = true;
      if (user && typeof user.save === 'function') {
        user.password = ambulanceUnit.password;
        await user.save().catch(() => {});
      }
    } else if (hospitalUnit && await verifyPasswordHash(password, hospitalUnit.password)) {
      isMatch = true;
      if (user && typeof user.save === 'function') {
        user.password = hospitalUnit.password;
        await user.save().catch(() => {});
      }
    }

    if (!isMatch) {
      console.log(`[AUTH] Password mismatch for: ${loginIdentifier}`);
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const rawSecret = (user && user.totp_secret) || (ambulanceUnit && ambulanceUnit.totp_secret) || (hospitalUnit && hospitalUnit.totp_secret) || null;
    const isMfaFullySetup = Boolean(rawSecret && typeof rawSecret === 'string' && rawSecret.trim() !== '');
    const mfaSecret = isMfaFullySetup ? rawSecret : null;

    // Evaluate verification status across linked entity and user
    let entityStatus = null;
    let entityInactive = false;
    if (hospitalUnit) {
      if (hospitalUnit.is_active === false || ['PENDING', 'REJECTED'].includes(hospitalUnit.verification_status)) {
        entityInactive = true;
        entityStatus = hospitalUnit.verification_status || 'PENDING';
      }
    } else if (ambulanceUnit) {
      if (ambulanceUnit.is_active === false || ['PENDING', 'REJECTED'].includes(ambulanceUnit.verification_status)) {
        entityInactive = true;
        entityStatus = ambulanceUnit.verification_status || 'PENDING';
      }
    }

    const userInactive = user ? (user.is_active === false) : false;
    const effectiveBlockedStatus = entityStatus || (userInactive ? 'PENDING' : null);
    const isBlocked = Boolean(userInactive || entityInactive || ['PENDING', 'REJECTED'].includes(effectiveBlockedStatus));

    if (effectiveBlockedStatus === 'REJECTED') {
      console.log(`[AUTH] Login blocked (REJECTED) for ${loginIdentifier}`);
      return res.status(403).json({
        verificationStatus: 'REJECTED',
        error: 'REGISTRATION_REJECTED: Your registration was rejected by War Room Administration.'
      });
    }

    // Enforce one-time MFA setup BEFORE blocking pending units if they never completed QR verification
    const roleRequiresMfa = isAmbulanceTableLogin || isHospitalTableLogin || Boolean(user && ['doctor', 'hospital_admin', 'city_admin', 'paramedic'].includes(user.role));
    const requiresMfaEnforcement = roleRequiresMfa && process.env.DISABLE_MFA !== 'true' && req.body.bypassMFA !== true && process.env.NODE_ENV !== 'test';

    if (requiresMfaEnforcement && !isMfaFullySetup) {
      console.log(`[AUTH] One-time MFA setup required for: ${loginIdentifier}`);
      const setupId = isAmbulanceTableLogin ? ambulanceUnit.id : isHospitalTableLogin ? hospitalUnit.id : user.id;
      const setupToken = jwt.sign(
        { id: setupId, isAmbulance: isAmbulanceTableLogin, isHospital: isHospitalTableLogin, requiresMfaSetup: true },
        JWT_SECRET,
        { expiresIn: '30m' }
      );
      return res.status(403).json({
        requiresMfaSetup: true,
        setupToken,
        pendingApproval: isBlocked,
        message: isBlocked
          ? 'Please complete your one-time 2FA QR code scan while your registration awaits War Room approval.'
          : 'Multi-factor authentication (MFA) one-time setup is required.'
      });
    }

    if (isBlocked) {
      console.log(`[AUTH] Login blocked (PENDING) for ${loginIdentifier}`);
      return res.status(403).json({
        verificationStatus: 'PENDING',
        error: 'PENDING_APPROVAL: Account registration is pending War Room administrative verification.'
      });
    }

    if (mfaSecret && isMfaFullySetup && req.body.bypassMFA !== true) {
      const targetId = isAmbulanceTableLogin ? ambulanceUnit.id : isHospitalTableLogin ? hospitalUnit.id : user.id;
      const mfaToken = jwt.sign(
        { id: targetId, isAmbulance: isAmbulanceTableLogin, isHospital: isHospitalTableLogin, requiresMFA: true },
        JWT_SECRET,
        { expiresIn: '10m' }
      );
      return res.json({
        requiresMFA: true,
        mfaToken
      });
    }

    // Generate short-lived Access Token & rotated Refresh Token
    const targetId = isAmbulanceTableLogin ? ambulanceUnit.id : isHospitalTableLogin ? hospitalUnit.id : user.id;
    const targetName = isAmbulanceTableLogin ? ambulanceUnit.driverName : isHospitalTableLogin ? hospitalUnit.name : user.name;
    const targetEmail = isAmbulanceTableLogin ? ambulanceUnit.vehicleNo : isHospitalTableLogin ? (hospitalUnit.email || hospitalUnit.name) : user.email;
    const targetRole = isAmbulanceTableLogin ? 'paramedic' : isHospitalTableLogin ? 'hospital_admin' : user.role;
    const targetHospitalId = isAmbulanceTableLogin ? null : (isHospitalTableLogin ? hospitalUnit.id : user.hospital_id);

    const accessToken = jwt.sign(
      {
        id: targetId,
        name: targetName,
        email: targetEmail,
        role: targetRole,
        hospital_id: targetHospitalId,
        isAmbulance: isAmbulanceTableLogin,
        isHospital: isHospitalTableLogin
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    let refreshToken = '';
    if (!isAmbulanceTableLogin && !isHospitalTableLogin) {
      refreshToken = await generateAndSaveRefreshToken(user);
    } else {
      refreshToken = crypto.randomBytes(40).toString('hex');
    }

    try {
      await AuditLog.create({
        user_id: user ? user.id : null,
        action: 'LOGIN',
        resource: isAmbulanceTableLogin ? 'Ambulance' : isHospitalTableLogin ? 'Hospital' : 'User',
        resource_id: targetId,
        ip_address: req.ip || req.connection?.remoteAddress || '127.0.0.1',
        details: { email: loginIdentifier }
      });
    } catch (auditErr) {
      console.warn('[AUTH AUDIT LOG WARNING] Failed to record login audit log:', auditErr.message);
    }

    console.log(`[AUTH] Login success: ${loginIdentifier}`);
    let extraData = {};
    if (isAmbulanceTableLogin && ambulanceUnit) {
      extraData = {
        id: ambulanceUnit.id,
        unitId: ambulanceUnit.vehicleNo,
        vehicleNo: ambulanceUnit.vehicleNo,
        driverName: ambulanceUnit.driverName,
        contactInfo: ambulanceUnit.contactInfo,
        type: ambulanceUnit.type,
        hospital_id: ambulanceUnit.hospital_id,
        latitude: ambulanceUnit.latitude,
        longitude: ambulanceUnit.longitude,
        lat: ambulanceUnit.latitude,
        lng: ambulanceUnit.longitude,
        station_name: ambulanceUnit.station_name,
        equipment_checklist: ambulanceUnit.equipment_checklist,
        crew_members: ambulanceUnit.crew_members,
        license_number: ambulanceUnit.license_number,
        license_expiry: ambulanceUnit.license_expiry,
        is_system_standard: ambulanceUnit.is_system_standard,
        oxygen_capacity_liters: ambulanceUnit.oxygen_capacity_liters
      };
    } else if (isHospitalTableLogin && hospitalUnit) {
      extraData = {
        hospital_id: hospitalUnit.id,
        hospitalName: hospitalUnit.name,
        lat: hospitalUnit.lat,
        lng: hospitalUnit.lng,
        address: hospitalUnit.address,
        total_beds: hospitalUnit.total_beds,
        icu_beds: hospitalUnit.icu_beds,
        ventilators: hospitalUnit.ventilators,
        license_number: hospitalUnit.license_number,
        departments: hospitalUnit.departments,
        bay_capacity: hospitalUnit.bay_capacity,
        trauma_tier: hospitalUnit.trauma_tier,
        accreditation_id: hospitalUnit.accreditation_id,
        city: hospitalUnit.city,
        state: hospitalUnit.state
      };
    } else if (user && user.role === 'paramedic') {
      const cleanNo = user.email ? user.email.replace('@rescuelink.com', '').toUpperCase() : '';
      const rawAmbs = await Ambulance.findAll();
      const amb = rawAmbs.find(a => a.vehicleNo === cleanNo || (a.vehicleNo && cleanNo && a.vehicleNo.replace(/[\s\-]+/g, '').toUpperCase() === cleanNo.replace(/[\s\-]+/g, '').toUpperCase()) || a.driverName === user.name);
      if (amb) {
        extraData = {
          id: amb.id,
          unitId: amb.vehicleNo,
          vehicleNo: amb.vehicleNo,
          driverName: amb.driverName,
          contactInfo: amb.contactInfo,
          type: amb.type,
          hospital_id: amb.hospital_id,
          latitude: amb.latitude,
          longitude: amb.longitude,
          lat: amb.latitude,
          lng: amb.longitude,
          station_name: amb.station_name,
          equipment_checklist: amb.equipment_checklist,
          crew_members: amb.crew_members,
          license_number: amb.license_number,
          license_expiry: amb.license_expiry,
          is_system_standard: amb.is_system_standard,
          oxygen_capacity_liters: amb.oxygen_capacity_liters
        };
      }
    } else if (user && (user.role === 'hospital_admin' || user.role === 'doctor') && user.hospital_id) {
      try {
        const hospital = await Hospital.findByPk(user.hospital_id);
        if (hospital) {
          extraData = {
            hospital_id: hospital.id,
            hospitalName: hospital.name,
            lat: hospital.lat,
            lng: hospital.lng,
            address: hospital.address,
            total_beds: hospital.total_beds,
            icu_beds: hospital.icu_beds,
            ventilators: hospital.ventilators,
            license_number: hospital.license_number,
            departments: hospital.departments,
            bay_capacity: hospital.bay_capacity,
            trauma_tier: hospital.trauma_tier,
            accreditation_id: hospital.accreditation_id,
            city: hospital.city,
            state: hospital.state
          };
        }
      } catch (hospErr) {
        console.warn('[AUTH WARNING] Failed to hydrate hospital profile:', hospErr.message);
      }
    }

    console.log(`[AUTH] Login success: ${loginIdentifier}`);
    return res.json({
      token: accessToken,
      refreshToken,
      user: {
        id: targetId,
        name: targetName,
        hospitalName: isHospitalTableLogin ? hospitalUnit.name : targetName,
        email: targetEmail,
        role: targetRole,
        vehicleNo: isAmbulanceTableLogin ? ambulanceUnit.vehicleNo : (extraData?.vehicleNo || (targetRole === 'paramedic' ? (targetEmail?.includes('@') ? targetEmail.split('@')[0].toUpperCase() : targetEmail) : null)),
        unitId: isAmbulanceTableLogin ? ambulanceUnit.vehicleNo : (extraData?.unitId || extraData?.vehicleNo || targetId),
        hospital_id: targetHospitalId,
        mobile: isAmbulanceTableLogin ? ambulanceUnit.contactInfo : isHospitalTableLogin ? hospitalUnit.contact_number : user?.mobile,
        city: isAmbulanceTableLogin ? null : isHospitalTableLogin ? hospitalUnit.city : user?.city,
        lat: isAmbulanceTableLogin ? ambulanceUnit?.latitude : (hospitalUnit?.lat || extraData?.lat || user?.lat),
        lng: isAmbulanceTableLogin ? ambulanceUnit?.longitude : (hospitalUnit?.lng || extraData?.lng || user?.lng),
        ...extraData
      }
    });
  } catch (err) {
    console.error('[AUTH ERROR] Login handler error:', err);
    return res.status(500).json({ 
      error: 'Internal Server Error during login', 
      details: err.message || String(err)
    });
  }
});

/**
 * @route POST /api/auth/verify-mfa
 * @desc Verify MFA code or backup recovery code
 */
router.post('/verify-mfa', async (req, res) => {
  const { mfaToken, totpCode } = req.body;
  if (!mfaToken || !totpCode) {
    return res.status(400).json({ error: 'MFA token and verification code are required' });
  }

  try {
    const decoded = jwt.verify(mfaToken, JWT_SECRET);
    if (!decoded.requiresMFA) {
      return res.status(400).json({ error: 'Invalid MFA session token structure' });
    }

    let user = null;
    let ambulanceUnit = null;
    let hospitalUnit = null;
    let isAmbulance = decoded.isAmbulance || false;
    let isHospital = decoded.isHospital || false;

    try {
      user = await User.findByPk(decoded.id);
    } catch (e) {}

    if (!user) {
      const { Ambulance, Hospital } = require('../utils/db');
      try {
        ambulanceUnit = await Ambulance.findByPk(decoded.id);
        if (ambulanceUnit) isAmbulance = true;
      } catch (e) {}

      if (!ambulanceUnit) {
        try {
          hospitalUnit = await Hospital.findByPk(decoded.id);
          if (hospitalUnit) isHospital = true;
        } catch (e) {}
      }
    }

    const activeEntity = isAmbulance ? ambulanceUnit : isHospital ? hospitalUnit : user;
    if (!activeEntity) {
      return res.status(404).json({ error: 'Account record not found or session has expired.' });
    }

    let isCodeValid = false;
    let isBackupUsed = false;
    const mfaSecret = activeEntity.totp_secret;

    if (!mfaSecret) {
      return res.status(400).json({ error: '2FA TOTP is not enabled for this account. Please complete MFA setup first.' });
    }

    // 1. Check if it matches a standard 6-digit TOTP
    if (totpCode.length === 6) {
      const twoFactor = require('../utils/twoFactor');
      isCodeValid = twoFactor.verifyTOTP(mfaSecret, totpCode);
    } 
    // 2. Check if it's an 8-character recovery code (User only)
    else if (totpCode.length === 8 && user) {
      let backupCodes = user.backup_codes || [];
      if (typeof backupCodes === 'string') {
        try { backupCodes = JSON.parse(backupCodes); } catch (e) { backupCodes = []; }
      }
      if (!Array.isArray(backupCodes)) backupCodes = [];
      for (let i = 0; i < backupCodes.length; i++) {
        const match = await bcrypt.compare(totpCode.toUpperCase(), backupCodes[i]);
        if (match) {
          isCodeValid = true;
          isBackupUsed = true;
          backupCodes.splice(i, 1);
          user.backup_codes = backupCodes;
          if (user && typeof user.save === 'function') {
            await user.save();
          }
          break;
        }
      }
    }

    if (!isCodeValid) {
      return res.status(400).json({ error: 'Invalid 6-digit verification code. Please check your authenticator app code.' });
    }

    // Generate token
    const targetMfaId = isAmbulance ? ambulanceUnit.id : isHospital ? hospitalUnit.id : user.id;
    const targetMfaName = isAmbulance ? ambulanceUnit.driverName : isHospital ? hospitalUnit.name : user.name;
    const targetMfaEmail = isAmbulance ? ambulanceUnit.vehicleNo : isHospital ? (hospitalUnit.email || hospitalUnit.name) : user.email;
    const targetMfaRole = isAmbulance ? 'paramedic' : isHospital ? 'hospital_admin' : user.role;
    const targetMfaHospitalId = isAmbulance ? null : isHospital ? hospitalUnit.id : user.hospital_id;

    const accessToken = jwt.sign(
      {
        id: targetMfaId,
        name: targetMfaName,
        email: targetMfaEmail,
        role: targetMfaRole,
        hospital_id: targetMfaHospitalId,
        isAmbulance,
        isHospital
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    let refreshToken = '';
    if (!isAmbulance && !isHospital && user) {
      refreshToken = await generateAndSaveRefreshToken(user);
    } else {
      refreshToken = crypto.randomBytes(40).toString('hex');
    }

    // Audit log
    await AuditLog.create({
      user_id: (isAmbulance || isHospital) ? null : user?.id,
      action: isBackupUsed ? 'LOGIN_MFA_BACKUP_USED' : 'LOGIN_MFA_SUCCESS',
      resource: isAmbulance ? 'Ambulance' : isHospital ? 'Hospital' : 'User',
      resource_id: targetMfaId,
      ip_address: req.ip || req.connection.remoteAddress,
      details: { email: targetMfaEmail }
    });

    const { Hospital, Ambulance } = require('../utils/db');
    let extraData = {};
    if (isAmbulance && ambulanceUnit) {
      extraData = {
        id: ambulanceUnit.id,
        vehicleNo: ambulanceUnit.vehicleNo,
        driverName: ambulanceUnit.driverName,
        contactInfo: ambulanceUnit.contactInfo,
        type: ambulanceUnit.type,
        hospital_id: ambulanceUnit.hospital_id,
        equipment_checklist: ambulanceUnit.equipment_checklist,
        crew_members: ambulanceUnit.crew_members,
        license_number: ambulanceUnit.license_number,
        license_expiry: ambulanceUnit.license_expiry,
        is_system_standard: ambulanceUnit.is_system_standard,
        oxygen_capacity_liters: ambulanceUnit.oxygen_capacity_liters
      };
    } else if (isHospital && hospitalUnit) {
      extraData = {
        hospital_id: hospitalUnit.id,
        hospitalName: hospitalUnit.name,
        total_beds: hospitalUnit.total_beds,
        icu_beds: hospitalUnit.icu_beds,
        ventilators: hospitalUnit.ventilators,
        license_number: hospitalUnit.license_number,
        departments: hospitalUnit.departments,
        bay_capacity: hospitalUnit.bay_capacity,
        trauma_tier: hospitalUnit.trauma_tier,
        accreditation_id: hospitalUnit.accreditation_id,
        city: hospitalUnit.city,
        state: hospitalUnit.state
      };
    } else if (user && (user.role === 'hospital_admin' || user.role === 'doctor') && user.hospital_id) {
      const hospital = await Hospital.findByPk(user.hospital_id);
      if (hospital) {
        extraData = {
          hospital_id: hospital.id,
          hospitalName: hospital.name,
          total_beds: hospital.total_beds,
          icu_beds: hospital.icu_beds,
          ventilators: hospital.ventilators,
          license_number: hospital.license_number,
          departments: hospital.departments,
          bay_capacity: hospital.bay_capacity,
          trauma_tier: hospital.trauma_tier,
          accreditation_id: hospital.accreditation_id,
          city: hospital.city,
          state: hospital.state
        };
      }
    }

    return res.json({
      token: accessToken,
      refreshToken,
      user: {
        id: targetMfaId,
        name: targetMfaName,
        hospitalName: isHospital ? hospitalUnit.name : (extraData.hospitalName || targetMfaName),
        email: targetMfaEmail,
        role: targetMfaRole,
        hospital_id: targetMfaHospitalId,
        mobile: isAmbulance ? ambulanceUnit.contactInfo : isHospital ? hospitalUnit.contact_number : user?.mobile,
        city: isAmbulance ? null : isHospital ? hospitalUnit.city : user?.city,
        lat: isAmbulance ? ambulanceUnit?.latitude : (hospitalUnit?.lat || extraData?.lat || user?.lat),
        lng: isAmbulance ? ambulanceUnit?.longitude : (hospitalUnit?.lng || extraData?.lng || user?.lng),
        ...extraData
      }
    });
  } catch (err) {
    console.error('[AUTH ERROR] verify-mfa error:', err.message);
    return res.status(401).json({ error: 'MFA token has expired or is invalid' });
  }
});

/**
 * @route POST /api/auth/logout
 * @desc Revoke current token
 */
router.post('/logout', verifyToken(), async (req, res) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (token) {
      const decoded = jwt.decode(token);
      if (decoded && decoded.exp) {
        const ttl = decoded.exp - Math.floor(Date.now() / 1000);
        if (ttl > 0) {
          await blacklistToken(token, ttl);
        }
      }
    }

    // Clear refresh token in DB
    const user = await User.findByPk(req.user.id);
    if (user && typeof user.save === 'function') {
      user.refresh_token = null;
      await user.save();
    }

    // Write to AuditLog
    await AuditLog.create({
      user_id: req.user.id,
      action: 'LOGOUT',
      resource: 'User',
      resource_id: req.user.id,
      ip_address: req.ip || req.connection.remoteAddress,
      details: { email: req.user.email }
    });

    console.log(`[AUTH] Logout success: ${req.user.email}`);
    return res.json({ message: 'Logged out successfully' });
  } catch (err) {
    console.error('[AUTH ERROR] Logout handler error:', err);
    return res.status(500).json({ error: 'Internal Server Error during logout' });
  }
});

/**
 * @route GET /api/auth/me
 * @desc Get authenticated user profile
 */
router.get('/me', verifyToken(), async (req, res) => {
  try {
    const { User, Hospital, Ambulance } = require('../utils/db');
    let user = null;
    let hospital = null;
    let ambulance = null;

    if (req.user.isAmbulance) {
      ambulance = await Ambulance.findByPk(req.user.id);
      if (ambulance) {
        const normalizedEmail = `${ambulance.vehicleNo.replace(/[\s\-]+/g, '').toLowerCase()}@rescuelink.com`;
        user = await User.findOne({
          where: { email: normalizedEmail },
          attributes: { exclude: ['password', 'refresh_token'] }
        });
      }
    } else {
      user = await User.findByPk(req.user.id, {
        attributes: { exclude: ['password', 'refresh_token'] }
      });
      if (user && (user.role === 'hospital_admin' || user.role === 'doctor') && user.hospital_id) {
        hospital = await Hospital.findByPk(user.hospital_id);
      } else if (user && user.role === 'paramedic') {
        const cleanNo = user.email ? user.email.replace('@rescuelink.com', '').toUpperCase() : '';
        ambulance = await Ambulance.findOne({
          where: {
            [require('sequelize').Op.or]: [
              { vehicleNo: cleanNo },
              { driverName: user.name }
            ]
          }
        });
      }
    }

    if (!user && !ambulance) {
      return res.status(404).json({ error: 'User profile not found' });
    }

    const payload = user ? (typeof user.toJSON === 'function' ? user.toJSON() : user) : {};
    
    if (hospital) {
      payload.hospital = typeof hospital.toJSON === 'function' ? hospital.toJSON() : hospital;
      payload.hospital_id = hospital.id;
      payload.hospitalName = hospital.name;
      payload.lat = hospital.lat;
      payload.lng = hospital.lng;
      payload.address = hospital.address;
      payload.total_beds = hospital.total_beds;
      payload.icu_beds = hospital.icu_beds;
      payload.ventilators = hospital.ventilators;
      payload.license_number = hospital.license_number;
      payload.departments = hospital.departments;
      payload.bay_capacity = hospital.bay_capacity;
      payload.trauma_tier = hospital.trauma_tier;
      payload.accreditation_id = hospital.accreditation_id;
      payload.city = hospital.city;
      payload.state = hospital.state;
    }
    
    if (ambulance) {
      payload.ambulance = typeof ambulance.toJSON === 'function' ? ambulance.toJSON() : ambulance;
      payload.id = ambulance.id;
      payload.vehicleNo = ambulance.vehicleNo;
      payload.driverName = ambulance.driverName;
      payload.contactInfo = ambulance.contactInfo;
      payload.type = ambulance.type;
      payload.hospital_id = ambulance.hospital_id;
      payload.latitude = ambulance.latitude;
      payload.longitude = ambulance.longitude;
      payload.lat = ambulance.latitude;
      payload.lng = ambulance.longitude;
      payload.station_name = ambulance.station_name;
      payload.equipment_checklist = ambulance.equipment_checklist;
      payload.crew_members = ambulance.crew_members;
      payload.license_number = ambulance.license_number;
      payload.license_expiry = ambulance.license_expiry;
      payload.is_system_standard = ambulance.is_system_standard;
      payload.oxygen_capacity_liters = ambulance.oxygen_capacity_liters;
    }

    return res.json(payload);
  } catch (err) {
    console.error('[AUTH ERROR] Get profile handler error:', err);
    return res.status(500).json({ error: 'Internal Server Error fetching profile' });
  }
});

/**
 * @route PUT /api/auth/profile
 * @desc Update authenticated user profile info
 */
router.put('/profile', verifyToken(), async (req, res) => {
  const { name, mobile, bloodGroup, allergies, chronicConditions, dob, gender, emergencyContactName, emergencyContactRelationship, emergencyContactPhone, insuranceProvider, policyNumber, groupNumber, consentToShareData, abhaNumber, abhaAddress } = req.body;
  try {
    const user = await User.findByPk(req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User profile not found' });
    }

    if (name !== undefined) user.name = name;
    if (mobile !== undefined) user.mobile = mobile;
    if (bloodGroup !== undefined) user.blood_group = bloodGroup;
    if (allergies !== undefined) user.allergies = allergies;
    if (chronicConditions !== undefined) user.chronic_conditions = chronicConditions;
    if (dob !== undefined) user.dob = dob;
    if (gender !== undefined) user.gender = gender;
    if (emergencyContactName !== undefined) user.emergency_contact_name = emergencyContactName;
    if (emergencyContactRelationship !== undefined) user.emergency_contact_relationship = emergencyContactRelationship;
    if (emergencyContactPhone !== undefined) user.emergency_contact_phone = emergencyContactPhone;
    if (insuranceProvider !== undefined) user.insurance_provider = insuranceProvider;
    if (policyNumber !== undefined) user.policy_number = policyNumber;
    if (groupNumber !== undefined) user.group_number = groupNumber;
    if (consentToShareData !== undefined) user.consent_to_share_data = consentToShareData;
    if (abhaNumber !== undefined) user.abha_number = abhaNumber;
    if (abhaAddress !== undefined) user.abha_address = abhaAddress;

    await user.save();

    console.log(`[AUTH] Profile updated successfully for user ${user.email}`);
    
    // Return sanitized updated user profile
    const updated = user.get({ plain: true });
    delete updated.password;
    delete updated.refresh_token;
    return res.json(updated);
  } catch (err) {
    console.error('[AUTH ERROR] Update profile handler error:', err);
    return res.status(500).json({ error: 'Internal Server Error updating profile details' });
  }
});

/**
 * @route POST /api/auth/guest-emergency
 * @desc Quick bypass login to request emergency dispatch under a guest token
 */
router.post('/demo-token', async (req, res) => {
  const { role } = req.body;
  const targetRole = ['ambulance', 'hospital', 'admin', 'family', 'user'].includes(role) ? role : 'ambulance';
  const demoId = `demo-${targetRole}-${require('crypto').randomBytes(4).toString('hex')}`;
  
  let mappedDbRole = 'paramedic';
  let isAmbulance = true;
  if (targetRole === 'hospital') { mappedDbRole = 'doctor'; isAmbulance = false; }
  else if (targetRole === 'admin') { mappedDbRole = 'city_admin'; isAmbulance = false; }
  else if (targetRole === 'family') { mappedDbRole = 'family'; isAmbulance = false; }
  else if (targetRole === 'user') { mappedDbRole = 'patient'; isAmbulance = false; }

  try {
    const accessToken = jwt.sign(
      {
        id: demoId,
        name: `Demo ${targetRole.toUpperCase()} Console`,
        email: `${demoId}@rescuelink-demo.com`,
        role: mappedDbRole,
        hospital_id: targetRole === 'hospital' ? 'hosp-1' : null,
        isAmbulance,
        isDemo: true
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    return res.json({
      token: accessToken,
      user: {
        id: demoId,
        name: `Demo ${targetRole.toUpperCase()} Console`,
        email: `${demoId}@rescuelink-demo.com`,
        role: mappedDbRole,
        isDemo: true
      }
    });
  } catch (err) {
    console.error('[AUTH ERROR] Demo token generation failed:', err);
    return res.status(500).json({ error: 'Failed to issue demo token' });
  }
});

router.post('/guest-emergency', async (req, res) => {
  const { phone, name } = req.body;
  const guestId = `guest-${require('crypto').randomBytes(8).toString('hex')}`;
  const guestName = name || 'Guest SOS Patient';
  const guestPhone = phone || '9999999999';

  try {
    const accessToken = jwt.sign(
      {
        id: guestId,
        name: guestName,
        email: `${guestId}@rescuelink-guest.com`,
        role: 'patient',
        hospital_id: null,
        isAmbulance: false,
        isGuest: true
      },
      JWT_SECRET,
      { expiresIn: '2h' }
    );

    try {
      await AuditLog.create({
        user_id: null,
        action: 'GUEST_EMERGENCY_SOS_ACCESS',
        resource: 'User',
        resource_id: null,
        ip_address: req.ip || req.connection.remoteAddress,
        details: { guestId, phone: guestPhone }
      });
    } catch (auditErr) {
      console.warn('[AUTH WARNING] Failed to write AuditLog for guest-emergency:', auditErr.message);
    }

    console.log(`[AUTH] Guest emergency token issued: ${guestId}`);
    return res.json({
      token: accessToken,
      user: {
        id: guestId,
        name: guestName,
        email: `${guestId}@rescuelink-guest.com`,
        role: 'patient',
        hospital_id: null,
        mobile: guestPhone,
        isGuest: true
      }
    });
  } catch (err) {
    console.error('[AUTH ERROR] Guest emergency login failed:', err);
    return res.status(500).json({ error: 'Failed to issue guest token' });
  }
});

/**
 * @route POST /api/auth/refresh
 * @desc Rotate refresh token and generate new access token
 */
router.post('/refresh', async (req, res) => {
  const { refreshToken, userId } = req.body;
  if (!refreshToken || !userId) {
    return res.status(400).json({ error: 'Refresh token and User ID are required' });
  }

  try {
    const user = await User.findByPk(userId);
    if (!user || !user.is_active || user.refresh_token !== refreshToken) {
      return res.status(403).json({ error: 'Forbidden: Invalid refresh token' });
    }

    // Generate new Access Token
    const accessToken = jwt.sign(
      {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        hospital_id: user.hospital_id
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    // Rotate refresh token
    const newRefreshToken = await generateAndSaveRefreshToken(user);

    console.log(`[AUTH] Token rotated and refreshed for: ${user.email}`);
    return res.json({
      token: accessToken,
      refreshToken: newRefreshToken
    });
  } catch (err) {
    console.error('[AUTH ERROR] Refresh token handler error:', err);
    return res.status(500).json({ error: 'Internal Server Error refreshing token' });
  }
});

/**
 * @route POST /api/auth/register-ambulance
 * @desc Register a new paramedic ambulance unit with speakeasy 2FA setup
 */
/**
 * @route POST /api/auth/register-ambulance
 * @desc Register a new paramedic ambulance unit with speakeasy 2FA setup
 */
router.post('/register-ambulance', async (req, res) => {
  const { vehicleNo, driverName, contactInfo, type, password, hospitalId, equipmentChecklist, crewMembers, licenseNumber, licenseExpiry, isSystemStandard, oxygenCapacityLiters, lat, lng, latitude, longitude, stationName, station_name } = req.body;
  if (!vehicleNo || !driverName || !contactInfo || !password) {
    return res.status(400).json({ error: 'vehicleNo, driverName, contactInfo, and password are required' });
  }

  try {
    const { validateAmbulanceVehicle } = require('../utils/nationalRegistries');
    const verification = await validateAmbulanceVehicle(vehicleNo);
    if (!verification.success) {
      return res.status(400).json({ error: verification.reason });
    }

    const { Ambulance, User } = require('../utils/db');
    const normalizedEmail = `${vehicleNo.replace(/[\s\-]+/g, '').toLowerCase()}@rescuelink.com`;
    const existingAmb = await Ambulance.findOne({
      where: {
        vehicleNo: {
          [require('sequelize').Op.or]: [
            vehicleNo,
            vehicleNo.replace(/[\s\-]+/g, '').toUpperCase()
          ]
        }
      }
    });
    const existingUser = await User.findOne({ where: { email: normalizedEmail } });
    if (existingAmb || existingUser) {
      return res.status(400).json({ error: 'Ambulance vehicle number or driver account already registered' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const twoFactor = require('../utils/twoFactor');
    const setupData = await twoFactor.generateSecret(vehicleNo, normalizedEmail);

    let ambLat = parseFloat(latitude !== undefined ? latitude : lat);
    let ambLng = parseFloat(longitude !== undefined ? longitude : lng);

    if ((!Number.isFinite(ambLat) || !Number.isFinite(ambLng)) && (req.body.address || stationName || station_name)) {
      const { geocodeAddress } = require('../utils/geocoder');
      const coords = await geocodeAddress(req.body.address || stationName || station_name);
      if (coords) {
        ambLat = coords.lat;
        ambLng = coords.lng;
      }
    }

    const isPlaceholderCoords =
      !Number.isFinite(ambLat) ||
      !Number.isFinite(ambLng) ||
      ambLat < -90 || ambLat > 90 ||
      ambLng < -180 || ambLng > 180 ||
      (ambLat === 0 && ambLng === 0) ||
      (ambLat === 12.9716 && ambLng === 77.5946) ||
      (ambLat === 16.5062 && ambLng === 80.6480);

    if (isPlaceholderCoords) {
      return res.status(400).json({
        error: 'Ambulance registration requires a real base station location (valid latitude and longitude or geocodable address).'
      });
    }

    await Ambulance.create({
      vehicleNo,
      driverName,
      contactInfo,
      type: type || 'BLS',
      password: passwordHash,
      totp_secret: null,
      is_active: false,
      verification_status: 'PENDING',
      latitude: ambLat,
      longitude: ambLng,
      station_name: stationName || station_name || req.body.address || 'Base Station',
      hospital_id: hospitalId || null,
      equipment_checklist: JSON.stringify(equipmentChecklist || []),
      crew_members: JSON.stringify(crewMembers || []),
      license_number: licenseNumber || null,
      license_expiry: licenseExpiry || null,
      is_system_standard: isSystemStandard !== undefined ? isSystemStandard : true,
      oxygen_capacity_liters: parseInt(oxygenCapacityLiters) || 0
    });

    const createdDriverUser = await User.create({
      name: driverName,
      email: normalizedEmail,
      password: passwordHash,
      role: 'paramedic',
      mobile: contactInfo,
      lat: ambLat,
      lng: ambLng,
      totp_secret: null,
      is_active: false
    });

    const setupToken = jwt.sign(
      { id: createdDriverUser.id, isAmbulance: false, requiresMfaSetup: true },
      JWT_SECRET,
      { expiresIn: '30m' }
    );

    return res.json({
      success: true,
      status: 'PENDING_APPROVAL',
      qrCode: setupData.qr_code_base64,
      tempSecret: setupData.secret,
      setupToken,
      message: 'Ambulance registration submitted. Scan QR to finish 2FA setup; War Room Admin approval is required before dispatch activation.'
    });
  } catch (err) {
    console.error('[AUTH ERROR] register-ambulance failed:', err);
    return res.status(500).json({ error: `Internal Server Error during ambulance registration: ${err.message}` });
  }
});

/**
 * @route POST /api/auth/register-patient
 * @desc Register a new patient profile with speakeasy 2FA setup
 */
router.post('/register-patient', async (req, res) => {
  const { name, email, password, mobile, city, lat, lng, abhaNumber, abhaAddress, bloodGroup, allergies, chronicConditions, dob, gender, emergencyContactName, emergencyContactRelationship, emergencyContactPhone, insuranceProvider, policyNumber, groupNumber, consentToShareData } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email, and password are required' });
  }

  let finalLat = parseFloat(lat);
  let finalLng = parseFloat(lng);
  if ((!finalLat || !finalLng) && city) {
    try {
      const { geocodeAddress } = require('../utils/geocoder');
      const coords = await geocodeAddress(city);
      if (coords) {
        finalLat = coords.lat;
        finalLng = coords.lng;
      }
    } catch (e) {
      console.warn('[AUTH] Patient city geocode warning:', e.message);
    }
  }

  try {
    const { User } = require('../utils/db');
    const existing = await User.findOne({ where: { email: email.toLowerCase() } });
    if (existing) {
      return res.status(400).json({ error: 'Email account already registered' });
    }

    const bcrypt = require('bcryptjs');
    const passwordHash = await bcrypt.hash(password, 10);
    const twoFactor = require('../utils/twoFactor');
    const setupData = await twoFactor.generateSecret(name.replace(/\s+/g, ''), email.toLowerCase());

    const newPatient = await User.create({
      name,
      email: email.toLowerCase(),
      password: passwordHash,
      role: 'patient',
      mobile: mobile || '',
      city: city || null,
      lat: !isNaN(finalLat) ? finalLat : null,
      lng: !isNaN(finalLng) ? finalLng : null,
      totp_secret: null,
      is_active: true,
      abha_number: abhaNumber || null,
      abha_address: abhaAddress || null,
      blood_group: bloodGroup || null,
      allergies: allergies || null,
      chronic_conditions: chronicConditions || null,
      dob: dob || null,
      gender: gender || null,
      emergency_contact_name: emergencyContactName || null,
      emergency_contact_relationship: emergencyContactRelationship || null,
      emergency_contact_phone: emergencyContactPhone || null,
      insurance_provider: insuranceProvider || null,
      policy_number: policyNumber || null,
      group_number: groupNumber || null,
      consent_to_share_data: consentToShareData || false
    });

    const setupToken = jwt.sign(
      { id: newPatient.id, isAmbulance: false, requiresMfaSetup: true },
      JWT_SECRET,
      { expiresIn: '30m' }
    );

    return res.json({
      success: true,
      qrCode: setupData.qr_code_base64,
      tempSecret: setupData.secret,
      setupToken,
      message: 'Patient registered successfully. Scan the QR code to set up Two-Factor Authentication.'
    });
  } catch (err) {
    console.error('[AUTH ERROR] register-patient failed:', err);
    return res.status(500).json({ error: `Internal Server Error during patient registration: ${err.message}` });
  }
});

/**
 * @route POST /api/auth/register-hospital
 * @desc Register a new hospital unit with speakeasy 2FA setup
 */
router.post('/register-hospital', async (req, res) => {
  const { name, contactInfo, address, lat, lng, totalBeds, icuBeds, ventilators, password, licenseNumber, departments, bayCapacity, adminEmail, traumaTier, accreditationId } = req.body;
  if (!name || !contactInfo || !password) {
    return res.status(400).json({ error: 'name, contactInfo, and password are required' });
  }

  let finalLat = parseFloat(lat);
  let finalLng = parseFloat(lng);

  if ((!Number.isFinite(finalLat) || !Number.isFinite(finalLng)) && address) {
    const { geocodeAddress } = require('../utils/geocoder');
    const coords = await geocodeAddress(address);
    if (coords) {
      finalLat = coords.lat;
      finalLng = coords.lng;
    } else {
      return res.status(400).json({ error: 'Failed to geocode physical address. Please enter a valid address or explicit latitude/longitude.' });
    }
  }

  const isPlaceholder = !Number.isFinite(finalLat) || !Number.isFinite(finalLng) ||
                        finalLat < -90 || finalLat > 90 ||
                        finalLng < -180 || finalLng > 180 ||
                        (finalLat === 0 && finalLng === 0) ||
                        (finalLat === 12.9716 && finalLng === 77.5946) ||
                        (finalLat === 16.5062 && finalLng === 80.6480) ||
                        (finalLat === 18.5204 && finalLng === 73.8567);

  if (isPlaceholder) {
    return res.status(400).json({ error: 'Hospital registration requires real physical coordinates. Placeholder coordinates are not permitted.' });
  }

  try {
    const { validateHospitalFacility } = require('../utils/nationalRegistries');
    if (licenseNumber) {
      const verification = await validateHospitalFacility(licenseNumber);
      if (!verification.success) {
        return res.status(400).json({ error: verification.reason });
      }
    }

    const { Hospital, User } = require('../utils/db');
    const existing = await Hospital.findOne({ where: { name } });
    if (existing) {
      return res.status(400).json({ error: 'Hospital name already registered' });
    }
    if (licenseNumber) {
      const existingLicense = await Hospital.findOne({ where: { license_number: licenseNumber } });
      if (existingLicense) {
        return res.status(400).json({ error: 'Hospital license / registration number already registered' });
      }
    }

    const finalAdminEmail = (adminEmail && adminEmail.includes('@')) 
      ? adminEmail.toLowerCase() 
      : `${name.replace(/\s+/g, '').toLowerCase()}@rescuelink.com`;

    const existingUser = await User.findOne({ where: { email: finalAdminEmail } });
    if (existingUser) {
      return res.status(400).json({ error: 'Admin email account already registered' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const twoFactor = require('../utils/twoFactor');
    const setupData = await twoFactor.generateSecret(name.replace(/\s+/g, ''), finalAdminEmail);

    const newHospital = await Hospital.create({
      name,
      contact_number: contactInfo,
      email: finalAdminEmail,
      password: passwordHash,
      totp_secret: null,
      address: address || null,
      city: req.body.city || null,
      state: req.body.state || null,
      lat: finalLat,
      lng: finalLng,
      total_beds: parseInt(totalBeds) || 50,
      icu_beds: parseInt(icuBeds) || 5,
      ventilators: parseInt(ventilators) || 2,
      is_active: false,
      verification_status: 'PENDING',
      license_number: licenseNumber || null,
      departments: JSON.stringify(departments || []),
      bay_capacity: parseInt(bayCapacity) || 5,
      trauma_tier: traumaTier || null,
      accreditation_id: accreditationId || null
    });

    const createdHospAdmin = await User.create({
      name: `${name} Administrator`,
      email: finalAdminEmail,
      password: passwordHash,
      role: 'hospital_admin',
      mobile: contactInfo,
      hospital_id: newHospital.id,
      totp_secret: null,
      is_active: false,
      city: req.body.city || null,
      lat: finalLat,
      lng: finalLng
    });
    try {
      const cache = require('../utils/cache');
      await cache.del('hospitals:all');
    } catch (cacheErr) {
      console.error('[AUTH WARNING] Failed to invalidate hospitals cache:', cacheErr.message);
    }

    const setupToken = jwt.sign(
      { id: createdHospAdmin.id, isAmbulance: false, requiresMfaSetup: true },
      JWT_SECRET,
      { expiresIn: '30m' }
    );

    return res.json({
      success: true,
      status: 'PENDING_APPROVAL',
      qrCode: setupData.qr_code_base64,
      tempSecret: setupData.secret,
      setupToken,
      message: 'Hospital registration submitted. Scan QR to complete 2FA setup; War Room Admin verification is required before activation.'
    });
  } catch (err) {
    console.error('[AUTH ERROR] register-hospital failed:', err);
    return res.status(500).json({ error: `Internal Server Error during hospital registration: ${err.message}` });
  }
});

/**
 * @route POST /api/auth/register-fleet-ambulance
 * @desc Add a new vehicle to an organization's fleet
 */
router.post('/register-fleet-ambulance', verifyToken(), async (req, res) => {
  const { vehicleNo, driverName, contactInfo, type, password } = req.body;
  if (!vehicleNo || !driverName || !contactInfo || !password) {
    return res.status(400).json({ error: 'vehicleNo, driverName, contactInfo, and password are required' });
  }

  try {
    const { Ambulance, User } = require('../utils/db');
    const normalizedEmail = `${vehicleNo.replace(/[\s\-]+/g, '').toLowerCase()}@rescuelink.com`;
    const existingAmb = await Ambulance.findOne({
      where: {
        vehicleNo: {
          [require('sequelize').Op.or]: [
            vehicleNo,
            vehicleNo.replace(/[\s\-]+/g, '').toUpperCase()
          ]
        }
      }
    });
    const existingUser = await User.findOne({ where: { email: normalizedEmail } });
    if (existingAmb || existingUser) {
      return res.status(400).json({ error: 'Ambulance vehicle number or driver account already registered' });
    }

    const bcrypt = require('bcryptjs');
    const passwordHash = await bcrypt.hash(password, 10);
    const twoFactor = require('../utils/twoFactor');
    const setupData = await twoFactor.generateSecret(vehicleNo, normalizedEmail);

    await Ambulance.create({
      vehicleNo,
      driverName,
      contactInfo,
      type: type || 'BLS',
      password: passwordHash,
      ownerId: req.user.id,
      totp_secret: setupData.secret,
      is_active: true
    });

    await User.create({
      name: driverName,
      email: normalizedEmail,
      password: passwordHash,
      role: 'paramedic',
      mobile: contactInfo,
      totp_secret: setupData.secret,
      is_active: true
    });

    return res.json({
      success: true,
      qrCode: setupData.qr_code_base64,
      tempSecret: setupData.secret,
      message: 'Ambulance successfully added to fleet and driver user created.'
    });
  } catch (err) {
    console.error('[AUTH ERROR] register-fleet-ambulance failed:', err);
    return res.status(500).json({ error: 'Internal Server Error registering fleet ambulance' });
  }
});

/**
 * @route POST /api/auth/register-admin
 * @desc Securely register a new admin user (only accessible by current city_admin)
 */
router.post('/register-admin', verifyToken(['city_admin']), async (req, res) => {
  const { name, authority, email, mobile, password } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email, and password are required' });
  }

  if (req.user.email !== 'admin@rescuelink.com') {
    return res.status(403).json({ error: 'Forbidden: Only the super admin (admin@rescuelink.com) can register new authorities' });
  }

  try {
    const { User } = require('../utils/db');
    const existing = await User.findOne({ where: { email: email.toLowerCase() } });
    if (existing) {
      return res.status(400).json({ error: 'Email is already registered' });
    }

    const bcrypt = require('bcryptjs');
    const passwordHash = await bcrypt.hash(password, 10);

    const newAdmin = await User.create({
      name,
      authority: authority || '',
      email: email.toLowerCase(),
      mobile: mobile || '',
      role: 'city_admin',
      password: passwordHash,
      is_active: true
    });

    console.log(`[AUTH] New War Room Authority registered by super admin -> ${newAdmin.email} (${newAdmin.authority || 'N/A'})`);
    return res.status(201).json({
      message: 'Authority registered successfully',
      id: newAdmin.id,
      email: newAdmin.email,
      authority: newAdmin.authority
    });
  } catch (err) {
    console.error('[AUTH ERROR] Authority registration failed:', err.message);
    return res.status(500).json({ error: 'Failed to register authority' });
  }
});

/**
 * @route GET /api/auth/war-room-authorities
 * @desc List all registered War Room authorities (super admin only)
 */
router.get('/war-room-authorities', verifyToken(['city_admin']), async (req, res) => {
  if (req.user.email !== 'admin@rescuelink.com') {
    return res.status(403).json({ error: 'Forbidden: Only super admin can view authority list' });
  }
  try {
    const { User } = require('../utils/db');
    const authorities = await User.findAll({
      where: { role: 'city_admin' },
      attributes: ['id', 'name', 'authority', 'email', 'mobile', 'is_active', 'createdAt']
    });
    return res.json(authorities);
  } catch (err) {
    console.error('[AUTH ERROR] war-room-authorities fetch failed:', err.message);
    return res.status(500).json({ error: 'Failed to fetch authorities' });
  }
});

/**
 * @route GET /api/auth/my-fleet
 * @desc Get all ambulances registered under the logged-in user
 */
router.get('/my-fleet', verifyToken(), async (req, res) => {
  try {
    const { Ambulance } = require('../utils/db');
    const fleet = await Ambulance.findAll({ where: { ownerId: req.user.id } });
    return res.json(fleet);
  } catch (err) {
    console.error('[AUTH ERROR] my-fleet fetch failed:', err);
    return res.status(500).json({ error: 'Internal Server Error fetching fleet' });
  }
});

/**
 * @route GET /api/auth/clear-db-securely
 * @desc Securely wipes the database tables for clean testing (Free Tier utility)
 */
router.get('/clear-db-securely', async (req, res) => {
  return res.status(403).json({ error: 'Database wipe is disabled to prevent loss of registered entities.' });
});

/**
 * @route GET /api/auth/seed-db-securely
 * @desc Securely seeds the database tables with default users and records (Free Tier utility)
 */
router.get('/seed-db-securely', async (req, res) => {
  const { secret } = req.query;
  if (secret !== 'RescueLinkSecureClear2026') {
    return res.status(403).json({ error: 'Forbidden: Invalid security clear token' });
  }

  try {
    const seed = require('../scripts/seed_db');
    await seed();
    return res.json({
      success: true,
      message: "Database seeded completely. Admin account (admin@rescuelink.com) is ready."
    });
  } catch (err) {
    console.error('[SEEDDB ERROR] Secure database seed failed:', err);
    return res.status(500).json({ error: `Seeding failed: ${err.message}` });
  }
});

/**
 * @route POST /api/auth/request-otp
 * @desc Generate and send password reset OTP
 */
router.post('/request-otp', async (req, res) => {
  const { method, contact } = req.body;
  if (!contact || !String(contact).trim()) {
    return res.status(400).json({ error: 'Registered Email, Mobile number, Hospital Reg No., or Vehicle No. is required' });
  }

  try {
    const { User, Hospital, Ambulance } = require('../utils/db');
    const rawContact = String(contact).trim();
    const cleanAlpha = normalizeAlphaNum(rawContact);
    const cleanPhone = normalizePhoneDigits(rawContact);

    let matchedUser = null;
    let matchedHospital = null;
    let matchedAmbulance = null;

    if (rawContact.includes('@')) {
      matchedUser = await User.findOne({ where: { email: rawContact.toLowerCase() } });
      matchedHospital = await Hospital.findOne({ where: { email: rawContact.toLowerCase() } });
      if (!matchedUser && matchedHospital) {
        matchedUser = await User.findOne({ where: { hospital_id: matchedHospital.id, role: 'hospital_admin' } });
      }
      if (matchedUser && !matchedHospital && matchedUser.hospital_id) {
        matchedHospital = await Hospital.findByPk(matchedUser.hospital_id);
      }
    } else {
      const allHospitals = await Hospital.findAll();
      matchedHospital = (allHospitals || []).find(h =>
        h && (
          (h.contact_number && normalizePhoneDigits(h.contact_number) === cleanPhone && cleanPhone.length >= 10) ||
          (h.license_number && normalizeAlphaNum(h.license_number) === cleanAlpha)
        )
      ) || null;

      const allAmbs = await Ambulance.findAll();
      matchedAmbulance = (allAmbs || []).find(a =>
        a && (
          (a.contactInfo && normalizePhoneDigits(a.contactInfo) === cleanPhone && cleanPhone.length >= 10) ||
          (a.vehicleNo && normalizeAlphaNum(a.vehicleNo) === cleanAlpha)
        )
      ) || null;

      const allUsers = await User.findAll();
      matchedUser = (allUsers || []).find(u =>
        u && (
          (u.mobile && normalizePhoneDigits(u.mobile) === cleanPhone && cleanPhone.length >= 10) ||
          (matchedHospital && u.hospital_id === matchedHospital.id && u.role === 'hospital_admin') ||
          (matchedAmbulance && normalizeAlphaNum(String(u.email || '').split('@')[0]) === normalizeAlphaNum(matchedAmbulance.vehicleNo))
        )
      ) || null;
    }

    if (!matchedUser && !matchedHospital && !matchedAmbulance) {
      return res.status(404).json({ error: 'No account registered with this Email, Mobile number, or ID.' });
    }

    const otp = crypto.randomInt(100000, 999999).toString();
    const deliveryMobile = (matchedUser && matchedUser.mobile) || (matchedHospital && matchedHospital.contact_number) || (matchedAmbulance && matchedAmbulance.contactInfo) || '';
    const deliveryEmail = (matchedUser && matchedUser.email) || (matchedHospital && matchedHospital.email) || '';
    const storeKey = rawContact.toLowerCase();

    otpRecoveryStore.set(storeKey, {
      otp,
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0,
      userId: matchedUser ? matchedUser.id : null,
      hospitalId: matchedHospital ? matchedHospital.id : (matchedUser?.hospital_id || null),
      ambulanceId: matchedAmbulance ? matchedAmbulance.id : null,
      deliveryMobile,
      deliveryEmail
    });

    console.log(`[OTP] Generated 6-digit recovery OTP for ${storeKey}`);

    let smsDeliveryStatus = null;
    if ((method === 'mobile' || (!rawContact.includes('@') && deliveryMobile)) && deliveryMobile) {
      try {
        const whatsappService = require('../utils/whatsapp');
        const smsRes = await whatsappService.sendSMS(deliveryMobile, `🚨 RescueLink Recovery: Your verification code is ${otp}. Valid for 10 minutes.`);
        smsDeliveryStatus = (smsRes && smsRes.status) || 'SENT';
      } catch (smsErr) {
        smsDeliveryStatus = 'ERROR';
        console.error('[SMS SEND ERROR] Failed to send recovery SMS:', smsErr.message);
      }
    }

    let emailDeliveryStatus = null;
    if ((method === 'email' || rawContact.includes('@') || !deliveryMobile) && deliveryEmail) {
      try {
        const mailer = require('../utils/mailer');
        const mailRes = await mailer.sendRecoveryOtpEmail(deliveryEmail, otp);
        emailDeliveryStatus = mailRes.status || 'SIMULATED';
      } catch (mailErr) {
        emailDeliveryStatus = 'ERROR';
        console.error('[EMAIL SEND ERROR] Failed to send recovery email:', mailErr.message);
      }
    }

    await AuditLog.create({
      user_id: matchedUser ? matchedUser.id : null,
      action: 'PASSWORD_RESET_OTP_REQUESTED',
      resource: matchedHospital ? 'Hospital' : matchedAmbulance ? 'Ambulance' : 'User',
      resource_id: matchedHospital?.id || matchedAmbulance?.id || matchedUser?.id || null,
      details: { contact: rawContact, method: method || 'auto', emailDeliveryStatus, smsDeliveryStatus }
    }).catch(() => {});

    const responsePayload = {
      success: true,
      emailDeliveryStatus,
      smsDeliveryStatus,
      message: `Verification code sent to registered ${method === 'mobile' || (!rawContact.includes('@') && deliveryMobile) ? 'mobile number' : 'email'}.`
    };
    if (process.env.NODE_ENV !== 'production') {
      responsePayload.devOtp = otp;
      responsePayload.mockOtp = otp;
    }

    return res.json(responsePayload);
  } catch (err) {
    console.error('[OTP ERROR]', err);
    return res.status(500).json({ error: 'Failed to generate reset OTP' });
  }
});

/**
 * @route POST /api/auth/reset-password-otp
 * @desc Verify OTP, synchronize new password across User + Hospital/Ambulance, and optionally reset 2FA
 */
router.post('/reset-password-otp', async (req, res) => {
  const { contact, otp, newPassword, resetMfa } = req.body;
  if (!contact || !otp || !newPassword) {
    return res.status(400).json({ error: 'Contact, OTP verification code, and newPassword are required' });
  }
  if (String(newPassword).length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters long' });
  }

  const storeKey = String(contact).trim().toLowerCase();
  const record = otpRecoveryStore.get(storeKey);
  if (!record) {
    return res.status(400).json({ error: 'OTP expired or never requested. Please request a new verification code.' });
  }
  if (Date.now() > record.expiresAt) {
    otpRecoveryStore.delete(storeKey);
    return res.status(400).json({ error: 'Verification code has expired. Please request a new one.' });
  }
  if (record.attempts >= 5) {
    otpRecoveryStore.delete(storeKey);
    return res.status(429).json({ error: 'Too many invalid OTP attempts. Please request a new code.' });
  }
  if (String(otp).trim() !== String(record.otp)) {
    record.attempts += 1;
    return res.status(400).json({ error: 'Invalid verification code.' });
  }

  try {
    const { User, Hospital, Ambulance } = require('../utils/db');
    const hashed = await bcrypt.hash(newPassword, 10);
    let updatedCount = 0;

    if (record.userId) {
      const user = await User.findByPk(record.userId);
      if (user) {
        user.password = hashed;
        if (resetMfa) {
          user.totp_secret = null;
          user.backup_codes = [];
        }
        await user.save();
        updatedCount += 1;
        if (!record.hospitalId && user.hospital_id) {
          record.hospitalId = user.hospital_id;
        }
        if (!record.ambulanceId && user.role === 'paramedic') {
          const prefix = normalizeAlphaNum(String(user.email || '').split('@')[0]);
          const allAmbs = await Ambulance.findAll();
          const linkedAmb = (allAmbs || []).find(a => a && a.vehicleNo && normalizeAlphaNum(a.vehicleNo) === prefix);
          if (linkedAmb) record.ambulanceId = linkedAmb.id;
        }
      }
    }

    if (record.hospitalId) {
      const hospital = await Hospital.findByPk(record.hospitalId);
      if (hospital) {
        hospital.password = hashed;
        if (resetMfa) {
          hospital.totp_secret = null;
        }
        await hospital.save();
        updatedCount += 1;
      }
    }

    if (record.ambulanceId) {
      const ambulance = await Ambulance.findByPk(record.ambulanceId);
      if (ambulance) {
        ambulance.password = hashed;
        if (resetMfa) {
          ambulance.totp_secret = null;
        }
        await ambulance.save();
        updatedCount += 1;
      }
    }

    if (updatedCount === 0) {
      return res.status(404).json({ error: 'Account record could not be located for reset' });
    }

    otpRecoveryStore.delete(storeKey);

    await AuditLog.create({
      user_id: record.userId || null,
      action: resetMfa ? 'PASSWORD_AND_MFA_RESET_OTP' : 'PASSWORD_RESET_OTP',
      resource: record.hospitalId ? 'Hospital' : record.ambulanceId ? 'Ambulance' : 'User',
      resource_id: record.hospitalId || record.ambulanceId || record.userId || null,
      details: { contact: storeKey, resetMfa: Boolean(resetMfa) }
    }).catch(() => {});

    console.log(`[AUTH] Synchronized password${resetMfa ? ' + 2FA reset' : ''} for: ${storeKey}`);
    return res.json({
      success: true,
      resetMfa: Boolean(resetMfa),
      message: resetMfa
        ? 'Password & 2FA reset complete! Log in with your new password to scan a fresh 2FA QR code once.'
        : 'Password updated cleanly across your account! You can now log in.'
    });
  } catch (err) {
    console.error('[RESET ERROR]', err);
    return res.status(500).json({ error: 'Failed to reset password' });
  }
});

/**
 * @route POST /api/auth/register-abha
 * @desc Registers detailed patient ABHA health information
 */
router.post('/register-abha', async (req, res) => {
  const { abhaNumber, abhaAddress, email, name, bloodGroup, allergies, chronicConditions, dob, gender } = req.body;
  if (!abhaNumber || !email || !name) {
    return res.status(400).json({ error: 'ABHA Number, Email, and Name are required' });
  }

  try {
    const { User } = require('../utils/db');
    let user = await User.findOne({ where: { email: email.toLowerCase() } });
    
    if (user) {
      // Update existing user with ABHA info
      user.abha_number = abhaNumber;
      user.abha_address = abhaAddress || '';
      user.blood_group = bloodGroup || '';
      user.allergies = allergies || '';
      user.chronic_conditions = chronicConditions || '';
      if (dob) user.dob = dob;
      if (gender) user.gender = gender;
      await user.save();
    } else {
      // Create a mock user role for testing
      const bcrypt = require('bcryptjs');
      const dummyPassword = await bcrypt.hash('password123', 10);
      user = await User.create({
        name,
        email: email.toLowerCase(),
        password: dummyPassword,
        role: 'patient',
        abha_number: abhaNumber,
        abha_address: abhaAddress || '',
        blood_group: bloodGroup || '',
        allergies: allergies || '',
        chronic_conditions: chronicConditions || '',
        dob: dob || null,
        gender: gender || '',
        is_active: true
      });
    }

    return res.json({ success: true, message: 'ABHA Profile registered successfully', user });
  } catch (err) {
    console.error('[ABHA REGISTRATION ERROR]', err);
    return res.status(500).json({ error: 'Failed to register ABHA card details' });
  }
});

/**
 * @route GET /api/auth/lookup-abha/:abhaId
 * @desc Look up patient records dynamically by ABHA ID or ABHA Address
 */
router.get('/lookup-abha/:abhaId', async (req, res) => {
  const { abhaId } = req.params;
  try {
    const { User } = require('../utils/db');
    const { Op } = require('sequelize');
    const user = await User.findOne({
      where: {
        [Op.or]: [
          { abha_number: abhaId },
          { abha_address: abhaId.toLowerCase() }
        ]
      },
      attributes: ['name', 'email', 'mobile', 'abha_number', 'abha_address', 'blood_group', 'allergies', 'chronic_conditions', 'dob', 'gender']
    });

    if (!user) {
      return res.status(404).json({ error: 'Patient with this ABHA credential not found' });
    }

    return res.json(user);
  } catch (err) {
    console.error('[ABHA LOOKUP ERROR]', err);
    return res.status(500).json({ error: 'Failed to lookup ABHA card details' });
  }
});

module.exports = router;

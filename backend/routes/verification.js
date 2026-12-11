const express = require('express');
const router = express.Router();
const { Ambulance, Hospital, User, AuditLog } = require('../utils/db');
const { verifyToken, requireRole } = require('../middleware/auth');

/**
 * @route GET /api/admin/pending-verifications
 * @desc Get list of all pending ambulance and hospital registration requests for War Room verification
 */
router.get('/pending-verifications', verifyToken(['city_admin']), async (req, res) => {
  try {
    let pendingAmbulances = [];
    try {
      pendingAmbulances = await Ambulance.findAll({
        where: {
          [require('sequelize').Op.or]: [
            { verification_status: 'PENDING' },
            { is_active: false }
          ]
        },
        order: [['createdAt', 'DESC']]
      });
    } catch (e) {
      pendingAmbulances = await Ambulance.findAll({
        where: { is_active: false },
        order: [['createdAt', 'DESC']]
      });
    }

    let pendingHospitals = [];
    try {
      pendingHospitals = await Hospital.findAll({
        where: {
          [require('sequelize').Op.or]: [
            { verification_status: 'PENDING' },
            { is_active: false }
          ]
        },
        order: [['createdAt', 'DESC']]
      });
    } catch (e) {
      pendingHospitals = await Hospital.findAll({
        where: { is_active: false },
        order: [['createdAt', 'DESC']]
      });
    }

    const sanitizeWithMfaFlag = (record) => {
      const plain = typeof record.toJSON === 'function' ? record.toJSON() : { ...record };
      const hasMfa = Boolean(plain.totp_secret);
      delete plain.password;
      delete plain.totp_secret;
      delete plain.backup_codes;
      delete plain.refresh_token;
      plain.mfa_configured = hasMfa;
      return plain;
    };

    return res.json({
      success: true,
      pendingAmbulances: (pendingAmbulances || []).map(sanitizeWithMfaFlag),
      pendingHospitals: (pendingHospitals || []).map(sanitizeWithMfaFlag)
    });
  } catch (err) {
    console.error('[VERIFICATION ERROR] Failed to fetch pending units:', err);
    return res.status(500).json({ error: 'Failed to fetch pending registration verifications' });
  }
});

/**
 * @route POST /api/admin/approve-unit
 * @desc Approve a pending ambulance or hospital registration request
 */
router.post('/approve-unit', verifyToken(['city_admin']), async (req, res) => {
  const { unitId, unitType } = req.body;
  if (!unitId || !unitType) {
    return res.status(400).json({ error: 'unitId and unitType (ambulance|hospital) are required' });
  }

  try {
    const reqio = req.app.get('io');
    if (unitType === 'ambulance') {
      const ambulance = await Ambulance.findByPk(unitId);
      if (!ambulance) return res.status(404).json({ error: 'Ambulance record not found' });

      ambulance.is_active = true;
      ambulance.verification_status = 'APPROVED';
      await ambulance.save();

      // Also activate corresponding paramedic user account
      const normalizedEmail = `${ambulance.vehicleNo.replace(/[\s\-]+/g, '').toLowerCase()}@rescuelink.com`;
      const user = await User.findOne({ where: { email: normalizedEmail } });
      if (user) {
        user.is_active = true;
        await user.save();
      }

      await AuditLog.create({
        user_id: req.user.id,
        action: 'AMBULANCE_REGISTRATION_APPROVED',
        resource: 'Ambulance',
        resource_id: ambulance.id,
        details: { vehicleNo: ambulance.vehicleNo, approvedBy: req.user.email }
      });

      if (reqio) {
        reqio.emit('unit:verified', { unitId: ambulance.id, unitType: 'ambulance', status: 'APPROVED', vehicleNo: ambulance.vehicleNo });
      }

      return res.json({ success: true, message: `Ambulance ${ambulance.vehicleNo} approved successfully and activated on system.` });
    } else if (unitType === 'hospital') {
      const hospital = await Hospital.findByPk(unitId);
      if (!hospital) return res.status(404).json({ error: 'Hospital record not found' });

      hospital.is_active = true;
      hospital.verification_status = 'APPROVED';
      await hospital.save();

      // Activate corresponding hospital admin user account
      const users = await User.findAll({ where: { hospital_id: hospital.id } });
      for (const u of users) {
        u.is_active = true;
        await u.save();
      }

      await AuditLog.create({
        user_id: req.user.id,
        action: 'HOSPITAL_REGISTRATION_APPROVED',
        resource: 'Hospital',
        resource_id: hospital.id,
        details: { name: hospital.name, approvedBy: req.user.email }
      });

      try {
        await require('../utils/cache').del('hospitals:all');
      } catch (e) {}

      if (reqio) {
        reqio.emit('unit:verified', { unitId: hospital.id, unitType: 'hospital', status: 'APPROVED', name: hospital.name });
      }

      return res.json({ success: true, message: `Hospital ${hospital.name} approved successfully and activated on system.` });
    } else {
      return res.status(400).json({ error: 'Invalid unitType' });
    }
  } catch (err) {
    console.error('[VERIFICATION ERROR] Failed to approve unit:', err);
    return res.status(500).json({ error: 'Failed to approve unit registration' });
  }
});

/**
 * @route POST /api/admin/reject-unit
 * @desc Reject a pending ambulance or hospital registration request
 */
router.post('/reject-unit', verifyToken(['city_admin']), async (req, res) => {
  const { unitId, unitType, reason } = req.body;
  if (!unitId || !unitType) {
    return res.status(400).json({ error: 'unitId and unitType are required' });
  }

  try {
    const reqio = req.app.get('io');
    if (unitType === 'ambulance') {
      const ambulance = await Ambulance.findByPk(unitId);
      if (!ambulance) return res.status(404).json({ error: 'Ambulance record not found' });

      ambulance.is_active = false;
      ambulance.verification_status = 'REJECTED';
      await ambulance.save();

      const normalizedEmail = `${ambulance.vehicleNo.replace(/[\s\-]+/g, '').toLowerCase()}@rescuelink.com`;
      const driverUser = await User.findOne({ where: { email: normalizedEmail } });
      if (driverUser) {
        driverUser.is_active = false;
        await driverUser.save();
      }

      await AuditLog.create({
        user_id: req.user.id,
        action: 'AMBULANCE_REGISTRATION_REJECTED',
        resource: 'Ambulance',
        resource_id: ambulance.id,
        details: { vehicleNo: ambulance.vehicleNo, reason: reason || 'Rejected by War Room Admin', rejectedBy: req.user.email }
      });

      if (reqio) {
        reqio.emit('unit:verified', { unitId: ambulance.id, unitType: 'ambulance', status: 'REJECTED', reason });
      }

      return res.json({ success: true, message: `Ambulance ${ambulance.vehicleNo} registration rejected.` });
    } else if (unitType === 'hospital') {
      const hospital = await Hospital.findByPk(unitId);
      if (!hospital) return res.status(404).json({ error: 'Hospital record not found' });

      hospital.is_active = false;
      hospital.verification_status = 'REJECTED';
      await hospital.save();

      const users = await User.findAll({ where: { hospital_id: hospital.id } });
      for (const u of users) {
        u.is_active = false;
        await u.save();
      }

      await AuditLog.create({
        user_id: req.user.id,
        action: 'HOSPITAL_REGISTRATION_REJECTED',
        resource: 'Hospital',
        resource_id: hospital.id,
        details: { name: hospital.name, reason: reason || 'Rejected by War Room Admin', rejectedBy: req.user.email }
      });

      try {
        await require('../utils/cache').del('hospitals:all');
      } catch (e) {}

      if (reqio) {
        reqio.emit('unit:verified', { unitId: hospital.id, unitType: 'hospital', status: 'REJECTED', reason });
      }

      return res.json({ success: true, message: `Hospital ${hospital.name} registration rejected.` });
    } else {
      return res.status(400).json({ error: 'Invalid unitType' });
    }
  } catch (err) {
    console.error('[VERIFICATION ERROR] Failed to reject unit:', err);
    return res.status(500).json({ error: 'Failed to reject unit registration' });
  }
});

/**
 * @route POST /api/admin/reset-unit-mfa
 * @desc War Room Admin resets stale or lost 2FA secret so unit can re-scan QR once on next login
 */
router.post('/reset-unit-mfa', verifyToken(['city_admin']), async (req, res) => {
  const { unitId, unitType } = req.body;
  if (!unitId || !unitType) {
    return res.status(400).json({ error: 'unitId and unitType (ambulance|hospital) are required' });
  }

  try {
    if (unitType === 'ambulance') {
      const amb = await Ambulance.findByPk(unitId);
      if (!amb) return res.status(404).json({ error: 'Ambulance record not found' });
      amb.totp_secret = null;
      await amb.save();
      const normalizedEmail = `${amb.vehicleNo.replace(/[\s\-]+/g, '').toLowerCase()}@rescuelink.com`;
      const user = await User.findOne({ where: { email: normalizedEmail } });
      if (user) {
        user.totp_secret = null;
        user.backup_codes = [];
        await user.save();
      }
      await AuditLog.create({
        user_id: req.user.id,
        action: 'ADMIN_RESET_UNIT_MFA',
        resource: 'Ambulance',
        resource_id: amb.id,
        details: { vehicleNo: amb.vehicleNo, resetBy: req.user.email }
      });
      return res.json({ success: true, message: `2FA reset for Ambulance ${amb.vehicleNo}. Crew will scan a fresh QR on next login.` });
    } else if (unitType === 'hospital') {
      const hospital = await Hospital.findByPk(unitId);
      if (!hospital) return res.status(404).json({ error: 'Hospital record not found' });
      hospital.totp_secret = null;
      await hospital.save();
      const users = await User.findAll({ where: { hospital_id: hospital.id } });
      for (const u of users) {
        u.totp_secret = null;
        u.backup_codes = [];
        await u.save();
      }
      await AuditLog.create({
        user_id: req.user.id,
        action: 'ADMIN_RESET_UNIT_MFA',
        resource: 'Hospital',
        resource_id: hospital.id,
        details: { name: hospital.name, resetBy: req.user.email }
      });
      return res.json({ success: true, message: `2FA reset for Hospital ${hospital.name}. Admin will scan a fresh QR on next login.` });
    }
    return res.status(400).json({ error: 'Invalid unitType' });
  } catch (err) {
    console.error('[VERIFICATION MFA RESET ERROR]', err);
    return res.status(500).json({ error: 'Failed to reset unit 2FA' });
  }
});

/**
 * @route POST /api/admin/message-unit
 * @desc War Room sends an official directive / verification message to a Hospital, Ambulance, or Patient
 */
router.post('/message-unit', verifyToken(['city_admin']), async (req, res) => {
  const { unitId, unitType, subject, message, priority = 'NORMAL', sendSms = false } = req.body;
  if (!unitId || !unitType || !message || !String(message).trim()) {
    return res.status(400).json({ error: 'unitId, unitType, and message are required' });
  }

  try {
    const reqio = req.app.get('io');
    const { notifyEntity, createSystemNotification } = require('../utils/systemNotifications');
    const whatsappService = require('../utils/whatsapp');

    let entity = null;
    let displayLabel = '';
    let phone = '';

    if (unitType === 'hospital') {
      entity = await Hospital.findByPk(unitId);
      if (!entity) return res.status(404).json({ error: 'Hospital record not found' });
      displayLabel = entity.name;
      phone = entity.contact_number || '';
    } else if (unitType === 'ambulance') {
      entity = await Ambulance.findByPk(unitId);
      if (!entity) return res.status(404).json({ error: 'Ambulance record not found' });
      displayLabel = `${entity.vehicleNo} (${entity.driverName || 'Unit'})`;
      phone = entity.contactInfo || '';
    } else if (unitType === 'patient' || unitType === 'user') {
      entity = await User.findByPk(unitId);
      if (!entity) return res.status(404).json({ error: 'User record not found' });
      displayLabel = entity.name || entity.email;
      phone = entity.mobile || '';
    } else {
      return res.status(400).json({ error: 'Invalid unitType (expected hospital|ambulance|patient)' });
    }

    const payload = {
      id: `WR-MSG-${Date.now()}`,
      unitId: entity.id,
      unitType,
      targetLabel: displayLabel,
      subject: (subject && String(subject).trim()) || 'War Room Official Directive',
      message: String(message).trim(),
      priority,
      senderName: req.user.name || req.user.email || 'War Room Commander',
      timestamp: new Date().toISOString()
    };

    createSystemNotification(entity.id, unitType, payload.subject, payload.message, payload);
    if (unitType === 'ambulance' && entity.vehicleNo) {
      createSystemNotification(entity.vehicleNo, 'ambulance', payload.subject, payload.message, payload);
    }

    await notifyEntity(entity, 'warroom-direct-message', payload, reqio);
    if (reqio) {
      if (unitType === 'ambulance' && entity.vehicleNo) {
        reqio.to(`ambulance:${entity.vehicleNo}`).emit('warroom-direct-message', payload);
      }
      reqio.to('admin_warroom').emit('warroom-direct-message-sent', payload);
    }

    let smsDispatched = false;
    if (sendSms && phone) {
      try {
        await whatsappService.sendSMS(phone, `[RESCUELINK WAR ROOM - ${priority}] ${payload.subject}: ${payload.message}`);
        smsDispatched = true;
      } catch (smsErr) {
        console.warn('[WAR ROOM DIRECT SMS WARN]', smsErr.message);
      }
    }

    await AuditLog.create({
      user_id: req.user.id,
      action: 'WARROOM_DIRECT_MESSAGE',
      resource: unitType === 'hospital' ? 'Hospital' : unitType === 'ambulance' ? 'Ambulance' : 'User',
      resource_id: entity.id,
      details: {
        targetLabel: displayLabel,
        subject: payload.subject,
        priority,
        smsDispatched,
        sentBy: req.user.email
      }
    });

    return res.json({
      success: true,
      message: `Directive delivered to ${displayLabel}${smsDispatched ? ' (Socket + Queue + SMS)' : ' (Socket + Queue)'}.`,
      payload,
      smsDispatched
    });
  } catch (err) {
    console.error('[WAR ROOM MESSAGE ERROR]', err);
    return res.status(500).json({ error: 'Failed to send War Room message' });
  }
});

module.exports = router;

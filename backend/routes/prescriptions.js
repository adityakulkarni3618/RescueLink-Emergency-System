const express = require('express');
const router = express.Router();
const { Prescription, Incident, Patient, AuditLog } = require('../utils/db');
const { verifyToken } = require('../middleware/auth');
const { canAccessHospital, canAccessPatient } = require('../utils/rbac');

/**
 * @route POST /api/prescriptions
 * @desc Create a patient discharge prescription for an active/recent incident run
 */
router.post('/', verifyToken(['doctor', 'hospital_admin', 'city_admin']), async (req, res) => {
  const { incidentId, patientId, medications, diagnosis, notes, followUpDate } = req.body;
  if (!incidentId) {
    return res.status(400).json({ error: 'Incident ID is required' });
  }

  try {
    const incident = await Incident.findByPk(incidentId);
    if (!incident) {
      return res.status(404).json({ error: 'Associated incident run not found' });
    }
    if (req.user.role !== 'city_admin' && incident.hospital_id && !canAccessHospital(req.user, incident.hospital_id)) {
      return res.status(403).json({ error: 'Access denied: Incident belongs to another hospital' });
    }

    const prescription = await Prescription.create({
      incident_id: incidentId,
      patient_id: patientId || incident.patient_id || null,
      doctor_id: req.user.id,
      hospital_id: req.user.hospital_id || incident.hospital_id,
      medications: JSON.stringify(medications || []),
      diagnosis: diagnosis || '',
      notes: notes || '',
      follow_up_date: followUpDate || ''
    });

    // Write audit log
    await AuditLog.create({
      user_id: req.user.id,
      action: 'PRESCRIPTION_CREATE',
      resource: 'Prescription',
      resource_id: prescription.id,
      ip_address: req.ip || req.connection.remoteAddress,
      details: { incidentId, diagnosis }
    });

    return res.status(201).json({ message: 'Prescription filed successfully', prescription });
  } catch (err) {
    console.error('[PRESCRIPTION API] Failed to create prescription:', err.message);
    return res.status(500).json({ error: 'Failed to record prescription details' });
  }
});

/**
 * @route GET /api/prescriptions/patient/:patientId
 * @desc Retrieve all historical prescriptions for a specific patient
 */
router.get('/patient/:patientId', verifyToken(), async (req, res) => {
  try {
    const targetPatientId = req.params.patientId === 'me' ? req.user.id : req.params.patientId;
    const patient = await Patient.findByPk(targetPatientId);
    const subject = patient || { id: targetPatientId, hospital_id: null };
    if (!canAccessPatient(req.user, subject)) {
      return res.status(403).json({ error: 'Access denied: Cannot read another patient prescriptions' });
    }

    const prescriptions = await Prescription.findAll({
      where: { patient_id: targetPatientId },
      order: [['createdAt', 'DESC']]
    });
    return res.json(prescriptions);
  } catch (err) {
    console.error('[PRESCRIPTION API] Failed to fetch prescriptions by patient:', err.message);
    return res.status(500).json({ error: 'Failed to retrieve patient prescription logs' });
  }
});

/**
 * @route GET /api/prescriptions/:incidentId
 * @desc Get prescriptions linked to a specific emergency incident
 */
router.get('/:incidentId', verifyToken(), async (req, res) => {
  try {
    const incident = await Incident.findByPk(req.params.incidentId);
    if (!incident) {
      return res.status(404).json({ error: 'Incident not found' });
    }

    const allowed =
      req.user.role === 'city_admin' ||
      (req.user.role === 'patient' && incident.patient_id && String(incident.patient_id) === String(req.user.id)) ||
      (incident.hospital_id && canAccessHospital(req.user, incident.hospital_id));

    if (!allowed) {
      return res.status(403).json({ error: 'Access denied: Incident prescriptions belong to another tenant' });
    }

    const prescriptions = await Prescription.findAll({
      where: { incident_id: req.params.incidentId },
      order: [['createdAt', 'DESC']]
    });
    return res.json(prescriptions);
  } catch (err) {
    console.error('[PRESCRIPTION API] Failed to fetch prescriptions by incident:', err.message);
    return res.status(500).json({ error: 'Failed to retrieve prescriptions' });
  }
});

module.exports = router;

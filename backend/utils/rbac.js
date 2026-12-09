/**
 * Shared RBAC & Cross-Tenant Ownership (IDOR) Helpers
 */

const HOSPITAL_STAFF_ROLES = new Set(['hospital_admin', 'doctor', 'paramedic']);

const SENSITIVE_ENTITY_FIELDS = ['password', 'totp_secret', 'backup_codes', 'push_subscription'];

function sanitizeEntity(entity) {
  if (!entity) return entity;
  const plain = typeof entity.toJSON === 'function' ? entity.toJSON() : { ...entity };
  for (const field of SENSITIVE_ENTITY_FIELDS) {
    delete plain[field];
  }
  return plain;
}

function canAccessHospital(user, targetHospitalId) {
  if (!user) return false;
  if (user.role === 'city_admin') return true;
  if (!HOSPITAL_STAFF_ROLES.has(user.role)) return false;
  if (!user.hospital_id || !targetHospitalId) return false;
  return String(user.hospital_id) === String(targetHospitalId);
}

function canAccessPatient(user, patientRecordOrId) {
  if (!user) return false;
  if (user.role === 'city_admin') return true;

  const targetId =
    patientRecordOrId && typeof patientRecordOrId === 'object'
      ? patientRecordOrId.id
      : patientRecordOrId;
  const targetHospitalId =
    patientRecordOrId && typeof patientRecordOrId === 'object'
      ? patientRecordOrId.hospital_id
      : null;

  if (user.role === 'patient') {
    return Boolean(user.id && targetId && String(user.id) === String(targetId));
  }

  if (HOSPITAL_STAFF_ROLES.has(user.role)) {
    return Boolean(
      user.hospital_id &&
      targetHospitalId &&
      String(user.hospital_id) === String(targetHospitalId)
    );
  }

  return false;
}

function canAccessAmbulance(user, amb) {
  if (!user || !amb) return false;
  if (user.role === 'city_admin') return true;

  if (['paramedic', 'ambulance'].includes(user.role)) {
    if (String(user.id) === String(amb.id)) return true;
    const cleanVehicle = String(amb.vehicleNo || '').replace(/[\s\-]+/g, '').toLowerCase();
    const expectedEmail = cleanVehicle ? `${cleanVehicle}@rescuelink.com` : '';
    const userIdentifier = String(user.email || '').trim().toLowerCase();
    const cleanUserIdentifier = userIdentifier.replace(/[\s\-]+/g, '').toLowerCase();
    if (cleanVehicle && (cleanUserIdentifier === cleanVehicle || userIdentifier === expectedEmail)) {
      return true;
    }
    return false;
  }

  if (['hospital_admin', 'doctor'].includes(user.role)) {
    return Boolean(
      user.hospital_id &&
      amb.hospital_id &&
      String(user.hospital_id) === String(amb.hospital_id)
    );
  }

  return false;
}

module.exports = {
  HOSPITAL_STAFF_ROLES,
  SENSITIVE_ENTITY_FIELDS,
  sanitizeEntity,
  canAccessHospital,
  canAccessPatient,
  canAccessAmbulance
};

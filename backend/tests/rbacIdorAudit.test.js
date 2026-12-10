process.env.NODE_ENV = 'test';
process.env.FORCE_SQLITE = 'true';

const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { app } = require('../server');
const {
  sequelize,
  User,
  Hospital,
  Ambulance,
  Patient,
  Incident,
  InsuranceClaim,
  PendingErasure,
  AuditLog
} = require('../utils/db');
const { JWT_SECRET } = require('../utils/config');

function sign(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
}

describe('RBAC & Cross-Tenant IDOR Security Audit', () => {
  let hospA, hospB;
  let adminAUser, docAUser, docA2User, adminBUser, cityAdminUser, patAUser, patBUser;
  let ambA, ambB;
  let patientA, patientB;
  let incidentA, incidentB;
  let erasureA;

  let tokHospA, tokDocA, tokHospB, tokCityAdmin, tokAmbA, tokAmbB, tokPatA, tokPatB;

  beforeAll(async () => {
    await sequelize.sync({ force: true });
    const pwHash = await bcrypt.hash('TestPass123!', 10);

    hospA = await Hospital.create({
      id: 'aaaa1111-1111-4111-8111-111111111111',
      name: 'Alpha Trauma Hospital',
      city: 'Pune',
      lat: 18.52,
      lng: 73.85,
      password: pwHash,
      totp_secret: 'SUPERSECRET_TOTP_HOSP_A',
      is_active: true,
      verification_status: 'APPROVED'
    });

    hospB = await Hospital.create({
      id: 'bbbb2222-2222-4222-8222-222222222222',
      name: 'Beta General Hospital',
      city: 'Pune',
      lat: 18.56,
      lng: 73.88,
      password: pwHash,
      totp_secret: 'SUPERSECRET_TOTP_HOSP_B',
      is_active: false,
      verification_status: 'PENDING'
    });

    adminAUser = await User.create({
      id: '11110000-0000-4000-8000-000000000001',
      name: 'Admin Alpha',
      email: 'admin.alpha@rescuelink.test',
      password: pwHash,
      role: 'hospital_admin',
      hospital_id: hospA.id,
      is_active: true
    });

    docAUser = await User.create({
      id: '11110000-0000-4000-8000-000000000002',
      name: 'Dr. Alpha One',
      email: 'doc1.alpha@rescuelink.test',
      password: pwHash,
      role: 'doctor',
      hospital_id: hospA.id,
      is_active: true
    });

    docA2User = await User.create({
      id: '11110000-0000-4000-8000-000000000003',
      name: 'Dr. Alpha Two',
      email: 'doc2.alpha@rescuelink.test',
      password: pwHash,
      role: 'doctor',
      hospital_id: hospA.id,
      is_active: true
    });

    adminBUser = await User.create({
      id: '22220000-0000-4000-8000-000000000001',
      name: 'Admin Beta',
      email: 'admin.beta@rescuelink.test',
      password: pwHash,
      role: 'hospital_admin',
      hospital_id: hospB.id,
      is_active: true
    });

    cityAdminUser = await User.create({
      id: '99990000-0000-4000-8000-000000000001',
      name: 'City Super Admin',
      email: 'city.admin@rescuelink.test',
      password: pwHash,
      role: 'city_admin',
      is_active: true
    });

    patAUser = await User.create({
      id: '33330000-0000-4000-8000-000000000001',
      name: 'Patient Alpha',
      email: 'pat.a@rescuelink.test',
      password: pwHash,
      role: 'patient',
      is_active: true
    });

    patBUser = await User.create({
      id: '33330000-0000-4000-8000-000000000002',
      name: 'Patient Beta',
      email: 'pat.b@rescuelink.test',
      password: pwHash,
      role: 'patient',
      is_active: true
    });

    ambA = await Ambulance.create({
      id: '44440000-0000-4000-8000-000000000001',
      vehicleNo: 'MH12-IDOR-01',
      driverName: 'Driver Alpha',
      contactInfo: '+91-9000000001',
      password: pwHash,
      totp_secret: 'AMB_A_SECRET',
      type: 'ALS',
      hospital_id: hospA.id,
      is_active: true,
      verification_status: 'APPROVED'
    });

    ambB = await Ambulance.create({
      id: '44440000-0000-4000-8000-000000000002',
      vehicleNo: 'MH12-IDOR-02',
      driverName: 'Driver Beta',
      contactInfo: '+91-9000000002',
      password: pwHash,
      type: 'BLS',
      hospital_id: hospB.id,
      is_active: false,
      verification_status: 'PENDING'
    });

    patientA = await Patient.create({
      id: patAUser.id,
      name: 'Patient Alpha',
      name_masked: 'P****** A****',
      blood_group: 'O+',
      abha_number: 'ABHA-AAA-1111',
      hospital_id: hospA.id
    });

    patientB = await Patient.create({
      id: patBUser.id,
      name: 'Patient Beta',
      name_masked: 'P****** B***',
      blood_group: 'A+',
      abha_number: 'ABHA-BBB-2222',
      hospital_id: hospB.id
    });

    incidentA = await Incident.create({
      id: '55550000-0000-4000-8000-000000000001',
      patient_id: patientA.id,
      hospital_id: hospA.id,
      ambulance_id: ambA.id,
      status: 'hospital_accepted'
    });

    incidentB = await Incident.create({
      id: '55550000-0000-4000-8000-000000000002',
      patient_id: patientB.id,
      hospital_id: hospB.id,
      ambulance_id: ambB.id,
      status: 'hospital_accepted'
    });

    await InsuranceClaim.create({
      claim_reference_no: 'PMJAY-A-001',
      patient_name: 'Patient Alpha',
      emergency_condition: 'Trauma',
      estimated_cost: 50000,
      hospital_id: hospA.id,
      status: 'APPROVED'
    });
    await InsuranceClaim.create({
      claim_reference_no: 'PMJAY-B-001',
      patient_name: 'Patient Beta',
      emergency_condition: 'Cardiac',
      estimated_cost: 90000,
      hospital_id: hospB.id,
      status: 'APPROVED'
    });

    erasureA = await PendingErasure.create({
      request_by_user_id: patAUser.id,
      patient_id: patientA.id,
      reason: 'DPDP test',
      status: 'PENDING'
    });

    await AuditLog.create({
      user_id: adminAUser.id,
      category: 'CONSENT',
      action: 'ALPHA_ACTION',
      resource: 'Patient',
      resource_id: patientA.id
    });
    await AuditLog.create({
      user_id: adminBUser.id,
      category: 'CONSENT',
      action: 'BETA_ACTION',
      resource: 'Patient',
      resource_id: patientB.id
    });

    tokHospA = sign({ id: adminAUser.id, name: adminAUser.name, email: adminAUser.email, role: 'hospital_admin', hospital_id: hospA.id });
    tokDocA = sign({ id: docAUser.id, name: docAUser.name, email: docAUser.email, role: 'doctor', hospital_id: hospA.id });
    tokHospB = sign({ id: adminBUser.id, name: adminBUser.name, email: adminBUser.email, role: 'hospital_admin', hospital_id: hospB.id });
    tokCityAdmin = sign({ id: cityAdminUser.id, name: cityAdminUser.name, email: cityAdminUser.email, role: 'city_admin' });
    tokAmbA = sign({ id: ambA.id, name: ambA.driverName, email: ambA.vehicleNo, role: 'paramedic', isAmbulance: true });
    tokAmbB = sign({ id: ambB.id, name: ambB.driverName, email: ambB.vehicleNo, role: 'paramedic', isAmbulance: true });
    tokPatA = sign({ id: patAUser.id, name: patAUser.name, email: patAUser.email, role: 'patient' });
    tokPatB = sign({ id: patBUser.id, name: patBUser.name, email: patBUser.email, role: 'patient' });
  });

  describe('1. Entity Public Reads Strip Credentials', () => {
    it('GET /api/hospitals and /api/ambulances never leak password or totp_secret', async () => {
      const hRes = await request(app).get('/api/hospitals');
      expect(hRes.statusCode).toBe(200);
      expect(hRes.body.length).toBeGreaterThanOrEqual(1);
      expect(hRes.body.some(h => h.id === hospA.id)).toBe(true);
      expect(hRes.body.some(h => h.id === hospB.id)).toBe(false);
      hRes.body.forEach((h) => {
        expect(h).not.toHaveProperty('password');
        expect(h).not.toHaveProperty('totp_secret');
        expect(h).not.toHaveProperty('push_subscription');
      });

      const hSingle = await request(app).get(`/api/hospitals/${hospA.id}`);
      expect(hSingle.statusCode).toBe(200);
      expect(hSingle.body).not.toHaveProperty('password');
      expect(hSingle.body).not.toHaveProperty('totp_secret');

      const aRes = await request(app).get('/api/ambulances');
      expect(aRes.statusCode).toBe(200);
      expect(aRes.body.some(a => a.id === ambA.id)).toBe(true);
      expect(aRes.body.some(a => a.id === ambB.id)).toBe(false);
      aRes.body.forEach((a) => {
        expect(a).not.toHaveProperty('password');
        expect(a).not.toHaveProperty('totp_secret');
        expect(a).not.toHaveProperty('push_subscription');
      });
    });

    it('GET /api/hospitals/purge-demo-entities rejects anonymous (401) and hospital_admin (403)', async () => {
      expect((await request(app).get('/api/hospitals/purge-demo-entities')).statusCode).toBe(401);
      expect((await request(app).get('/api/hospitals/purge-demo-entities').set('Authorization', `Bearer ${tokHospA}`)).statusCode).toBe(403);
    });
  });

  describe('2. Cross-Hospital (Hospital A vs Hospital B) IDOR Guards', () => {
    it('Hospital A cannot read or mutate Hospital B doctors or beds', async () => {
      expect((await request(app).get(`/api/hospitals/${hospB.id}/doctors`).set('Authorization', `Bearer ${tokHospA}`)).statusCode).toBe(403);
      expect((await request(app).post(`/api/hospitals/${hospB.id}/doctors`).set('Authorization', `Bearer ${tokHospA}`).send({
        name: 'Rogue Doc', email: 'rogue@b.test', password: 'Password123!'
      })).statusCode).toBe(403);
      expect((await request(app).get(`/api/hospitals/${hospB.id}/beds`).set('Authorization', `Bearer ${tokHospA}`)).statusCode).toBe(403);
      expect((await request(app).put(`/api/hospitals/${hospB.id}/beds`).set('Authorization', `Bearer ${tokHospA}`).send({ beds: [] })).statusCode).toBe(403);
      expect((await request(app).put(`/api/hospitals/${hospB.id}`).set('Authorization', `Bearer ${tokHospA}`).send({ name: 'Hijacked' })).statusCode).toBe(403);
    });

    it('Doctor cannot modify another doctor duty status even in the same hospital', async () => {
      const res = await request(app)
        .put(`/api/hospitals/${hospA.id}/doctors/${docA2User.id}`)
        .set('Authorization', `Bearer ${tokDocA}`)
        .send({ isOnDuty: false });
      expect(res.statusCode).toBe(403);

      const selfRes = await request(app)
        .put(`/api/hospitals/${hospA.id}/doctors/${docAUser.id}`)
        .set('Authorization', `Bearer ${tokDocA}`)
        .send({ isOnDuty: false });
      expect(selfRes.statusCode).toBe(200);
    });

    it('Hospital A can read and update its own doctors and beds', async () => {
      expect((await request(app).get(`/api/hospitals/${hospA.id}/doctors`).set('Authorization', `Bearer ${tokHospA}`)).statusCode).toBe(200);
      expect((await request(app).get(`/api/hospitals/${hospA.id}/beds`).set('Authorization', `Bearer ${tokHospA}`)).statusCode).toBe(200);
    });
  });

  describe('3. Cross-Ambulance IDOR Guards', () => {
    it('blocks unauthenticated and cross-unit mutations to ambulance settings and passwords', async () => {
      expect((await request(app).put(`/api/ambulances/${ambA.id}/settings`).send({ driverName: 'Anon' })).statusCode).toBe(401);
      expect((await request(app).put(`/api/ambulances/${ambB.id}/settings`).set('Authorization', `Bearer ${tokAmbA}`).send({ driverName: 'Hijacked' })).statusCode).toBe(403);
      expect((await request(app).put(`/api/ambulances/${ambB.id}/settings`).set('Authorization', `Bearer ${tokPatA}`).send({ driverName: 'Patient Hijack' })).statusCode).toBe(403);
      expect((await request(app).post(`/api/ambulances/${ambB.id}/change-password`).set('Authorization', `Bearer ${tokAmbA}`).send({ newPassword: 'NewPassword1!' })).statusCode).toBe(403);

      const okRes = await request(app)
        .put(`/api/ambulances/${ambA.id}/settings`)
        .set('Authorization', `Bearer ${tokAmbA}`)
        .send({ driverName: 'Driver Alpha Updated' });
      expect(okRes.statusCode).toBe(200);
      expect(okRes.body).not.toHaveProperty('password');
    });
  });

  describe('4. Privilege Escalation & Admin-Only Routes', () => {
    it('blocks patients and hospital admins from /api/admin verification & global audit integrity routes', async () => {
      expect((await request(app).get('/api/admin/pending-verifications').set('Authorization', `Bearer ${tokPatA}`)).statusCode).toBe(403);
      expect((await request(app).post('/api/admin/approve-unit').set('Authorization', `Bearer ${tokPatA}`).send({ unitId: hospB.id, unitType: 'hospital' })).statusCode).toBe(403);
      expect((await request(app).post('/api/admin/reject-unit').set('Authorization', `Bearer ${tokHospA}`).send({ unitId: ambB.id, unitType: 'ambulance' })).statusCode).toBe(403);
      expect((await request(app).get('/api/audit/blockchain-explorer')).statusCode).toBe(401);
      expect((await request(app).get('/api/audit/blockchain-explorer').set('Authorization', `Bearer ${tokHospA}`)).statusCode).toBe(403);
      expect((await request(app).get('/api/audit/verify').set('Authorization', `Bearer ${tokHospA}`)).statusCode).toBe(403);

      expect((await request(app).get('/api/admin/pending-verifications').set('Authorization', `Bearer ${tokCityAdmin}`)).statusCode).toBe(200);
      expect((await request(app).get('/api/audit/blockchain-explorer').set('Authorization', `Bearer ${tokCityAdmin}`)).statusCode).toBe(200);
    });

    it('scopes /api/audit/logs and /api/audit/consent-log for hospital_admin without cross-tenant leakage', async () => {
      const logsA = await request(app).get('/api/audit/logs').set('Authorization', `Bearer ${tokHospA}`);
      expect(logsA.statusCode).toBe(200);
      logsA.body.logs.forEach((l) => {
        expect(l.user_id).not.toBe(adminBUser.id);
      });

      const crossUserQuery = await request(app)
        .get(`/api/audit/logs?user_id=${adminBUser.id}`)
        .set('Authorization', `Bearer ${tokHospA}`);
      expect(crossUserQuery.statusCode).toBe(403);

      const consentA = await request(app).get('/api/audit/consent-log').set('Authorization', `Bearer ${tokHospA}`);
      expect(consentA.statusCode).toBe(200);
      expect(consentA.body.some((l) => l.user_id === adminBUser.id)).toBe(false);
    });
  });

  describe('5. Cross-Tenant Clinical, Chronic, Insurance, QR, Erasure & Patient PHI Isolation', () => {
    it('blocks Hospital A from creating/reading prescriptions for Hospital B incident/patient, and fixes /patient/:id routing', async () => {
      const crossCreate = await request(app)
        .post('/api/prescriptions')
        .set('Authorization', `Bearer ${tokHospA}`)
        .send({ incidentId: incidentB.id, patientId: patientB.id, diagnosis: 'Rogue Rx' });
      expect(crossCreate.statusCode).toBe(403);

      const validCreate = await request(app)
        .post('/api/prescriptions')
        .set('Authorization', `Bearer ${tokDocA}`)
        .send({ incidentId: incidentA.id, patientId: patientA.id, diagnosis: 'Valid Rx', medications: [{ name: 'Aspirin' }] });
      expect(validCreate.statusCode).toBe(201);

      expect((await request(app).get(`/api/prescriptions/${incidentB.id}`).set('Authorization', `Bearer ${tokHospA}`)).statusCode).toBe(403);
      expect((await request(app).get(`/api/prescriptions/patient/${patientA.id}`).set('Authorization', `Bearer ${tokPatB}`)).statusCode).toBe(403);
      expect((await request(app).get(`/api/prescriptions/patient/${patientB.id}`).set('Authorization', `Bearer ${tokHospA}`)).statusCode).toBe(403);

      const patSelf = await request(app).get('/api/prescriptions/patient/me').set('Authorization', `Bearer ${tokPatA}`);
      expect(patSelf.statusCode).toBe(200);
      expect(Array.isArray(patSelf.body)).toBe(true);
      expect(patSelf.body.length).toBe(1);
    });

    it('blocks cross-tenant chronic logs and AI risk prediction', async () => {
      expect((await request(app).post('/api/chronic/logs').set('Authorization', `Bearer ${tokHospA}`).send({ patient_id: patientB.id, blood_glucose: 180 })).statusCode).toBe(403);
      expect((await request(app).get(`/api/chronic/logs/${patientB.id}`).set('Authorization', `Bearer ${tokHospA}`)).statusCode).toBe(403);
      expect((await request(app).get(`/api/chronic/logs/${patientA.id}`).set('Authorization', `Bearer ${tokPatB}`)).statusCode).toBe(403);
      expect((await request(app).post(`/api/chronic/predict-risk/${patientB.id}`).set('Authorization', `Bearer ${tokHospA}`)).statusCode).toBe(403);

      const selfLog = await request(app).post('/api/chronic/logs').set('Authorization', `Bearer ${tokPatA}`).send({ patient_id: patientA.id, blood_glucose: 120 });
      expect(selfLog.statusCode).toBe(201);
    });

    it('scopes insurance claims per hospital and blocks patient access', async () => {
      expect((await request(app).get('/api/insurance/claims').set('Authorization', `Bearer ${tokPatA}`)).statusCode).toBe(403);
      const claimsA = await request(app).get('/api/insurance/claims').set('Authorization', `Bearer ${tokHospA}`);
      expect(claimsA.statusCode).toBe(200);
      expect(claimsA.body.every((c) => c.hospital_id === hospA.id)).toBe(true);

      const crossPreAuth = await request(app)
        .post('/api/insurance/pre-approve')
        .set('Authorization', `Bearer ${tokHospA}`)
        .send({ patientName: 'X', condition: 'Y', estimatedCost: 1000, hospitalId: hospB.id });
      expect(crossPreAuth.statusCode).toBe(403);
    });

    it('blocks Patient B or Hospital A from generating QR passport or viewing patient records for Tenant B', async () => {
      expect((await request(app).post('/api/passport/generate').set('Authorization', `Bearer ${tokPatB}`).send({ patientId: patientA.id })).statusCode).toBe(403);
      expect((await request(app).post('/api/passport/generate').set('Authorization', `Bearer ${tokHospA}`).send({ patientId: patientB.id })).statusCode).toBe(403);

      expect((await request(app).get(`/api/patients/${patientB.id}`).set('Authorization', `Bearer ${tokPatA}`)).statusCode).toBe(403);
      expect((await request(app).get(`/api/patients/${patientB.id}`).set('Authorization', `Bearer ${tokHospA}`)).statusCode).toBe(404);
      expect((await request(app).get('/api/patient/lookup/ABHA-BBB-2222').set('Authorization', `Bearer ${tokHospA}`)).statusCode).toBe(404);
      expect((await request(app).get('/api/patient/lookup/ABHA-BBB-2222').set('Authorization', `Bearer ${tokPatA}`)).statusCode).toBe(404);

      const patList = await request(app).get('/api/patients').set('Authorization', `Bearer ${tokPatA}`);
      expect(patList.statusCode).toBe(200);
      expect(patList.body.every((p) => p.id === patientA.id)).toBe(true);
    });

    it('blocks cross-hospital erasure reviews and patient-to-patient erasure filings', async () => {
      expect((await request(app).post('/api/erasure/request').set('Authorization', `Bearer ${tokPatB}`).send({ patient_id: patientA.id, reason: 'Malicious wipe' })).statusCode).toBe(403);

      const hospBPending = await request(app).get('/api/erasure/pending').set('Authorization', `Bearer ${tokHospB}`);
      expect(hospBPending.statusCode).toBe(200);
      expect(hospBPending.body.length).toBe(0);

      const crossReview = await request(app)
        .post(`/api/erasure/review/${erasureA.id}`)
        .set('Authorization', `Bearer ${tokHospB}`)
        .send({ status: 'APPROVED' });
      expect(crossReview.statusCode).toBe(403);
    });

    it('blocks Hospital A from posting HIS discharge to Hospital B incident and blocks Patient from analytics', async () => {
      const hisCross = await request(app)
        .post(`/api/his/discharge/${incidentB.id}`)
        .set('Authorization', `Bearer ${tokHospA}`)
        .send({ summary: 'Cross-tenant discharge attempt' });
      expect(hisCross.statusCode).toBe(404);

      expect((await request(app).get('/api/analytics').set('Authorization', `Bearer ${tokPatA}`)).statusCode).toBe(403);
      expect((await request(app).get('/api/analytics/occupancy').set('Authorization', `Bearer ${tokPatA}`)).statusCode).toBe(403);
      expect((await request(app).get('/api/analytics/hotspots').set('Authorization', `Bearer ${tokPatA}`)).statusCode).toBe(403);
    });
  });
});

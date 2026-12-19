process.env.NODE_ENV = 'test';
process.env.FORCE_SQLITE = 'true';
process.env.JWT_SECRET = 'test_secret_for_rescuelink_jest_tests_32_chars';
process.env.ENCRYPTION_KEY = '61'.repeat(32);

const request = require('supertest');
const jwt = require('jsonwebtoken');
const { io: ioClient } = require('socket.io-client');
const { app, server } = require('../server');
const { Patient, Hospital, Incident, syncDatabase } = require('../utils/db');
const config = require('../utils/config');

describe('Multi-Tenant RBAC & Cross-Tenant IDOR Security Audit', () => {
  let port;
  let hospA;
  let hospB;
  let patientA;
  let patientB;
  let incA;
  let tokenHospA;
  let tokenHospB;
  let tokenPatientA;
  let tokenPatientB;
  let tokenAmbB;
  let sockets = [];

  beforeAll(async () => {
    await syncDatabase();
    delete process.env.MAPBOX_TOKEN;
    const rand = Math.floor(Math.random() * 90000) + 10000;

    hospA = await Hospital.create({
      name: `IDOR Trauma Alpha ${rand}`,
      email: `idor.alpha.${rand}@rescuelink.test`,
      password: 'hashed_pw_value',
      contact_number: '0204000001',
      address: 'Pune Alpha',
      city: 'Pune',
      lat: 18.5204,
      lng: 73.8567,
      total_beds: 20,
      icu_beds: 4,
      ventilators: 2,
      is_active: true,
      verification_status: 'APPROVED'
    });

    hospB = await Hospital.create({
      name: `IDOR Trauma Beta ${rand}`,
      email: `idor.beta.${rand}@rescuelink.test`,
      password: 'hashed_pw_value',
      contact_number: '0204000002',
      address: 'Pune Beta',
      city: 'Pune',
      lat: 18.5250,
      lng: 73.8600,
      total_beds: 20,
      icu_beds: 4,
      ventilators: 2,
      is_active: true,
      verification_status: 'APPROVED'
    });

    patientA = await Patient.create({
      name: 'Tenant Patient Alpha',
      name_masked: 'T***** P****** A****',
      blood_group: 'O+',
      abha_number: `91-1111-2222-${rand}`,
      hospital_id: hospA.id,
      consent_obtained: true
    });

    patientB = await Patient.create({
      name: 'Tenant Patient Beta',
      name_masked: 'T***** P****** B***',
      blood_group: 'AB-',
      abha_number: `91-3333-4444-${rand}`,
      hospital_id: hospB.id,
      consent_obtained: true
    });

    incA = await Incident.create({
      patient_id: patientA.id,
      hospital_id: hospA.id,
      status: 'requested',
      pickup_lat: 18.5204,
      pickup_lng: 73.8567
    });

    tokenHospA = jwt.sign({ id: hospA.id, hospital_id: hospA.id, role: 'hospital_admin', name: hospA.name }, config.JWT_SECRET);
    tokenHospB = jwt.sign({ id: hospB.id, hospital_id: hospB.id, role: 'hospital_admin', name: hospB.name }, config.JWT_SECRET);
    tokenPatientA = jwt.sign({ id: patientA.id, role: 'patient', name: 'Tenant Patient Alpha' }, config.JWT_SECRET);
    tokenPatientB = jwt.sign({ id: patientB.id, role: 'patient', name: 'Tenant Patient Beta' }, config.JWT_SECRET);
    tokenAmbB = jwt.sign({ id: 'amb-beta-idor', role: 'paramedic', unitId: 'MH12-BETA-99', vehicleNo: 'MH12-BETA-99' }, config.JWT_SECRET);

    await new Promise((resolve) => {
      server.listen(0, () => {
        port = server.address().port;
        resolve();
      });
    });
  });

  beforeEach(() => {
    delete process.env.MAPBOX_TOKEN;
  });

  afterEach(async () => {
    sockets.forEach((s) => {
      if (s && s.connected) s.disconnect();
    });
    sockets = [];
    await new Promise((r) => setTimeout(r, 150));
  });

  afterAll(async () => {
    try {
      await Incident.destroy({ where: { id: incA.id } });
      await Patient.destroy({ where: { id: [patientA.id, patientB.id] } });
      await Hospital.destroy({ where: { id: [hospA.id, hospB.id] } });
    } catch {}
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(() => resolve()));
  });

  it('isolates /api/patients/:id and /api/patient/lookup/:nationalId across patients and hospitals', async () => {
    // Patient B cannot read Patient A profile
    const resPatCross = await request(app)
      .get(`/api/patients/${patientA.id}`)
      .set('Authorization', `Bearer ${tokenPatientB}`);
    expect(resPatCross.statusCode).toBe(403);

    // Patient A can read self
    const resPatSelf = await request(app)
      .get(`/api/patients/${patientA.id}`)
      .set('Authorization', `Bearer ${tokenPatientA}`);
    expect(resPatSelf.statusCode).toBe(200);
    expect(resPatSelf.body.id).toBe(patientA.id);

    // Hospital B admin gets 404 (isolated) on Hospital A patient & ABHA lookup
    const resHospCross = await request(app)
      .get(`/api/patients/${patientA.id}`)
      .set('Authorization', `Bearer ${tokenHospB}`);
    expect(resHospCross.statusCode).toBe(404);

    const resLookupCross = await request(app)
      .get(`/api/patient/lookup/${encodeURIComponent(patientA.abha_number)}`)
      .set('Authorization', `Bearer ${tokenHospB}`);
    expect(resLookupCross.statusCode).toBe(404);

    // Unscoped ambulance role without hospital scope blocked from ABHA lookup
    const resAmbLookup = await request(app)
      .get(`/api/patient/lookup/${encodeURIComponent(patientA.abha_number)}`)
      .set('Authorization', `Bearer ${tokenAmbB}`);
    expect(resAmbLookup.statusCode).toBe(403);

    // Hospital A admin succeeds
    const resLookupOwn = await request(app)
      .get(`/api/patient/lookup/${encodeURIComponent(patientA.abha_number)}`)
      .set('Authorization', `Bearer ${tokenHospA}`);
    expect(resLookupOwn.statusCode).toBe(200);
    expect(resLookupOwn.body.id).toBe(patientA.id);
  });

  it('blocks cross-tenant access on chronic logs, prescriptions, QR passport, erasure, sync & consent revocation', async () => {
    // Hospital B cannot write/read chronic logs for Hospital A patient
    const chronicPostCross = await request(app)
      .post('/api/chronic/logs')
      .set('Authorization', `Bearer ${tokenHospB}`)
      .send({ patient_id: patientA.id, blood_glucose: 140 });
    expect(chronicPostCross.statusCode).toBe(403);

    const chronicGetCross = await request(app)
      .get(`/api/chronic/logs/${patientA.id}`)
      .set('Authorization', `Bearer ${tokenPatientB}`);
    expect(chronicGetCross.statusCode).toBe(403);

    // Patient B and Hospital B cannot access Patient A prescriptions
    const rxPatCross = await request(app)
      .get(`/api/prescriptions/patient/${patientA.id}`)
      .set('Authorization', `Bearer ${tokenPatientB}`);
    expect(rxPatCross.statusCode).toBe(403);

    const rxIncCross = await request(app)
      .get(`/api/prescriptions/${incA.id}`)
      .set('Authorization', `Bearer ${tokenHospB}`);
    expect(rxIncCross.statusCode).toBe(403);

    // Hospital B and Patient B cannot generate Patient A QR passport or file erasure
    const qrCross = await request(app)
      .post('/api/passport/generate')
      .set('Authorization', `Bearer ${tokenHospB}`)
      .send({ patientId: patientA.id });
    expect(qrCross.statusCode).toBe(403);

    const erasureCross = await request(app)
      .post('/api/erasure/request')
      .set('Authorization', `Bearer ${tokenPatientB}`)
      .send({ patient_id: patientA.id, reason: 'unauthorized probe' });
    expect(erasureCross.statusCode).toBe(403);

    // Hospital B cannot revoke consent for Hospital A patient (newly plugged IDOR)
    const consentCross = await request(app)
      .post('/api/users/consent/revoke')
      .set('Authorization', `Bearer ${tokenHospB}`)
      .send({ patientId: patientA.id });
    expect(consentCross.statusCode).toBe(403);

    // Hospital B cannot push offline telemetry batch into Hospital A incident
    const syncCross = await request(app)
      .post('/api/sync/batch')
      .set('Authorization', `Bearer ${tokenHospB}`)
      .send({ incidentId: incA.id, vitalsQueue: [{ timestamp: Date.now(), heartRate: 88 }] });
    expect(syncCross.statusCode).toBe(404);

    // Authorized Hospital A can read chronic logs for Patient A
    const chronicOk = await request(app)
      .get(`/api/chronic/logs/${patientA.id}`)
      .set('Authorization', `Bearer ${tokenHospA}`);
    expect(chronicOk.statusCode).toBe(200);
  });

  it('blocks cross-tenant /api/fhir/:reqId export for other patients, hospitals, and unrelated ambulances', async () => {
    const url = `http://localhost:${port}`;
    const sockPatA = ioClient(url, { auth: { token: tokenPatientA } });
    const sockHospA = ioClient(url, { auth: { token: tokenHospA } });
    sockets.push(sockPatA, sockHospA);

    await Promise.all([
      new Promise(r => sockPatA.on('connect', r)),
      new Promise(r => sockHospA.on('connect', r))
    ]);

    sockHospA.emit('register-hospital', { token: tokenHospA, id: hospA.id, name: hospA.name, location: { lat: 18.5204, lng: 73.8567 } });
    await new Promise(r => setTimeout(r, 200));

    const ackPromise = new Promise(resolve => sockPatA.once('request-acknowledged', resolve));
    const recPromise = new Promise(resolve => sockPatA.once('hospital:recommendations-updated', resolve));
    sockPatA.emit('request-ambulance', {
      userId: patientA.id,
      userLocation: { lat: 18.5204, lng: 73.8567 },
      patientDetails: { name: 'Tenant Patient Alpha', condition: 'Chest Pain' },
      isEmergency: true
    });
    const [ack] = await Promise.all([ackPromise, recPromise]);
    const reqId = ack.id;

    // Assign mission to Hospital A
    const hospAccepted = new Promise(resolve => sockPatA.once('hospital-request-response', resolve));
    sockHospA.emit('hospital-response', {
      reqId,
      status: 'hospital_accepted',
      attendingDoctorName: 'Dr. Alpha',
      attendingDoctorSpecialty: 'ER'
    });
    await hospAccepted;

    // Patient B, Hospital B, and Ambulance B must all get 403
    const fhirPatB = await request(app).get(`/api/fhir/${reqId}`).set('Authorization', `Bearer ${tokenPatientB}`);
    expect(fhirPatB.statusCode).toBe(403);

    const fhirHospB = await request(app).get(`/api/fhir/${reqId}`).set('Authorization', `Bearer ${tokenHospB}`);
    expect(fhirHospB.statusCode).toBe(403);

    const fhirAmbB = await request(app).get(`/api/fhir/${reqId}`).set('Authorization', `Bearer ${tokenAmbB}`);
    expect(fhirAmbB.statusCode).toBe(403);

    // Patient A and Hospital A succeed
    const fhirPatA = await request(app).get(`/api/fhir/${reqId}`).set('Authorization', `Bearer ${tokenPatientA}`);
    expect(fhirPatA.statusCode).toBe(200);
    expect(fhirPatA.body.resourceType).toBe('Bundle');

    const fhirHospA = await request(app).get(`/api/fhir/${reqId}`).set('Authorization', `Bearer ${tokenHospA}`);
    expect(fhirHospA.statusCode).toBe(200);

    const donePromise = new Promise(resolve => sockPatA.once('mission-completed', resolve));
    sockPatA.emit('cancel-request', { reqId, reason: 'IDOR test complete' });
    await donePromise;
    await new Promise(r => setTimeout(r, 400));
  }, 20000);
});

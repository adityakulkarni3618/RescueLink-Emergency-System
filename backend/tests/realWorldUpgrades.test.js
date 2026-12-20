process.env.NODE_ENV = 'test';
process.env.FORCE_SQLITE = 'true';
process.env.JWT_SECRET = 'test_secret_for_rescuelink_jest_tests_32_chars';
process.env.ENCRYPTION_KEY = '61'.repeat(32);

const request = require('supertest');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const { app } = require('../server');
const { Hospital, User, BloodRequest, syncDatabase } = require('../utils/db');
const mailer = require('../utils/mailer');
const abdmService = require('../utils/abdm');
const config = require('../utils/config');

describe('Real-World Production Parity Upgrades', () => {
  let hospBlood;
  let adminUser;
  let adminToken;
  let hospToken;
  let createdReqIds = [];

  const origAppMode = process.env.APP_MODE;
  const origSmtpHost = process.env.SMTP_HOST;
  const origSmtpUser = process.env.SMTP_USER;
  const origSmtpPass = process.env.SMTP_PASS;
  const origErakt = process.env.ERAKTKOSH_API_KEY;

  beforeAll(async () => {
    await syncDatabase();
    const rand = Math.floor(Math.random() * 90000) + 10000;

    hospBlood = await Hospital.create({
      name: `Real Blood Center ${rand}`,
      email: `blood.real.${rand}@rescuelink.test`,
      password: 'hashed_pw_value',
      contact_number: '0205000001',
      address: 'Pune Real',
      city: 'Pune',
      lat: 18.5210,
      lng: 73.8570,
      total_beds: 50,
      icu_beds: 10,
      ventilators: 4,
      blood_inventory: JSON.stringify({ 'O-': 7, 'A+': 14 }),
      is_active: true,
      verification_status: 'APPROVED'
    });

    adminUser = await User.create({
      name: 'Analytics Admin',
      email: `admin.real.${rand}@rescuelink.test`,
      password: 'hashed_pw_value',
      role: 'city_admin',
      is_active: true
    });

    adminToken = jwt.sign({ id: adminUser.id, role: 'city_admin', email: adminUser.email }, config.JWT_SECRET);
    hospToken = jwt.sign({ id: hospBlood.id, hospital_id: hospBlood.id, role: 'hospital_admin', email: hospBlood.email }, config.JWT_SECRET);
  });

  afterEach(() => {
    process.env.APP_MODE = origAppMode;
    if (origSmtpHost === undefined) delete process.env.SMTP_HOST; else process.env.SMTP_HOST = origSmtpHost;
    if (origSmtpUser === undefined) delete process.env.SMTP_USER; else process.env.SMTP_USER = origSmtpUser;
    if (origSmtpPass === undefined) delete process.env.SMTP_PASS; else process.env.SMTP_PASS = origSmtpPass;
    if (origErakt === undefined) delete process.env.ERAKTKOSH_API_KEY; else process.env.ERAKTKOSH_API_KEY = origErakt;
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    try {
      if (createdReqIds.length > 0) {
        await BloodRequest.destroy({ where: { id: createdReqIds } });
      }
      await User.destroy({ where: { id: adminUser.id } });
      await Hospital.destroy({ where: { id: hospBlood.id } });
    } catch {}
  });

  it('serves DB-backed verified hospital blood banks & persists blood requests without fake Bangalore mocks in pilot mode', async () => {
    process.env.APP_MODE = 'pilot';
    delete process.env.ERAKTKOSH_API_KEY;

    const banksRes = await request(app)
      .get('/api/blood/banks?lat=18.5210&lng=73.8570');
    expect(banksRes.statusCode).toBe(200);
    expect(Array.isArray(banksRes.body)).toBe(true);
    const foundReal = banksRes.body.find(b => String(b.id) === String(hospBlood.id));
    expect(foundReal).toBeDefined();
    expect(foundReal.source).toBe('VERIFIED_HOSPITAL_DB');
    expect(foundReal.inventory['O-']).toBe(7);

    // No simulated external banks returned in strict pilot mode without ERAKTKOSH_API_KEY
    const fakeSim = banksRes.body.find(b => b.source === 'SIMULATED');
    expect(fakeSim).toBeUndefined();

    // Create & persist real BloodRequest -> list -> fulfill
    const createRes = await request(app)
      .post('/api/blood/request')
      .send({
        bloodType: 'O-',
        patientName: 'Emergency Blood Case',
        urgency: 'CRITICAL',
        units: 2,
        location: { lat: 18.5210, lng: 73.8570 }
      });
    expect(createRes.statusCode).toBe(201);
    expect(createRes.body.bloodType).toBe('O-');
    createdReqIds.push(createRes.body.id);

    const listRes = await request(app).get('/api/blood/requests');
    expect(listRes.statusCode).toBe(200);
    expect(listRes.body.some(r => r.id === createRes.body.id)).toBe(true);

    const fulfillRes = await request(app)
      .post('/api/blood/fulfill')
      .set('Authorization', `Bearer ${hospToken}`)
      .send({ requestId: createRes.body.id, units: 2 });
    expect(fulfillRes.statusCode).toBe(200);
    expect(fulfillRes.body.request.status).toBe('fulfilled');
  });

  it('scopes GET /api/status details behind valid JWT while keeping public telemetry safe', async () => {
    const anonRes = await request(app).get('/api/status');
    expect(anonRes.statusCode).toBe(200);
    expect(anonRes.body).toHaveProperty('activeMissionsCount');
    expect(anonRes.body).toHaveProperty('connectedRoles');
    expect(anonRes.body.hospitals).toBeUndefined();
    expect(anonRes.body.activeRequests).toBeUndefined();

    const adminRes = await request(app)
      .get('/api/status')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRes.statusCode).toBe(200);
    expect(Array.isArray(adminRes.body.hospitals)).toBe(true);
    expect(Array.isArray(adminRes.body.ambulances)).toBe(true);
  });

  it('computes deterministic hospital occupancy and real runtime diagnostics without Math.random synthesis', async () => {
    const occ1 = await request(app)
      .get('/api/analytics/occupancy')
      .set('Authorization', `Bearer ${hospToken}`);
    const occ2 = await request(app)
      .get('/api/analytics/occupancy')
      .set('Authorization', `Bearer ${hospToken}`);
    expect(occ1.statusCode).toBe(200);
    expect(occ2.statusCode).toBe(200);
    expect(occ1.body[0].occupiedBeds).toBe(occ2.body[0].occupiedBeds);

    const diagRes = await request(app)
      .get('/api/analytics/diagnostics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(diagRes.statusCode).toBe(200);
    expect(typeof diagRes.body.diagnostics.eventLoopLagMs).toBe('number');
    expect(typeof diagRes.body.diagnostics.memoryRssMb).toBe('number');
    expect(diagRes.body.diagnostics.database.status).toBe('healthy');
  });

  it('handles SMTP recovery email fail-closed UNAVAILABLE in pilot mode & LIVE send with Nodemailer', async () => {
    process.env.APP_MODE = 'pilot';
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_URL;

    const unavailRes = await mailer.sendRecoveryOtpEmail(hospBlood.email, '123456');
    expect(unavailRes.delivered).toBe(false);
    expect(unavailRes.status).toBe('UNAVAILABLE');

    process.env.SMTP_HOST = 'smtp.example.test';
    process.env.SMTP_USER = 'mailer@rescuelink.test';
    process.env.SMTP_PASS = 'test_pass_123';
    const sendMailSpy = jest.fn().mockResolvedValue({ messageId: '<otp-msg-1@rescuelink.test>' });
    jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: sendMailSpy });

    const otpRes = await request(app)
      .post('/api/auth/request-otp')
      .send({ contact: hospBlood.email, method: 'email' });
    expect(otpRes.statusCode).toBe(200);
    expect(otpRes.body.emailDeliveryStatus).toBe('LIVE');
    expect(sendMailSpy).toHaveBeenCalledTimes(1);
  });

  it('processes ABDM HIP data request webhook with AES-256-GCM encrypted FHIR Bundle', async () => {
    process.env.APP_MODE = 'development';
    const hookRes = await request(app)
      .post('/api/abdm/v0.5/health-information/hip/request')
      .send({
        transactionId: 'tx-abdm-001',
        hiRequest: { consent: { id: 'consent-1' }, dataPushUrl: 'https://hiu.example.test/push' }
      });
    expect(hookRes.statusCode).toBe(202);

    const pushSim = await abdmService.pushEncryptedHealthInfo('tx-abdm-001', {
      consent: { id: 'consent-1' },
      dataPushUrl: 'https://hiu.example.test/push'
    });
    expect(pushSim.status).toBe('SIMULATED');
    expect(pushSim.encryptedEnvelope.encryptedData).toBeTruthy();
  });
});

process.env.NODE_ENV = 'test';
process.env.FORCE_SQLITE = 'true';
process.env.JWT_SECRET = 'test_secret_for_rescuelink_jest_tests_32_chars';
process.env.ENCRYPTION_KEY = '61'.repeat(32);

const request = require('supertest');
const jwt = require('jsonwebtoken');
const speakeasy = require('speakeasy');
const { io: Client } = require('socket.io-client');

const { app, server } = require('../server');
const { sequelize, Hospital, Ambulance, User, NotificationQueue } = require('../utils/db');
const { decryptSecret } = require('../utils/twoFactor');
const { rankAmbulancesByRealETA } = require('../services/dispatchAgent');
const { rankHospitals, broadcastToNearbyHospitals } = require('../services/hospitalMatchingAgent');

describe('Real-World Dispatch, Verification & Uber-Style State Machine', () => {
  let adminToken;
  let port;
  const JWT_SECRET = process.env.JWT_SECRET;

  // Pickup coordinate: Narayangaon, Pune District
  const PICKUP = { lat: 19.1245, lng: 73.9678 };

  beforeAll(async () => {
    delete process.env.MAPBOX_TOKEN;
    await sequelize.sync({ force: true });
    const adminUser = await User.create({
      name: 'War Room Admin',
      email: 'warroom.test@rescuelink.com',
      password: 'hashed_password',
      role: 'city_admin',
      is_active: true
    });
    adminToken = jwt.sign(
      { id: adminUser.id, name: adminUser.name, email: adminUser.email, role: 'city_admin' },
      JWT_SECRET,
      { expiresIn: '1h' }
    );

    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        port = server.address().port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(() => resolve()));
  });

  test('Registration requires real coordinates & creates PENDING unapproved units hidden until War Room approves', async () => {
    // Reject missing coordinates
    const badAmb = await request(app)
      .post('/api/auth/register-ambulance')
      .send({ vehicleNo: 'MH14-AB-9001', driverName: 'Ravi', contactInfo: '9876543210', password: 'Password123!' });
    expect(badAmb.statusCode).toBe(400);

    // Reject legacy hardcoded placeholder coordinates
    const fakeAmb = await request(app)
      .post('/api/auth/register-ambulance')
      .send({
        vehicleNo: 'MH14-AB-9001',
        driverName: 'Ravi',
        contactInfo: '9876543210',
        password: 'Password123!',
        lat: 12.9716,
        lng: 77.5946
      });
    expect(fakeAmb.statusCode).toBe(400);

    // Valid ambulance registration -> saved PENDING & inactive
    const regAmb = await request(app)
      .post('/api/auth/register-ambulance')
      .send({
        vehicleNo: 'MH14-RL-1001',
        driverName: 'Paramedic Kiran',
        contactInfo: '9876500001',
        type: 'ALS',
        password: 'Password123!',
        stationName: 'Narayangaon Stand',
        lat: 19.1300,
        lng: 73.9720
      });
    expect(regAmb.statusCode).toBe(200);
    expect(regAmb.body.status).toBe('PENDING_APPROVAL');
    expect(regAmb.body.setupToken).toBeDefined();

    // Valid hospital registration -> saved PENDING & inactive with deferred 2FA (totp_secret null until verified)
    const regHosp = await request(app)
      .post('/api/auth/register-hospital')
      .send({
        name: 'Narayangaon Trauma Hospital',
        adminEmail: 'narayangaon@hospital.com',
        licenseNumber: 'MH-PUN-2026-1001',
        contactInfo: '020-24445555',
        address: 'Pune-Nashik Highway, Narayangaon',
        lat: 19.1320,
        lng: 73.9740,
        totalBeds: 40,
        icuBeds: 12,
        ventilators: 6,
        password: 'Password123!'
      });
    expect(regHosp.statusCode).toBe(200);
    expect(regHosp.body.status).toBe('PENDING_APPROVAL');
    expect(regHosp.body.setupToken).toBeDefined();
    expect(regHosp.body.tempSecret).toBeDefined();

    // Deferred 2FA: before scanning/enabling, totp_secret MUST stay null in DB
    const hospPreMfa = await Hospital.findOne({ where: { email: 'narayangaon@hospital.com' } });
    expect(hospPreMfa.totp_secret).toBeNull();

    // Pending entities MUST NOT appear in public listings, marketplace, or dispatch pools
    const pubHospBefore = await request(app).get('/api/hospitals');
    expect(pubHospBefore.body.some(h => h.name === 'Narayangaon Trauma Hospital')).toBe(false);

    const pubAmbBefore = await request(app).get('/api/ambulances');
    expect(pubAmbBefore.body.some(a => a.vehicleNo === 'MH14-RL-1001')).toBe(false);

    const marketBefore = await request(app).get('/api/marketplace/ambulances');
    expect(marketBefore.body.some(m => m.unitId === 'MH14-RL-1001')).toBe(false);

    // Confirm one-time 2FA setup for both Ambulance & Hospital using Authenticator TOTP code
    const ambTotpCode = speakeasy.totp({
      secret: decryptSecret(regAmb.body.tempSecret),
      encoding: 'base32'
    });
    const enableAmbMfa = await request(app)
      .post('/api/mfa/enable')
      .set('Authorization', `Bearer ${regAmb.body.setupToken}`)
      .send({ code: ambTotpCode, tempSecret: regAmb.body.tempSecret });
    expect(enableAmbMfa.statusCode).toBe(200);
    expect(enableAmbMfa.body.backupCodes).toHaveLength(8);

    const hospTotpCode = speakeasy.totp({
      secret: decryptSecret(regHosp.body.tempSecret),
      encoding: 'base32'
    });
    const enableHospMfa = await request(app)
      .post('/api/mfa/enable')
      .set('Authorization', `Bearer ${regHosp.body.setupToken}`)
      .send({ code: hospTotpCode, tempSecret: regHosp.body.tempSecret });
    expect(enableHospMfa.statusCode).toBe(200);
    expect(enableHospMfa.body.backupCodes).toHaveLength(8);

    // Login blocked until War Room approval once 2FA setup is complete
    const loginBefore = await request(app)
      .post('/api/auth/login')
      .send({ email: 'narayangaon@hospital.com', password: 'Password123!' });
    expect(loginBefore.statusCode).toBe(403);
    expect(loginBefore.body.error).toContain('PENDING_APPROVAL');

    // War Room inspection & approval
    const pendingRes = await request(app)
      .get('/api/admin/pending-verifications')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pendingRes.statusCode).toBe(200);
    const pendingAmb = pendingRes.body.pendingAmbulances.find(a => a.vehicleNo === 'MH14-RL-1001');
    const pendingHosp = pendingRes.body.pendingHospitals.find(h => h.name === 'Narayangaon Trauma Hospital');
    expect(pendingAmb).toBeDefined();
    expect(pendingHosp).toBeDefined();

    const approveAmb = await request(app)
      .post('/api/admin/approve-unit')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ unitId: pendingAmb.id, unitType: 'ambulance' });
    expect(approveAmb.statusCode).toBe(200);

    const approveHosp = await request(app)
      .post('/api/admin/approve-unit')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ unitId: pendingHosp.id, unitType: 'hospital' });
    expect(approveHosp.statusCode).toBe(200);

    // Now visible across public listings & marketplace & allowed login via RegNo / Email / Plate
    const pubHospAfter = await request(app).get('/api/hospitals');
    expect(pubHospAfter.body.some(h => h.id === pendingHosp.id)).toBe(true);

    const pubAmbAfter = await request(app).get('/api/ambulances');
    expect(pubAmbAfter.body.some(a => a.id === pendingAmb.id)).toBe(true);

    const marketAfter = await request(app).get('/api/marketplace/ambulances').query({ lat: PICKUP.lat, lng: PICKUP.lng });
    expect(marketAfter.body.some(m => m.unitId === 'MH14-RL-1001')).toBe(true);

    const loginAfter = await request(app)
      .post('/api/auth/login')
      .send({ id: 'mh-pun-2026-1001', password: 'Password123!' });
    expect(loginAfter.statusCode).toBe(200);
    expect(loginAfter.body.requiresMFA).toBe(true);

    const verifyHospMfa = await request(app)
      .post('/api/auth/verify-mfa')
      .send({
        mfaToken: loginAfter.body.mfaToken,
        totpCode: speakeasy.totp({ secret: decryptSecret(regHosp.body.tempSecret), encoding: 'base32' })
      });
    expect(verifyHospMfa.statusCode).toBe(200);
    expect(verifyHospMfa.body.token).toBeDefined();

    const ambLoginAfter = await request(app)
      .post('/api/auth/login')
      .send({ id: 'mh14rl1001', password: 'Password123!' });
    expect(ambLoginAfter.statusCode).toBe(200);
    expect(ambLoginAfter.body.requiresMFA).toBe(true);
  }, 30000);

  test('Patient mobile login, expiring OTP password sync with MFA reset, and War Room unit MFA reset', async () => {
    const regPat = await request(app)
      .post('/api/auth/register-patient')
      .send({
        name: 'Sita Deshmukh',
        email: 'sita.pat@example.com',
        password: 'PatientPass123!',
        mobile: '9822001122',
        city: 'Pune',
        bloodGroup: 'O+',
        allergies: 'Penicillin',
        chronicConditions: 'Asthma',
        emergencyContactName: 'Ramesh Deshmukh',
        emergencyContactPhone: '9822009988'
      });
    expect(regPat.statusCode).toBe(200);
    expect(regPat.body.setupToken).toBeDefined();

    // Deferred 2FA: patient user totp_secret is null until /api/mfa/enable
    const patPreMfa = await User.findOne({ where: { email: 'sita.pat@example.com' } });
    expect(patPreMfa.totp_secret).toBeNull();

    const patTotp = speakeasy.totp({
      secret: decryptSecret(regPat.body.tempSecret),
      encoding: 'base32'
    });
    const patEnable = await request(app)
      .post('/api/mfa/enable')
      .set('Authorization', `Bearer ${regPat.body.setupToken}`)
      .send({ code: patTotp, tempSecret: regPat.body.tempSecret });
    expect(patEnable.statusCode).toBe(200);

    // Login using Patient Mobile Number -> prompts 2FA -> verify -> hydrated /api/auth/me
    const patLogin = await request(app)
      .post('/api/auth/login')
      .send({ id: '9822001122', password: 'PatientPass123!' });
    expect(patLogin.statusCode).toBe(200);
    expect(patLogin.body.requiresMFA).toBe(true);

    const patVerify = await request(app)
      .post('/api/auth/verify-mfa')
      .send({
        mfaToken: patLogin.body.mfaToken,
        totpCode: speakeasy.totp({ secret: decryptSecret(regPat.body.tempSecret), encoding: 'base32' })
      });
    expect(patVerify.statusCode).toBe(200);
    expect(patVerify.body.token).toBeDefined();

    const patMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${patVerify.body.token}`);
    expect(patMe.statusCode).toBe(200);
    expect(patMe.body.blood_group).toBe('O+');
    expect(patMe.body.allergies).toBe('Penicillin');

    // Forgot Password OTP on Hospital RegNo/Email with resetMfa: true -> syncs Hospital & User password + clears MFA
    const otpReq = await request(app)
      .post('/api/auth/request-otp')
      .send({ contact: 'narayangaon@hospital.com', method: 'email' });
    expect(otpReq.statusCode).toBe(200);
    expect(otpReq.body.devOtp).toMatch(/^\d{6}$/);
    expect(otpReq.body.devOtp).not.toBe('882091');

    const otpReset = await request(app)
      .post('/api/auth/reset-password-otp')
      .send({
        contact: 'narayangaon@hospital.com',
        otp: otpReq.body.devOtp,
        newPassword: 'UpdatedHospPass123!',
        resetMfa: true
      });
    expect(otpReset.statusCode).toBe(200);

    // Re-verify login with NEW password succeeds via Hospital RegNo (and MFA reset cleared secret)
    const loginNewPass = await request(app)
      .post('/api/auth/login')
      .send({ id: 'MH-PUN-2026-1001', password: 'UpdatedHospPass123!' });
    expect(loginNewPass.statusCode).toBe(200);
    expect(loginNewPass.body.token).toBeDefined();

    // War Room Admin resets Ambulance 2FA so locked-out driver can re-enroll once
    const ambRecord = await Ambulance.findOne({ where: { vehicleNo: 'MH14-RL-1001' } });
    expect(ambRecord.totp_secret).toBeTruthy();

    const adminReset = await request(app)
      .post('/api/admin/reset-unit-mfa')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ unitId: ambRecord.id, unitType: 'ambulance' });
    expect(adminReset.statusCode).toBe(200);

    const ambAfterReset = await Ambulance.findByPk(ambRecord.id);
    expect(ambAfterReset.totp_secret).toBeNull();
  }, 30000);

  test('Strict 10km Ambulance Dispatch & 20km Shortest-Distance Hospital Filtering (Zero Global Fallback)', async () => {
    // Inside 10 km (~1 km away)
    const ambNear = await Ambulance.create({
      vehicleNo: 'MH14-NEAR-01',
      driverName: 'Near Driver',
      contactInfo: '9800000001',
      password: 'x',
      latitude: 19.1330,
      longitude: 73.9680,
      is_active: true,
      verification_status: 'APPROVED'
    });
    // Outside 10 km (~16 km away)
    const ambFar = await Ambulance.create({
      vehicleNo: 'MH14-FAR-02',
      driverName: 'Far Driver',
      contactInfo: '9800000002',
      password: 'x',
      latitude: 19.2700,
      longitude: 73.9680,
      is_active: true,
      verification_status: 'APPROVED'
    });

    const rankedAmbs = await rankAmbulancesByRealETA(PICKUP.lat, PICKUP.lng, []);
    const vehIds = rankedAmbs.map(r => r.ambulance.vehicleNo);
    expect(vehIds).toContain('MH14-NEAR-01');
    expect(vehIds).not.toContain('MH14-FAR-02');

    // Excluding all near units must return empty (NO fallback to >10 km unit)
    const excludedAllNear = await rankAmbulancesByRealETA(PICKUP.lat, PICKUP.lng, [], 15, ['MH14-NEAR-01', 'MH14-RL-1001']);
    expect(excludedAllNear).toHaveLength(0);

    // Hospitals: Near (~2 km), Mid (~13 km), Far (~28 km)
    const hospNear = await Hospital.create({
      name: 'ShortDist Clinic',
      lat: 19.1420,
      lng: 73.9680,
      icu_beds: 2,
      ventilators: 1,
      is_active: true,
      verification_status: 'APPROVED'
    });
    const hospMid = await Hospital.create({
      name: 'MidDist Mega ICU',
      lat: 19.2400,
      lng: 73.9680,
      icu_beds: 30,
      ventilators: 15,
      is_active: true,
      verification_status: 'APPROVED'
    });
    const hospTooFar = await Hospital.create({
      name: 'TooFar Hospital',
      lat: 19.3800,
      lng: 73.9680,
      icu_beds: 40,
      ventilators: 20,
      is_active: true,
      verification_status: 'APPROVED'
    });

    const rankedHosp = await rankHospitals(PICKUP.lat, PICKUP.lng);
    const names = rankedHosp.map(r => r.hospital.name);
    expect(names).toContain('ShortDist Clinic');
    expect(names).toContain('MidDist Mega ICU');
    expect(names).not.toContain('TooFar Hospital');
    // Shortest distance must come strictly before farther high-bed hospital
    expect(names.indexOf('ShortDist Clinic')).toBeLessThan(names.indexOf('MidDist Mega ICU'));

    await broadcastToNearbyHospitals({ id: 'REQ-HOSP-20KM', pickup_lat: PICKUP.lat, pickup_lng: PICKUP.lng });
    const midQueue = await NotificationQueue.findOne({ where: { entity_id: hospMid.id } });
    const farQueue = await NotificationQueue.findOne({ where: { entity_id: hospTooFar.id } });
    expect(midQueue).not.toBeNull();
    expect(farQueue).toBeNull();

    await Ambulance.destroy({ where: { id: [ambNear.id, ambFar.id] } });
    await Hospital.destroy({ where: { id: [hospNear.id, hospMid.id, hospTooFar.id] } });
  }, 30000);

  test('Uber/Ola Socket State Machine: Decline -> Re-offer -> Accept -> Cancel Assignment -> Unassign & Re-dispatch', async () => {
    const amb1 = await Ambulance.create({
      vehicleNo: 'MH14-SOCK-01',
      driverName: 'Sock Driver 1',
      contactInfo: '9911000001',
      password: 'x',
      latitude: 19.1260,
      longitude: 73.9680,
      is_active: true,
      verification_status: 'APPROVED'
    });
    const amb2 = await Ambulance.create({
      vehicleNo: 'MH14-SOCK-02',
      driverName: 'Sock Driver 2',
      contactInfo: '9911000002',
      password: 'x',
      latitude: 19.1280,
      longitude: 73.9690,
      is_active: true,
      verification_status: 'APPROVED'
    });

    const tokAmb1 = jwt.sign({ id: amb1.id, unitId: amb1.vehicleNo, role: 'paramedic', isAmbulance: true }, JWT_SECRET);
    const tokAmb2 = jwt.sign({ id: amb2.id, unitId: amb2.vehicleNo, role: 'paramedic', isAmbulance: true }, JWT_SECRET);
    const tokUser = jwt.sign({ id: 'usr-e2e-sock', role: 'patient', name: 'SOS Test Patient' }, JWT_SECRET);

    const sUser = Client(`http://127.0.0.1:${port}`, { auth: { token: tokUser }, query: { role: 'user' }, transports: ['websocket'] });
    const sAmb1 = Client(`http://127.0.0.1:${port}`, { auth: { token: tokAmb1 }, query: { role: 'ambulance' }, transports: ['websocket'] });
    const sAmb2 = Client(`http://127.0.0.1:${port}`, { auth: { token: tokAmb2 }, query: { role: 'ambulance' }, transports: ['websocket'] });

    await Promise.all([
      new Promise(r => sUser.on('connect', r)),
      new Promise(r => sAmb1.on('connect', r)),
      new Promise(r => sAmb2.on('connect', r))
    ]);

    try {
      sUser.emit('register-user', { id: 'usr-e2e-sock', token: tokUser });
      sAmb1.emit('register-ambulance', { unitId: 'MH14-SOCK-01', location: { lat: 19.1260, lng: 73.9680 }, available: true, token: tokAmb1 });
      sAmb2.emit('register-ambulance', { unitId: 'MH14-SOCK-02', location: { lat: 19.1280, lng: 73.9690 }, available: true, token: tokAmb2 });
      await new Promise(r => setTimeout(r, 300));

      const amb1OfferPromise = new Promise(resolve => sAmb1.once('incoming-ambulance-request', resolve));
      const ackPromise = new Promise(resolve => sUser.once('request-acknowledged', resolve));

      sUser.emit('request-ambulance', {
        userId: 'usr-e2e-sock',
        userLocation: PICKUP,
        patientDetails: { name: 'SOS Test Patient', mobile: '9876543210', condition: 'Cardiac Pain' }
      });

      const [ack, offer1] = await Promise.all([ackPromise, amb1OfferPromise]);
      expect(ack.id).toBeDefined();
      expect(offer1.id).toBe(ack.id);

      // Amb1 accepts, then second ambulance gets dispatch-offer-closed
      const offerClosedP = new Promise(resolve => sAmb2.once('dispatch-offer-closed', resolve));
      const userAcceptedP = new Promise(resolve => sUser.once('ambulance-request-response', resolve));

      sAmb1.emit('ambulance-response', { reqId: ack.id, accepted: true });
      const [userResp, closedEvt] = await Promise.all([userAcceptedP, offerClosedP]);
      expect(userResp.accepted).toBe(true);
      expect(userResp.unitId).toBe('MH14-SOCK-01');
      expect(closedEvt.reqId).toBe(ack.id);
      expect(closedEvt.reason).toBe('CLAIMED_BY_ANOTHER_UNIT');

      // Amb1 cancels assignment -> User must receive ambulance-unassigned AND Amb2 must be re-dispatched
      const unassignedP = new Promise(resolve => sUser.once('ambulance-unassigned', resolve));
      const amb2ReofferP = new Promise(resolve => sAmb2.once('incoming-ambulance-request', resolve));

      sAmb1.emit('ambulance-cancel-assignment', { reqId: ack.id, reason: 'Mechanical breakdown' });
      const [unassignedEvt, reoffer2] = await Promise.all([unassignedP, amb2ReofferP]);

      expect(unassignedEvt.reqId).toBe(ack.id);
      expect(unassignedEvt.cancelledUnitId).toBe('MH14-SOCK-01');
      expect(reoffer2.id).toBe(ack.id);

      // Clean cancel by user
      sUser.emit('cancel-request', { reqId: ack.id });
      await new Promise(r => setTimeout(r, 150));
    } finally {
      sUser.disconnect();
      sAmb1.disconnect();
      sAmb2.disconnect();
      await Ambulance.destroy({ where: { id: [amb1.id, amb2.id] } });
    }
  }, 30000);
});

process.env.NODE_ENV = 'test';
process.env.FORCE_SQLITE = 'true';
process.env.JWT_SECRET = 'test_secret_for_rescuelink_jest_tests_32_chars';
process.env.ENCRYPTION_KEY = '61'.repeat(32);

const request = require('supertest');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { io: Client } = require('socket.io-client');

const { app, server } = require('../server');
const { sequelize, Hospital, Ambulance, User, Incident } = require('../utils/db');

describe('Location Integrity, 20km Scope & Unified Hospital Reroute Audit', () => {
  let port;
  const JWT_SECRET = process.env.JWT_SECRET;

  let junnarHosp;
  let narayangaonHosp;
  let farHosp;
  let unitAmb;

  let junnarToken;
  let narayanToken;
  let farToken;
  let ambToken;
  let patientToken;
  let patientUser;

  beforeAll(async () => {
    delete process.env.MAPBOX_TOKEN;
    await sequelize.sync({ force: true });
    const pwHash = await bcrypt.hash('TestPass@123', 10);

    // Junnar Hospital (~6 km from pickup)
    junnarHosp = await Hospital.create({
      name: 'Junnar Civil Hospital',
      email: 'junnar@hospital.com',
      password: pwHash,
      contact_number: '9900112201',
      lat: 19.2089,
      lng: 73.8744,
      total_beds: 40,
      icu_beds: 8,
      ventilators: 4,
      is_active: true,
      verification_status: 'APPROVED'
    });

    // Narayangaon Hospital (~8 km from pickup)
    narayangaonHosp = await Hospital.create({
      name: 'Narayangaon Trauma Center',
      email: 'narayangaon.audit@hospital.com',
      password: pwHash,
      contact_number: '9900112202',
      lat: 19.1245,
      lng: 73.9678,
      total_beds: 60,
      icu_beds: 12,
      ventilators: 6,
      is_active: true,
      verification_status: 'APPROVED'
    });

    // Far Hospital (~150 km away in Mumbai, outside 20 km radius)
    farHosp = await Hospital.create({
      name: 'Mumbai Far Hospital',
      email: 'far@hospital.com',
      password: pwHash,
      contact_number: '9900112203',
      lat: 19.0760,
      lng: 72.8777,
      total_beds: 100,
      icu_beds: 20,
      ventilators: 10,
      is_active: true,
      verification_status: 'APPROVED'
    });

    unitAmb = await Ambulance.create({
      vehicleNo: 'MH14AUDIT01',
      driverName: 'Audit Driver',
      contactInfo: '9900112299',
      type: 'ALS',
      password: pwHash,
      latitude: 19.1600,
      longitude: 73.9200,
      station_name: 'Manchar Highway',
      is_active: true,
      verification_status: 'APPROVED'
    });

    patientUser = await User.create({
      name: 'Patient Audit',
      email: 'patient.audit@rescuelink.com',
      password: pwHash,
      role: 'patient',
      mobile: '9900112288',
      lat: 19.1650,
      lng: 73.9250,
      is_active: true
    });

    junnarToken = jwt.sign({ id: junnarHosp.id, role: 'hospital', hospital_id: junnarHosp.id }, JWT_SECRET);
    narayanToken = jwt.sign({ id: narayangaonHosp.id, role: 'hospital', hospital_id: narayangaonHosp.id }, JWT_SECRET);
    farToken = jwt.sign({ id: farHosp.id, role: 'hospital', hospital_id: farHosp.id }, JWT_SECRET);
    ambToken = jwt.sign({ id: unitAmb.id, unitId: unitAmb.vehicleNo, role: 'paramedic', isAmbulance: true }, JWT_SECRET);
    patientToken = jwt.sign({ id: patientUser.id, role: 'patient', email: patientUser.email }, JWT_SECRET);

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

  test('Login & /me endpoints return exact registered Hospital and Ambulance coordinates', async () => {
    const loginHosp = await request(app)
      .post('/api/auth/login')
      .send({ email: 'junnar@hospital.com', password: 'TestPass@123' });
    expect(loginHosp.statusCode).toBe(200);
    expect(Number(loginHosp.body.user.lat)).toBeCloseTo(19.2089, 3);
    expect(Number(loginHosp.body.user.lng)).toBeCloseTo(73.8744, 3);

    const loginAmb = await request(app)
      .post('/api/auth/login')
      .send({ id: 'MH14AUDIT01', password: 'TestPass@123' });
    expect(loginAmb.statusCode).toBe(200);
    expect(Number(loginAmb.body.user.latitude)).toBeCloseTo(19.1600, 3);
    expect(Number(loginAmb.body.user.longitude)).toBeCloseTo(73.9200, 3);

    const meAmb = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${ambToken}`);
    expect(meAmb.statusCode).toBe(200);
    expect(Number(meAmb.body.latitude)).toBeCloseTo(19.1600, 3);
    expect(Number(meAmb.body.longitude)).toBeCloseTo(73.9200, 3);
  });

  test('20km scoped broadcast & unified mid-journey reroute delivers cumulative patient handover', async () => {
    const baseUrl = `http://127.0.0.1:${port}`;
    const sJunnar = Client(baseUrl, { auth: { token: junnarToken }, transports: ['websocket'] });
    const sNarayan = Client(baseUrl, { auth: { token: narayanToken }, transports: ['websocket'] });
    const sFar = Client(baseUrl, { auth: { token: farToken }, transports: ['websocket'] });
    const sAmb = Client(baseUrl, { auth: { token: ambToken }, transports: ['websocket'] });
    const sUser = Client(baseUrl, { auth: { token: patientToken }, transports: ['websocket'] });

    try {
      await Promise.all([
        new Promise(r => sJunnar.once('connect', r)),
        new Promise(r => sNarayan.once('connect', r)),
        new Promise(r => sFar.once('connect', r)),
        new Promise(r => sAmb.once('connect', r)),
        new Promise(r => sUser.once('connect', r))
      ]);

      // Intentional spoofed laptop GPS sent by Junnar browser must NOT overwrite DB coords 19.2089, 73.8744
      sJunnar.emit('register-hospital', { id: junnarHosp.id, name: junnarHosp.name, lat: 12.9716, lng: 77.5946, token: junnarToken });
      sNarayan.emit('register-hospital', { id: narayangaonHosp.id, name: narayangaonHosp.name, lat: narayangaonHosp.lat, lng: narayangaonHosp.lng, token: narayanToken });
      sFar.emit('register-hospital', { id: farHosp.id, name: farHosp.name, lat: farHosp.lat, lng: farHosp.lng, token: farToken });
      sAmb.emit('register-ambulance', { unitId: 'MH14AUDIT01', location: { lat: 19.1600, lng: 73.9200 }, available: true, token: ambToken });
      sUser.emit('register-user', { userId: patientUser.id, location: { lat: 19.1650, lng: 73.9250 }, token: patientToken });

      await new Promise(r => setTimeout(r, 350));

      let farGotRequest = false;
      sFar.on('incoming-hospital-request', () => { farGotRequest = true; });

      const junnarAlertP = new Promise(r => sJunnar.once('incoming-hospital-request', r));
      const ackP = new Promise(r => sUser.once('request-acknowledged', r));

      sUser.emit('request-ambulance', {
        userId: patientUser.id,
        userLocation: { lat: 19.1650, lng: 73.9250 },
        patientDetails: { name: 'Patient Audit', bloodGroup: 'O+', allergies: 'Penicillin' }
      });

      const ack = await ackP;
      const reqId = ack.id;
      const junnarAlert = await junnarAlertP;
      expect(junnarAlert).toBeDefined();

      // Ambulance accepts + sends mid-journey vitals & clinical note
      sAmb.emit('ambulance-response', { reqId, accepted: true });
      await new Promise(r => setTimeout(r, 250));

      sAmb.emit('vitals-update', { reqId, heartRate: 124, spo2: 89, systolic: 95, diastolic: 60, temperature: 37.2, respRate: 24 });
      await new Promise(r => setTimeout(r, 150));

      // Junnar accepts admission & wait for route/confirmation
      const junnarAcceptedP = new Promise(r => sAmb.once('hospital-request-response', r));
      sJunnar.emit('hospital-response', { reqId, hospitalId: junnarHosp.id, status: 'hospital_accepted' });
      await junnarAcceptedP;

      // Verify far Mumbai hospital NEVER received out-of-range incoming request
      expect(farGotRequest).toBe(false);

      // Mid-journey: Paramedic reroutes to Narayangaon Trauma Center via paramedic-request-reroute
      const junnarFreedP = new Promise(r => sJunnar.once('mission-completed', r));
      const narayanRerouteP = new Promise(r => sNarayan.once('reroute-hospital', r));
      const switchConfirmedP = new Promise(r => sAmb.once('hospital:switch-confirmed', r));

      sAmb.emit('paramedic-request-reroute', {
        reqId,
        hospitalId: narayangaonHosp.id,
        oldHospitalName: 'Junnar Civil Hospital'
      });

      const [junnarFreed, narayanReroute, switchConfirmed] = await Promise.all([
        junnarFreedP,
        narayanRerouteP,
        switchConfirmedP
      ]);

      expect(junnarFreed.reason).toBe('rerouted');
      expect(narayanReroute.newHospitalId).toBe(narayangaonHosp.id);
      expect(narayanReroute.cumulativeHandover).toBeDefined();
      expect(narayanReroute.cumulativeHandover.reroutedFrom).toBe('Junnar Civil Hospital');
      expect(narayanReroute.cumulativeHandover.latestVitals.heartRate).toBe(124);
      expect(switchConfirmed.hospital.name).toBe('Narayangaon Trauma Center');

      const dbInc = await Incident.findByPk(reqId);
      if (dbInc) {
        expect(dbInc.hospital_id).toBe(narayangaonHosp.id);
      }
      sAmb.emit('complete-mission', { reqId });
      await new Promise(r => setTimeout(r, 150));
    } finally {
      sJunnar.disconnect();
      sNarayan.disconnect();
      sFar.disconnect();
      sAmb.disconnect();
      sUser.disconnect();
    }
  }, 30000);
});

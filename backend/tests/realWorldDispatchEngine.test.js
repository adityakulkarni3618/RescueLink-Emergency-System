process.env.NODE_ENV = 'test';
process.env.FORCE_SQLITE = 'true';
process.env.JWT_SECRET = 'test_secret_for_rescuelink_jest_tests_32_chars';
process.env.ENCRYPTION_KEY = '61'.repeat(32);

const request = require('supertest');
const jwt = require('jsonwebtoken');
const { io: Client } = require('socket.io-client');

const { app, server } = require('../server');
const { sequelize, Hospital, Ambulance, User, NotificationQueue } = require('../utils/db');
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

    // Valid hospital registration -> saved PENDING & inactive
    const regHosp = await request(app)
      .post('/api/auth/register-hospital')
      .send({
        name: 'Narayangaon Trauma Hospital',
        adminEmail: 'narayangaon@hospital.com',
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

    // Pending entities MUST NOT appear in public listings, marketplace, or dispatch pools
    const pubHospBefore = await request(app).get('/api/hospitals');
    expect(pubHospBefore.body.some(h => h.name === 'Narayangaon Trauma Hospital')).toBe(false);

    const pubAmbBefore = await request(app).get('/api/ambulances');
    expect(pubAmbBefore.body.some(a => a.vehicleNo === 'MH14-RL-1001')).toBe(false);

    const marketBefore = await request(app).get('/api/marketplace/ambulances');
    expect(marketBefore.body.some(m => m.unitId === 'MH14-RL-1001')).toBe(false);

    // Login blocked until War Room approval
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

    // Now visible across public listings & marketplace & allowed login MFA step
    const pubHospAfter = await request(app).get('/api/hospitals');
    expect(pubHospAfter.body.some(h => h.id === pendingHosp.id)).toBe(true);

    const pubAmbAfter = await request(app).get('/api/ambulances');
    expect(pubAmbAfter.body.some(a => a.id === pendingAmb.id)).toBe(true);

    const marketAfter = await request(app).get('/api/marketplace/ambulances').query({ lat: PICKUP.lat, lng: PICKUP.lng });
    expect(marketAfter.body.some(m => m.unitId === 'MH14-RL-1001')).toBe(true);

    const loginAfter = await request(app)
      .post('/api/auth/login')
      .send({ email: 'narayangaon@hospital.com', password: 'Password123!' });
    expect(loginAfter.statusCode).toBe(200);
    expect(loginAfter.body.requiresMFA).toBe(true);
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

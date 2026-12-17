process.env.NODE_ENV = 'test';
process.env.FORCE_SQLITE = 'true';
process.env.JWT_SECRET = 'test_secret_for_rescuelink_jest_tests_32_chars';
process.env.ENCRYPTION_KEY = '61'.repeat(32);

const request = require('supertest');
const jwt = require('jsonwebtoken');
const { io: ioClient } = require('socket.io-client');
const { app, server, io, hospitals, ambulances } = require('../server');
const { User, Hospital, Ambulance, syncDatabase } = require('../utils/db');
const { rankHospitals } = require('../services/hospitalMatchingAgent');
const config = require('../utils/config');

describe('RBAC/IDOR Security, Hospital Blood Inventory & Chaos Failover Tests', () => {
  let port;
  let hospA;
  let hospB;
  let ambA;
  let ambB;
  let tokenHospA;
  let tokenHospB;
  let tokenAmbA;
  let tokenAmbB;
  let socketsToClose = [];

  beforeAll(async () => {
    await syncDatabase();
    delete process.env.MAPBOX_TOKEN;
    const rand = Math.floor(Math.random() * 90000) + 10000;

    hospA = await Hospital.create({
      name: `Hospital Alpha ${rand}`,
      email: `alpha.${rand}@rescuelink.test`,
      password: 'hashed_pw_value',
      contact_number: '0203000001',
      address: 'Pune Alpha',
      city: 'Pune',
      lat: 18.5204,
      lng: 73.8567,
      total_beds: 25,
      icu_beds: 5,
      ventilators: 2,
      blood_inventory: JSON.stringify({ 'O-': 0, 'O+': 2 }),
      is_active: true,
      verification_status: 'APPROVED'
    });

    hospB = await Hospital.create({
      name: `Hospital Beta ${rand}`,
      email: `beta.${rand}@rescuelink.test`,
      password: 'hashed_pw_value',
      contact_number: '0203000002',
      address: 'Pune Beta',
      city: 'Pune',
      lat: 18.5260,
      lng: 73.8610,
      total_beds: 40,
      icu_beds: 10,
      ventilators: 6,
      blood_inventory: JSON.stringify({ 'O-': 6, 'AB+': 4 }),
      is_active: true,
      verification_status: 'APPROVED'
    });

    ambA = await Ambulance.create({
      vehicleNo: `MH12RB${rand}A`,
      type: 'ALS',
      driverName: 'Driver Alpha',
      contactInfo: '9800001001',
      password: 'hashed_pw_value',
      is_active: true,
      verification_status: 'APPROVED',
      latitude: 18.5210,
      longitude: 73.8570
    });

    ambB = await Ambulance.create({
      vehicleNo: `MH12RB${rand}B`,
      type: 'ALS',
      driverName: 'Driver Beta',
      contactInfo: '9800001002',
      password: 'hashed_pw_value',
      is_active: true,
      verification_status: 'APPROVED',
      latitude: 18.5215,
      longitude: 73.8575
    });

    tokenHospA = jwt.sign({ id: hospA.id, hospital_id: hospA.id, role: 'hospital_admin', name: hospA.name }, config.JWT_SECRET);
    tokenHospB = jwt.sign({ id: hospB.id, hospital_id: hospB.id, role: 'hospital_admin', name: hospB.name }, config.JWT_SECRET);
    tokenAmbA = jwt.sign({ id: ambA.id, role: 'ambulance', vehicleNo: ambA.vehicleNo, unitId: ambA.vehicleNo }, config.JWT_SECRET);
    tokenAmbB = jwt.sign({ id: ambB.id, role: 'ambulance', vehicleNo: ambB.vehicleNo, unitId: ambB.vehicleNo }, config.JWT_SECRET);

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
    socketsToClose.forEach((s) => {
      if (s && s.connected) s.disconnect();
    });
    socketsToClose = [];
    await new Promise((r) => setTimeout(r, 150));
  });

  afterAll(async () => {
    try {
      await Hospital.destroy({ where: { id: [hospA.id, hospB.id] } });
      await Ambulance.destroy({ where: { id: [ambA.id, ambB.id] } });
    } catch {}
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(() => resolve()));
  });

  it('blocks Hospital A from updating Hospital B blood inventory or bed layout (IDOR guard)', async () => {
    const resBlood = await request(app)
      .put(`/api/hospitals/${hospB.id}/blood-inventory`)
      .set('Authorization', `Bearer ${tokenHospA}`)
      .send({ inventory: { 'O-': 99 } });
    expect(resBlood.status).toBe(403);

    const resBeds = await request(app)
      .put(`/api/hospitals/${hospB.id}/beds`)
      .set('Authorization', `Bearer ${tokenHospA}`)
      .send({ beds: [] });
    expect(resBeds.status).toBe(403);

    const resOwn = await request(app)
      .put(`/api/hospitals/${hospB.id}/blood-inventory`)
      .set('Authorization', `Bearer ${tokenHospB}`)
      .send({ inventory: { 'O-': 12, 'A+': 5 } });
    expect(resOwn.status).toBe(200);
    expect(resOwn.body.inventory['O-']).toBe(12);
    expect(resOwn.body.inventory['A+']).toBe(5);
  });

  it('ranks hospitals with verified matching blood_inventory higher when criticalNeeds includes BLOOD', async () => {
    const ranked = await rankHospitals(18.5204, 73.8567, {
      criticalNeeds: ['BLOOD'],
      bloodGroup: 'O-'
    });
    const idxA = ranked.findIndex(r => String(r.hospital.id) === String(hospA.id));
    const idxB = ranked.findIndex(r => String(r.hospital.id) === String(hospB.id));
    expect(idxA).toBeGreaterThanOrEqual(0);
    expect(idxB).toBeGreaterThanOrEqual(0);
    expect(idxB).toBeLessThan(idxA);
  });

  it('prevents Ambulance B from hijacking or cancelling Ambulance A active dispatch & handles chaos cancellation failover', async () => {
    const url = `http://localhost:${port}`;
    const userToken = jwt.sign({ id: 'guest-chaos-001', role: 'patient', isGuest: true }, config.JWT_SECRET);

    const userSock = ioClient(url, { auth: { token: userToken } });
    const sockA = ioClient(url, { auth: { token: tokenAmbA } });
    const sockB = ioClient(url, { auth: { token: tokenAmbB } });
    socketsToClose.push(userSock, sockA, sockB);

    await Promise.all([
      new Promise(r => userSock.on('connect', r)),
      new Promise(r => sockA.on('connect', r)),
      new Promise(r => sockB.on('connect', r))
    ]);

    sockA.emit('register-ambulance', {
      token: tokenAmbA,
      unitId: ambA.vehicleNo,
      vehicleNo: ambA.vehicleNo,
      location: { lat: 18.5210, lng: 73.8570 },
      available: true
    });
    sockB.emit('register-ambulance', {
      token: tokenAmbB,
      unitId: ambB.vehicleNo,
      vehicleNo: ambB.vehicleNo,
      location: { lat: 18.5215, lng: 73.8575 },
      available: true
    });

    await new Promise(r => setTimeout(r, 250));

    const ackPromise = new Promise(resolve => userSock.once('request-acknowledged', resolve));
    const recInitPromise = new Promise(resolve => userSock.once('hospital:recommendations-updated', resolve));
    userSock.emit('request-ambulance', {
      userId: 'guest-chaos-001',
      userLocation: { lat: 18.5204, lng: 73.8567 },
      patientDetails: { name: 'Chaos Test Patient', mobile: '9999911111', condition: 'Trauma' },
      isEmergency: true
    });
    const [ack] = await Promise.all([ackPromise, recInitPromise]);
    const reqId = ack.id;

    // Ambulance A claims mission and wait for async route calculation to settle
    const claimedPromise = new Promise(resolve => userSock.once('ambulance-request-response', resolve));
    const routeAPromise = new Promise(resolve => sockA.once('route-update', resolve));
    sockA.emit('ambulance-response', { reqId, accepted: true, userSocket: userSock.id });
    const [claimed] = await Promise.all([claimedPromise, routeAPromise]);
    expect(claimed.accepted).toBe(true);

    // Ambulance B race-accept attempt must be rejected
    const hijackErrPromise = new Promise(resolve => sockB.once('error-alert', resolve));
    sockB.emit('ambulance-response', { reqId, accepted: true, userSocket: userSock.id });
    const hijackErr = await hijackErrPromise;
    expect(hijackErr.message).toMatch(/already been claimed/i);

    // Ambulance B attempt to cancel Ambulance A mission must be rejected
    const unauthCancelPromise = new Promise(resolve => sockB.once('error-alert', resolve));
    sockB.emit('ambulance-cancel-assignment', { reqId, reason: 'spoof' });
    const unauthCancel = await unauthCancelPromise;
    expect(unauthCancel.message).toMatch(/Unauthorized/i);

    // Ambulance A legitimate chaos cancellation unassigns cleanly and re-offers mission
    const unassignedPromise = new Promise(resolve => userSock.once('ambulance-unassigned', resolve));
    sockA.emit('ambulance-cancel-assignment', { reqId, reason: 'Mechanical breakdown' });
    const unassigned = await unassignedPromise;
    expect(unassigned.reqId).toBe(reqId);
    expect(unassigned.cancelledUnitId).toBe(ambA.vehicleNo);

    // Ambulance B can now claim the re-offered mission cleanly and settle async route lookup
    const reclaimedPromise = new Promise(resolve => userSock.once('ambulance-request-response', resolve));
    const routeBPromise = new Promise(resolve => sockB.once('route-update', resolve));
    sockB.emit('ambulance-response', { reqId, accepted: true, userSocket: userSock.id });
    const [reclaimed] = await Promise.all([reclaimedPromise, routeBPromise]);
    expect(reclaimed.accepted).toBe(true);
    expect(reclaimed.unitId).toBe(ambB.vehicleNo);

    // Cleanly cancel & await completion so all dispatch/hospital async tasks terminate before teardown
    const donePromise = new Promise(resolve => userSock.once('mission-completed', resolve));
    userSock.emit('cancel-request', { reqId, reason: 'Test complete' });
    await donePromise;
    await new Promise((r) => setTimeout(r, 450));
  }, 20000);
});

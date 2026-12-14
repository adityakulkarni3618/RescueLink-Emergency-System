const http = require('http');
const { io: ioClient } = require('socket.io-client');
const jwt = require('jsonwebtoken');
const { app, server, io, activeRequests, hospitals, ambulances } = require('../server');
const { User, Hospital, Ambulance, syncDatabase } = require('../utils/db');
const { buildClinicalGuidance, rankHospitals } = require('../services/hospitalMatchingAgent');
const config = require('../utils/config');

describe('Golden-Hour End-to-End Dispatch, Intake & P2P Signaling', () => {
  let port;
  let testPatient;
  let testHospitalA;
  let testHospitalB;
  let testAmb;
  let userSocket;
  let ambSocket;
  let hospASocket;
  let hospBSocket;

  beforeAll(async () => {
    await syncDatabase();
    const rand = Math.floor(Math.random() * 90000) + 10000;
    testPatient = await User.create({
      name: `Patient ${rand}`,
      email: `pat.${rand}@rescuelink.test`,
      password: 'hashed_pw_value',
      role: 'patient',
      mobile: '9881000001',
      blood_group: 'O-',
      allergies: 'Penicillin',
      emergency_contact_phone: '9881000999',
      insurance_provider: 'Star Health Cashless',
      policy_number: 'POL-9988',
      is_active: true
    });

    testHospitalA = await Hospital.create({
      name: `Standard Clinic ${rand}`,
      email: `hospa.${rand}@rescuelink.test`,
      password: 'hashed_pw_value',
      contact_number: '0201111111',
      address: 'Pune Rd',
      city: 'Pune',
      lat: 18.5215,
      lng: 73.8575,
      total_beds: 10,
      icu_beds: 0,
      ventilators: 0,
      is_active: true,
      verification_status: 'APPROVED'
    });

    testHospitalB = await Hospital.create({
      name: `Trauma Center ICU ${rand}`,
      email: `hospb.${rand}@rescuelink.test`,
      password: 'hashed_pw_value',
      contact_number: '0202222222',
      address: 'Baner Rd',
      city: 'Pune',
      lat: 18.5205,
      lng: 73.8568,
      total_beds: 40,
      icu_beds: 8,
      ventilators: 4,
      is_active: true,
      verification_status: 'APPROVED'
    });

    testAmb = await Ambulance.create({
      vehicleNo: `MH12GH${rand}`,
      type: 'ALS',
      driverName: 'Paramedic Driver',
      contactInfo: '9881000002',
      password: 'hashed_pw_value',
      is_active: true,
      verification_status: 'APPROVED',
      latitude: 18.5220,
      longitude: 73.8580
    });

    await new Promise((resolve) => {
      server.listen(0, () => {
        port = server.address().port;
        resolve();
      });
    });
  });

  afterEach(() => {
    [userSocket, ambSocket, hospASocket, hospBSocket].forEach((s) => {
      if (s && s.connected) s.disconnect();
    });
  });

  afterAll(async () => {
    try {
      await Hospital.destroy({ where: { id: [testHospitalA.id, testHospitalB.id] } });
      await Ambulance.destroy({ where: { id: testAmb.id } });
      await User.destroy({ where: { id: testPatient.id } });
    } catch {}
    await new Promise((resolve) => server.close(resolve));
  });

  it('builds tailored clinical, blood, allergy & insurance guidance', () => {
    const guidance = buildClinicalGuidance({
      patientDetails: {
        bloodGroup: 'O-',
        allergies: 'Penicillin',
        emergencyContactPhone: '',
        insuranceProvider: 'Star Health Cashless',
        policyNumber: 'POL-9988'
      },
      triage: { emergencyType: 'Trauma / Accident', avpu: 'P', criticalNeeds: ['ICU', 'BLOOD'] },
      bloodBanks: [{ name: 'Pune Blood Bank' }]
    });

    expect(guidance.some(g => g.includes('CRITICAL AIRWAY ALERT'))).toBe(true);
    expect(guidance.some(g => g.includes('BLOOD READINESS (O-)'))).toBe(true);
    expect(guidance.some(g => g.includes('ALLERGY CAUTION'))).toBe(true);
    expect(guidance.some(g => g.includes('FAMILY CONTACT MISSING'))).toBe(true);
    expect(guidance.some(g => g.includes('INSURANCE VERIFIED'))).toBe(true);
  });

  it('prioritizes ICU/ventilator-capable verified hospitals within 20 km when criticalNeeds specified', async () => {
    const ranked = await rankHospitals(18.5204, 73.8567, { criticalNeeds: ['ICU', 'VENTILATOR'] });
    const idxB = ranked.findIndex(r => String(r.hospital.id) === String(testHospitalB.id));
    const idxA = ranked.findIndex(r => String(r.hospital.id) === String(testHospitalA.id));
    expect(idxB).toBeGreaterThanOrEqual(0);
    expect(idxA).toBeGreaterThanOrEqual(0);
    expect(idxB).toBeLessThan(idxA);
  });

  it('hydrates registered patient data on SOS, handles paramedic-arrived, submits on-scene intake & syncs 2-way WebRTC offers', async () => {
    const url = `http://localhost:${port}`;
    const userToken = jwt.sign({ id: testPatient.id, role: 'patient', email: testPatient.email }, config.JWT_SECRET);
    const ambToken = jwt.sign({ id: testAmb.id, role: 'ambulance', vehicleNo: testAmb.vehicleNo, unitId: testAmb.vehicleNo }, config.JWT_SECRET);
    const hospBToken = jwt.sign({ id: testHospitalB.id, role: 'hospital', name: testHospitalB.name }, config.JWT_SECRET);

    userSocket = ioClient(url, { auth: { token: userToken } });
    ambSocket = ioClient(url, { auth: { token: ambToken } });
    hospBSocket = ioClient(url, { auth: { token: hospBToken } });

    await Promise.all([
      new Promise(r => userSocket.on('connect', r)),
      new Promise(r => ambSocket.on('connect', r)),
      new Promise(r => hospBSocket.on('connect', r))
    ]);

    ambSocket.emit('register-ambulance', {
      token: ambToken,
      unitId: testAmb.vehicleNo,
      vehicleNo: testAmb.vehicleNo,
      location: { lat: 18.5220, lng: 73.8580 },
      available: true
    });
    hospBSocket.emit('register-hospital', {
      token: hospBToken,
      id: testHospitalB.id,
      hospitalId: testHospitalB.id,
      name: testHospitalB.name,
      lat: testHospitalB.lat,
      lng: testHospitalB.lng
    });

    await new Promise(r => setTimeout(r, 300));

    // 1. Trigger SOS with minimal details -> backend must hydrate Blood Group, Allergies, Insurance from DB User
    const reqAckPromise = new Promise(resolve => userSocket.once('request-acknowledged', resolve));
    const guidancePromise = new Promise(resolve => userSocket.once('clinical-guidance-update', resolve));
    userSocket.emit('request-ambulance', {
      userId: testPatient.id,
      userLocation: { lat: 18.5204, lng: 73.8567 },
      patientDetails: { name: testPatient.name, mobile: testPatient.mobile, condition: 'Road Accident' },
      isEmergency: true
    });

    const ack = await reqAckPromise;
    const reqId = ack.id;
    expect(reqId).toBeTruthy();

    const initGuidance = await guidancePromise;
    expect(initGuidance.patientDetails.bloodGroup).toBe('O-');
    expect(initGuidance.patientDetails.insuranceProvider).toBe('Star Health Cashless');
    expect(initGuidance.patientDetails.emergencyContactPhone).toBe('9881000999');

    // 2. Ambulance accepts -> User & Ambulance receive connection-confirmed
    const userConnPromise = new Promise(resolve => userSocket.once('connection-confirmed', resolve));
    const ambConnPromise = new Promise(resolve => ambSocket.once('connection-confirmed', resolve));
    ambSocket.emit('ambulance-response', {
      reqId,
      accepted: true,
      userSocket: userSocket.id
    });
    const [uConn, aConn] = await Promise.all([userConnPromise, ambConnPromise]);
    expect(uConn.stage).toBe('AMBULANCE_CONNECTED');
    expect(aConn.stage).toBe('AMBULANCE_CONNECTED');

    // 3. Paramedic arrives using paramedic-arrived -> emits ambulance-arrived + arrival confirmation
    const userArrivedPromise = new Promise(resolve => userSocket.once('ambulance-arrived', resolve));
    const ambArrivedAckPromise = new Promise(resolve => ambSocket.once('ambulance:arrival-confirmed', resolve));
    ambSocket.emit('paramedic-arrived', { reqId });
    const [arrivedData, arrivedAck] = await Promise.all([userArrivedPromise, ambArrivedAckPromise]);
    expect(arrivedData.reqId).toBe(reqId);
    expect(arrivedAck.reqId).toBe(reqId);
    expect(arrivedAck.arrivedAt).toBeTruthy();

    // 4. Submit On-Scene Intake Questionnaire -> matches Trauma Center ICU Hospital B & syncs patient file
    const intakeConfirmedPromise = new Promise(resolve => ambSocket.once('onscene-intake:confirmed', resolve));
    const hospIncomingPromise = new Promise(resolve => hospBSocket.once('incoming-hospital-request', resolve));
    ambSocket.emit('submit-onscene-intake', {
      reqId,
      triage: {
        emergencyType: 'Trauma / Accident',
        avpu: 'P',
        bloodGroup: 'O-',
        criticalNeeds: ['ICU', 'VENTILATOR', 'BLOOD']
      },
      patientUpdates: { emergencyContactPhone: '9881000999' },
      autoAttachBestHospital: true
    });

    const [intakeConfirmed, hospIncoming] = await Promise.all([intakeConfirmedPromise, hospIncomingPromise]);
    expect(intakeConfirmed.assignedHospital?.id).toBe(testHospitalB.id);
    expect(hospIncoming.patientDetails?.bloodGroup).toBe('O-');

    // 5. Verify 2-Way WebRTC P2P offer signaling reaches remote peer cleanly
    const webrtcOfferPromise = new Promise(resolve => userSocket.once('webrtc-offer', resolve));
    ambSocket.emit('webrtc-offer', {
      reqId,
      offer: { type: 'offer', sdp: 'v=0-fake-sdp', mediaMode: 'audio' },
      targetSocketId: userSocket.id,
      fromRole: 'PARAMEDIC'
    });
    const receivedOffer = await webrtcOfferPromise;
    expect(receivedOffer.offer.mediaMode).toBe('audio');
    expect(receivedOffer.fromRole).toBe('PARAMEDIC');
  });
});

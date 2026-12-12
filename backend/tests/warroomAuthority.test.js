process.env.NODE_ENV = 'test';
process.env.FORCE_SQLITE = 'true';
process.env.JWT_SECRET = 'test_secret_for_rescuelink_jest_tests_32_chars';
process.env.ENCRYPTION_KEY = '61'.repeat(32);

const request = require('supertest');
const jwt = require('jsonwebtoken');

const { app, server } = require('../server');
const { sequelize, Hospital, Ambulance, User, NotificationQueue, AuditLog } = require('../utils/db');

describe('War Room Authority Governance Controls (View, Edit, Message, Directory)', () => {
  let adminToken;
  let patientToken;
  let hospital;
  let ambulance;

  beforeAll(async () => {
    await sequelize.sync({ force: true });

    const adminUser = await User.create({
      name: 'War Room Commander',
      email: 'commander@rescuelink.com',
      password: 'hashed_password',
      role: 'city_admin',
      is_active: true
    });
    adminToken = jwt.sign(
      { id: adminUser.id, name: adminUser.name, email: adminUser.email, role: 'city_admin' },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    const patUser = await User.create({
      name: 'Regular Patient',
      email: 'pat@example.com',
      password: 'hashed_password',
      role: 'patient',
      is_active: true
    });
    patientToken = jwt.sign(
      { id: patUser.id, name: patUser.name, email: patUser.email, role: 'patient' },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    hospital = await Hospital.create({
      name: 'District Verification Hospital',
      email: 'district@hosp.org',
      license_number: 'MH-DIST-101',
      contact_number: '9822001100',
      address: 'Main Highway, Pune',
      city: 'Pune',
      state: 'Maharashtra',
      lat: 19.12,
      lng: 73.96,
      total_beds: 50,
      icu_beds: 10,
      ventilators: 4,
      is_active: false,
      verification_status: 'PENDING'
    });

    ambulance = await Ambulance.create({
      vehicleNo: 'MH12-WAR-901',
      driverName: 'Driver Sameer',
      contactInfo: '9822002200',
      password: 'hashed_password',
      type: 'ALS',
      station_name: 'Khed Stand',
      latitude: 19.11,
      longitude: 73.95,
      is_active: false,
      verification_status: 'PENDING'
    });
  });

  afterAll(async () => {
    if (server && server.listening) {
      await new Promise(resolve => server.close(resolve));
    }
    await sequelize.close();
  });

  test('Non-admin is denied access to War Room admin directory & messaging', async () => {
    const dirRes = await request(app)
      .get('/api/ambulances/all')
      .set('Authorization', `Bearer ${patientToken}`);
    expect(dirRes.statusCode).toBe(403);

    const msgRes = await request(app)
      .post('/api/admin/message-unit')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ unitId: hospital.id, unitType: 'hospital', message: 'Test' });
    expect(msgRes.statusCode).toBe(403);
  });

  test('War Room Admin can list all pending/verified units and edit hospital & ambulance details', async () => {
    const allAmbs = await request(app)
      .get('/api/ambulances/all')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(allAmbs.statusCode).toBe(200);
    expect(allAmbs.body.some(a => a.vehicleNo === 'MH12-WAR-901')).toBe(true);

    const editHosp = await request(app)
      .put(`/api/hospitals/${hospital.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        license_number: 'MH-DIST-101-VERIFIED',
        icu_beds: 18,
        ventilators: 9,
        address: 'Updated Highway Sector 2, Pune'
      });
    expect(editHosp.statusCode).toBe(200);
    expect(editHosp.body.license_number).toBe('MH-DIST-101-VERIFIED');
    expect(editHosp.body.icu_beds).toBe(18);
    expect(editHosp.body.address).toBe('Updated Highway Sector 2, Pune');

    const editAmb = await request(app)
      .put(`/api/ambulances/${ambulance.id}/settings`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        driverName: 'Driver Sameer Deshmukh',
        station_name: 'Manchar Highway Stand',
        oxygenCapacityLiters: 40
      });
    expect(editAmb.statusCode).toBe(200);
    expect(editAmb.body.driverName).toBe('Driver Sameer Deshmukh');
    expect(editAmb.body.station_name).toBe('Manchar Highway Stand');
    expect(editAmb.body.oxygen_capacity_liters).toBe(40);
  });

  test('War Room Admin can send official direct message to Hospital and Ambulance with NotificationQueue + AuditLog', async () => {
    const msgHosp = await request(app)
      .post('/api/admin/message-unit')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        unitId: hospital.id,
        unitType: 'hospital',
        subject: 'License Clarifications Required',
        message: 'Please confirm NABH registration number before approval.',
        priority: 'URGENT',
        sendSms: true
      });
    expect(msgHosp.statusCode).toBe(200);
    expect(msgHosp.body.success).toBe(true);
    expect(msgHosp.body.smsDispatched).toBe(true);

    const msgAmb = await request(app)
      .post('/api/admin/message-unit')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        unitId: ambulance.id,
        unitType: 'ambulance',
        subject: 'Pre-Dispatch Verification Check',
        message: 'Confirm O2 cylinder pressure sensor online.',
        priority: 'NORMAL',
        sendSms: false
      });
    expect(msgAmb.statusCode).toBe(200);
    expect(msgAmb.body.success).toBe(true);

    const queued = await NotificationQueue.findAll({ where: { entity_id: hospital.id } });
    expect(queued.length).toBeGreaterThanOrEqual(1);
    expect(queued[0].event_type).toBe('warroom-direct-message');

    const logs = await AuditLog.findAll({ where: { action: 'WARROOM_DIRECT_MESSAGE' } });
    expect(logs.length).toBeGreaterThanOrEqual(2);
  });
});

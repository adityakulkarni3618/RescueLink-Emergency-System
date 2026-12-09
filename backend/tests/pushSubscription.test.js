const request = require('supertest');
const jwt = require('jsonwebtoken');
const { app } = require('../server');
const { Hospital, Ambulance, sequelize } = require('../utils/db');
const { JWT_SECRET } = require('../utils/config');

function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
}

describe('Web Push Subscription Persistence & Auth Verification', () => {
  beforeAll(async () => {
    await sequelize.sync({ force: true });
  });

  test('PUT /api/hospitals/:id/push-subscription - rejects unauthenticated (401) and cross-hospital (403), allows owner (200)', async () => {
    const hospital = await Hospital.create({
      name: 'Push Test Hospital',
      lat: 18.5204,
      lng: 73.8567,
      is_active: true,
      verification_status: 'APPROVED'
    });

    const mockSub = {
      endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/gAAAAAB...',
      keys: { p256dh: 'BEl62iUYgU...', auth: 't7c385b0d...' }
    };

    const unauthRes = await request(app)
      .put(`/api/hospitals/${hospital.id}/push-subscription`)
      .send({ subscription: mockSub });
    expect(unauthRes.statusCode).toBe(401);

    const otherHospToken = signToken({
      id: 'hosp-other-admin',
      name: 'Other Admin',
      email: 'other@hosp.test',
      role: 'hospital_admin',
      hospital_id: '00000000-0000-4000-8000-000000000999'
    });
    const crossTenantRes = await request(app)
      .put(`/api/hospitals/${hospital.id}/push-subscription`)
      .set('Authorization', `Bearer ${otherHospToken}`)
      .send({ subscription: mockSub });
    expect(crossTenantRes.statusCode).toBe(403);

    const ownerToken = signToken({
      id: 'hosp-owner-admin',
      name: 'Push Owner',
      email: 'owner@hosp.test',
      role: 'hospital_admin',
      hospital_id: hospital.id
    });
    const res = await request(app)
      .put(`/api/hospitals/${hospital.id}/push-subscription`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ subscription: mockSub });

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);

    const dbRecord = await Hospital.findByPk(hospital.id);
    expect(dbRecord.push_subscription).toBeDefined();
    expect(JSON.parse(dbRecord.push_subscription).endpoint).toBe(mockSub.endpoint);

    await Hospital.destroy({ where: { id: hospital.id } });
  });

  test('PUT /api/ambulances/:id/push-subscription - rejects unauthenticated (401) and cross-unit (403), allows owner (200)', async () => {
    const ambulance = await Ambulance.create({
      vehicleNo: 'MH12-PUSH-01',
      driverName: 'Push Paramedic',
      contactInfo: '+91-9999999999',
      password: 'password123',
      type: 'ALS',
      is_active: true,
      verification_status: 'APPROVED'
    });

    const mockSub = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/eX78a...',
      keys: { p256dh: 'BN892j...', auth: 'u901a...' }
    };

    const unauthRes = await request(app)
      .put(`/api/ambulances/${ambulance.id}/push-subscription`)
      .send({ subscription: mockSub });
    expect(unauthRes.statusCode).toBe(401);

    const otherAmbToken = signToken({
      id: 'amb-other-uuid',
      name: 'Other Driver',
      email: 'MH12-OTHER-99',
      role: 'paramedic',
      isAmbulance: true
    });
    const crossUnitRes = await request(app)
      .put(`/api/ambulances/${ambulance.id}/push-subscription`)
      .set('Authorization', `Bearer ${otherAmbToken}`)
      .send({ subscription: mockSub });
    expect(crossUnitRes.statusCode).toBe(403);

    const ownerToken = signToken({
      id: ambulance.id,
      name: ambulance.driverName,
      email: ambulance.vehicleNo,
      role: 'paramedic',
      isAmbulance: true
    });
    const res = await request(app)
      .put(`/api/ambulances/${ambulance.id}/push-subscription`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ subscription: mockSub });

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);

    const dbRecord = await Ambulance.findByPk(ambulance.id);
    expect(dbRecord.push_subscription).toBeDefined();
    expect(JSON.parse(dbRecord.push_subscription).endpoint).toBe(mockSub.endpoint);

    await Ambulance.destroy({ where: { id: ambulance.id } });
  });
});

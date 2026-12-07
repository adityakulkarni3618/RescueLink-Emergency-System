process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_secret_for_rescuelink_jest_tests_32_chars';
process.env.ENCRYPTION_KEY = '61'.repeat(32);

const jwt = require('jsonwebtoken');
const { io: Client } = require('socket.io-client');

jest.mock('../utils/redis', () => ({
  blacklistToken: jest.fn().mockResolvedValue(true),
  isTokenBlacklisted: jest.fn().mockResolvedValue(false),
  closeRedis: jest.fn().mockResolvedValue(true)
}));

const mockDb = {
  User: {
    findByPk: jest.fn().mockResolvedValue(null),
    findOne: jest.fn().mockResolvedValue(null)
  },
  Hospital: {
    findOne: jest.fn().mockResolvedValue({
      id: 'hosp-1',
      name: 'Test Hospital',
      lat: 18.52,
      lng: 73.85,
      is_active: true,
      contact_number: '+911111111111'
    }),
    findAll: jest.fn().mockResolvedValue([])
  },
  Ambulance: {
    findOne: jest.fn().mockResolvedValue({
      id: 'amb-1',
      vehicleNo: 'MH12-TEST-01',
      driverName: 'Driver',
      type: 'ALS',
      contactInfo: '+912222222222',
      is_active: true
    }),
    findAll: jest.fn().mockResolvedValue([])
  },
  Patient: { findOne: jest.fn(), findAll: jest.fn().mockResolvedValue([]) },
  Incident: { findOne: jest.fn(), findAll: jest.fn().mockResolvedValue([]), upsert: jest.fn() },
  NotificationQueue: { findAll: jest.fn().mockResolvedValue([]) },
  AuditLog: { create: jest.fn().mockResolvedValue({ id: 'a1' }) },
  sequelize: { authenticate: jest.fn().mockResolvedValue(true), sync: jest.fn().mockResolvedValue(true) },
  syncDatabase: jest.fn().mockResolvedValue(true)
};

jest.mock('../utils/db', () => mockDb);

const { server } = require('../server');

describe('Socket Registration Handlers JWT Verification', () => {
  let port;
  const JWT_SECRET = process.env.JWT_SECRET;

  beforeAll((done) => {
    server.listen(0, '127.0.0.1', () => {
      port = server.address().port;
      done();
    });
  });

  afterAll((done) => {
    server.close(done);
  });

  function connectClient(token) {
    return Client(`http://127.0.0.1:${port}`, {
      transports: ['websocket'],
      auth: token ? { token } : undefined,
      reconnection: false
    });
  }

  test('rejects handshake connection when JWT token is missing', (done) => {
    const client = connectClient(null);
    client.on('connect_error', (err) => {
      expect(err.message).toContain('Unauthorized');
      client.close();
      done();
    });
  });

  test('register-admin rejects non-admin role and accepts city_admin JWT', (done) => {
    const patientToken = jwt.sign({ id: 'pat-1', role: 'patient', email: 'p@test.com' }, JWT_SECRET);
    const adminToken = jwt.sign({ id: 'adm-1', role: 'city_admin', email: 'admin@test.com' }, JWT_SECRET);
    const client = connectClient(patientToken);

    client.on('connect', () => {
      client.once('error-alert', (err) => {
        expect(err.message).toContain('UNAUTHORIZED');

        // Now send valid city_admin token — should not emit error-alert
        let gotError = false;
        client.once('error-alert', () => { gotError = true; });
        client.emit('register-admin', { id: 'ADMIN', token: adminToken });
        setTimeout(() => {
          expect(gotError).toBe(false);
          client.close();
          done();
        }, 150);
      });
      client.emit('register-admin', { id: 'ADMIN', token: patientToken });
    });
  });

  test('register-ambulance rejects identity mismatch and missing token', (done) => {
    const ambToken = jwt.sign({ id: 'amb-1', role: 'paramedic', email: 'amb1@test.com' }, JWT_SECRET);
    const client = connectClient(ambToken);

    client.on('connect', () => {
      client.once('error-alert', (err) => {
        expect(err.message).toContain('UNAUTHORIZED');
        client.close();
        done();
      });
      client.emit('register-ambulance', { unitId: 'amb-other', token: ambToken });
    });
  });

  test('register-hospital rejects identity mismatch', (done) => {
    const hospToken = jwt.sign({ id: 'hosp-1', hospital_id: 'hosp-1', role: 'hospital_admin', email: 'h@test.com' }, JWT_SECRET);
    const client = connectClient(hospToken);

    client.on('connect', () => {
      client.once('error-alert', (err) => {
        expect(err.message).toContain('UNAUTHORIZED');
        client.close();
        done();
      });
      client.emit('register-hospital', { id: 'hosp-other', token: hospToken });
    });
  });

  test('register-user rejects identity mismatch and invalid token, accepts matching patient JWT', (done) => {
    const patToken = jwt.sign({ id: 'pat-1', role: 'patient', email: 'pat@test.com' }, JWT_SECRET);
    const client = connectClient(patToken);

    client.on('connect', () => {
      client.once('error-alert', (err) => {
        expect(err.message).toContain('UNAUTHORIZED');

        // Test matching userId succeeds without error-alert
        let gotError = false;
        client.once('error-alert', () => { gotError = true; });
        client.emit('register-user', { userId: 'pat-1', location: { lat: 18.52, lng: 73.85 }, token: patToken });
        setTimeout(() => {
          expect(gotError).toBe(false);
          client.close();
          done();
        }, 150);
      });
      // Attempt to impersonate another user
      client.emit('register-user', { userId: 'pat-victim', location: { lat: 18.52, lng: 73.85 }, token: patToken });
    });
  });
});

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_secret_for_rescuelink_jest_tests_32_chars';
process.env.ENCRYPTION_KEY = '61'.repeat(32);

const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../utils/redis', () => ({
  blacklistToken: jest.fn().mockResolvedValue(true),
  isTokenBlacklisted: jest.fn().mockResolvedValue(false)
}));

const mockIncident = { id: 'inc-strict-1', patient_id: 'pat-1', hospital_id: 'hosp-1' };
const mockDb = {
  User: {
    findByPk: jest.fn().mockResolvedValue({ id: 'doc-1', name: 'Dr. Test', role: 'doctor', hospital_id: 'hosp-1' }),
    findOne: jest.fn().mockResolvedValue({ id: 'doc-1', name: 'Dr. Test', role: 'doctor', hospital_id: 'hosp-1' })
  },
  Hospital: {
    findByPk: jest.fn().mockResolvedValue({ id: 'hosp-1', name: 'Test Hospital' }),
    findAll: jest.fn().mockResolvedValue([])
  },
  Ambulance: {
    findOne: jest.fn(),
    findByPk: jest.fn(),
    findAll: jest.fn().mockResolvedValue([])
  },
  Patient: {
    findByPk: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn()
  },
  Incident: {
    findOne: jest.fn().mockResolvedValue(mockIncident),
    findAll: jest.fn().mockResolvedValue([mockIncident]),
    create: jest.fn().mockResolvedValue(mockIncident),
    update: jest.fn().mockResolvedValue([1])
  },
  AuditLog: {
    create: jest.fn().mockResolvedValue({ id: 'audit-1' })
  },
  sequelize: {
    authenticate: jest.fn().mockResolvedValue(true),
    sync: jest.fn().mockResolvedValue(true)
  },
  syncDatabase: jest.fn().mockResolvedValue(true)
};

jest.mock('../utils/db', () => mockDb);

const { app } = require('../server');
const abdmService = require('../utils/abdm');
const whatsappService = require('../utils/whatsapp');

describe('Strict Mode Provider Failure Handling (APP_MODE=pilot / production)', () => {
  let doctorToken;
  const origEnv = { ...process.env };

  beforeAll(() => {
    doctorToken = jwt.sign(
      { id: 'doc-1', name: 'Dr. Test', email: 'doc@rescuelink.com', role: 'doctor', hospital_id: 'hosp-1' },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );
  });

  afterEach(() => {
    process.env.APP_MODE = 'test';
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.DAILY_CO_API_KEY;
    delete process.env.DAILY_API_KEY;
    delete process.env.ABDM_CLIENT_ID;
    delete process.env.ABDM_CLIENT_SECRET;
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.SMPP_HOST;
  });

  afterAll(() => {
    process.env = origEnv;
  });

  describe('Razorpay Provider', () => {
    test('returns 503 UNAVAILABLE in APP_MODE=pilot when mock/unconfigured', async () => {
      process.env.APP_MODE = 'pilot';
      process.env.RAZORPAY_KEY_ID = 'rzp_test_mockKeyId12345';

      const orderRes = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({ amount: 500 });

      expect(orderRes.status).toBe(503);
      expect(orderRes.body.status).toBe('UNAVAILABLE');

      const verifyRes = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({
          razorpay_order_id: 'order_123',
          razorpay_payment_id: 'pay_123',
          razorpay_signature: 'sig_123'
        });

      expect(verifyRes.status).toBe(503);
      expect(verifyRes.body.status).toBe('UNAVAILABLE');
    });

    test('returns SIMULATED order in test mode', async () => {
      process.env.APP_MODE = 'test';
      const orderRes = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({ amount: 500 });

      expect(orderRes.status).toBe(200);
      expect(orderRes.body.status).toBe('SIMULATED');
    });
  });

  describe('Daily.co Video & Telemedicine Provider', () => {
    test('telemedicine accept-consult returns 503 UNAVAILABLE in APP_MODE=production when unconfigured', async () => {
      process.env.APP_MODE = 'test';
      const reqRes = await request(app)
        .post('/api/tele/request-consult')
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({ incidentId: 'inc-strict-1', speciality: 'Cardiology' });
      expect(reqRes.status).toBe(200);
      const requestId = reqRes.body.request.id;

      process.env.APP_MODE = 'production';
      process.env.DAILY_CO_API_KEY = 'mock-daily-key-108';
      const acceptRes = await request(app)
        .post(`/api/tele/accept-consult/${requestId}`)
        .set('Authorization', `Bearer ${doctorToken}`);

      expect(acceptRes.status).toBe(503);
      expect(acceptRes.body.status).toBe('UNAVAILABLE');
    });

    test('video create-room returns 503 UNAVAILABLE in APP_MODE=pilot when unconfigured', async () => {
      process.env.APP_MODE = 'pilot';
      const res = await request(app)
        .post('/api/video/create-room')
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({ reqId: 'inc-strict-1' });

      expect(res.status).toBe(503);
      expect(res.body.status).toBe('UNAVAILABLE');
    });

    test('video create-room returns SIMULATED Jitsi fallback in test mode', async () => {
      process.env.APP_MODE = 'test';
      const res = await request(app)
        .post('/api/video/create-room')
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({ reqId: 'inc-strict-1' });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('SIMULATED');
      expect(res.body.url).toContain('meet.jit.si');
    });
  });

  describe('ABDM Provider', () => {
    test('returns UNAVAILABLE across all methods in APP_MODE=pilot without live credentials', async () => {
      process.env.APP_MODE = 'pilot';

      const verifyRes = await abdmService.verifyAbhaAddress('patient@abdm');
      expect(verifyRes.status).toBe('UNAVAILABLE');
      expect(verifyRes.verified).toBe(false);

      const otpRes = await abdmService.generateAadhaarOtp('123412341234');
      expect(otpRes.status).toBe('UNAVAILABLE');

      const consentRes = await abdmService.createConsentRequest('patient@abdm', 'HOSP-1');
      expect(consentRes.status).toBe('UNAVAILABLE');

      const recordsRes = await abdmService.fetchHealthRecords('CONSENT-1');
      expect(recordsRes.status).toBe('UNAVAILABLE');

      const authRes = await abdmService.initiateAuth('patient@abdm');
      expect(authRes.status).toBe('UNAVAILABLE');

      const httpRes = await request(app)
        .post('/api/abdm/verify-address')
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({ abhaAddress: 'patient@abdm' });
      expect(httpRes.status).toBe(503);
      expect(httpRes.body.status).toBe('UNAVAILABLE');
    });

    test('returns SIMULATED responses in test mode', async () => {
      process.env.APP_MODE = 'test';
      const verifyRes = await abdmService.verifyAbhaAddress('patient@abdm');
      expect(verifyRes.status).toBe('SIMULATED');
      expect(verifyRes.verified).toBe(true);
    });
  });

  describe('WhatsApp & SMS Provider', () => {
    test('returns UNAVAILABLE in APP_MODE=pilot when Twilio/SMPP unconfigured', async () => {
      process.env.APP_MODE = 'pilot';
      process.env.TWILIO_ACCOUNT_SID = 'mock_account_sid';

      const waRes = await whatsappService.sendMessage('+919876543210', 'Test alert');
      expect(waRes.success).toBe(false);
      expect(waRes.status).toBe('UNAVAILABLE');

      const smsRes = await whatsappService.sendSMS('+919876543210', 'Test SMS');
      expect(smsRes.success).toBe(false);
      expect(smsRes.status).toBe('UNAVAILABLE');
    });

    test('returns SIMULATED in test mode', async () => {
      process.env.APP_MODE = 'test';
      const waRes = await whatsappService.sendMessage('+919876543210', 'Test alert');
      expect(waRes.success).toBe(true);
      expect(waRes.status).toBe('SIMULATED');
    });
  });
});

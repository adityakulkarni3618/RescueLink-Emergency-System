process.env.NODE_ENV = 'test';
process.env.FORCE_SQLITE = 'true';
process.env.JWT_SECRET = 'test_secret_for_rescuelink_jest_tests_32_chars';
process.env.ENCRYPTION_KEY = '61'.repeat(32);

const request = require('supertest');
const { app } = require('../server');
const { Hospital, syncDatabase } = require('../utils/db');

describe('AI Emergency Assessment, Smart Hospital Recommendation & AI Assistant', () => {
  const createdHospitalIds = [];
  const origAppMode = process.env.APP_MODE;

  beforeAll(async () => {
    await syncDatabase();
    const rand = Math.floor(Math.random() * 90000) + 10000;

    const hospCapable = await Hospital.create({
      name: `Apex Trauma & Cardiac Center ${rand}`,
      email: `apex.${rand}@rescuelink.test`,
      password: 'hashed_pw_value',
      contact_number: '0206000001',
      address: 'Shivajinagar, Pune',
      city: 'Pune',
      lat: 18.5308,
      lng: 73.8475,
      total_beds: 120,
      icu_beds: 10,
      ventilators: 6,
      trauma_tier: 'Level-1',
      departments: JSON.stringify(['Emergency', 'Cardiology', 'Cath Lab', 'Trauma', 'ICU']),
      blood_inventory: JSON.stringify({ 'O-': 6, 'O+': 14, 'A+': 10 }),
      is_active: true,
      verification_status: 'APPROVED'
    });
    createdHospitalIds.push(hospCapable.id);

    const hospLacking = await Hospital.create({
      name: `Clinic Without ICU ${rand}`,
      email: `basic.${rand}@rescuelink.test`,
      password: 'hashed_pw_value',
      contact_number: '0206000002',
      address: 'FC Road, Pune',
      city: 'Pune',
      lat: 18.5220,
      lng: 73.8540,
      total_beds: 18,
      icu_beds: 0,
      ventilators: 0,
      trauma_tier: 'Level-3',
      departments: JSON.stringify(['General Medicine']),
      blood_inventory: JSON.stringify({ 'A+': 2 }),
      is_active: true,
      verification_status: 'APPROVED'
    });
    createdHospitalIds.push(hospLacking.id);

    const hospPending = await Hospital.create({
      name: `Unverified Pending Facility ${rand}`,
      email: `pending.${rand}@rescuelink.test`,
      password: 'hashed_pw_value',
      contact_number: '0206000003',
      address: 'Baner, Pune',
      city: 'Pune',
      lat: 18.5210,
      lng: 73.8550,
      total_beds: 50,
      icu_beds: 20,
      ventilators: 15,
      trauma_tier: 'Level-1',
      blood_inventory: JSON.stringify({ 'O-': 20 }),
      is_active: false,
      verification_status: 'PENDING'
    });
    createdHospitalIds.push(hospPending.id);
  });

  afterEach(() => {
    if (origAppMode === undefined) delete process.env.APP_MODE;
    else process.env.APP_MODE = origAppMode;
  });

  afterAll(async () => {
    if (createdHospitalIds.length > 0) {
      await Hospital.destroy({ where: { id: createdHospitalIds } });
    }
  });

  test('POST /api/ai/copilot assesses symptoms + vitals for guest SOS and recommends next steps', async () => {
    const res = await request(app)
      .post('/api/ai/copilot')
      .send({
        symptoms: 'Crushing chest pain radiating to left arm and profuse sweating',
        age: 66,
        bloodGroup: 'O-',
        vitals: { spo2: 88, heartRate: 126, systolic: 86 },
        lat: 18.5204,
        lng: 73.8567
      });

    expect(res.status).toBe(200);
    expect(res.body.severity).toBe('CRITICAL');
    expect(res.body.triageColor).toBe('RED');
    expect(res.body.urgencyScore).toBeGreaterThanOrEqual(85);
    expect(res.body.suggestedAmbulanceType).toBe('ALS');
    expect(res.body.criticalNeeds).toEqual(expect.arrayContaining(['ICU', 'VENTILATOR']));
    expect(Array.isArray(res.body.redFlags)).toBe(true);
    expect(res.body.redFlags.some(f => f.includes('SpO2 88%'))).toBe(true);
    expect(Array.isArray(res.body.immediateActions)).toBe(true);
    expect(res.body.immediateActions.length).toBeGreaterThanOrEqual(3);
    expect(res.body.nextSteps.bystander.length).toBeGreaterThan(0);
    expect(res.body.engineSource).toBe('CLINICAL_RULE_ENGINE');
    expect(Array.isArray(res.body.recommendedHospitals)).toBe(true);
    expect(res.body.recommendedHospitals[0].name).toContain('Apex Trauma & Cardiac Center');
  });

  test('POST /api/ai/copilot rejects empty symptoms with 400', async () => {
    const res = await request(app).post('/api/ai/copilot').send({ symptoms: '   ' });
    expect(res.status).toBe(400);
  });

  test('POST /api/ai/predictive-hospital computes real finite distances and prioritizes capable verified hospitals', async () => {
    const res = await request(app)
      .post('/api/ai/predictive-hospital')
      .send({
        lat: 18.5204,
        lng: 73.8567,
        news2: 8,
        symptoms: 'Major trauma bleeding and respiratory distress',
        bloodGroup: 'O-',
        criticalNeeds: ['ICU', 'VENTILATOR', 'BLOOD']
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.dataSource).toBe('LIVE_DB');
    expect(res.body.recommendations.length).toBeGreaterThanOrEqual(2);

    // Ensure pending/unapproved facilities are excluded
    expect(res.body.recommendations.some(h => h.name.includes('Unverified Pending Facility'))).toBe(false);

    // Ensure coordinates & distances are finite numbers (fixing the legacy NaN bug)
    for (const hosp of res.body.recommendations) {
      expect(Number.isFinite(hosp.distanceKm)).toBe(true);
      expect(Number.isFinite(hosp.latitude)).toBe(true);
      expect(Number.isFinite(hosp.longitude)).toBe(true);
      expect(hosp.scoreBreakdown).toBeDefined();
    }

    // Even though Clinic Without ICU is physically closer, Apex Trauma & Cardiac Center satisfies ICU + Vent + O- blood and must rank #1
    expect(res.body.recommendations[0].name).toContain('Apex Trauma & Cardiac Center');
    expect(res.body.recommendations[0].meetsAllRequirements).toBe(true);
    expect(res.body.recommendations[0].matchingBloodUnits).toBe(6);

    const basicIdx = res.body.recommendations.findIndex(h => h.name.includes('Clinic Without ICU'));
    expect(basicIdx).toBeGreaterThan(0);
    expect(res.body.recommendations[basicIdx].meetsAllRequirements).toBe(false);
    expect(res.body.recommendations[basicIdx].missingRequirements.length).toBeGreaterThan(0);
  });

  test('POST /api/ai/predictive-hospital never emits sample fallback hospitals in pilot mode', async () => {
    process.env.APP_MODE = 'pilot';
    const res = await request(app)
      .post('/api/ai/predictive-hospital')
      .send({ lat: 35.6762, lng: 139.6503, news2: 7 });

    expect(res.status).toBe(200);
    expect(res.body.dataSource).toBe('LIVE_DB');
    expect(res.body.recommendations).toEqual([]);
  });

  test('POST /api/ai/predictive-hospital returns transparent sample comparison profiles in non-strict mode when radius has 0 DB rows', async () => {
    delete process.env.APP_MODE;
    const res = await request(app)
      .post('/api/ai/predictive-hospital')
      .send({ lat: 35.6762, lng: 139.6503, news2: 7, criticalNeeds: ['ICU'] });

    expect(res.status).toBe(200);
    expect(res.body.dataSource).toBe('SAMPLE_COMPARISON_DATA');
    expect(res.body.recommendations.length).toBe(3);
    expect(res.body.recommendations[0].isSampleData).toBe(true);
  });

  test('POST /api/ai/assistant handles natural-language triage, hospital recommendation, and coordination queries', async () => {
    const triageChatRes = await request(app)
      .post('/api/ai/assistant')
      .send({
        message: 'Patient has severe chest pain and needs O- blood and ICU immediately. Which hospital is best?',
        location: { lat: 18.5204, lng: 73.8567 },
        patientContext: { vitals: { spo2: 89 } }
      });

    expect(triageChatRes.status).toBe(200);
    expect(triageChatRes.body.success).toBe(true);
    expect(triageChatRes.body.intent).toBe('EMERGENCY_TRIAGE');
    expect(triageChatRes.body.reply).toContain('CRITICAL');
    expect(triageChatRes.body.urgencyAssessment.severity).toBe('CRITICAL');
    expect(triageChatRes.body.recommendedHospitals[0].name).toContain('Apex Trauma & Cardiac Center');
    expect(triageChatRes.body.actionChecklist.length).toBeGreaterThanOrEqual(3);
    expect(triageChatRes.body.suggestedPortalActions.some(a => a.action === 'TRIGGER_SOS')).toBe(true);

    const coordChatRes = await request(app)
      .post('/api/ai/assistant')
      .send({
        message: 'How does ambulance dispatch and mid-journey hospital reroute work?'
      });

    expect(coordChatRes.status).toBe(200);
    expect(coordChatRes.body.intent).toBe('DISPATCH_COORDINATION');
    expect(coordChatRes.body.reply.toLowerCase()).toContain('rerout');
    expect(coordChatRes.body.actionChecklist.length).toBeGreaterThanOrEqual(3);
  });

  test('POST /api/ai/assistant returns 400 when message is blank', async () => {
    const res = await request(app).post('/api/ai/assistant').send({ message: '' });
    expect(res.status).toBe(400);
  });
});

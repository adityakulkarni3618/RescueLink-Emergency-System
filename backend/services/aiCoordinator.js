const { Op } = require('sequelize');
const { haversineDistance } = require('../utils/maps');
const { getRealRoute } = require('./routing');

const STRICT_MODES = new Set(['pilot', 'production']);

function isStrictRealMode() {
  const mode = (process.env.APP_MODE || '').toLowerCase();
  return STRICT_MODES.has(mode) || process.env.STRICT_REAL_INTEGRATIONS === 'true';
}

function safeParseJson(val, fallback) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'object') return val;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

/**
 * Compute numeric NEWS2-aligned clinical urgency boost and vitals alerts.
 */
function evaluateVitals(vitals = {}) {
  const alerts = [];
  let score = 0;
  let news2 = 0;

  const spo2 = vitals.spo2 !== undefined && vitals.spo2 !== '' ? Number(vitals.spo2) : null;
  const hr = vitals.heartRate !== undefined && vitals.heartRate !== '' ? Number(vitals.heartRate) : null;
  const sys = vitals.systolic !== undefined && vitals.systolic !== '' ? Number(vitals.systolic) : null;
  const resp = vitals.respRate !== undefined && vitals.respRate !== '' ? Number(vitals.respRate) : null;
  const temp = vitals.temp !== undefined && vitals.temp !== '' ? Number(vitals.temp) : null;

  if (Number.isFinite(spo2)) {
    if (spo2 <= 91) {
      news2 += 3;
      score += 28;
      alerts.push(`Severe Hypoxia (SpO2 ${spo2}%)`);
    } else if (spo2 <= 93) {
      news2 += 2;
      score += 18;
      alerts.push(`Low Oxygen Saturation (SpO2 ${spo2}%)`);
    } else if (spo2 <= 95) {
      news2 += 1;
      score += 8;
    }
  }

  if (Number.isFinite(hr)) {
    if (hr >= 131 || hr <= 40) {
      news2 += 3;
      score += 25;
      alerts.push(hr >= 131 ? `Critical Tachycardia (HR ${hr} bpm)` : `Critical Bradycardia (HR ${hr} bpm)`);
    } else if (hr >= 111 || hr <= 50) {
      news2 += 1;
      score += 12;
      alerts.push(`Abnormal Heart Rate (HR ${hr} bpm)`);
    }
  }

  if (Number.isFinite(sys)) {
    if (sys <= 90 || sys >= 220) {
      news2 += 3;
      score += 26;
      alerts.push(sys <= 90 ? `Hypotensive Shock Risk (SBP ${sys} mmHg)` : `Hypertensive Crisis (SBP ${sys} mmHg)`);
    } else if (sys <= 100) {
      news2 += 2;
      score += 14;
      alerts.push(`Borderline Low BP (SBP ${sys} mmHg)`);
    }
  }

  if (Number.isFinite(resp)) {
    if (resp >= 25 || resp <= 8) {
      news2 += 3;
      score += 20;
      alerts.push(`Respiratory Distress (RR ${resp}/min)`);
    } else if (resp >= 21) {
      news2 += 2;
      score += 10;
    }
  }

  if (Number.isFinite(temp)) {
    if (temp >= 39.1 || temp <= 35.0) {
      news2 += 2;
      score += 10;
      alerts.push(`Temperature Extremes (${temp}°C)`);
    }
  }

  if (vitals.conscious === false || String(vitals.avpu || '').toUpperCase() === 'U' || String(vitals.avpu || '').toUpperCase() === 'P') {
    news2 += 3;
    score += 30;
    alerts.push('Altered Consciousness / Unresponsive');
  }

  return { score, news2, alerts };
}

/**
 * Derive clinical condition profile, urgency score, critical facility needs, and structured next steps.
 */
function buildRuleBasedAssessment({ symptoms = '', vitals = {}, age = null, bloodGroup = '', history = '' }) {
  const combined = `${symptoms} ${history}`.toLowerCase();
  const vitalsEval = evaluateVitals(vitals);

  let baseScore = 28;
  let severity = 'MEDIUM';
  let triageColor = 'YELLOW';
  let detectedCondition = 'Acute Medical Emergency (Evaluation Needed)';
  let urgentMessage = 'Dispatch emergency unit and maintain airway/vitals monitoring.';
  let suggestedAmbulanceType = 'BLS';
  let suggestedHospitalType = 'General Hospital';
  let estimatedTimeToDeterioration = '30 - 60 minutes';
  const redFlags = [...vitalsEval.alerts];
  const criticalNeeds = new Set();
  const requiredDepartments = [];
  let bystanderSteps = [
    'Keep the patient still, calm, and in a comfortable semi-reclined position.',
    'Loosen tight clothing around neck/chest and ensure fresh airflow.',
    'Do not give food or water until paramedic assessment is complete.',
    'Share live GPS and patient allergy/medication details in the SOS panel.'
  ];
  let paramedicPrep = [
    'Obtain full baseline vitals (SpO2, NIBP, 3-lead/12-lead ECG, RR, GCS).',
    'Establish IV access if clinically indicated and document onset time.'
  ];

  if (
    combined.includes('cardiac arrest') ||
    combined.includes('not breathing') ||
    combined.includes('no pulse') ||
    combined.includes('unconscious') ||
    combined.includes('chest pain') ||
    combined.includes('heart attack') ||
    combined.includes('crushing pain') ||
    combined.includes('angina')
  ) {
    baseScore = combined.includes('arrest') || combined.includes('not breathing') || combined.includes('no pulse') ? 96 : 88;
    severity = 'CRITICAL';
    triageColor = 'RED';
    detectedCondition = combined.includes('arrest') || combined.includes('not breathing')
      ? 'Suspected Cardiac Arrest / Airway Compromise'
      : 'Suspected Acute Coronary Syndrome (STEMI / Cardiac Event)';
    urgentMessage = 'TIME-CRITICAL CARDIAC EMERGENCY. Immediate ALS dispatch and Cath-Lab pre-alert required.';
    suggestedAmbulanceType = 'ALS';
    suggestedHospitalType = 'Cardiac Center';
    estimatedTimeToDeterioration = '5 - 10 minutes';
    redFlags.push('Time-sensitive myocardial ischemia or arrest risk');
    criticalNeeds.add('ICU');
    criticalNeeds.add('VENTILATOR');
    requiredDepartments.push('Cardiology', 'Cath Lab', 'ICU');
    bystanderSteps = [
      'If unresponsive and not breathing normally, start Hands-Only CPR immediately (100-120 compressions/min).',
      'If conscious with chest pain and no aspirin allergy, chew 300 mg Aspirin while awaiting ALS.',
      'Keep patient seated/resting upright; prevent exertion or walking.',
      'Activate SOS so Green Corridor preemption alerts the nearest Cardiac Center.'
    ];
    paramedicPrep = [
      'Perform 12-lead ECG within 5 minutes and transmit telemetry to receiving Cardiologist.',
      'Prepare defibrillator pads, high-flow O2 (if SpO2 < 94%), and ACS/ACLS medication kit.'
    ];
  } else if (
    combined.includes('stroke') ||
    combined.includes('slurred') ||
    combined.includes('facial droop') ||
    combined.includes('arm weakness') ||
    combined.includes('paralysis') ||
    combined.includes('seizure')
  ) {
    baseScore = 84;
    severity = 'CRITICAL';
    triageColor = 'RED';
    detectedCondition = combined.includes('seizure')
      ? 'Acute Neurological Event / Status Epilepticus Risk'
      : 'Suspected Acute Cerebrovascular Accident (Stroke - Golden Window)';
    urgentMessage = 'NEURO-CRITICAL ALERT. Verify symptom onset timestamp for thrombolysis window.';
    suggestedAmbulanceType = 'ALS';
    suggestedHospitalType = 'Stroke Center';
    estimatedTimeToDeterioration = '10 - 20 minutes';
    redFlags.push('Acute focal neurological deficit — CT/thrombolysis urgency');
    criticalNeeds.add('ICU');
    requiredDepartments.push('Neurology', 'ICU', 'CT Scan');
    bystanderSteps = [
      'Record exact time symptoms began (critical for clot-busting therapy eligibility).',
      'Place patient in lateral recovery position if drowsy or vomiting to protect airway.',
      'Do NOT give oral food, water, or antihypertensive medication.',
      'Remove hazards if seizing; never restrain limbs or place objects in mouth.'
    ];
    paramedicPrep = [
      'Check capillary blood glucose immediately to rule out hypoglycemia mimic.',
      'Perform FAST / NIHSS screen and pre-notify CT-capable Stroke Center.'
    ];
  } else if (
    combined.includes('bleed') ||
    combined.includes('accident') ||
    combined.includes('trauma') ||
    combined.includes('fracture') ||
    combined.includes('head injury') ||
    combined.includes('crash') ||
    combined.includes('rta')
  ) {
    baseScore = combined.includes('head injury') || combined.includes('heavy bleed') || combined.includes('severe') ? 85 : 74;
    severity = baseScore >= 80 ? 'CRITICAL' : 'HIGH';
    triageColor = 'RED';
    detectedCondition = 'Severe Polytrauma / Hemorrhage';
    urgentMessage = 'HEMORRHAGIC / TRAUMA ALERT. Control external bleeding and reserve compatible blood units.';
    suggestedAmbulanceType = 'ALS';
    suggestedHospitalType = 'Trauma Center';
    estimatedTimeToDeterioration = '10 - 25 minutes';
    redFlags.push('Potential hypovolemic shock or internal trauma');
    criticalNeeds.add('ICU');
    criticalNeeds.add('BLOOD');
    criticalNeeds.add('OT');
    requiredDepartments.push('Trauma', 'Orthopedics', 'Surgery', 'Blood Bank');
    bystanderSteps = [
      'Apply firm, continuous direct pressure over active bleeding with clean cloth/gauze.',
      'Do NOT move head or neck unless in immediate fire/traffic danger (C-spine risk).',
      'Keep patient warm with a jacket/blanket to reduce hypothermia & shock.',
      'Broadcast required blood group immediately if known.'
    ];
    paramedicPrep = [
      'Apply C-collar/pelvic binder as indicated and dual large-bore IV lines.',
      'Pre-alert hospital Blood Bank (type-specific / emergency O-negative crossmatch) and OT.'
    ];
  } else if (
    combined.includes('breath') ||
    combined.includes('asthma') ||
    combined.includes('chok') ||
    combined.includes('anaphylaxis') ||
    combined.includes('allergic') ||
    combined.includes('swelling') ||
    combined.includes('oxygen')
  ) {
    baseScore = 82;
    severity = 'CRITICAL';
    triageColor = 'RED';
    detectedCondition = combined.includes('anaphylaxis') || combined.includes('allergic')
      ? 'Suspected Anaphylaxis / Airway Edema'
      : 'Acute Respiratory Distress / Hypoxia Risk';
    urgentMessage = 'AIRWAY / HYPOXIA EMERGENCY. Immediate oxygenation and bronchodilator/epinephrine readiness.';
    suggestedAmbulanceType = 'ALS';
    suggestedHospitalType = 'Emergency ICU Center';
    estimatedTimeToDeterioration = '5 - 15 minutes';
    redFlags.push('Impending airway compromise or respiratory failure');
    criticalNeeds.add('ICU');
    criticalNeeds.add('VENTILATOR');
    requiredDepartments.push('Pulmonology', 'Emergency', 'ICU');
    bystanderSteps = [
      'Sit the patient upright (never force flat) to maximize lung expansion.',
      'Assist with prescribed rescue inhaler or EpiPen auto-injector if patient carries one.',
      'If choking and unable to cough/speak, perform abdominal thrusts (Heimlich maneuver).'
    ];
    paramedicPrep = [
      'Administer high-flow oxygen titrated to SpO2 >= 94%, prepare nebulizer / IM Epinephrine.',
      'Have supraglottic airway and intubation kit ready in transit.'
    ];
  } else if (
    combined.includes('burn') ||
    combined.includes('fire') ||
    combined.includes('electric') ||
    combined.includes('poison') ||
    combined.includes('overdose')
  ) {
    baseScore = 76;
    severity = 'HIGH';
    triageColor = 'RED';
    detectedCondition = combined.includes('burn')
      ? 'Thermal / Electrical Burn & Inhalation Injury Risk'
      : 'Acute Toxicological Exposure / Overdose';
    urgentMessage = 'SPECIALIZED EMERGENCY. Monitor airway edema/consciousness continuously.';
    suggestedAmbulanceType = 'ALS';
    suggestedHospitalType = combined.includes('burn') ? 'Burns Center' : 'Toxicology / ICU Hospital';
    estimatedTimeToDeterioration = '15 - 30 minutes';
    redFlags.push(combined.includes('burn') ? 'Airway thermal injury / fluid loss risk' : 'Toxin absorption / CNS depression');
    criticalNeeds.add('ICU');
    requiredDepartments.push('Emergency', 'ICU', combined.includes('burn') ? 'Burns Unit' : 'Toxicology');
    bystanderSteps = [
      combined.includes('burn')
        ? 'Cool burn gently with clean running cool water (never ice, butter, or toothpaste).'
        : 'Keep toxin container/medicine wrapper safely to show paramedics immediately.',
      'Remove constricting rings/watches before swelling starts.',
      'Do NOT induce vomiting unless explicitly instructed by Poison Control.'
    ];
    paramedicPrep = [
      combined.includes('burn')
        ? 'Estimate TBSA burn %, initiate Parkland fluid resuscitation, inspect airway soot.'
        : 'Assess pupils/toxidrome, prepare Naloxone/activated charcoal protocol if indicated.'
    ];
  } else if (
    combined.includes('pregnan') ||
    combined.includes('labor') ||
    combined.includes('delivery') ||
    combined.includes('obstetric')
  ) {
    baseScore = 78;
    severity = 'HIGH';
    triageColor = 'RED';
    detectedCondition = 'Obstetric / Maternal Emergency';
    urgentMessage = 'MATERNAL / NICU ALERT. Left-lateral positioning & obstetric theater readiness.';
    suggestedAmbulanceType = 'ALS';
    suggestedHospitalType = 'Maternal / OBGYN Hospital';
    estimatedTimeToDeterioration = '15 - 30 minutes';
    criticalNeeds.add('OT');
    criticalNeeds.add('BLOOD');
    requiredDepartments.push('Obstetrics', 'NICU', 'Blood Bank');
    bystanderSteps = [
      'Position patient slightly tilted on her left side to protect uteroplacental circulation.',
      'Prepare clean towels and track contraction frequency/bleeding signs.'
    ];
  } else if (
    combined.includes('fever') ||
    combined.includes('sprain') ||
    combined.includes('dizzy') ||
    combined.includes('vomit') ||
    combined.includes('pain')
  ) {
    baseScore = 44;
    severity = 'MEDIUM';
    triageColor = 'YELLOW';
    detectedCondition = 'Urgent Acute Illness / Moderate Distress';
    urgentMessage = 'Needs timely clinical evaluation and hydration/vitals monitoring.';
    suggestedAmbulanceType = 'BLS';
    suggestedHospitalType = 'General Hospital';
    estimatedTimeToDeterioration = '1 - 2 hours';
    requiredDepartments.push('General Medicine', 'Emergency');
  } else {
    baseScore = 30;
    severity = 'LOW';
    triageColor = 'GREEN';
    detectedCondition = 'Non-Critical / Ambulatory Assessment';
    urgentMessage = 'Monitor vitals and route to nearest outpatient emergency clinic or tele-consult.';
    suggestedAmbulanceType = 'BLS';
    suggestedHospitalType = 'General Hospital';
    estimatedTimeToDeterioration = 'Stable (> 2 hours)';
    requiredDepartments.push('General Medicine');
  }

  // Factor age & vitals deterioration into final score
  const ageNum = Number(age);
  const ageBoost = Number.isFinite(ageNum) && (ageNum >= 65 || (ageNum > 0 && ageNum <= 5)) ? 6 : 0;
  if (ageBoost > 0) redFlags.push(`Age vulnerability factor (${ageNum} yrs)`);

  let urgencyScore = Math.min(100, Math.max(baseScore, baseScore + Math.round(vitalsEval.score * 0.55) + ageBoost));

  if (vitalsEval.news2 >= 7 || urgencyScore >= 80) {
    severity = 'CRITICAL';
    triageColor = 'RED';
    suggestedAmbulanceType = 'ALS';
    criticalNeeds.add('ICU');
    if (vitalsEval.news2 >= 7) criticalNeeds.add('VENTILATOR');
  } else if (urgencyScore >= 60 && severity === 'LOW') {
    severity = 'HIGH';
    triageColor = 'YELLOW';
  }

  const allSteps = [...bystanderSteps, ...paramedicPrep.slice(0, 1)];

  return {
    urgencyScore,
    severity,
    triageColor,
    detectedCondition,
    urgentMessage,
    suggestedAmbulanceType,
    suggestedHospitalType,
    estimatedTimeToDeterioration,
    news2Estimated: vitalsEval.news2,
    redFlags: [...new Set(redFlags)],
    criticalNeeds: Array.from(criticalNeeds),
    requiredDepartments,
    recommendedBloodGroup: bloodGroup || null,
    nextSteps: {
      bystander: bystanderSteps,
      paramedicPrep,
      coordination: [
        `Request ${suggestedAmbulanceType} unit & pre-alert ${suggestedHospitalType}`,
        criticalNeeds.size > 0
          ? `Filter destination hospitals by: ${Array.from(criticalNeeds).join(', ')}`
          : 'Route to nearest verified active hospital'
      ]
    },
    immediateActions: allSteps,
    engineSource: 'CLINICAL_RULE_ENGINE'
  };
}

/**
 * Assess emergency with Gemini AI when configured, transparently falling back to deterministic clinical scoring.
 */
async function assessEmergency({ symptoms = '', vitals = {}, age = null, bloodGroup = '', history = '', geminiModel = null }) {
  const baseline = buildRuleBasedAssessment({ symptoms, vitals, age, bloodGroup, history });

  if (!geminiModel) {
    return baseline;
  }

  const prompt = `You are a clinical triage AI physician for RescueLink Emergency Services.
Analyze this emergency:
SYMPTOMS: "${symptoms}"
VITALS: ${JSON.stringify(vitals || {})}
AGE: ${age ?? 'Unknown'}
BLOOD_GROUP: ${bloodGroup || 'Unknown'}
HISTORY: "${history || 'None reported'}"

Return ONLY a valid JSON object (no markdown fences) with these keys:
{
  "urgencyScore": number (0-100),
  "severity": "CRITICAL" | "HIGH" | "MEDIUM" | "LOW",
  "triageColor": "RED" | "YELLOW" | "GREEN",
  "detectedCondition": "concise clinical impression",
  "urgentMessage": "single crisp high-priority directive",
  "suggestedAmbulanceType": "ALS" | "BLS",
  "suggestedHospitalType": "Cardiac Center" | "Trauma Center" | "Stroke Center" | "Burns Center" | "Emergency ICU Center" | "Maternal / OBGYN Hospital" | "General Hospital",
  "estimatedTimeToDeterioration": "e.g. 5 - 10 minutes",
  "redFlags": ["flag 1", "flag 2"],
  "criticalNeeds": ["ICU" | "VENTILATOR" | "OT" | "BLOOD"],
  "immediateActions": ["step 1", "step 2", "step 3", "step 4"]
}`;

  try {
    const result = await geminiModel.generateContent(prompt);
    const raw = result.response.text().trim();
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/, '').trim();
    const parsed = JSON.parse(cleaned);
    return {
      ...baseline,
      ...parsed,
      urgencyScore: Number.isFinite(Number(parsed.urgencyScore))
        ? Math.min(100, Math.max(0, Math.round(Number(parsed.urgencyScore))))
        : baseline.urgencyScore,
      redFlags: Array.isArray(parsed.redFlags) && parsed.redFlags.length ? parsed.redFlags : baseline.redFlags,
      criticalNeeds: Array.isArray(parsed.criticalNeeds) && parsed.criticalNeeds.length ? parsed.criticalNeeds : baseline.criticalNeeds,
      immediateActions: Array.isArray(parsed.immediateActions) && parsed.immediateActions.length ? parsed.immediateActions : baseline.immediateActions,
      nextSteps: {
        ...baseline.nextSteps,
        bystander: Array.isArray(parsed.immediateActions) && parsed.immediateActions.length ? parsed.immediateActions : baseline.nextSteps.bystander
      },
      engineSource: 'GEMINI_AI'
    };
  } catch (err) {
    console.warn('[AI COORDINATOR] Gemini assessment fallback engaged:', err.message);
    return baseline;
  }
}

function getDemoSampleHospitals(lat, lng) {
  return [
    {
      id: 'sample-trauma-1',
      name: 'Apollo Regional Trauma & Cardiac Center (Sample)',
      city: 'Local Metro',
      lat: lat + 0.018,
      lng: lng + 0.012,
      icu_beds: 8,
      ventilators: 6,
      total_beds: 95,
      trauma_tier: 'Level-1',
      departments: ['Emergency', 'Cardiology', 'Cath Lab', 'Trauma', 'Neurology', 'ICU'],
      blood_inventory: { 'O-': 7, 'O+': 16, 'A+': 12, 'B+': 14, 'AB+': 5 },
      contact_number: '108-SAMPLE-01',
      isSampleData: true
    },
    {
      id: 'sample-general-2',
      name: 'Sahyadri Multispecialty & ICU Hospital (Sample)',
      city: 'Local Metro',
      lat: lat - 0.011,
      lng: lng + 0.021,
      icu_beds: 4,
      ventilators: 3,
      total_beds: 60,
      trauma_tier: 'Level-2',
      departments: ['Emergency', 'General Medicine', 'Surgery', 'Obstetrics', 'ICU'],
      blood_inventory: { 'O-': 2, 'O+': 9, 'A+': 8, 'B+': 7 },
      contact_number: '108-SAMPLE-02',
      isSampleData: true
    },
    {
      id: 'sample-clinic-3',
      name: 'City First-Response Community Hospital (Sample)',
      city: 'Local Metro',
      lat: lat + 0.007,
      lng: lng - 0.006,
      icu_beds: 1,
      ventilators: 0,
      total_beds: 22,
      trauma_tier: 'Level-3',
      departments: ['Emergency', 'General Medicine', 'Orthopedics'],
      blood_inventory: { 'O+': 4, 'B+': 3 },
      contact_number: '108-SAMPLE-03',
      isSampleData: true
    }
  ];
}

/**
 * Analyze patient requirements and compare real DB hospitals (with transparent dev/test sample fallback only outside strict pilot/prod).
 */
async function recommendHospitalsForPatient({
  lat,
  lng,
  symptoms = '',
  news2 = 0,
  vitals = {},
  criticalNeeds = [],
  bloodGroup = '',
  maxRadiusKm = 25,
  includeSampleFallback = true,
  limit = 6,
  hospitalRowsOverride = null
}) {
  const pLat = parseFloat(lat);
  const pLng = parseFloat(lng);
  if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) {
    throw new Error('Valid numeric patient coordinates (lat, lng) are required.');
  }

  // Derive patient clinical requirements automatically from symptoms + news2 + vitals
  const assessment = symptoms || Object.keys(vitals || {}).length > 0
    ? buildRuleBasedAssessment({ symptoms, vitals, bloodGroup })
    : null;

  const derivedNeeds = new Set(Array.isArray(criticalNeeds) ? criticalNeeds.map(n => String(n).trim().toUpperCase()).filter(Boolean) : []);
  if (assessment) {
    assessment.criticalNeeds.forEach(n => derivedNeeds.add(n));
  }
  const effectiveNews2 = Math.max(Number(news2) || 0, assessment?.news2Estimated || 0);
  if (effectiveNews2 >= 7) {
    derivedNeeds.add('ICU');
    derivedNeeds.add('VENTILATOR');
  } else if (effectiveNews2 >= 5) {
    derivedNeeds.add('ICU');
  }
  const reqDepartments = assessment?.requiredDepartments || [];
  const normalizedBlood = bloodGroup ? String(bloodGroup).trim().toUpperCase() : '';
  const needsArray = Array.from(derivedNeeds);

  let registeredHospitals = [];
  let dataSource = 'LIVE_DB';

  if (Array.isArray(hospitalRowsOverride)) {
    registeredHospitals = hospitalRowsOverride;
  } else {
    const { Hospital } = require('../utils/db');
    registeredHospitals = await Hospital.findAll({
      where: {
        is_active: true,
        verification_status: { [Op.in]: ['APPROVED', 'VERIFIED'] }
      }
    });
  }

  let candidatePool = (registeredHospitals || []).filter(h => {
    if (!h) return false;
    const hLat = parseFloat(h.lat ?? h.latitude);
    const hLng = parseFloat(h.lng ?? h.longitude);
    if (!Number.isFinite(hLat) || !Number.isFinite(hLng) || (hLat === 0 && hLng === 0)) return false;
    const dist = haversineDistance(pLat, pLng, hLat, hLng);
    return Number.isFinite(dist) && dist <= maxRadiusKm;
  });

  if (candidatePool.length === 0 && includeSampleFallback && !isStrictRealMode()) {
    candidatePool = getDemoSampleHospitals(pLat, pLng);
    dataSource = 'SAMPLE_COMPARISON_DATA';
  }

  const evaluated = await Promise.all(candidatePool.map(async (h) => {
    const hLat = parseFloat(h.lat ?? h.latitude);
    const hLng = parseFloat(h.lng ?? h.longitude);
    const straightKm = haversineDistance(pLat, pLng, hLat, hLng);
    let route = null;
    if (!h.isSampleData && !Array.isArray(hospitalRowsOverride)) {
      try {
        route = await getRealRoute(pLat, pLng, hLat, hLng);
      } catch {
        route = null;
      }
    }
    const distanceKm = route && Number.isFinite(route.distanceMeters) ? (route.distanceMeters / 1000) : straightKm;
    const etaSeconds = route && Number.isFinite(route.durationSeconds)
      ? route.durationSeconds
      : Math.max(120, Math.round((distanceKm / 36) * 3600));

    const icuBeds = Number.isFinite(Number(h.icu_beds)) ? Number(h.icu_beds) : 0;
    const ventilators = Number.isFinite(Number(h.ventilators)) ? Number(h.ventilators) : 0;
    const totalBeds = Number.isFinite(Number(h.total_beds)) ? Number(h.total_beds) : 0;
    const departments = safeParseJson(h.departments, []);
    const bloodInventory = safeParseJson(h.blood_inventory, {});
    const deptLower = Array.isArray(departments) ? departments.map(d => String(d).toLowerCase()) : [];

    const matchingBloodUnits = normalizedBlood && Number.isFinite(Number(bloodInventory[normalizedBlood]))
      ? Number(bloodInventory[normalizedBlood])
      : 0;
    const emergencyONegUnits = Number.isFinite(Number(bloodInventory['O-'])) ? Number(bloodInventory['O-']) : 0;
    const totalBloodUnits = Object.values(bloodInventory || {}).reduce((acc, v) => acc + (Number.isFinite(Number(v)) ? Number(v) : 0), 0);

    const matchedRequirements = [];
    const missingRequirements = [];

    if (needsArray.includes('ICU')) {
      if (icuBeds > 0) matchedRequirements.push(`ICU (${icuBeds} beds)`);
      else missingRequirements.push('ICU beds unavailable');
    }
    if (needsArray.includes('VENTILATOR')) {
      if (ventilators > 0) matchedRequirements.push(`Ventilators (${ventilators})`);
      else missingRequirements.push('Ventilators unavailable');
    }
    if (needsArray.includes('OT')) {
      const hasOtDept = deptLower.some(d => d.includes('trauma') || d.includes('surg') || d.includes('ot') || d.includes('obstet')) || (h.trauma_tier === 'Level-1');
      if (hasOtDept) matchedRequirements.push('Surgical / OT capable');
      else missingRequirements.push('No dedicated Trauma/OT listed');
    }
    if (needsArray.includes('BLOOD') || normalizedBlood) {
      if (matchingBloodUnits > 0) matchedRequirements.push(`${normalizedBlood} blood (${matchingBloodUnits}u)`);
      else if (emergencyONegUnits > 0) matchedRequirements.push(`Universal O- (${emergencyONegUnits}u)`);
      else missingRequirements.push(`${normalizedBlood || 'Compatible'} blood unavailable`);
    }

    const matchedDepartments = reqDepartments.filter(rd =>
      deptLower.some(d => d.includes(rd.toLowerCase()) || rd.toLowerCase().includes(d))
    );

    // 4-axis transparent comparison scoring (0-100)
    const distanceScore = Math.max(0, Math.round(35 - distanceKm * 1.4)); // max 35
    let capacityScore = Math.min(25, icuBeds * 2 + ventilators * 3 + (totalBeds > 0 ? 5 : 0)); // max 25
    if (needsArray.includes('ICU') && icuBeds === 0) capacityScore = Math.max(0, capacityScore - 15);
    if (needsArray.includes('VENTILATOR') && ventilators === 0) capacityScore = Math.max(0, capacityScore - 10);

    const tierBonus = h.trauma_tier === 'Level-1' ? 10 : h.trauma_tier === 'Level-2' ? 6 : 3;
    const specialtyScore = Math.min(25, tierBonus + matchedDepartments.length * 6 + (missingRequirements.length === 0 ? 5 : 0)); // max 25
    const bloodScore = normalizedBlood
      ? (matchingBloodUnits > 0 ? 15 : emergencyONegUnits > 0 ? 11 : 0)
      : (totalBloodUnits > 0 ? 10 : 3); // max 15

    const matchScore = Math.min(100, Math.max(0, distanceScore + capacityScore + specialtyScore + bloodScore - missingRequirements.length * 8));

    const rationaleParts = [`${distanceKm.toFixed(1)} km (~${Math.max(2, Math.round(etaSeconds / 60))} min)`];
    if (matchedRequirements.length) rationaleParts.push(`Matches: ${matchedRequirements.join(', ')}`);
    if (matchedDepartments.length) rationaleParts.push(`Depts: ${matchedDepartments.join(', ')}`);
    if (missingRequirements.length) rationaleParts.push(`Gaps: ${missingRequirements.join(', ')}`);

    return {
      id: h.id,
      name: h.name,
      city: h.city || '',
      latitude: hLat,
      longitude: hLng,
      distanceKm: Number(distanceKm.toFixed(2)),
      etaMinutes: Math.max(1, Math.round(etaSeconds / 60)),
      etaSeconds,
      icuBeds,
      ventilators,
      totalBeds,
      traumaTier: h.trauma_tier || 'Level-1',
      departments: Array.isArray(departments) ? departments : [],
      bloodInventory,
      matchingBloodUnits,
      emergencyONegUnits,
      contactNumber: h.contact_number || '',
      isSampleData: Boolean(h.isSampleData),
      meetsAllRequirements: missingRequirements.length === 0,
      matchedRequirements,
      missingRequirements,
      scoreBreakdown: {
        distanceScore,
        capacityScore,
        specialtyScore,
        bloodScore
      },
      matchScore,
      score: matchScore, // Backward compatibility with legacy /api/ai/predictive-hospital consumers
      rationale: rationaleParts.join(' | ')
    };
  }));

  const sorted = evaluated
    .sort((a, b) => {
      if ((needsArray.length > 0 || normalizedBlood) && a.meetsAllRequirements !== b.meetsAllRequirements) {
        return a.meetsAllRequirements ? -1 : 1;
      }
      return (b.matchScore - a.matchScore) || (a.distanceKm - b.distanceKm);
    })
    .slice(0, limit);

  return {
    dataSource,
    patientRequirements: {
      news2: effectiveNews2,
      criticalNeeds: needsArray,
      bloodGroup: normalizedBlood || null,
      suggestedHospitalType: assessment?.suggestedHospitalType || 'General Hospital',
      requiredDepartments: reqDepartments
    },
    recommendations: sorted
  };
}

/**
 * Multi-turn natural-language AI Emergency Assistant.
 * Understands triage/symptom queries, hospital capability comparisons, ambulance/dispatch coordination,
 * blood availability queries, and bystander guidance.
 */
async function runEmergencyAssistant({
  message = '',
  conversationHistory = [],
  location = null,
  patientContext = {},
  geminiModel = null,
  hospitalRowsOverride = null
}) {
  const cleanMsg = String(message || '').trim();
  const historyText = Array.isArray(conversationHistory)
    ? conversationHistory.map(m => `${m.role || 'user'}: ${m.content || m.text || ''}`).join(' ')
    : '';
  const combinedQuery = `${cleanMsg} ${patientContext?.symptoms || ''} ${historyText}`.trim();
  const lower = cleanMsg.toLowerCase();

  // Detect intent
  let intent = 'GENERAL_HELP';
  const asksHospital = /(hospital|bed|icu|ventilator|blood|nearest|recommend|compare|facility|trauma center|cardiac center)/i.test(lower);
  const asksHospitalCapability = /(bed|icu|ventilator|blood|compare|nearest hospital|which hospital|recommend.*hospital)/i.test(lower);
  const asksDispatch = /(ambulance|dispatch|reroute|corridor|green corridor|eta|sos|paramedic|pickup)/i.test(lower);
  const asksSymptoms = /(pain|bleed|breath|stroke|unconscious|burn|fever|heart|seizure|chok|fracture|accident|crush|dizzy|vomit|spo2|bp|oxygen|pregnan|poison)/i.test(lower);

  if (asksSymptoms) intent = 'EMERGENCY_TRIAGE';
  else if (asksDispatch && !asksHospitalCapability) intent = 'DISPATCH_COORDINATION';
  else if (asksHospital) intent = 'HOSPITAL_RECOMMENDATION';
  else if (/(cpr|first aid|what should i do|help|guide)/i.test(lower)) intent = 'FIRST_AID_GUIDANCE';

  // Extract blood group mentioned inline (e.g. "O-", "AB+", "B+")
  const bloodMatch = cleanMsg.match(/\b(AB|A|B|O)[+-]\b/i);
  const effectiveBloodGroup = bloodMatch ? bloodMatch[0].toUpperCase() : (patientContext?.bloodGroup || '');

  // Assess if symptoms or vitals exist
  let urgencyAssessment = null;
  if (asksSymptoms || patientContext?.symptoms || (patientContext?.vitals && Object.keys(patientContext.vitals).length > 0)) {
    urgencyAssessment = await assessEmergency({
      symptoms: asksSymptoms ? cleanMsg : (patientContext?.symptoms || cleanMsg),
      vitals: patientContext?.vitals || {},
      age: patientContext?.age || null,
      bloodGroup: effectiveBloodGroup,
      history: patientContext?.history || '',
      geminiModel: null // run deterministic baseline synchronously before optional Gemini conversational phrasing
    });
  }

  // Recommend hospitals if location available and query touches hospitals, triage, blood, or ICU
  let hospitalMatch = null;
  const lat = location?.lat ?? patientContext?.lat;
  const lng = location?.lng ?? patientContext?.lng;
  if (Number.isFinite(parseFloat(lat)) && Number.isFinite(parseFloat(lng)) && (asksHospital || urgencyAssessment || effectiveBloodGroup)) {
    const reqNeeds = [...(urgencyAssessment?.criticalNeeds || [])];
    if (/\bicu\b/i.test(lower) && !reqNeeds.includes('ICU')) reqNeeds.push('ICU');
    if (/ventilator/i.test(lower) && !reqNeeds.includes('VENTILATOR')) reqNeeds.push('VENTILATOR');
    if (/blood|plasma|transfusion/i.test(lower) && !reqNeeds.includes('BLOOD')) reqNeeds.push('BLOOD');

    hospitalMatch = await recommendHospitalsForPatient({
      lat: parseFloat(lat),
      lng: parseFloat(lng),
      symptoms: asksSymptoms ? cleanMsg : (patientContext?.symptoms || ''),
      news2: urgencyAssessment?.news2Estimated || patientContext?.news2 || 0,
      vitals: patientContext?.vitals || {},
      criticalNeeds: reqNeeds,
      bloodGroup: effectiveBloodGroup,
      limit: 4,
      hospitalRowsOverride
    });
  }

  // Compose structured checklist & portal actions
  const actionChecklist = urgencyAssessment
    ? urgencyAssessment.immediateActions
    : asksDispatch
      ? [
          'Confirm patient GPS pickup pin or enter street landmark cleanly.',
          'Tap SOS EMERGENCY DISPATCH to alert verified ambulances within 10 km.',
          'Nearest verified hospitals within 20 km receive parallel pre-alerts with shortest-distance assignment first.',
          'If hospital capabilities change mid-transit, paramedic can trigger mid-journey Reroute cleanly.'
        ]
      : [
          'Describe patient symptoms, vital signs (SpO2/BP/HR), or required blood group.',
          'Enable GPS so RescueLink can compare verified ICU/Ventilator/Blood banks nearby.',
          'Use Telemedicine video consult or CPR Guide while emergency unit is en route.'
        ];

  const suggestedPortalActions = [];
  if (urgencyAssessment?.severity === 'CRITICAL' || urgencyAssessment?.severity === 'HIGH' || asksDispatch) {
    suggestedPortalActions.push({ label: 'Trigger Emergency SOS Dispatch', action: 'TRIGGER_SOS' });
  }
  if (hospitalMatch?.recommendations?.length) {
    suggestedPortalActions.push({ label: 'Compare Matched Hospitals', action: 'VIEW_HOSPITALS' });
  }
  if (effectiveBloodGroup || /blood/i.test(lower)) {
    suggestedPortalActions.push({ label: 'Open Blood Network', action: 'OPEN_BLOOD_NETWORK' });
  }
  if (/unconscious|arrest|cpr|not breathing/i.test(combinedQuery)) {
    suggestedPortalActions.push({ label: 'Launch CPR Audio Guide', action: 'OPEN_CPR_GUIDE' });
  }

  // Deterministic clear response
  const replyParts = [];
  if (urgencyAssessment) {
    replyParts.push(
      `Urgency Assessment: ${urgencyAssessment.severity} (${urgencyAssessment.urgencyScore}/100, Code ${urgencyAssessment.triageColor}) — ${urgencyAssessment.detectedCondition}.`,
      urgencyAssessment.urgentMessage,
      `Recommended Dispatch: ${urgencyAssessment.suggestedAmbulanceType} ambulance -> ${urgencyAssessment.suggestedHospitalType}.`
    );
  } else if (intent === 'HOSPITAL_RECOMMENDATION' && !hospitalMatch) {
    replyParts.push(
      'Share or enable your GPS coordinates (lat/lng) so I can rank and compare verified hospitals by distance, ICU beds, ventilators, and blood inventory.'
    );
  } else if (intent === 'DISPATCH_COORDINATION') {
    replyParts.push(
      'RescueLink scans approved ambulances within 10 km and pre-alerts verified hospitals within 20 km, connecting the closest capable hospital first with live Green Corridor routing and en-route rerouting.'
    );
  }

  if (hospitalMatch?.recommendations?.length) {
    const top = hospitalMatch.recommendations[0];
    const sourceNote = hospitalMatch.dataSource === 'SAMPLE_COMPARISON_DATA' ? ' (sample comparison data)' : '';
    replyParts.push(
      `Top Hospital Match${sourceNote}: ${top.name} — Match ${top.matchScore}/100, ${top.distanceKm} km (~${top.etaMinutes} min), ICU beds: ${top.icuBeds}, Ventilators: ${top.ventilators}${effectiveBloodGroup ? `, ${effectiveBloodGroup} units: ${top.matchingBloodUnits}` : ''}.`
    );
  }

  if (replyParts.length === 0) {
    replyParts.push(
      'I can assess emergency symptoms and vitals, compare nearby hospitals by ICU/ventilator/blood capability, and guide ambulance or CPR coordination. Tell me what is happening with the patient.'
    );
  }

  let reply = replyParts.join(' ');
  let engineSource = urgencyAssessment?.engineSource || 'CLINICAL_RULE_ENGINE';

  // Enhance natural-language phrasing with Gemini if configured
  if (geminiModel) {
    try {
      const prompt = `You are the RescueLink Emergency Coordination Assistant.
User query: "${cleanMsg}"
Computed Clinical Context: ${JSON.stringify({
        intent,
        urgencyAssessment,
        topHospitals: hospitalMatch?.recommendations?.slice(0, 3) || []
      })}
Respond in 3-5 concise, clear, calm sentences giving actionable coordination guidance grounded ONLY in the computed data above. Do not invent hospital names, bed counts, or drug dosages not listed.`;
      const result = await geminiModel.generateContent(prompt);
      const llmText = result.response.text().trim();
      if (llmText) {
        reply = llmText;
        engineSource = 'GEMINI_AI';
      }
    } catch (err) {
      console.warn('[AI ASSISTANT] Gemini conversational fallback engaged:', err.message);
    }
  }

  return {
    reply,
    intent,
    urgencyAssessment,
    recommendedHospitals: hospitalMatch?.recommendations || [],
    hospitalDataSource: hospitalMatch?.dataSource || null,
    patientRequirements: hospitalMatch?.patientRequirements || null,
    actionChecklist,
    suggestedPortalActions,
    engineSource
  };
}

module.exports = {
  isStrictRealMode,
  evaluateVitals,
  buildRuleBasedAssessment,
  assessEmergency,
  recommendHospitalsForPatient,
  runEmergencyAssistant
};

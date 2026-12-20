const express = require('express');
const router = express.Router();
const { verifyToken, optionalVerifyToken } = require('../middleware/auth');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { logAudit } = require('../utils/auditLogger');
const {
  assessEmergency,
  recommendHospitalsForPatient,
  runEmergencyAssistant
} = require('../services/aiCoordinator');

// Initialize Gemini API if key is present
const geminiKey = process.env.GEMINI_API_KEY || process.env.GEMINI_KEY;
let aiModel = null;
if (geminiKey) {
  try {
    const ai = new GoogleGenerativeAI(geminiKey);
    aiModel = ai.getGenerativeModel({ model: 'gemini-1.5-flash' });
    console.log('[AI COPILOT] Gemini AI initialized successfully.');
  } catch (err) {
    console.error('[AI COPILOT ERROR] Failed to initialize Gemini GenAI:', err.message);
  }
} else {
  console.log('[AI COPILOT] No GEMINI_API_KEY specified. Using rule-based clinical fallback.');
}

/**
 * Helper: Rule-based fallback triage generator when API keys are not present.
 */
function getRuleBasedTriage(symptoms) {
  const text = symptoms.toLowerCase();
  
  if (text.includes('chest pain') || text.includes('heart attack') || text.includes('cardiac') || text.includes('unconscious') || text.includes('breathing') || text.includes('choking')) {
    return {
      severity: 'CRITICAL',
      triageColor: 'RED',
      detectedCondition: 'Potential Acute Coronary Syndrome or Respiratory Arrest',
      urgentMessage: 'Immediate life-support response is critical. Do not delay.',
      suggestedAmbulanceType: 'ALS',
      suggestedHospitalType: 'Cardiac Center',
      estimatedTimeToDeterioration: '5 - 10 minutes',
      immediateActions: [
        'Check responsiveness and breathing immediately.',
        'If chest pain: Place patient in a comfortable sitting position.',
        'Administer aspirin (325mg) if patient is conscious and not allergic.',
        'Be ready to perform CPR and use an AED if breathing stops.'
      ]
    };
  }

  if (text.includes('accident') || text.includes('bleeding') || text.includes('fracture') || text.includes('fall') || text.includes('injury')) {
    return {
      severity: 'HIGH',
      triageColor: 'RED',
      detectedCondition: 'Severe Physical Trauma / Active Hemorrhage',
      urgentMessage: 'High risk of hemorrhagic shock. Immediate stabilization required.',
      suggestedAmbulanceType: 'ALS',
      suggestedHospitalType: 'Trauma Center',
      estimatedTimeToDeterioration: '15 - 30 minutes',
      immediateActions: [
        'Apply direct pressure to the wound with a clean cloth to control bleeding.',
        'Keep the patient warm and lying flat to prevent shock.',
        'Do not move the patient if neck or spinal injury is suspected.',
        'Elevate the injured limb above heart level if no fracture is suspected.'
      ]
    };
  }

  if (text.includes('stroke') || text.includes('face drooping') || text.includes('weakness') || text.includes('speech')) {
    return {
      severity: 'CRITICAL',
      triageColor: 'RED',
      detectedCondition: 'Acute Cerebrovascular Incident (Stroke)',
      urgentMessage: 'Time-critical brain ischemia. Golden hour window active.',
      suggestedAmbulanceType: 'ALS',
      suggestedHospitalType: 'Stroke/Neurology Center',
      estimatedTimeToDeterioration: '30 - 60 minutes',
      immediateActions: [
        'Note the exact time symptoms first started.',
        'Keep the patient lying on their side to prevent choking if they vomit.',
        'Do not give the patient anything to eat or drink.',
        'Ensure the patient is kept calm and breathing freely.'
      ]
    };
  }

  if (text.includes('burn') || text.includes('scald') || text.includes('fire')) {
    return {
      severity: 'MEDIUM',
      triageColor: 'YELLOW',
      detectedCondition: 'Thermal Burn Injury',
      urgentMessage: 'Risk of infection and fluid loss. Proper dressing required.',
      suggestedAmbulanceType: 'BLS',
      suggestedHospitalType: 'Burns Specialist Unit',
      estimatedTimeToDeterioration: '2 - 4 hours',
      immediateActions: [
        'Cool the burn immediately with cool running water for 10-20 minutes.',
        'Remove any constricting jewelry or clothing near the burn, unless stuck.',
        'Cover the burn loosely with clean cling film or sterile non-adherent dressing.',
        'Do not apply ice, butter, or ointments to the burn.'
      ]
    };
  }

  // General default fallback
  return {
    severity: 'MEDIUM',
    triageColor: 'YELLOW',
    detectedCondition: 'Undifferentiated Emergency Presentation',
    urgentMessage: 'Requires clinical evaluation. Pre-hospital monitoring recommended.',
    suggestedAmbulanceType: 'BLS',
    suggestedHospitalType: 'General Hospital',
    estimatedTimeToDeterioration: '1 - 2 hours',
    immediateActions: [
      'Keep the patient resting and comfortable.',
      'Monitor vital signs (heart rate, breathing, skin temperature).',
      'Collect and prepare patient medical history or medications.',
      'Ensure clear airway and check for any sudden changes in state.'
    ]
  };
}

/**
 * @route POST /api/ai/copilot
 * @desc Get real-time symptom analysis, urgency assessment, and next-step recommendations
 */
router.post('/copilot', optionalVerifyToken(), async (req, res) => {
  const { symptoms, vitals, age, bloodGroup, history, lat, lng } = req.body;
  if (!symptoms || !String(symptoms).trim()) {
    return res.status(400).json({ error: 'Symptoms description is required' });
  }

  try {
    const triageResponse = await assessEmergency({
      symptoms: String(symptoms).trim(),
      vitals: vitals || {},
      age,
      bloodGroup,
      history,
      geminiModel: aiModel
    });

    if (Number.isFinite(parseFloat(lat)) && Number.isFinite(parseFloat(lng))) {
      try {
        const matched = await recommendHospitalsForPatient({
          lat: parseFloat(lat),
          lng: parseFloat(lng),
          symptoms: String(symptoms).trim(),
          news2: triageResponse.news2Estimated || 0,
          vitals: vitals || {},
          criticalNeeds: triageResponse.criticalNeeds || [],
          bloodGroup: bloodGroup || '',
          limit: 4
        });
        triageResponse.recommendedHospitals = matched.recommendations;
        triageResponse.hospitalDataSource = matched.dataSource;
      } catch (hospErr) {
        console.warn('[AI COPILOT] Hospital matching skipped:', hospErr.message);
      }
    }

    // Write to AuditLog cleanly (supports both authenticated and guest SOS assessments)
    await logAudit(
      'CLINICAL_AI',
      'AI_TRIAGE',
      {
        symptoms: String(symptoms).slice(0, 100),
        severity: triageResponse.severity,
        urgencyScore: triageResponse.urgencyScore,
        engineSource: triageResponse.engineSource,
        resource: 'AIModel',
        resourceId: triageResponse.engineSource === 'GEMINI_AI' ? 'gemini-1.5-flash' : 'clinical-rule-engine'
      },
      'INFO',
      req.user?.id || null,
      req.ip || req.connection?.remoteAddress
    );

    return res.json(triageResponse);
  } catch (err) {
    console.error('[AI COPILOT ROUTE] Error in triage copilot:', err.message);
    return res.status(500).json({ error: 'AI Triage processing failed' });
  }
});

/**
 * @route POST /api/ai/assistant
 * @desc Multi-turn natural-language Emergency Assistant providing triage, hospital comparisons, and coordination actions
 */
router.post('/assistant', optionalVerifyToken(), async (req, res) => {
  const { message, conversationHistory, location, patientContext } = req.body;
  if (!message || !String(message).trim()) {
    return res.status(400).json({ error: 'Assistant message is required' });
  }

  try {
    const response = await runEmergencyAssistant({
      message: String(message).trim(),
      conversationHistory: Array.isArray(conversationHistory) ? conversationHistory : [],
      location: location || null,
      patientContext: patientContext || {},
      geminiModel: aiModel
    });

    await logAudit(
      'CLINICAL_AI',
      'AI_ASSISTANT',
      {
        intent: response.intent,
        engineSource: response.engineSource,
        hospitalCount: response.recommendedHospitals?.length || 0,
        resource: 'AIAssistant'
      },
      'INFO',
      req.user?.id || null,
      req.ip || req.connection?.remoteAddress
    );

    return res.json({ success: true, ...response });
  } catch (err) {
    console.error('[AI ASSISTANT ROUTE] Error processing query:', err.message);
    return res.status(500).json({ error: 'AI Emergency Assistant processing failed' });
  }
});

/**
 * @route POST /api/ai/soap
 * @desc Generate a SOAP (Subjective, Objective, Assessment, Plan) summary from unstructured notes & vitals
 */
router.post('/soap', verifyToken(), async (req, res) => {
  const { notes, vitalsHistory } = req.body;
  if (!notes) {
    return res.status(400).json({ error: 'Paramedic notes are required for SOAP summarization.' });
  }

  const vitalsText = vitalsHistory && vitalsHistory.length > 0 
    ? JSON.stringify(vitalsHistory.slice(-5))
    : 'No vitals history recorded.';

  try {
    let soapSummary;

    if (aiModel) {
      const prompt = `You are an emergency medicine clinical AI scribe.
Analyze the following unstructured paramedic dictation notes and vital sign telemetry logs:
---
PARAMEDIC NOTES:
"${notes}"

RECENT VITALS LOGS:
${vitalsText}
---

Generate a standard medical SOAP Note (Subjective, Objective, Assessment, Plan) matching this context.
1. Subjective: History of present illness, symptoms, paramedic notes.
2. Objective: Clinical vital signs readings, physical findings.
3. Assessment: Triage evaluation, provisional diagnosis, clinical acuity.
4. Plan: Immediate pre-hospital care, trauma bay prep instructions, diagnostic or drug orders suggested.

Provide the output in STRICT JSON format. Do not write any markdown blocks, explanations, or code fences around the JSON. The response must be a single parseable JSON object matching this structure exactly:
{
  "subjective": "string",
  "objective": "string",
  "assessment": "string",
  "plan": "string"
}`;

      try {
        const result = await aiModel.generateContent(prompt);
        const textResponse = result.response.text().trim();
        const cleaned = textResponse.replace(/^```json/, '').replace(/```$/, '').trim();
        soapSummary = JSON.parse(cleaned);
      } catch (geminiErr) {
        console.warn('[AI COPILOT] Gemini SOAP Note call failed, resorting to rule-based fallback:', geminiErr.message);
        soapSummary = getFallbackSoapNote(notes, vitalsHistory);
      }
    } else {
      soapSummary = getFallbackSoapNote(notes, vitalsHistory);
    }

    await logAudit(
      'CLINICAL_AI',
      'AI_SOAP_SUMMARY',
      { resource: 'AIModel', resourceId: 'gemini-1.5-flash' },
      'INFO',
      req.user.id,
      req.ip || req.connection.remoteAddress
    );

    return res.json(soapSummary);
  } catch (err) {
    console.error('[AI COPILOT ROUTE] Error in SOAP note generation:', err.message);
    return res.status(500).json({ error: 'SOAP note generation failed' });
  }
});

/**
 * @route POST /api/ai/protocol
 * @desc Suggest medical protocol and calculate drug dosage safely
 */
router.post('/protocol', verifyToken(), async (req, res) => {
  const { condition, weight, allergies } = req.body;
  if (!condition) {
    return res.status(400).json({ error: 'Condition or symptoms description is required' });
  }

  try {
    let resultPayload;

    if (aiModel) {
      const prompt = `You are a clinical decision support system for RescueLink Emergency Services.
Analyze this emergency condition: "${condition}"
Patient weight: ${weight || 'unknown'} kg.
Patient allergies: ${JSON.stringify(allergies || [])}.

Provide:
1. Standard medical protocol name (e.g., ACLS Cardiac Arrest, ATLS Severe Trauma, Stroke Protocol).
2. Step-by-step checklist actions (4-6 steps).
3. Recommended emergency drugs with calculated dosage (based on ${weight || 70} kg).
4. Safety warnings / contraindications, especially checking the patient's allergies: ${JSON.stringify(allergies || [])}.

Provide the output in STRICT JSON format matching this structure:
{
  "protocolName": "string",
  "steps": ["step 1", "step 2"],
  "drugs": [
    { "name": "Epinephrine", "dose": "calculated dose details", "reason": "reason for use" }
  ],
  "warnings": ["warning 1"]
}`;
      try {
        const result = await aiModel.generateContent(prompt);
        const textResponse = result.response.text().trim();
        const cleaned = textResponse.replace(/^```json/, '').replace(/```$/, '').trim();
        resultPayload = JSON.parse(cleaned);
      } catch (geminiErr) {
        resultPayload = getFallbackProtocol(condition, weight, allergies);
      }
    } else {
      resultPayload = getFallbackProtocol(condition, weight, allergies);
    }

    return res.json(resultPayload);
  } catch (err) {
    console.error('[AI PROTOCOL ERROR]', err.message);
    return res.status(500).json({ error: 'Protocol generation failed' });
  }
});

function getFallbackProtocol(condition, weight, allergies) {
  const w = weight || 70;
  const isCardiac = condition.toLowerCase().includes('cardiac') || condition.toLowerCase().includes('arrest') || condition.toLowerCase().includes('heart');
  const isAllergic = (allergies || []).some(a => a.toLowerCase().includes('penicillin'));

  if (isCardiac) {
    return {
      protocolName: "ACLS Cardiac Arrest Protocol",
      steps: [
        "Initiate high-quality CPR (30:2 compressions/ventilations)",
        "Attach AED / defibrillator monitor; check rhythm (shockable vs non-shockable)",
        "Establish IV/IO access and prepare advanced airway equipment",
        "Administer Epinephrine every 3-5 minutes",
        "Minimize interruptions in chest compressions"
      ],
      drugs: [
        { name: "Epinephrine", dose: `${(w >= 40 ? 1 : 0.01 * w).toFixed(2)} mg (1:10000) IV/IO`, reason: "Vasopressor support during resuscitation" },
        { name: "Amiodarone", dose: "300 mg IV/IO bolus first dose", reason: "Antiarrhythmic for VF/pVT" }
      ],
      warnings: ["Monitor for return of spontaneous circulation (ROSC)", "Ensure chest recoil is complete"]
    };
  }

  return {
    protocolName: "Advanced EMS General Protocol",
    steps: [
      "Secure airway and check breathing rate/adequacy",
      "Administer supplemental high-flow oxygen if SpO2 < 94%",
      "Establish intravenous access and obtain primary vital signs",
      "Perform secondary head-to-toe clinical assessment"
    ],
    drugs: [
      { name: "Normal Saline Bolus", dose: `${20 * w} mL IV infusion`, reason: "Fluid resuscitation / maintenance" }
    ],
    warnings: [
      isAllergic ? "🚨 WARNING: Avoid Penicillin/Beta-Lactam class of antibiotics due to recorded allergy." : "Verify all allergies before administering drug therapies."
    ]
  };
}

/**
 * @route POST /api/ai/sbar
 * @desc Generate medical SBAR (Situation, Background, Assessment, Recommendation) hospital handover report
 */
router.post('/sbar', verifyToken(), async (req, res) => {
  const { notes, vitalsHistory, patientData } = req.body;
  
  try {
    let sbarReport;
    const latestVitals = vitalsHistory && vitalsHistory.length > 0 ? vitalsHistory[vitalsHistory.length - 1] : {};
    const pName = patientData?.name || 'Emergency Patient';
    const pAge = patientData?.age ? `${patientData.age}y` : 'Adult';
    const pGender = patientData?.gender || '';

    if (aiModel) {
      const prompt = `You are a Senior Emergency Physician creating a formal SBAR (Situation, Background, Assessment, Recommendation) hospital handover note for patient ${pName} (${pAge} ${pGender}).
PARAMEDIC NOTES: "${notes || 'Acute emergency transit'}"
VITALS HISTORY: ${JSON.stringify(vitalsHistory || [])}
PATIENT DATA: ${JSON.stringify(patientData || {})}

Provide output in STRICT JSON format matching:
{
  "situation": "Concise statement of current emergency presentation",
  "background": "Relevant medical history, allergies, and pre-hospital timeline",
  "assessment": "Current vital sign findings, NEWS2 score evaluation, clinical stability",
  "recommendation": "Specific actions requested from receiving ER team upon arrival"
}`;
      try {
        const result = await aiModel.generateContent(prompt);
        const textResponse = result.response.text().trim();
        const cleaned = textResponse.replace(/^```json/, '').replace(/```$/, '').trim();
        sbarReport = JSON.parse(cleaned);
      } catch (err) {
        sbarReport = getRuleBasedSbar(notes, vitalsHistory, patientData);
      }
    } else {
      sbarReport = getRuleBasedSbar(notes, vitalsHistory, patientData);
    }

    return res.json(sbarReport);
  } catch (err) {
    console.error('[AI SBAR ROUTE ERROR]', err.message);
    return res.status(500).json({ error: 'SBAR handover report generation failed' });
  }
});

/**
 * @route POST /api/ai/predict-deterioration
 * @desc Time-series clinical deterioration early warning algorithm on vitals trend
 */
router.post('/predict-deterioration', verifyToken(), async (req, res) => {
  const { vitalsHistory } = req.body;
  if (!vitalsHistory || !Array.isArray(vitalsHistory) || vitalsHistory.length === 0) {
    return res.status(400).json({ error: 'Vitals history array is required' });
  }

  try {
    const analysis = calculateVitalsDeterioration(vitalsHistory);
    return res.json(analysis);
  } catch (err) {
    console.error('[DETERIORATION PREDICTION ERROR]', err.message);
    return res.status(500).json({ error: 'Deterioration calculation failed' });
  }
});

function getRuleBasedSbar(notes, vitalsHistory, patientData) {
  const latestVitals = vitalsHistory && vitalsHistory.length > 0 ? vitalsHistory[vitalsHistory.length - 1] : {};
  const name = patientData?.name || 'Emergency Patient';
  const age = patientData?.age ? `${patientData.age}yo` : '';
  const hr = latestVitals.heartRate || 'N/A';
  const spo2 = latestVitals.spo2 || 'N/A';
  const bp = latestVitals.systolic ? `${latestVitals.systolic}/${latestVitals.diastolic} mmHg` : 'N/A';

  return {
    situation: `Patient ${name} (${age}) in transit. Presenting with: ${notes || 'Acute emergency symptoms'}.`,
    background: `Medical History: ${patientData?.chronicConditions || 'None reported'}. Known Allergies: ${patientData?.allergies || 'NKA'}. ABHA ID: ${patientData?.abhaNumber || 'Unlinked'}.`,
    assessment: `Current Vitals: HR ${hr} bpm, SpO2 ${spo2}%, BP ${bp}. Clinical Acuity: High risk of decompensation en-route.`,
    recommendation: `Prepare ER Trauma Bay 1. Have Cath Lab / Intubation tray on standby. Request immediate physician bedside arrival upon ambulance docking.`
  };
}

function calculateVitalsDeterioration(vitalsHistory) {
  if (vitalsHistory.length < 2) {
    const v = vitalsHistory[0] || {};
    return {
      riskLevel: v.spo2 < 90 || v.heartRate > 120 ? 'HIGH' : 'STABLE',
      trend: 'INSUFFICIENT_DATA',
      predictedDecompensationMin: v.spo2 < 90 ? '5-10 minutes' : 'Stable',
      alerts: v.spo2 < 90 ? ['Hypoxia Alert: SpO2 < 90%'] : []
    };
  }

  const latest = vitalsHistory[vitalsHistory.length - 1];
  const previous = vitalsHistory[vitalsHistory.length - 2];

  const hrDiff = (latest.heartRate || 0) - (previous.heartRate || 0);
  const spo2Diff = (latest.spo2 || 0) - (previous.spo2 || 0);
  const bpDiff = (latest.systolic || 0) - (previous.systolic || 0);

  const alerts = [];
  let riskScore = 0;

  if (latest.spo2 < 90) {
    riskScore += 4;
    alerts.push(`Critical Hypoxia: SpO2 dropped to ${latest.spo2}%`);
  } else if (spo2Diff <= -3) {
    riskScore += 3;
    alerts.push(`Rapid SpO2 Decline: ${spo2Diff}% drop detected`);
  }

  if (latest.heartRate > 130) {
    riskScore += 3;
    alerts.push(`Severe Tachycardia: HR ${latest.heartRate} bpm`);
  } else if (hrDiff >= 15) {
    riskScore += 2;
    alerts.push(`Heart rate accelerating (+${hrDiff} bpm)`);
  }

  if (latest.systolic && latest.systolic < 90) {
    riskScore += 4;
    alerts.push(`Hemorrhagic/Septic Shock Risk: Systolic BP ${latest.systolic} mmHg`);
  } else if (bpDiff <= -15) {
    riskScore += 2;
    alerts.push(`Hypotension Trend: Systolic BP dropped by ${Math.abs(bpDiff)} mmHg`);
  }

  let riskLevel = 'LOW';
  let predictedDecompensationMin = 'Stable (No acute risk)';

  if (riskScore >= 6) {
    riskLevel = 'CRITICAL';
    predictedDecompensationMin = '5 - 10 minutes';
  } else if (riskScore >= 3) {
    riskLevel = 'HIGH';
    predictedDecompensationMin = '15 - 25 minutes';
  } else if (riskScore >= 1) {
    riskLevel = 'MODERATE';
    predictedDecompensationMin = '30 - 60 minutes';
  }

  return {
    riskLevel,
    riskScore,
    predictedDecompensationMin,
    vitalsDelta: { hrDiff, spo2Diff, bpDiff },
    alerts,
    timestamp: new Date()
  };
}

module.exports = router;

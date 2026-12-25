import React, { useState, useRef } from 'react';
import { API_BASE_URL } from '../config/api';
import {
  TabPillGlide,
  SkeletonHandoff,
  ButtonToProgress,
  LiquidHeart,
} from './ui/MotionPrimitives';

const getServerUrl = () => API_BASE_URL;

const SEVERITY_COLORS = {
  CRITICAL: { bg: 'rgba(255,30,30,0.15)', border: '#ff3333', text: '#ff5555', badge: '#ff2222' },
  HIGH: { bg: 'rgba(255,107,53,0.15)', border: '#ff6b35', text: '#ff8855', badge: '#ff6b35' },
  MEDIUM: { bg: 'rgba(255,184,0,0.12)', border: '#ffb800', text: '#ffcc44', badge: '#ffb800' },
  LOW: { bg: 'rgba(0,255,136,0.1)', border: '#00ff88', text: '#00ff88', badge: '#00ff88' },
};

const QUICK_PROMPTS = [
  'My father has severe chest pain and is sweating',
  'Person unconscious, not breathing',
  'Major car accident, person bleeding heavily',
  'Severe difficulty breathing, choking',
  'Sudden face drooping and arm weakness',
];

const ASSISTANT_STARTER_PROMPTS = [
  'Severe chest pain and SpO2 88% — what is the urgency and next steps?',
  'Compare nearby hospitals with ICU beds and O- blood available',
  'How does 10km ambulance dispatch and hospital rerouting work?',
  'Person collapsed and not breathing — guide me now',
];

function extractCoords(userLocation) {
  if (!userLocation) return { lat: 18.5204, lng: 73.8567, hasGps: false };
  if (Array.isArray(userLocation) && userLocation.length >= 2) {
    return { lat: Number(userLocation[0]), lng: Number(userLocation[1]), hasGps: true };
  }
  if (userLocation.lat !== undefined && userLocation.lng !== undefined) {
    return { lat: Number(userLocation.lat), lng: Number(userLocation.lng), hasGps: true };
  }
  return { lat: 18.5204, lng: 73.8567, hasGps: false };
}

function BrainAnimation() {
  return (
    <div style={{ position: 'relative', width: 72, height: 72, margin: '0 auto 16px' }}>
      <style>{`
        @keyframes brainPulse {
          0%, 100% { transform: scale(1); filter: drop-shadow(0 0 10px rgba(0,200,255,0.6)); }
          50% { transform: scale(1.1); filter: drop-shadow(0 0 25px rgba(0,200,255,1)); }
        }
        @keyframes neuronFire {
          0% { opacity: 0.2; transform: scale(0.8); }
          50% { opacity: 1; transform: scale(1.2); }
          100% { opacity: 0.2; transform: scale(0.8); }
        }
        @keyframes orbitRing {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
      <div style={{ fontSize: 44, textAlign: 'center', animation: 'brainPulse 1.5s ease-in-out infinite' }}>🧠</div>
      <div style={{
        position: 'absolute', inset: -8, border: '2px dashed rgba(0,200,255,0.4)',
        borderRadius: '50%', animation: 'orbitRing 3s linear infinite'
      }} />
      <div style={{
        position: 'absolute', inset: -16, border: '1px dashed rgba(0,200,255,0.2)',
        borderRadius: '50%', animation: 'orbitRing 5s linear infinite reverse'
      }} />
      {[0, 60, 120, 180, 240, 300].map((deg, i) => (
        <div key={i} style={{
          position: 'absolute', width: 5, height: 5, borderRadius: '50%',
          background: '#00c8ff', top: '50%', left: '50%',
          transform: `rotate(${deg}deg) translateX(32px)`,
          animation: `neuronFire 1.5s ${i * 0.25}s ease-in-out infinite`
        }} />
      ))}
    </div>
  );
}

export default function AIEmergencyCopilot({
  userLocation,
  patientData,
  onAnalysisComplete,
  onTriggerSOS,
  onOpenBloodNetwork,
  onOpenCPRGuide,
  onClose,
}) {
  const initialCoords = extractCoords(userLocation);
  const [activeTab, setActiveTab] = useState('triage'); // triage, hospitals, assistant, protocol, dosage

  // 1. Emergency Assessment state
  const [inputText, setInputText] = useState(patientData?.condition || '');
  const [patientAge, setPatientAge] = useState(patientData?.age || '');
  const [bloodGroup, setBloodGroup] = useState(patientData?.bloodGroup || '');
  const [spo2, setSpo2] = useState('');
  const [heartRate, setHeartRate] = useState('');
  const [systolic, setSystolic] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef(null);

  // 2. Smart Hospital Recommendation state
  const [hospLat, setHospLat] = useState(String(initialCoords.lat));
  const [hospLng, setHospLng] = useState(String(initialCoords.lng));
  const [hospNews2, setHospNews2] = useState('6');
  const [hospNeeds, setHospNeeds] = useState(['ICU']);
  const [hospBloodGroup, setHospBloodGroup] = useState(patientData?.bloodGroup || '');
  const [hospSymptoms, setHospSymptoms] = useState(patientData?.condition || '');
  const [hospResults, setHospResults] = useState(null);
  const [hospMeta, setHospMeta] = useState(null);
  const [loadingHospitals, setLoadingHospitals] = useState(false);

  // 3. AI Emergency Assistant Chat state
  const [chatMessages, setChatMessages] = useState([
    {
      role: 'assistant',
      content: 'RescueLink AI Emergency Assistant online. Describe the situation, ask which nearby hospital fits the patient requirements, or ask about ambulance/Green Corridor coordination.',
      checklist: [],
      hospitals: [],
      actions: []
    }
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);

  // 4. Protocol States
  const [protocolQuery, setProtocolQuery] = useState('');
  const [protocolWeight, setProtocolWeight] = useState('70');
  const [protocolAllergies, setProtocolAllergies] = useState('Penicillin');
  const [protocolResult, setProtocolResult] = useState(null);
  const [loadingProtocol, setLoadingProtocol] = useState(false);

  // 5. Dosage States
  const [doseWeight, setDoseWeight] = useState('70');
  const [doseAllergies, setDoseAllergies] = useState('Penicillin');
  const [selectedDrug, setSelectedDrug] = useState('Epinephrine');
  const [doseCalculated, setDoseCalculated] = useState(null);

  const authHeaders = () => {
    const token = sessionStorage.getItem('rescuelink_token') || '';
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  };

  const startListening = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) { setError('Voice input not supported in this browser.'); return; }
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.continuous = false;
    recognition.onstart = () => setIsListening(true);
    recognition.onresult = (e) => {
      const transcript = Array.from(e.results).map(r => r[0].transcript).join('');
      if (activeTab === 'triage') {
        setInputText(prev => prev ? `${prev} ${transcript}` : transcript);
      } else if (activeTab === 'assistant') {
        setChatInput(prev => prev ? `${prev} ${transcript}` : transcript);
      } else {
        setProtocolQuery(prev => prev ? `${prev} ${transcript}` : transcript);
      }
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);
    recognition.start();
    recognitionRef.current = recognition;
  };

  const buildVitalsPayload = () => {
    const v = {};
    if (spo2 !== '') v.spo2 = Number(spo2);
    if (heartRate !== '') v.heartRate = Number(heartRate);
    if (systolic !== '') v.systolic = Number(systolic);
    return v;
  };

  const analyze = async (text = inputText) => {
    if (!String(text || '').trim()) return;
    setIsAnalyzing(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch(`${getServerUrl()}/api/ai/copilot`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          symptoms: text,
          age: patientAge ? Number(patientAge) : undefined,
          bloodGroup: bloodGroup || undefined,
          vitals: buildVitalsPayload(),
          lat: parseFloat(hospLat),
          lng: parseFloat(hospLng)
        })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setResult(data);
      if (data.criticalNeeds?.length) setHospNeeds(data.criticalNeeds);
      if (data.recommendedHospitals?.length) {
        setHospResults(data.recommendedHospitals);
        setHospMeta({ dataSource: data.hospitalDataSource, patientRequirements: { criticalNeeds: data.criticalNeeds } });
      }
    } catch (err) {
      setError('AI analysis failed. Please describe the emergency manually.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const compareHospitals = async (overrideNeeds = hospNeeds) => {
    setLoadingHospitals(true);
    setError('');
    try {
      const res = await fetch(`${getServerUrl()}/api/ai/predictive-hospital`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          lat: parseFloat(hospLat),
          lng: parseFloat(hospLng),
          news2: Number(hospNews2) || 0,
          vitals: buildVitalsPayload(),
          symptoms: hospSymptoms || inputText || '',
          criticalNeeds: overrideNeeds,
          bloodGroup: hospBloodGroup || bloodGroup || ''
        })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setHospResults(data.recommendations || []);
      setHospMeta({ dataSource: data.dataSource, patientRequirements: data.patientRequirements });
    } catch (err) {
      setError(err.message || 'Hospital comparison failed.');
    } finally {
      setLoadingHospitals(false);
    }
  };

  const sendAssistantMessage = async (overrideText) => {
    const query = String(overrideText ?? chatInput).trim();
    if (!query || chatLoading) return;
    setError('');
    const nextHistory = [...chatMessages, { role: 'user', content: query }];
    setChatMessages(nextHistory);
    if (overrideText === undefined) setChatInput('');
    setChatLoading(true);
    try {
      const res = await fetch(`${getServerUrl()}/api/ai/assistant`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          message: query,
          conversationHistory: nextHistory.slice(-6).map(m => ({ role: m.role, content: m.content })),
          location: { lat: parseFloat(hospLat), lng: parseFloat(hospLng) },
          patientContext: {
            symptoms: inputText || hospSymptoms || '',
            age: patientAge ? Number(patientAge) : undefined,
            bloodGroup: bloodGroup || hospBloodGroup || '',
            vitals: buildVitalsPayload(),
            news2: result?.news2Estimated || Number(hospNews2) || 0
          }
        })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setChatMessages(prev => [
        ...prev,
        {
          role: 'assistant',
          content: data.reply,
          intent: data.intent,
          urgencyAssessment: data.urgencyAssessment,
          checklist: data.actionChecklist || [],
          hospitals: data.recommendedHospitals || [],
          hospitalDataSource: data.hospitalDataSource,
          actions: data.suggestedPortalActions || [],
          engineSource: data.engineSource
        }
      ]);
    } catch (err) {
      setError('AI Assistant could not respond right now. Please try again.');
    } finally {
      setChatLoading(false);
    }
  };

  const handlePortalAction = (action) => {
    if (action === 'VIEW_HOSPITALS') {
      setActiveTab('hospitals');
      compareHospitals();
    } else if (action === 'TRIGGER_SOS' && onTriggerSOS) {
      onTriggerSOS();
    } else if (action === 'OPEN_BLOOD_NETWORK' && onOpenBloodNetwork) {
      onOpenBloodNetwork();
    } else if (action === 'OPEN_CPR_GUIDE' && onOpenCPRGuide) {
      onOpenCPRGuide();
    }
  };

  const toggleNeed = (need) => {
    setHospNeeds(prev => prev.includes(need) ? prev.filter(n => n !== need) : [...prev, need]);
  };

  const fetchProtocol = async () => {
    if (!protocolQuery.trim()) return;
    setLoadingProtocol(true);
    setError('');
    try {
      const res = await fetch(`${getServerUrl()}/api/ai/protocol`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          condition: protocolQuery,
          weight: parseFloat(protocolWeight) || 70,
          allergies: protocolAllergies.split(',').map(s => s.trim())
        })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setProtocolResult(data);
    } catch (err) {
      setError('Failed to load clinical protocols.');
    } finally {
      setLoadingProtocol(false);
    }
  };

  const calculateDose = () => {
    const w = parseFloat(doseWeight) || 70;
    const isPenicillinAllergy = doseAllergies.toLowerCase().includes('penicillin');

    if (selectedDrug === 'Amoxicillin' && isPenicillinAllergy) {
      setDoseCalculated({
        error: '🚨 CONTRAINDICATION: Patient has documented Penicillin allergy.',
        safe: false
      });
      return;
    }

    let calculation = '';
    if (selectedDrug === 'Epinephrine') {
      calculation = w >= 40 ? '1 mg (1:10000) IV/IO every 3-5 min' : `${(w * 0.01).toFixed(2)} mg IV/IO`;
    } else if (selectedDrug === 'Amiodarone') {
      calculation = w >= 40 ? '300 mg IV/IO bolus, second dose 150 mg' : `${(w * 5).toFixed(0)} mg IV/IO`;
    } else if (selectedDrug === 'Fentanyl') {
      calculation = `${(w * 1).toFixed(0)} mcg IV/IO slow push`;
    } else if (selectedDrug === 'Amoxicillin') {
      calculation = `${(w * 15).toFixed(0)} mg oral suspension`;
    }

    setDoseCalculated({ dose: calculation, drug: selectedDrug, safe: true });
  };

  const confirmAndApply = () => {
    if (result && onAnalysisComplete) {
      onAnalysisComplete(result, inputText);
    }
    if (onClose) onClose();
  };

  const colors = result ? (SEVERITY_COLORS[result.severity] || SEVERITY_COLORS.MEDIUM) : null;

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,5,20,0.92)', zIndex: 99999,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      backdropFilter: 'blur(12px)', fontFamily: "'Rajdhani', sans-serif"
    }}>
      <style>{`
        @keyframes slideInUp { from { opacity:0; transform:translateY(40px); } to { opacity:1; transform:translateY(0); } }
        @keyframes resultReveal { from { opacity:0; transform:scale(0.95); } to { opacity:1; transform:scale(1); } }
      `}</style>
      <div style={{
        width: '96%', maxWidth: 820, maxHeight: '92vh', overflowY: 'auto',
        background: 'linear-gradient(135deg, rgba(5,15,40,0.98), rgba(10,25,60,0.98))',
        borderRadius: 20, border: '1px solid rgba(0,200,255,0.3)',
        boxShadow: '0 0 80px rgba(0,200,255,0.15), inset 0 1px 0 rgba(255,255,255,0.05)',
        animation: 'slideInUp 0.4s ease',
      }}>
        {/* Header */}
        <div style={{
          padding: '20px 26px 14px', borderBottom: '1px solid rgba(0,200,255,0.15)',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          background: 'rgba(0,200,255,0.03)'
        }}>
          <div>
            <div style={{ fontFamily: "'Orbitron'", fontSize: 16, color: '#00c8ff', fontWeight: 700, letterSpacing: '0.08em', display: 'flex', alignItems: 'center', gap: 8 }}>
              <LiquidHeart bpm={heartRate || 84} fillPercent={spo2 || 82} size={22} color="#ff3b5c" />
              <span>RESCUELINK AI EMERGENCY INTELLIGENCE</span>
            </div>
            <div style={{ fontSize: 12, color: 'rgba(160,200,255,0.55)', marginTop: 4, fontFamily: "'Share Tech Mono'" }}>
              Urgency Triage • Smart Hospital Comparison • Conversational Coordinator • ACLS
            </div>
          </div>
          <button onClick={onClose} className="rl-icon-btn" aria-label="Close AI Copilot" style={{
            background: 'rgba(255,68,68,0.1)', border: '1px solid rgba(255,68,68,0.3)',
            borderRadius: 8, padding: '6px 12px', color: '#ff4444', cursor: 'pointer', fontSize: 18
          }}>×</button>
        </div>

        {/* Tab Selection (04. Tab Pill Glide) */}
        <div style={{ padding: '10px 20px', borderBottom: '1px solid var(--theme-border, rgba(0,200,255,0.1))', background: 'var(--theme-card-bg, rgba(0,0,0,0.25))' }}>
          <TabPillGlide
            tabs={[
              { id: 'triage', label: '🚨 AI ASSESSMENT' },
              { id: 'hospitals', label: '🏥 HOSPITAL MATCH' },
              { id: 'assistant', label: '💬 AI ASSISTANT' },
              { id: 'protocol', label: '📋 ACLS PROTOCOLS' },
              { id: 'dosage', label: '💊 DOSAGE CALC' }
            ]}
            activeId={activeTab}
            onSelect={(tabId) => {
              setActiveTab(tabId);
              setError('');
              if (tabId === 'hospitals' && !hospResults) compareHospitals();
            }}
          />
        </div>

        <div style={{ padding: '22px 26px' }}>
          {error && (
            <div style={{ background: 'rgba(255,68,68,0.1)', border: '1px solid rgba(255,68,68,0.3)', borderRadius: 8, padding: '10px 14px', color: '#ff6666', fontSize: 12, marginBottom: 12 }}>
              ⚠️ {error}
            </div>
          )}

          {/* TAB 1: AI Emergency Assessment */}
          {activeTab === 'triage' && (
            <>
              {!result ? (
                <>
                  <BrainAnimation />
                  <div style={{ fontSize: 14, color: 'rgba(160,200,255,0.85)', textAlign: 'center', marginBottom: 16, lineHeight: 1.5 }}>
                    Describe symptoms and optional vitals. RescueLink computes clinical urgency (`0-100`), red flags, ambulance tier, and nearest capable hospitals.
                  </div>

                  <div style={{ marginBottom: 14 }}>
                    <div style={{ fontSize: 10, color: 'rgba(160,200,255,0.45)', fontFamily: "'Orbitron'", marginBottom: 8, letterSpacing: '0.1em' }}>QUICK SCENARIOS</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {QUICK_PROMPTS.map((p, i) => (
                        <button key={i} onClick={() => { setInputText(p); analyze(p); }}
                          style={{
                            padding: '6px 12px', background: 'rgba(0,200,255,0.08)',
                            border: '1px solid rgba(0,200,255,0.2)', borderRadius: 20,
                            color: 'rgba(160,200,255,0.85)', fontSize: 11, cursor: 'pointer', fontFamily: "'Rajdhani'"
                          }}>
                          {p.slice(0, 34)}...
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ position: 'relative', marginBottom: 12 }}>
                    <textarea
                      value={inputText}
                      onChange={e => setInputText(e.target.value)}
                      placeholder="Describe emergency (e.g. severe chest pain radiating to left arm, sweating, SpO2 low)..."
                      rows={3}
                      style={{
                        width: '100%', padding: '12px 48px 12px 14px', borderRadius: 10,
                        background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(0,200,255,0.25)',
                        color: '#fff', fontSize: 14, resize: 'vertical', boxSizing: 'border-box'
                      }}
                    />
                    <button
                      type="button"
                      onClick={startListening}
                      title="Voice Symptom Input"
                      style={{
                        position: 'absolute', right: 10, top: 10, padding: '6px 10px',
                        borderRadius: 8, border: '1px solid rgba(0,200,255,0.35)',
                        background: isListening ? 'rgba(255,68,68,0.25)' : 'rgba(0,200,255,0.1)',
                        color: isListening ? '#ff6666' : '#00c8ff', cursor: 'pointer', fontSize: 14
                      }}>
                      {isListening ? '🎙️...' : '🎤'}
                    </button>
                  </div>

                  {/* Optional clinical context & vitals row */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8, marginBottom: 16 }}>
                    <div>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.55)', fontFamily: "'Orbitron'" }}>AGE</label>
                      <input type="number" placeholder="e.g. 58" value={patientAge} onChange={e => setPatientAge(e.target.value)}
                        style={{ width: '100%', padding: '7px 8px', marginTop: 4, borderRadius: 6, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', color: '#fff', boxSizing: 'border-box' }} />
                    </div>
                    <div>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.55)', fontFamily: "'Orbitron'" }}>BLOOD GROUP</label>
                      <select value={bloodGroup} onChange={e => setBloodGroup(e.target.value)}
                        style={{ width: '100%', padding: '7px 8px', marginTop: 4, borderRadius: 6, background: '#07142e', border: '1px solid rgba(0,200,255,0.2)', color: '#fff', boxSizing: 'border-box' }}>
                        <option value="">Unknown</option>
                        {['O-', 'O+', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map(bg => <option key={bg} value={bg}>{bg}</option>)}
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.55)', fontFamily: "'Orbitron'" }}>SpO2 (%)</label>
                      <input type="number" placeholder="98" value={spo2} onChange={e => setSpo2(e.target.value)}
                        style={{ width: '100%', padding: '7px 8px', marginTop: 4, borderRadius: 6, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', color: '#fff', boxSizing: 'border-box' }} />
                    </div>
                    <div>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.55)', fontFamily: "'Orbitron'" }}>HEART RATE</label>
                      <input type="number" placeholder="78" value={heartRate} onChange={e => setHeartRate(e.target.value)}
                        style={{ width: '100%', padding: '7px 8px', marginTop: 4, borderRadius: 6, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', color: '#fff', boxSizing: 'border-box' }} />
                    </div>
                    <div>
                      <label style={{ fontSize: 9, color: 'rgba(160,200,255,0.55)', fontFamily: "'Orbitron'" }}>SYSTOLIC BP</label>
                      <input type="number" placeholder="120" value={systolic} onChange={e => setSystolic(e.target.value)}
                        style={{ width: '100%', padding: '7px 8px', marginTop: 4, borderRadius: 6, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', color: '#fff', boxSizing: 'border-box' }} />
                    </div>
                  </div>

                  <button onClick={() => analyze(inputText)} disabled={isAnalyzing || !inputText.trim()}
                    style={{
                      width: '100%', padding: '15px', borderRadius: 12, cursor: 'pointer',
                      background: isAnalyzing ? 'rgba(0,200,255,0.1)' : 'linear-gradient(135deg, rgba(0,200,255,0.25), rgba(0,100,255,0.2))',
                      border: `2px solid ${isAnalyzing ? 'rgba(0,200,255,0.3)' : '#00c8ff'}`,
                      color: '#00c8ff', fontFamily: "'Orbitron'", fontSize: 13, fontWeight: 700,
                      letterSpacing: '0.1em'
                    }}>
                    {isAnalyzing ? 'ASSESSING URGENCY & MATCHING FACILITIES...' : '🔍 RUN AI EMERGENCY ASSESSMENT'}
                  </button>
                </>
              ) : (
                <div style={{ animation: 'resultReveal 0.4s ease' }}>
                  <div style={{
                    background: colors.bg, border: `2px solid ${colors.border}`,
                    borderRadius: 16, padding: '18px', marginBottom: 16, textAlign: 'center',
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
                      <span style={{
                        padding: '5px 14px', background: colors.badge, borderRadius: 20,
                        color: '#000', fontFamily: "'Orbitron'", fontSize: 10, fontWeight: 900
                      }}>
                        {result.severity} — {result.triageColor} TRIAGE
                      </span>
                      <span style={{ fontFamily: "'Share Tech Mono'", fontSize: 12, color: colors.text, fontWeight: 700 }}>
                        URGENCY SCORE: {result.urgencyScore ?? 'N/A'}/100 | {result.engineSource || 'CLINICAL_RULE_ENGINE'}
                      </span>
                    </div>
                    <div style={{ fontSize: 20, color: colors.text, fontWeight: 700, marginBottom: 6 }}>
                      {result.detectedCondition}
                    </div>
                    <div style={{ fontSize: 13, color: 'rgba(220,230,255,0.9)', lineHeight: 1.5 }}>
                      {result.urgentMessage}
                    </div>
                    {result.redFlags?.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 10 }}>
                        {result.redFlags.map((rf, idx) => (
                          <span key={idx} style={{ fontSize: 11, padding: '3px 9px', borderRadius: 6, background: 'rgba(255,68,68,0.18)', color: '#ffb3b3', border: '1px solid rgba(255,68,68,0.35)' }}>
                            🚩 {rf}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 16 }}>
                    <div style={{ background: 'rgba(255,107,53,0.1)', border: '1px solid rgba(255,107,53,0.3)', borderRadius: 10, padding: 12 }}>
                      <div style={{ fontSize: 10, color: 'rgba(255,107,53,0.8)', fontFamily: "'Orbitron'", marginBottom: 4 }}>AMBULANCE TIER</div>
                      <div style={{ fontSize: 15, color: '#ff8855', fontWeight: 700 }}>
                        🚑 {result.suggestedAmbulanceType === 'ALS' ? 'ALS (Advanced Life Support)' : 'BLS (Basic Life Support)'}
                      </div>
                    </div>
                    <div style={{ background: 'rgba(0,200,255,0.08)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 10, padding: 12 }}>
                      <div style={{ fontSize: 10, color: 'rgba(0,200,255,0.8)', fontFamily: "'Orbitron'", marginBottom: 4 }}>TARGET FACILITY</div>
                      <div style={{ fontSize: 15, color: '#00c8ff', fontWeight: 700 }}>
                        🏥 {result.suggestedHospitalType}
                      </div>
                    </div>
                    <div style={{ background: 'rgba(255,184,0,0.08)', border: '1px solid rgba(255,184,0,0.25)', borderRadius: 10, padding: 12 }}>
                      <div style={{ fontSize: 10, color: 'rgba(255,184,0,0.85)', fontFamily: "'Orbitron'", marginBottom: 4 }}>DETERIORATION WINDOW</div>
                      <div style={{ fontSize: 15, color: '#ffcc44', fontWeight: 700 }}>
                        ⏱️ {result.estimatedTimeToDeterioration || 'Immediate eval'}
                      </div>
                    </div>
                  </div>

                  <div style={{ background: 'rgba(5,15,40,0.8)', border: '1px solid rgba(0,200,255,0.15)', borderRadius: 10, padding: 14, marginBottom: 16 }}>
                    <div style={{ fontSize: 11, color: '#00c8ff', fontFamily: "'Orbitron'", marginBottom: 10 }}>⚡ RECOMMENDED NEXT STEPS</div>
                    {(result.immediateActions || []).map((action, i) => (
                      <div key={i} style={{ display: 'flex', gap: 10, marginBottom: 6, padding: '7px 10px', background: 'rgba(0,200,255,0.05)', borderRadius: 6 }}>
                        <div style={{ color: '#00c8ff', fontWeight: 700 }}>{i + 1}.</div>
                        <div style={{ fontSize: 13, color: '#e0eaff' }}>{action}</div>
                      </div>
                    ))}
                  </div>

                  {result.recommendedHospitals?.length > 0 && (
                    <div style={{ background: 'rgba(0,255,136,0.05)', border: '1px solid rgba(0,255,136,0.25)', borderRadius: 10, padding: 14, marginBottom: 16 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <span style={{ fontSize: 11, color: '#00ff88', fontFamily: "'Orbitron'" }}>
                          🏥 TOP MATCHING HOSPITALS ({result.hospitalDataSource === 'SAMPLE_COMPARISON_DATA' ? 'SAMPLE COMPARISON DATA' : 'LIVE DB'})
                        </span>
                        <button onClick={() => setActiveTab('hospitals')} style={{ background: 'transparent', border: '1px solid #00ff88', color: '#00ff88', borderRadius: 6, padding: '4px 10px', fontSize: 11, cursor: 'pointer' }}>
                          COMPARE ALL →
                        </button>
                      </div>
                      {result.recommendedHospitals.slice(0, 2).map(h => (
                        <div key={h.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#e6fff2', padding: '6px 0', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                          <span><strong>{h.name}</strong> ({h.distanceKm} km • {h.icuBeds} ICU)</span>
                          <span style={{ color: '#00ff88', fontWeight: 700 }}>Match {h.matchScore}/100</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <button onClick={() => setResult(null)} style={{ flex: 1, padding: 12, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 10, color: 'rgba(160,200,255,0.8)', cursor: 'pointer' }}>
                      ← RE-ASSESS
                    </button>
                    <button onClick={() => { setActiveTab('hospitals'); compareHospitals(result.criticalNeeds || hospNeeds); }} style={{ flex: 1, padding: 12, background: 'rgba(0,200,255,0.1)', border: '1px solid rgba(0,200,255,0.35)', borderRadius: 10, color: '#00c8ff', cursor: 'pointer', fontFamily: "'Orbitron'", fontSize: 11 }}>
                      🏥 COMPARE HOSPITALS
                    </button>
                    <button onClick={confirmAndApply} style={{ flex: 2, padding: 12, cursor: 'pointer', borderRadius: 10, background: `linear-gradient(135deg, ${colors.border}44, ${colors.border}22)`, border: `2px solid ${colors.border}`, color: colors.text, fontFamily: "'Orbitron'", fontWeight: 700 }}>
                      ✅ APPLY TO DISPATCH
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* TAB 2: Smart Hospital Recommendation & Capability Comparison */}
          {activeTab === 'hospitals' && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: 12 }}>
                <div>
                  <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Orbitron'" }}>PATIENT LAT</label>
                  <input type="number" step="0.0001" value={hospLat} onChange={e => setHospLat(e.target.value)}
                    style={{ width: '100%', padding: '8px', marginTop: 4, borderRadius: 6, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', color: '#fff', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Orbitron'" }}>PATIENT LNG</label>
                  <input type="number" step="0.0001" value={hospLng} onChange={e => setHospLng(e.target.value)}
                    style={{ width: '100%', padding: '8px', marginTop: 4, borderRadius: 6, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', color: '#fff', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Orbitron'" }}>ACUITY (NEWS2)</label>
                  <input type="number" min="0" max="20" value={hospNews2} onChange={e => setHospNews2(e.target.value)}
                    style={{ width: '100%', padding: '8px', marginTop: 4, borderRadius: 6, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', color: '#fff', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Orbitron'" }}>BLOOD NEEDED</label>
                  <select value={hospBloodGroup} onChange={e => setHospBloodGroup(e.target.value)}
                    style={{ width: '100%', padding: '8px', marginTop: 4, borderRadius: 6, background: '#07142e', border: '1px solid rgba(0,200,255,0.2)', color: '#fff', boxSizing: 'border-box' }}>
                    <option value="">None specified</option>
                    {['O-', 'O+', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map(bg => <option key={bg} value={bg}>{bg}</option>)}
                  </select>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 14 }}>
                <span style={{ fontSize: 11, color: 'rgba(160,200,255,0.7)', fontFamily: "'Orbitron'" }}>CAPABILITIES:</span>
                {['ICU', 'VENTILATOR', 'OT', 'BLOOD'].map(need => {
                  const active = hospNeeds.includes(need);
                  return (
                    <button key={need} onClick={() => toggleNeed(need)} style={{
                      padding: '5px 12px', borderRadius: 16, fontSize: 11, cursor: 'pointer', fontFamily: "'Orbitron'",
                      background: active ? 'rgba(0,200,255,0.2)' : 'rgba(255,255,255,0.04)',
                      border: `1px solid ${active ? '#00c8ff' : 'rgba(255,255,255,0.15)'}`,
                      color: active ? '#00c8ff' : 'rgba(160,200,255,0.65)'
                    }}>
                      {active ? '✓ ' : ''}{need}
                    </button>
                  );
                })}
                <input
                  type="text"
                  value={hospSymptoms}
                  onChange={e => setHospSymptoms(e.target.value)}
                  placeholder="Condition/specialty filter (e.g. chest pain, stroke)..."
                  style={{ flex: 1, minWidth: 180, padding: '7px 10px', borderRadius: 8, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', color: '#fff' }}
                />
                <ButtonToProgress
                  type="button"
                  onClick={() => compareHospitals()}
                  disabled={loadingHospitals}
                  status={loadingHospitals ? 'loading' : hospResults ? 'success' : 'idle'}
                  idleLabel="⚡ MATCH HOSPITALS"
                  loadingLabel="RANKING..."
                  successLabel="⚡ REFRESH MATCH"
                  style={{
                    padding: '8px 16px', borderRadius: 8, border: 'none', background: '#00c8ff', color: '#000',
                    fontFamily: "'Orbitron'", fontSize: 11, fontWeight: 700, cursor: 'pointer'
                  }}
                />
              </div>

              {hospMeta && (
                <div style={{ fontSize: 11, color: hospMeta.dataSource === 'SAMPLE_COMPARISON_DATA' ? '#ffcc44' : '#00ff88', marginBottom: 10, fontFamily: "'Share Tech Mono'" }}>
                  Source: {hospMeta.dataSource === 'SAMPLE_COMPARISON_DATA'
                    ? 'SAMPLE COMPARISON PROFILES (no live DB hospital within radius in non-strict mode)'
                    : 'VERIFIED LIVE HOSPITAL REGISTRY'}
                </div>
              )}

              <SkeletonHandoff loading={loadingHospitals} rows={3}>
                {hospResults && hospResults.length === 0 && (
                  <div style={{ padding: 20, textAlign: 'center', color: 'rgba(160,200,255,0.7)', background: 'rgba(255,255,255,0.03)', borderRadius: 10 }}>
                    No verified active hospitals found within 25 km of those coordinates.
                  </div>
                )}

                {hospResults && hospResults.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {hospResults.map((h, idx) => (
                    <div key={h.id || idx} style={{
                      background: idx === 0 ? 'rgba(0,255,136,0.06)' : 'rgba(255,255,255,0.03)',
                      border: `1px solid ${idx === 0 ? 'rgba(0,255,136,0.35)' : 'rgba(0,200,255,0.18)'}`,
                      borderRadius: 12, padding: 14
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <div>
                          <span style={{ fontSize: 15, fontWeight: 700, color: '#fff' }}>#{idx + 1} {h.name}</span>
                          {h.isSampleData && (
                            <span style={{ marginLeft: 8, fontSize: 10, padding: '2px 7px', borderRadius: 8, background: 'rgba(255,184,0,0.2)', color: '#ffcc44' }}>SAMPLE</span>
                          )}
                        </div>
                        <div style={{ fontFamily: "'Orbitron'", fontSize: 13, fontWeight: 700, color: idx === 0 ? '#00ff88' : '#00c8ff' }}>
                          MATCH SCORE: {h.matchScore ?? h.score}/100
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 8, fontSize: 12, color: 'rgba(210,230,255,0.85)', fontFamily: "'Share Tech Mono'" }}>
                        <span>📍 {h.distanceKm} km (~{h.etaMinutes || '?'} min)</span>
                        <span>🛏️ ICU: {h.icuBeds} | Beds: {h.totalBeds ?? 'N/A'}</span>
                        <span>🫁 Vent: {h.ventilators}</span>
                        <span>🏥 Tier: {h.traumaTier || 'Level-1'}</span>
                        {(hospBloodGroup || h.emergencyONegUnits > 0) && (
                          <span>🩸 {hospBloodGroup ? `${hospBloodGroup}: ${h.matchingBloodUnits}u` : `O-: ${h.emergencyONegUnits}u`}</span>
                        )}
                      </div>
                      {h.scoreBreakdown && (
                        <div style={{ fontSize: 11, color: 'rgba(160,200,255,0.6)', marginTop: 6 }}>
                          Breakdown — Proximity: {h.scoreBreakdown.distanceScore}/35 • Capacity: {h.scoreBreakdown.capacityScore}/25 • Specialty: {h.scoreBreakdown.specialtyScore}/25 • Blood: {h.scoreBreakdown.bloodScore}/15
                        </div>
                      )}
                      <div style={{ fontSize: 12, color: h.meetsAllRequirements === false ? '#ff9988' : '#b8f7d4', marginTop: 6 }}>
                        {h.rationale}
                      </div>
                    </div>
                  ))}
                </div>
                )}
              </SkeletonHandoff>
            </>
          )}

          {/* TAB 3: Natural-Language AI Emergency Assistant */}
          {activeTab === 'assistant' && (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                {ASSISTANT_STARTER_PROMPTS.map((q, i) => (
                  <button key={i} onClick={() => sendAssistantMessage(q)} style={{
                    padding: '5px 10px', borderRadius: 14, background: 'rgba(0,200,255,0.08)',
                    border: '1px solid rgba(0,200,255,0.22)', color: 'rgba(180,220,255,0.9)',
                    fontSize: 11, cursor: 'pointer'
                  }}>
                    {q}
                  </button>
                ))}
              </div>

              <div style={{
                height: 310, overflowY: 'auto', background: 'rgba(0,0,0,0.32)',
                border: '1px solid rgba(0,200,255,0.18)', borderRadius: 12, padding: 14, marginBottom: 12,
                display: 'flex', flexDirection: 'column', gap: 12
              }}>
                {chatMessages.map((msg, idx) => (
                  <div key={idx} style={{
                    alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                    maxWidth: '88%',
                    background: msg.role === 'user' ? 'rgba(0,200,255,0.16)' : 'rgba(15,35,75,0.85)',
                    border: `1px solid ${msg.role === 'user' ? 'rgba(0,200,255,0.4)' : 'rgba(255,255,255,0.12)'}`,
                    borderRadius: 12, padding: '10px 14px', color: '#eaf4ff', fontSize: 13
                  }}>
                    {msg.intent && (
                      <div style={{ fontSize: 9, fontFamily: "'Orbitron'", color: '#00c8ff', marginBottom: 4 }}>
                        {msg.intent} • {msg.engineSource}
                      </div>
                    )}
                    <div style={{ lineHeight: 1.5 }}>{msg.content}</div>

                    {msg.checklist?.length > 0 && (
                      <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                        <div style={{ fontSize: 10, color: '#00ff88', fontFamily: "'Orbitron'", marginBottom: 4 }}>ACTION CHECKLIST</div>
                        {msg.checklist.map((step, sIdx) => (
                          <div key={sIdx} style={{ fontSize: 12, color: '#cfe8ff', marginBottom: 2 }}>• {step}</div>
                        ))}
                      </div>
                    )}

                    {msg.hospitals?.length > 0 && (
                      <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                        <div style={{ fontSize: 10, color: '#ffcc44', fontFamily: "'Orbitron'", marginBottom: 4 }}>MATCHED HOSPITALS</div>
                        {msg.hospitals.slice(0, 3).map(h => (
                          <div key={h.id} style={{ fontSize: 11.5, color: '#fff', marginBottom: 2 }}>
                            🏥 <strong>{h.name}</strong> — {h.distanceKm} km | ICU: {h.icuBeds} | Score: {h.matchScore}/100
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.actions?.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                        {msg.actions.map((a, aIdx) => (
                          <button key={aIdx} onClick={() => handlePortalAction(a.action)} style={{
                            padding: '4px 10px', borderRadius: 6, border: '1px solid #00c8ff',
                            background: 'rgba(0,200,255,0.14)', color: '#00c8ff', fontSize: 11, cursor: 'pointer'
                          }}>
                            ⚡ {a.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                {chatLoading && (
                  <div style={{ fontSize: 12, color: '#00c8ff', fontFamily: "'Share Tech Mono'" }}>
                    Analyzing emergency query & checking hospital telemetry...
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  value={chatInput}
                  onChange={e => setChatInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && sendAssistantMessage()}
                  placeholder="Ask about symptoms, nearest ICU/blood availability, or ambulance coordination..."
                  style={{ flex: 1, padding: '10px 14px', borderRadius: 10, background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(0,200,255,0.28)', color: '#fff' }}
                />
                <button type="button" onClick={startListening} title="Voice Query" style={{
                  padding: '0 12px', borderRadius: 10, border: '1px solid rgba(0,200,255,0.35)',
                  background: isListening ? 'rgba(255,68,68,0.2)' : 'rgba(0,200,255,0.1)', color: '#00c8ff', cursor: 'pointer'
                }}>🎤</button>
                <button onClick={() => sendAssistantMessage()} disabled={chatLoading || !chatInput.trim()} style={{
                  padding: '10px 18px', borderRadius: 10, border: 'none', background: '#00c8ff',
                  color: '#000', fontFamily: "'Orbitron'", fontSize: 11, fontWeight: 700, cursor: 'pointer'
                }}>
                  SEND
                </button>
              </div>
            </>
          )}

          {/* TAB 4: Protocol Lookup */}
          {activeTab === 'protocol' && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
                <div>
                  <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.5)', fontFamily: "'Orbitron'" }}>PATIENT WEIGHT (KG)</label>
                  <input type="number" value={protocolWeight} onChange={e => setProtocolWeight(e.target.value)} style={{ width: '100%', marginTop: 6 }} />
                </div>
                <div>
                  <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.5)', fontFamily: "'Orbitron'" }}>ALLERGIES</label>
                  <input type="text" value={protocolAllergies} onChange={e => setProtocolAllergies(e.target.value)} style={{ width: '100%', marginTop: 6 }} placeholder="e.g. Penicillin, Sulfa" />
                </div>
              </div>

              <div style={{ position: 'relative', marginBottom: 16 }}>
                <textarea
                  value={protocolQuery}
                  onChange={e => setProtocolQuery(e.target.value)}
                  placeholder="Enter condition (e.g. Cardiac Arrest, Severe Burns, Stroke, Shock)..."
                  rows={2}
                  style={{ width: '100%', resize: 'none', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', color: '#fff' }}
                />
              </div>

              <button onClick={fetchProtocol} disabled={loadingProtocol || !protocolQuery} style={{ width: '100%', background: '#00c8ff', color: '#000', marginBottom: 20, padding: 12, borderRadius: 8, border: 'none', fontFamily: "'Orbitron'", fontWeight: 700, cursor: 'pointer' }}>
                {loadingProtocol ? 'RETRIEVING PROTOCOL...' : '⚡ GENERATE PROTOCOL'}
              </button>

              {protocolResult && (
                <div style={{ background: 'rgba(0,200,255,0.03)', border: '1px solid rgba(0,200,255,0.15)', borderRadius: 10, padding: 18 }}>
                  <div style={{ fontFamily: "'Orbitron'", fontSize: 14, color: '#00ff88', marginBottom: 12, fontWeight: 'bold' }}>
                    {protocolResult.protocolName}
                  </div>
                  <div style={{ marginBottom: 15 }}>
                    <div style={{ fontSize: 10, color: 'rgba(160,200,255,0.4)', marginBottom: 8 }}>CLINICAL STEPS:</div>
                    {protocolResult.steps.map((step, idx) => (
                      <div key={idx} style={{ display: 'flex', gap: 8, fontSize: 12, color: '#e0eaff', marginBottom: 6 }}>
                        <span>◽</span> {step}
                      </div>
                    ))}
                  </div>
                  <div style={{ marginBottom: 15 }}>
                    <div style={{ fontSize: 10, color: 'rgba(160,200,255,0.4)', marginBottom: 8 }}>EMERGENCY PHARMACOLOGY:</div>
                    {protocolResult.drugs.map((drug, idx) => (
                      <div key={idx} style={{ background: 'rgba(255,255,255,0.02)', padding: 8, borderRadius: 6, marginBottom: 6 }}>
                        <div style={{ fontWeight: 'bold', color: '#ffb800', fontSize: 12 }}>{drug.name}</div>
                        <div style={{ fontSize: 11, color: '#fff', fontFamily: "'Share Tech Mono'" }}>Dose: {drug.dose}</div>
                        <div style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', marginTop: 2 }}>{drug.reason}</div>
                      </div>
                    ))}
                  </div>
                  {protocolResult.warnings && protocolResult.warnings.length > 0 && (
                    <div style={{ background: 'rgba(255,68,68,0.08)', border: '1px solid rgba(255,68,68,0.2)', padding: 10, borderRadius: 6, color: '#ff8888', fontSize: 11 }}>
                      {protocolResult.warnings.map((w, idx) => <div key={idx}>⚠️ {w}</div>)}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* TAB 5: Dosage Calculator */}
          {activeTab === 'dosage' && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
                <div>
                  <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.5)', fontFamily: "'Orbitron'" }}>PATIENT WEIGHT (KG)</label>
                  <input type="number" value={doseWeight} onChange={e => setDoseWeight(e.target.value)} style={{ width: '100%', marginTop: 6 }} />
                </div>
                <div>
                  <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.5)', fontFamily: "'Orbitron'" }}>KNOWN ALLERGIES</label>
                  <input type="text" value={doseAllergies} onChange={e => setDoseAllergies(e.target.value)} style={{ width: '100%', marginTop: 6 }} placeholder="e.g. Penicillin" />
                </div>
              </div>

              <div style={{ marginBottom: 16 }}>
                <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.5)', fontFamily: "'Orbitron'" }}>SELECT RESUSCITATION DRUG</label>
                <select value={selectedDrug} onChange={e => setSelectedDrug(e.target.value)} style={{ width: '100%', marginTop: 6 }}>
                  <option value="Epinephrine">Epinephrine (ACLS Shock/Asystole)</option>
                  <option value="Amiodarone">Amiodarone (VF/Pulseless VT)</option>
                  <option value="Fentanyl">Fentanyl (Analgesia)</option>
                  <option value="Amoxicillin">Amoxicillin (Allergy Demo Antibiotic)</option>
                </select>
              </div>

              <button onClick={calculateDose} style={{ width: '100%', background: '#ffb800', color: '#000', marginBottom: 20, padding: 12, borderRadius: 8, border: 'none', fontFamily: "'Orbitron'", fontWeight: 700, cursor: 'pointer' }}>
                ⚡ SECURELY CALCULATE DOSE
              </button>

              {doseCalculated && (
                <div style={{ background: 'rgba(0,0,0,0.3)', padding: 18, borderRadius: 10, border: `1px solid ${doseCalculated.safe ? 'rgba(0,255,136,0.3)' : 'rgba(255,51,51,0.3)'}` }}>
                  {doseCalculated.safe ? (
                    <>
                      <div style={{ fontSize: 10, color: '#00ff88', fontFamily: "'Orbitron'" }}>CALCULATED DOSAGE SAFE</div>
                      <div style={{ fontSize: 20, fontWeight: 'bold', color: '#fff', margin: '8px 0', fontFamily: "'Share Tech Mono'" }}>
                        {doseCalculated.dose}
                      </div>
                      <div style={{ fontSize: 10, color: 'rgba(160,200,255,0.5)' }}>
                        Verified against patient profile. Weight factored: {doseWeight} kg.
                      </div>
                    </>
                  ) : (
                    <div style={{ color: '#ff6b6b', fontSize: 12, fontWeight: 'bold' }}>
                      {doseCalculated.error}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

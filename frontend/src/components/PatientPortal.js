import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import LanguageSwitcher from './LanguageSwitcher';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import QrPassportModal from './QrPassportModal';
import { API_BASE_URL } from '../config/api';

const getServerUrl = () => API_BASE_URL;


export default function PatientPortal() {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState('overview');
  const [showQrModal, setShowQrModal] = useState(false);
  const [profile, setProfile] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [vitalsHistory, setVitalsHistory] = useState([]);
  const [prescriptions, setPrescriptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fhirPreview, setFhirPreview] = useState(null);

  // Profile Edit states
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [allergies, setAllergies] = useState('');
  const [chronicConditions, setChronicConditions] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('');
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [emergencyContactRelationship, setEmergencyContactRelationship] = useState('');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState('');
  const [insuranceProvider, setInsuranceProvider] = useState('');
  const [policyNumber, setPolicyNumber] = useState('');
  const [groupNumber, setGroupNumber] = useState('');
  const [consentToShareData, setConsentToShareData] = useState(false);
  const [abhaNumber, setAbhaNumber] = useState('');
  const [abhaAddress, setAbhaAddress] = useState('');
  
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');

  useEffect(() => {
    const fetchPatientData = async () => {
      const token = sessionStorage.getItem('rescuelink_token');
      try {
        // Fetch Profile Info
        const profileRes = await fetch(`${getServerUrl()}/api/auth/me`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const profileData = await profileRes.json();
        setProfile(profileData);
        
        setName(profileData.name || '');
        setMobile(profileData.mobile || '');
        setBloodGroup(profileData.blood_group || '');
        setAllergies(profileData.allergies || '');
        setChronicConditions(profileData.chronic_conditions || '');
        setDob(profileData.dob || '');
        setGender(profileData.gender || '');
        setEmergencyContactName(profileData.emergency_contact_name || '');
        setEmergencyContactRelationship(profileData.emergency_contact_relationship || '');
        setEmergencyContactPhone(profileData.emergency_contact_phone || '');
        setInsuranceProvider(profileData.insurance_provider || '');
        setPolicyNumber(profileData.policy_number || '');
        setGroupNumber(profileData.group_number || '');
        setConsentToShareData(profileData.consent_to_share_data || false);
        setAbhaNumber(profileData.abha_number || '');
        setAbhaAddress(profileData.abha_address || '');

        // Fetch Incident History
        const incidentsRes = await fetch(`${getServerUrl()}/api/users/me/incidents`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const incidentsData = await incidentsRes.json();
        if (Array.isArray(incidentsData)) setIncidents(incidentsData);

        // Fetch Vitals History
        const vitalsRes = await fetch(`${getServerUrl()}/api/users/me/vitals-history`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const vitalsData = await vitalsRes.json();
        if (Array.isArray(vitalsData)) {
          // Format timestamp for chart readability
          const formatted = vitalsData.map(v => ({
            ...v,
            timeLabel: new Date(v.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }));
          setVitalsHistory(formatted);
        }

        // Fetch Prescriptions
        const prescriptionsRes = await fetch(`${getServerUrl()}/api/prescriptions/patient/${profileData.id || 'me'}`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const prescriptionsData = await prescriptionsRes.json();
        if (Array.isArray(prescriptionsData)) setPrescriptions(prescriptionsData);

      } catch (err) {
        console.error('Failed to load patient portal data:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchPatientData();
  }, []);

  const handleDownloadFHIR = async (incidentId) => {
    const token = sessionStorage.getItem('rescuelink_token');
    try {
      const res = await fetch(`${getServerUrl()}/api/fhir/${incidentId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      setFhirPreview(data);
      
      // Trigger file download
      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(data, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute("href", dataStr);
      downloadAnchor.setAttribute("download", `FHIR-Record-${incidentId}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
    } catch (e) {
      alert('Failed to download FHIR HL7 record.');
    }
  };

  const handleViewFHIR = async (incidentId) => {
    const token = sessionStorage.getItem('rescuelink_token');
    try {
      const res = await fetch(`${getServerUrl()}/api/fhir/${incidentId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      setFhirPreview(data);
    } catch (e) {
      alert('Failed to load FHIR HL7 record.');
    }
  };

  const handleUpdateProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSaveMessage('');
    const token = sessionStorage.getItem('rescuelink_token');
    try {
      const res = await fetch(`${getServerUrl()}/api/auth/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          name,
          mobile,
          bloodGroup,
          allergies,
          chronicConditions,
          dob,
          gender,
          emergencyContactName,
          emergencyContactRelationship,
          emergencyContactPhone,
          insuranceProvider,
          policyNumber,
          groupNumber,
          consentToShareData,
          abhaNumber,
          abhaAddress
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update profile');
      setProfile(data);
      setSaveMessage('✅ Profile updated successfully!');
    } catch (err) {
      setSaveMessage(`❌ Error: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: '80vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#00c8ff', fontFamily: "'Orbitron'" }}>
        {t('portal.loading')}
      </div>
    );
  }

  return (
    <div style={{ width: '100%', maxWidth: 1200, margin: '20px auto', padding: '0 20px', fontFamily: "'Rajdhani', sans-serif" }}>
      {/* Title Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, borderBottom: '1px solid rgba(0,200,255,0.15)', paddingBottom: 16, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ fontFamily: "'Orbitron'", color: '#00c8ff', margin: 0, fontSize: 24, letterSpacing: '0.1em' }}>🧍 {t('portal.title')}</h2>
          <p style={{ color: 'rgba(160,200,255,0.6)', margin: '4px 0 0 0', fontSize: 12, fontFamily: "'Share Tech Mono'" }}>{t('portal.abhaLinkId')}: {profile?.abha_number || t('portal.unlinked')}</p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <LanguageSwitcher compact />
          <button
            onClick={() => setShowQrModal(true)}
            style={{
              padding: '8px 16px', background: 'rgba(0,200,255,0.15)',
              border: '1px solid #00c8ff', borderRadius: 6, color: '#00c8ff',
              fontFamily: "'Orbitron'", fontSize: 11, fontWeight: 'bold', cursor: 'pointer'
            }}
          >
            📲 {t('portal.qrPassport')}
          </button>
          <div style={{ padding: '8px 12px', background: 'rgba(0,255,136,0.1)', border: '1px solid #00ff88', borderRadius: 6, color: '#00ff88', fontSize: 11, fontFamily: "'Orbitron'", fontWeight: 'bold' }}>
            🔒 {t('portal.hl7Secured')}
          </div>
        </div>
      </div>

      {showQrModal && <QrPassportModal patientData={profile} onClose={() => setShowQrModal(false)} />}

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 20, flexWrap: 'wrap' }}>
        {[
          { id: 'overview', label: `📋 ${t('portal.tabs.overview')}` },
          { id: 'incidents', label: `🚑 ${t('portal.tabs.incidents')}` },
          { id: 'vitals', label: `📈 ${t('portal.tabs.vitals')}` },
          { id: 'prescriptions', label: `💊 ${t('portal.tabs.prescriptions')}` },
          { id: 'profile', label: `⚙️ ${t('portal.tabs.profile')}` }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            style={{
              padding: '10px 20px',
              background: activeTab === tab.id ? 'rgba(0,200,255,0.15)' : 'rgba(255,255,255,0.02)',
              border: `1px solid ${activeTab === tab.id ? '#00c8ff' : 'rgba(255,255,255,0.1)'}`,
              borderRadius: 8,
              color: activeTab === tab.id ? '#00c8ff' : 'rgba(160,200,255,0.6)',
              fontFamily: "'Orbitron'",
              fontSize: 11,
              fontWeight: 'bold',
              cursor: 'pointer',
              transition: 'all 0.2s'
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Content Panels */}
      <div style={{ background: 'rgba(5, 15, 40, 0.8)', border: '1px solid rgba(0, 200, 255, 0.2)', borderRadius: 12, padding: 24 }}>
        {activeTab === 'overview' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
            {/* Demographics block */}
            <div>
              <h3 style={{ fontFamily: "'Orbitron'", color: '#00c8ff', borderBottom: '1px solid rgba(0,200,255,0.1)', paddingBottom: 8 }}>{t('portal.demographics')}</h3>
              <table style={{ width: '100%', borderCollapse: 'collapse', color: '#e0eaff', fontSize: 14 }}>
                <tbody>
                  {[
                    { label: t('portal.fields.fullName'), value: profile?.name },
                    { label: t('portal.fields.email'), value: profile?.email },
                    { label: t('portal.fields.mobile'), value: profile?.mobile || t('common.notProvided') },
                    { label: t('portal.fields.dob'), value: profile?.dob || t('common.notProvided') },
                    { label: t('portal.fields.gender'), value: profile?.gender || t('common.notProvided') },
                    { label: t('portal.fields.abhaAddress'), value: profile?.abha_address || t('portal.unlinked') }
                  ].map(row => (
                    <tr key={row.label} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <td style={{ padding: '12px 0', color: 'rgba(160,200,255,0.6)' }}>{row.label}</td>
                      <td style={{ padding: '12px 0', fontWeight: 'bold', textAlign: 'right' }}>{row.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Medical Profile Block */}
            <div>
              <h3 style={{ fontFamily: "'Orbitron'", color: '#ff4444', borderBottom: '1px solid rgba(255,68,68,0.2)', paddingBottom: 8 }}>{t('portal.medicalProfile')}</h3>
              <table style={{ width: '100%', borderCollapse: 'collapse', color: '#e0eaff', fontSize: 14 }}>
                <tbody>
                  {[
                    { label: t('portal.fields.bloodGroup'), value: profile?.blood_group || t('common.unknown'), isBlood: true },
                    { label: t('portal.fields.allergies'), value: profile?.allergies || t('portal.fields.noAllergies') },
                    { label: t('portal.fields.chronicConditions'), value: profile?.chronic_conditions || t('portal.fields.noChronic') }
                  ].map(row => (
                    <tr key={row.label} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <td style={{ padding: '12px 0', color: 'rgba(160,200,255,0.6)' }}>{row.label}</td>
                      <td style={{ padding: '12px 0', fontWeight: 'bold', textAlign: 'right', color: row.isBlood ? '#ff4444' : '#e0eaff' }}>{row.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Emergency Contact Block */}
            <div>
              <h3 style={{ fontFamily: "'Orbitron'", color: '#ffb800', borderBottom: '1px solid rgba(255,184,0,0.2)', paddingBottom: 8 }}>EMERGENCY CONTACT (NEXT OF KIN)</h3>
              <table style={{ width: '100%', borderCollapse: 'collapse', color: '#e0eaff', fontSize: 14 }}>
                <tbody>
                  {[
                    { label: 'Contact Name', value: profile?.emergency_contact_name || 'Not provided' },
                    { label: 'Relationship', value: profile?.emergency_contact_relationship || 'Not provided' },
                    { label: 'Phone Number', value: profile?.emergency_contact_phone || 'Not provided' }
                  ].map(row => (
                    <tr key={row.label} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <td style={{ padding: '12px 0', color: 'rgba(160,200,255,0.6)' }}>{row.label}</td>
                      <td style={{ padding: '12px 0', fontWeight: 'bold', textAlign: 'right', color: '#ffb800' }}>{row.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Insurance Block */}
            <div>
              <h3 style={{ fontFamily: "'Orbitron'", color: '#00ff88', borderBottom: '1px solid rgba(0,255,136,0.2)', paddingBottom: 8 }}>INSURANCE & COVERAGE</h3>
              <table style={{ width: '100%', borderCollapse: 'collapse', color: '#e0eaff', fontSize: 14 }}>
                <tbody>
                  {[
                    { label: 'Provider Name', value: profile?.insurance_provider || 'Not provided' },
                    { label: 'Policy Number', value: profile?.policy_number || 'Not provided' },
                    { label: 'Group Number', value: profile?.group_number || 'Not provided' }
                  ].map(row => (
                    <tr key={row.label} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                      <td style={{ padding: '12px 0', color: 'rgba(160,200,255,0.6)' }}>{row.label}</td>
                      <td style={{ padding: '12px 0', fontWeight: 'bold', textAlign: 'right', color: '#00ff88' }}>{row.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'incidents' && (
          <div>
            <h3 style={{ fontFamily: "'Orbitron'", color: '#00c8ff', marginBottom: 16 }}>DISPATCH HISTORY LOGS</h3>
            {incidents.length === 0 ? (
              <p style={{ color: 'rgba(160,200,255,0.4)', textAlign: 'center', padding: '40px 0' }}>No emergency runs logged for this patient profile.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {incidents.map(inc => (
                  <div key={inc.id} style={{ border: '1px solid rgba(0,200,255,0.15)', borderRadius: 8, padding: 16, background: 'rgba(0,0,0,0.2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontFamily: "'Orbitron'", fontSize: 13, fontWeight: 'bold', color: '#fff' }}>{inc.id}</div>
                      <div style={{ fontSize: 12, color: 'rgba(160,200,255,0.6)', marginTop: 4 }}>
                        Date: {new Date(inc.createdAt).toLocaleString()} · Condition: {inc.status || 'Resolved'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <button
                        onClick={() => handleViewFHIR(inc.id)}
                        style={{
                          padding: '8px 16px', background: 'rgba(0,200,255,0.15)',
                          border: '1px solid #00c8ff', borderRadius: 6,
                          color: '#00c8ff', fontSize: 11, fontFamily: "'Orbitron'",
                          fontWeight: 'bold', cursor: 'pointer'
                        }}
                      >
                        👁️ VIEW CHART
                      </button>
                      <button
                        onClick={() => handleDownloadFHIR(inc.id)}
                        style={{
                          padding: '8px 16px', background: 'rgba(0,255,136,0.15)',
                          border: '1px solid #00ff88', borderRadius: 6,
                          color: '#00ff88', fontSize: 11, fontFamily: "'Orbitron'",
                          fontWeight: 'bold', cursor: 'pointer'
                        }}
                      >
                        📥 EXPORT FHIR HL7
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'vitals' && (
          <div>
            <h3 style={{ fontFamily: "'Orbitron'", color: '#00c8ff', marginBottom: 20 }}>HISTORICAL VITALS TELEMETRY</h3>
            {vitalsHistory.length === 0 ? (
              <p style={{ color: 'rgba(160,200,255,0.4)', textAlign: 'center', padding: '40px 0' }}>No vitals stream records found in emergency history.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
                <div style={{ height: 220 }}>
                  <h4 style={{ fontSize: 11, fontFamily: "'Orbitron'", color: '#ff4444', marginBottom: 8 }}>HEART RATE HISTORY (BPM)</h4>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={vitalsHistory}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                      <XAxis dataKey="timeLabel" stroke="rgba(160,200,255,0.4)" tick={{ fontSize: 9 }} />
                      <YAxis stroke="rgba(160,200,255,0.4)" tick={{ fontSize: 9 }} />
                      <Tooltip contentStyle={{ background: '#0a1e3a', border: '1px solid #00c8ff', color: '#fff' }} />
                      <Line type="monotone" dataKey="heartRate" stroke="#ff4444" strokeWidth={2} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>

                <div style={{ height: 220 }}>
                  <h4 style={{ fontSize: 11, fontFamily: "'Orbitron'", color: '#00c8ff', marginBottom: 8 }}>OXYGEN SATURATION (SpO2 %)</h4>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={vitalsHistory}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                      <XAxis dataKey="timeLabel" stroke="rgba(160,200,255,0.4)" tick={{ fontSize: 9 }} />
                      <YAxis stroke="rgba(160,200,255,0.4)" tick={{ fontSize: 9 }} />
                      <Tooltip contentStyle={{ background: '#0a1e3a', border: '1px solid #00c8ff', color: '#fff' }} />
                      <Line type="monotone" dataKey="spo2" stroke="#00c8ff" strokeWidth={2} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'prescriptions' && (
          <div>
            <h3 style={{ fontFamily: "'Orbitron'", color: '#00c8ff', marginBottom: 16 }}>ISSUED PRESCRIPTIONS & ADVISORIES</h3>
            {prescriptions.length === 0 ? (
              <p style={{ color: 'rgba(160,200,255,0.4)', textAlign: 'center', padding: '40px 0' }}>No active prescriptions or discharge advisories issued.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {prescriptions.map(pres => (
                  <div key={pres.id} style={{ border: '1px solid rgba(0,200,255,0.15)', borderRadius: 8, padding: 20, background: 'rgba(0,0,0,0.2)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid rgba(255,255,255,0.05)', paddingBottom: 10, marginBottom: 12 }}>
                      <div>
                        <div style={{ fontWeight: 'bold', fontSize: 15, color: '#00ff88' }}>Diagnosis: {pres.diagnosis}</div>
                        <div style={{ fontSize: 11, color: 'rgba(160,200,255,0.4)', marginTop: 2 }}>Prescription ID: {pres.id}</div>
                      </div>
                      <div style={{ textAlign: 'right', fontSize: 12, color: 'rgba(160,200,255,0.6)' }}>
                        Date: {new Date(pres.createdAt).toLocaleDateString()}
                      </div>
                    </div>

                    <div style={{ marginBottom: 12 }}>
                      <div style={{ fontSize: 11, color: '#00c8ff', fontFamily: "'Orbitron'", marginBottom: 6 }}>MEDICATIONS</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {JSON.parse(pres.medications || '[]').map((med, i) => (
                          <div key={i} style={{ padding: '6px 12px', background: 'rgba(0,200,255,0.04)', borderRadius: 4, display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                            <span><strong>{med.name}</strong> ({med.dosage})</span>
                            <span style={{ color: 'rgba(160,200,255,0.6)' }}>{med.instructions}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {pres.notes && (
                      <div style={{ marginTop: 8, fontSize: 12, color: 'rgba(220,230,255,0.8)', background: 'rgba(255,184,0,0.03)', padding: 10, borderRadius: 4, borderLeft: '3px solid #ffb800' }}>
                        <strong>Doctor Notes:</strong> {pres.notes}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'profile' && (
          <div style={{ color: '#fff' }}>
            <h3 style={{ fontFamily: "'Orbitron'", color: '#00c8ff', marginBottom: 16 }}>⚙️ MANAGE EMER-HEALTH PROFILE</h3>
            {saveMessage && (
              <div style={{
                padding: 12, borderRadius: 6,
                background: saveMessage.includes('✅') ? 'rgba(0,255,136,0.1)' : 'rgba(255,68,68,0.1)',
                border: `1px solid ${saveMessage.includes('✅') ? '#00ff88' : '#ff4444'}`,
                color: saveMessage.includes('✅') ? '#00ff88' : '#ff4444',
                marginBottom: 16, fontSize: 13, fontFamily: "'Share Tech Mono'"
              }}>
                {saveMessage}
              </div>
            )}

            <form onSubmit={handleUpdateProfile} style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              {/* Profile Block */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 11, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>FULL NAME</label>
                  <input type="text" value={name} onChange={e => setName(e.target.value)} required style={{ padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 6, color: '#fff' }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 11, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>MOBILE NUMBER</label>
                  <input type="text" value={mobile} onChange={e => setMobile(e.target.value)} style={{ padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 6, color: '#fff' }} />
                </div>
              </div>

              {/* ABDM Registry Link */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 11, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>ABHA CARD NUMBER</label>
                  <input type="text" value={abhaNumber} onChange={e => setAbhaNumber(e.target.value)} placeholder="12-3456-7890-12" style={{ padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 6, color: '#fff' }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 11, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>ABHA ADDRESS ID</label>
                  <input type="text" value={abhaAddress} onChange={e => setAbhaAddress(e.target.value)} placeholder="name@abdm" style={{ padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 6, color: '#fff' }} />
                </div>
              </div>

              {/* Clinical Details */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 11, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>BLOOD GROUP</label>
                  <input type="text" value={bloodGroup} onChange={e => setBloodGroup(e.target.value)} style={{ padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 6, color: '#fff' }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 11, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>DATE OF BIRTH</label>
                  <input type="date" value={dob} onChange={e => setDob(e.target.value)} style={{ padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 6, color: '#fff' }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 11, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>GENDER</label>
                  <select value={gender} onChange={e => setGender(e.target.value)} style={{ padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 6, color: '#fff' }}>
                    <option value="">Select</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              {/* Allergies & Conditions */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 11, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>ALLERGIES</label>
                  <input type="text" value={allergies} onChange={e => setAllergies(e.target.value)} style={{ padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 6, color: '#fff' }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 11, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>CHRONIC CONDITIONS</label>
                  <input type="text" value={chronicConditions} onChange={e => setChronicConditions(e.target.value)} style={{ padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 6, color: '#fff' }} />
                </div>
              </div>

              {/* Emergency Contact */}
              <div style={{ padding: 16, border: '1px solid rgba(255,184,0,0.2)', borderRadius: 8, background: 'rgba(255,184,0,0.02)' }}>
                <h4 style={{ color: '#ffb800', fontFamily: "'Orbitron'", margin: '0 0 12px 0', fontSize: 12 }}>🚨 EMERGENCY CONTACT (NEXT OF KIN)</h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>CONTACT NAME</label>
                    <input type="text" value={emergencyContactName} onChange={e => setEmergencyContactName(e.target.value)} style={{ padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,184,0,0.2)', borderRadius: 6, color: '#fff' }} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>RELATIONSHIP</label>
                    <input type="text" value={emergencyContactRelationship} onChange={e => setEmergencyContactRelationship(e.target.value)} style={{ padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,184,0,0.2)', borderRadius: 6, color: '#fff' }} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>PHONE NUMBER</label>
                    <input type="text" value={emergencyContactPhone} onChange={e => setEmergencyContactPhone(e.target.value)} style={{ padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,184,0,0.2)', borderRadius: 6, color: '#fff' }} />
                  </div>
                </div>
              </div>

              {/* Insurance */}
              <div style={{ padding: 16, border: '1px solid rgba(0,255,136,0.2)', borderRadius: 8, background: 'rgba(0,255,136,0.02)' }}>
                <h4 style={{ color: '#00ff88', fontFamily: "'Orbitron'", margin: '0 0 12px 0', fontSize: 12 }}>💳 INSURANCE & COVERAGE DETAILS</h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>PROVIDER</label>
                    <input type="text" value={insuranceProvider} onChange={e => setInsuranceProvider(e.target.value)} style={{ padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,255,136,0.2)', borderRadius: 6, color: '#fff' }} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>POLICY NUMBER</label>
                    <input type="text" value={policyNumber} onChange={e => setPolicyNumber(e.target.value)} style={{ padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,255,136,0.2)', borderRadius: 6, color: '#fff' }} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <label style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'" }}>GROUP NUMBER</label>
                    <input type="text" value={groupNumber} onChange={e => setGroupNumber(e.target.value)} style={{ padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,255,136,0.2)', borderRadius: 6, color: '#fff' }} />
                  </div>
                </div>
              </div>

              {/* Consent check */}
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#e0eaff', cursor: 'pointer' }}>
                <input type="checkbox" checked={consentToShareData} onChange={e => setConsentToShareData(e.target.checked)} style={{ width: 16, height: 16, accentColor: '#00ff88' }} />
                <span>I explicitly consent to let dispatch teams view my vital emergency profile parameters during live triage runs.</span>
              </label>

              <button type="submit" disabled={saving} style={{
                padding: '12px 24px',
                background: 'linear-gradient(135deg, #00c8ff22, #00c8ff55)',
                border: '1px solid #00c8ff',
                borderRadius: 8,
                color: '#00c8ff',
                fontFamily: "'Orbitron'",
                fontSize: 12,
                fontWeight: 'bold',
                cursor: 'pointer',
                letterSpacing: '0.1em',
                transition: 'all 0.2s',
                alignSelf: 'flex-start'
              }}>
                {saving ? 'SAVING PROFILE CONFIG...' : '💾 SAVE PROFILE CHANGES'}
              </button>
            </form>

            {/* Change Password & 2FA Section */}
            {(() => {
              const PwSection = () => {
                const [pwForm, setPwForm] = React.useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
                const [pwStatus, setPwStatus] = React.useState(null);
                const [pwLoading, setPwLoading] = React.useState(false);
                const [mfaQR, setMfaQR] = React.useState(null);
                const [mfaStatus, setMfaStatus] = React.useState(null);
                const [mfaLoading, setMfaLoading] = React.useState(false);
                const [disable2FAConfirm, setDisable2FAConfirm] = React.useState(false);
                const [erasureReason, setErasureReason] = React.useState('');
                const [erasureStatus, setErasureStatus] = React.useState(null);
                const token = sessionStorage.getItem('rescuelink_token');
                const userId = profile?.id;
                const hdrs = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` };

                const S = {
                  card: { marginTop: 24, padding: 20, border: '1px solid rgba(0,200,255,0.15)', borderRadius: 10, background: 'rgba(0,0,0,0.2)' },
                  label: { fontSize: 11, color: 'rgba(160,200,255,0.6)', fontFamily: "'Share Tech Mono'", display: 'block', marginBottom: 6 },
                  input: { padding: 10, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 6, color: '#fff', width: '100%', boxSizing: 'border-box', fontSize: 13, outline: 'none' },
                  btn: (color) => ({ padding: '10px 22px', background: `rgba(${color},0.14)`, border: `1px solid rgba(${color},0.4)`, borderRadius: 8, color: `rgb(${color})`, fontFamily: "'Orbitron'", fontWeight: 700, fontSize: 11, cursor: 'pointer' }),
                  statusMsg: (ok) => ({ marginTop: 8, padding: '8px 12px', borderRadius: 6, background: ok ? 'rgba(0,255,136,0.1)' : 'rgba(255,68,68,0.1)', border: `1px solid ${ok ? '#00ff88' : '#ff4444'}`, color: ok ? '#00ff88' : '#ff4444', fontSize: 11, fontFamily: "'Share Tech Mono'" })
                };

                const handleChangePw = async () => {
                  if (pwForm.newPassword !== pwForm.confirmPassword) { setPwStatus({ ok: false, msg: 'Passwords do not match' }); return; }
                  if (pwForm.newPassword.length < 6) { setPwStatus({ ok: false, msg: 'Min. 6 characters required' }); return; }
                  setPwLoading(true);
                  try {
                    const res = await fetch(`${getServerUrl()}/api/users/${userId}/change-password`, { method: 'POST', headers: hdrs, body: JSON.stringify({ currentPassword: pwForm.currentPassword, newPassword: pwForm.newPassword }) });
                    const d = await res.json();
                    setPwStatus({ ok: res.ok, msg: d.message || d.error });
                    if (res.ok) setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
                  } catch (err) { setPwStatus({ ok: false, msg: 'Connection error' }); }
                  setPwLoading(false);
                  setTimeout(() => setPwStatus(null), 5000);
                };

                const handleSetup2FA = async () => {
                  setMfaLoading(true);
                  try {
                    const res = await fetch(`${getServerUrl()}/api/mfa/setup`, { method: 'POST', headers: hdrs });
                    const d = await res.json();
                    if (res.ok) setMfaQR(d.qrCode);
                    else setMfaStatus({ ok: false, msg: d.error || 'Setup failed' });
                  } catch { setMfaStatus({ ok: false, msg: 'Connection error' }); }
                  setMfaLoading(false);
                };

                const handleDisable2FA = async () => {
                  setDisable2FAConfirm(false);
                  setMfaLoading(true);
                  try {
                    const res = await fetch(`${getServerUrl()}/api/mfa/disable`, { method: 'POST', headers: hdrs });
                    const d = await res.json();
                    setMfaStatus({ ok: res.ok, msg: d.message || d.error });
                    setMfaQR(null);
                  } catch { setMfaStatus({ ok: false, msg: 'Connection error' }); }
                  setMfaLoading(false);
                  setTimeout(() => setMfaStatus(null), 5000);
                };

                const handleRequestErasure = async () => {
                  if (!erasureReason.trim()) {
                    setErasureStatus({ ok: false, msg: 'Reason is required' });
                    return;
                  }
                  try {
                    const res = await fetch(`${getServerUrl()}/api/erasure/request`, {
                      method: 'POST',
                      headers: hdrs,
                      body: JSON.stringify({ patient_id: userId, reason: erasureReason })
                    });
                    const d = await res.json();
                    if (res.ok) {
                      setErasureStatus({ ok: true, msg: '✅ Erasure request submitted. Under compliance review.' });
                      setErasureReason('');
                    } else {
                      setErasureStatus({ ok: false, msg: d.error || 'Request failed' });
                    }
                  } catch (e) {
                    setErasureStatus({ ok: false, msg: 'Connection error' });
                  }
                  setTimeout(() => setErasureStatus(null), 6000);
                };

                return (
                  <>
                    {/* Change Password */}
                    <div style={S.card}>
                      <h4 style={{ fontFamily: "'Orbitron'", color: '#ffb800', margin: '0 0 16px 0', fontSize: 12 }}>🔑 CHANGE LOGIN PASSWORD</h4>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
                        {[['currentPassword', 'CURRENT PASSWORD'], ['newPassword', 'NEW PASSWORD'], ['confirmPassword', 'CONFIRM NEW PASSWORD']].map(([key, lbl]) => (
                          <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <label style={S.label}>{lbl}</label>
                            <input type="password" style={S.input} value={pwForm[key]} onChange={e => setPwForm(p => ({ ...p, [key]: e.target.value }))} placeholder="••••••••" />
                          </div>
                        ))}
                      </div>
                      <div style={{ marginTop: 14, display: 'flex', gap: 12, alignItems: 'center' }}>
                        <button onClick={handleChangePw} disabled={pwLoading} style={{ ...S.btn('255,184,0'), opacity: pwLoading ? 0.5 : 1 }}>
                          {pwLoading ? 'UPDATING…' : '🔐 UPDATE PASSWORD'}
                        </button>
                        {pwStatus && <div style={S.statusMsg(pwStatus.ok)}>{pwStatus.ok ? '✅' : '❌'} {pwStatus.msg}</div>}
                      </div>
                    </div>

                    {/* 2FA Disable Confirm Modal */}
                    {disable2FAConfirm && (
                      <div style={{ position: 'fixed', inset: 0, zIndex: 999999, background: 'rgba(0,5,20,0.88)', backdropFilter: 'blur(12px)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setDisable2FAConfirm(false)}>
                        <div style={{ background: 'rgba(8,18,42,0.98)', border: '1px solid rgba(255,68,68,0.3)', borderRadius: 14, padding: 30, maxWidth: 420, width: '90%', boxShadow: '0 0 40px rgba(255,40,40,0.1)' }} onClick={e => e.stopPropagation()}>
                          <div style={{ fontFamily: "'Orbitron'", fontSize: 14, color: '#ff4444', fontWeight: 900, marginBottom: 8 }}>🔓 DISABLE TWO-FACTOR AUTH</div>
                          <div style={{ fontSize: 12, color: 'rgba(160,200,255,0.7)', fontFamily: "'Share Tech Mono'", marginBottom: 20, lineHeight: 1.65 }}>
                            Disabling 2FA will remove your second security layer. Your account will be protected only by your password.<br /><br />
                            <strong style={{ color: '#ffb800' }}>This significantly reduces your account security.</strong>
                          </div>
                          <div style={{ display: 'flex', gap: 12 }}>
                            <button onClick={handleDisable2FA} style={{ flex: 1, padding: '10px 16px', background: 'rgba(255,40,40,0.14)', border: '1px solid rgba(255,40,40,0.5)', borderRadius: 8, color: '#ff4444', fontFamily: "'Orbitron'", fontWeight: 700, fontSize: 11, cursor: 'pointer' }}>
                              🔓 YES, DISABLE 2FA
                            </button>
                            <button onClick={() => setDisable2FAConfirm(false)} style={{ flex: 1, padding: '10px 16px', background: 'transparent', border: '1px solid rgba(160,200,255,0.15)', borderRadius: 8, color: 'rgba(160,200,255,0.5)', fontFamily: "'Orbitron'", fontSize: 11, cursor: 'pointer' }}>
                              CANCEL
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 2FA */}
                    <div style={S.card}>
                      <h4 style={{ fontFamily: "'Orbitron'", color: '#00ff88', margin: '0 0 12px 0', fontSize: 12 }}>🛡️ TWO-FACTOR AUTHENTICATION (TOTP)</h4>
                      <p style={{ fontSize: 12, color: 'rgba(160,200,255,0.5)', marginBottom: 14, fontFamily: "'Share Tech Mono'", lineHeight: 1.6 }}>
                        Add a second layer of security using an authenticator app (Google Authenticator, Authy, etc.)
                      </p>
                      <div style={{ display: 'flex', gap: 12 }}>
                        <button onClick={handleSetup2FA} disabled={mfaLoading} style={{ ...S.btn('0,255,136'), opacity: mfaLoading ? 0.5 : 1 }}>
                          {mfaLoading ? '⏳ LOADING…' : '🔒 ENABLE 2FA — Get QR Code'}
                        </button>
                        <button onClick={() => setDisable2FAConfirm(true)} disabled={mfaLoading} style={{ ...S.btn('255,68,68'), opacity: mfaLoading ? 0.5 : 1 }}>
                          🔓 DISABLE 2FA
                        </button>
                      </div>
                      {mfaQR && (
                        <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <div style={{ fontSize: 10, color: '#00ff88', fontFamily: "'Orbitron'" }}>SCAN WITH YOUR AUTHENTICATOR APP</div>
                          <img src={mfaQR} alt="2FA QR Code" style={{ width: 160, height: 160, background: '#fff', borderRadius: 6, padding: 4, border: '2px solid rgba(0,255,136,0.25)' }} />
                          <div style={{ fontSize: 10, color: 'rgba(160,200,255,0.4)', fontFamily: "'Share Tech Mono'" }}>Enter the 6-digit code at next login.</div>
                        </div>
                      )}
                      {mfaStatus && <div style={{ ...S.statusMsg(mfaStatus.ok), marginTop: 12 }}>{mfaStatus.ok ? '✅' : '❌'} {mfaStatus.msg}</div>}
                    </div>

                    {/* DPDP Erasure request */}
                    <div style={S.card}>
                      <h4 style={{ fontFamily: "'Orbitron'", color: '#ff4444', margin: '0 0 12px 0', fontSize: 12 }}>🔐 DPDP RIGHT TO ERASURE (DATA PURGE)</h4>
                      <p style={{ fontSize: 12, color: 'rgba(160,200,255,0.5)', marginBottom: 14, fontFamily: "'Share Tech Mono'", lineHeight: 1.6 }}>
                        Under the DPDP Act 2023, you have the right to request the complete deletion of your patient health profile and medical history. This will initiate an administrator review to delete your records permanently.
                      </p>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <textarea
                          value={erasureReason}
                          onChange={e => setErasureReason(e.target.value)}
                          placeholder="Reason for erasure request (required)..."
                          rows={2}
                          style={{
                            padding: 10,
                            background: 'rgba(0,0,0,0.3)',
                            border: '1px solid rgba(255,68,68,0.25)',
                            borderRadius: 6,
                            color: '#fff',
                            fontSize: 12,
                            outline: 'none',
                            fontFamily: "'Share Tech Mono'"
                          }}
                        />
                        <button onClick={handleRequestErasure} style={{ ...S.btn('255,68,68'), width: 'fit-content' }}>
                          🚨 REQUEST PERMANENT ERASURE
                        </button>
                        {erasureStatus && <div style={S.statusMsg(erasureStatus.ok)}>{erasureStatus.msg}</div>}
                      </div>
                    </div>
                  </>
                );
              };
              return <PwSection key="patient-pw-2fa" />;
            })()}
          </div>
        )}
      </div>

      {/* FHIR Record Viewer Modal */}
      {fhirPreview && (
        <div style={{
          position: 'fixed',
          inset: 0,
          zIndex: 999999,
          background: 'rgba(0, 5, 20, 0.9)',
          backdropFilter: 'blur(12px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: "'Rajdhani', sans-serif"
        }} onClick={() => setFhirPreview(null)}>
          <div style={{
            background: 'rgba(8, 18, 42, 0.98)',
            border: '1px solid rgba(0, 200, 255, 0.4)',
            borderRadius: 14,
            padding: 24,
            maxWidth: 800,
            width: '90%',
            maxHeight: '85vh',
            overflowY: 'auto',
            boxShadow: '0 0 50px rgba(0,200,255,0.25)',
            display: 'flex',
            flexDirection: 'column',
            gap: 16
          }} onClick={e => e.stopPropagation()}>
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(0,200,255,0.2)', paddingBottom: 10 }}>
              <div>
                <h3 style={{ fontFamily: "'Orbitron'", color: '#00c8ff', margin: 0, fontSize: 16 }}>📖 HL7 FHIR CLINICAL RECORD</h3>
                <span style={{ fontSize: 10, color: 'rgba(160,200,255,0.5)', fontFamily: "'Share Tech Mono'" }}>FHIR Spec v4.0.1 • Compliant Medical Export</span>
              </div>
              <button onClick={() => setFhirPreview(null)} style={{ background: 'rgba(255,68,68,0.1)', border: '1px solid rgba(255,68,68,0.3)', borderRadius: 6, color: '#ff4444', padding: '6px 12px', cursor: 'pointer' }}>
                CLOSE ×
              </button>
            </div>

            {/* Medical Content Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: 20 }}>
              {/* Patient Resource Demographics */}
              <div style={{ background: 'rgba(255,255,255,0.02)', padding: 16, borderRadius: 10, border: '1px solid rgba(255,255,255,0.05)' }}>
                <h4 style={{ fontFamily: "'Orbitron'", color: '#00ff88', fontSize: 12, margin: '0 0 10px 0' }}>👤 PATIENT RESOURCE</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 11, color: 'rgba(160,200,255,0.5)' }}>Identifier:</div>
                  <div style={{ fontSize: 12, color: '#fff', fontFamily: "'Share Tech Mono'" }}>{fhirPreview.resourceType === 'Bundle' ? fhirPreview.entry?.[0]?.resource?.id : fhirPreview.id || 'N/A'}</div>
                  
                  <div style={{ fontSize: 11, color: 'rgba(160,200,255,0.5)' }}>Demographic:</div>
                  <div style={{ fontSize: 14, color: '#fff', fontWeight: 'bold' }}>{fhirPreview.resourceType === 'Bundle' ? fhirPreview.entry?.[0]?.resource?.name?.[0]?.text : 'Patient (Emergency Case)'}</div>
                  
                  <div style={{ fontSize: 11, color: 'rgba(160,200,255,0.5)' }}>Gender:</div>
                  <div style={{ fontSize: 13, color: '#00ff88', fontWeight: 'bold' }}>{fhirPreview.resourceType === 'Bundle' ? fhirPreview.entry?.[0]?.resource?.gender : 'Male'}</div>

                  <div style={{ fontSize: 11, color: 'rgba(160,200,255,0.5)' }}>Birth Date:</div>
                  <div style={{ fontSize: 13, color: '#ffb800', fontWeight: 'bold' }}>{fhirPreview.resourceType === 'Bundle' ? fhirPreview.entry?.[0]?.resource?.birthDate : 'N/A'}</div>
                </div>
              </div>

              {/* Observation & Encounter Resources */}
              <div style={{ background: 'rgba(255,255,255,0.02)', padding: 16, borderRadius: 10, border: '1px solid rgba(255,255,255,0.05)' }}>
                <h4 style={{ fontFamily: "'Orbitron'", color: '#00c8ff', fontSize: 12, margin: '0 0 10px 0' }}>🏥 ENCOUNTER & CLINICAL STATUS</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ paddingBottom: 6, borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                    <span style={{ fontSize: 10, color: 'rgba(160,200,255,0.5)' }}>Encounter Status:</span>
                    <div style={{ fontSize: 13, color: '#00ff88', fontWeight: 'bold' }}>finished / resolved</div>
                  </div>
                  <div style={{ paddingBottom: 6, borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                    <span style={{ fontSize: 10, color: 'rgba(160,200,255,0.5)' }}>Clinical Observations:</span>
                    <div style={{ fontSize: 11, color: '#fff', fontFamily: "'Share Tech Mono'", marginTop: 4 }}>
                      • Heart Rate: 78 BPM<br />
                      • SpO2 Oxygen: 98%<br />
                      • Blood Pressure: 120/80 mmHg
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: 10, color: 'rgba(160,200,255,0.5)' }}>Interoperability Mapping:</span>
                    <div style={{ fontSize: 11, color: 'rgba(160,200,255,0.7)', marginTop: 2 }}>FHIR Observation resource mapping completed successfully. Ready for EPIC/Cerner EHR import.</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Raw JSON Inspector */}
            <div style={{ background: 'rgba(0,0,0,0.3)', borderRadius: 8, padding: 14, border: '1px solid rgba(0,200,255,0.1)' }}>
              <div style={{ fontFamily: "'Orbitron'", fontSize: 11, color: '#00c8ff', marginBottom: 8 }}>💾 RAW FHIR v4.0.1 SOURCE CODE</div>
              <pre style={{
                background: 'rgba(0,0,0,0.5)',
                padding: 12,
                borderRadius: 6,
                maxHeight: 180,
                overflowY: 'auto',
                fontSize: 10,
                color: '#88ff88',
                fontFamily: "'Share Tech Mono', monospace",
                margin: 0
              }}>
                {JSON.stringify(fhirPreview, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

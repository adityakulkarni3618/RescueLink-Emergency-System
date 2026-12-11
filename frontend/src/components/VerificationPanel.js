import React, { useState, useEffect } from 'react';
import { API_BASE_URL } from '../config/api';

const SERVER_URL = API_BASE_URL;


export default function VerificationPanel({ token, socket }) {
  const [pendingAmbulances, setPendingAmbulances] = useState([]);
  const [pendingHospitals, setPendingHospitals] = useState([]);
  const [verifiedAmbulances, setVerifiedAmbulances] = useState([]);
  const [verifiedHospitals, setVerifiedHospitals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionMessage, setActionMessage] = useState(null);

  const fetchPendingUnits = async () => {
    setLoading(true);
    try {
      const [pendRes, hospRes, ambRes] = await Promise.all([
        fetch(`${SERVER_URL}/api/admin/pending-verifications`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${SERVER_URL}/api/hospitals`),
        fetch(`${SERVER_URL}/api/ambulances`)
      ]);
      const data = await pendRes.json();
      if (data.success) {
        setPendingAmbulances(data.pendingAmbulances || []);
        setPendingHospitals(data.pendingHospitals || []);
      }
      const hList = await hospRes.json();
      if (Array.isArray(hList)) setVerifiedHospitals(hList);
      const aList = await ambRes.json();
      if (Array.isArray(aList)) setVerifiedAmbulances(aList);
    } catch (err) {
      console.error('[VERIFICATION UI] Fetch error:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleResetUnitMfa = async (unitId, unitType, label) => {
    try {
      const res = await fetch(`${SERVER_URL}/api/admin/reset-unit-mfa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ unitId, unitType })
      });
      const data = await res.json();
      if (data.success) {
        setActionMessage({ type: 'success', text: data.message });
      } else {
        setActionMessage({ type: 'error', text: data.error || `Failed to reset 2FA for ${label}` });
      }
    } catch (err) {
      setActionMessage({ type: 'error', text: 'Failed to reset unit 2FA' });
    }
  };

  useEffect(() => {
    fetchPendingUnits();

    if (socket) {
      socket.on('unit:verified', () => {
        fetchPendingUnits();
      });
    }

    return () => {
      if (socket) socket.off('unit:verified');
    };
  }, [token, socket]);

  const handleApprove = async (unitId, unitType) => {
    try {
      const res = await fetch(`${SERVER_URL}/api/admin/approve-unit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ unitId, unitType })
      });
      const data = await res.json();
      if (data.success) {
        setActionMessage({ type: 'success', text: data.message });
        fetchPendingUnits();
      } else {
        setActionMessage({ type: 'error', text: data.error });
      }
    } catch (err) {
      setActionMessage({ type: 'error', text: 'Approval request failed' });
    }
  };

  const [rejectReasons, setRejectReasons] = useState({});

  const handleReject = async (unitId, unitType) => {
    const reason = (rejectReasons[unitId] || '').trim() || 'Invalid or incomplete credentials';
    try {
      const res = await fetch(`${SERVER_URL}/api/admin/reject-unit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ unitId, unitType, reason })
      });
      const data = await res.json();
      if (data.success) {
        setActionMessage({ type: 'info', text: data.message });
        fetchPendingUnits();
      } else {
        setActionMessage({ type: 'error', text: data.error });
      }
    } catch (err) {
      setActionMessage({ type: 'error', text: 'Rejection request failed' });
    }
  };

  const formatList = (val) => {
    try {
      const arr = typeof val === 'string' ? JSON.parse(val) : val;
      return Array.isArray(arr) && arr.length > 0 ? arr.join(', ') : (val || 'None listed');
    } catch {
      return val || 'None listed';
    }
  };

  return (
    <div style={{ padding: '20px', color: '#e0f7fc', background: '#050d1a', borderRadius: '12px', border: '1px solid rgba(0,200,255,0.2)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <h2 style={{ margin: 0, color: '#00c8ff', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span>🛡️</span> WAR ROOM REGISTRATION VERIFICATION QUEUE
        </h2>
        <button onClick={fetchPendingUnits} style={{ background: '#00c8ff22', border: '1px solid #00c8ff', color: '#00c8ff', padding: '6px 14px', borderRadius: '6px', cursor: 'pointer' }}>
          🔄 Refresh Queue
        </button>
      </div>

      {actionMessage && (
        <div style={{
          padding: '12px',
          borderRadius: '8px',
          marginBottom: '16px',
          background: actionMessage.type === 'success' ? '#00ff8822' : '#ff333322',
          border: `1px solid ${actionMessage.type === 'success' ? '#00ff88' : '#ff3333'}`,
          color: actionMessage.type === 'success' ? '#00ff88' : '#ff3333'
        }}>
          {actionMessage.text}
        </div>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', padding: '40px', color: '#00c8ff' }}>Loading verification queue...</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
          {/* Ambulances Column */}
          <div style={{ background: '#08162b', padding: '16px', borderRadius: '8px', border: '1px solid rgba(0,200,255,0.15)' }}>
            <h3 style={{ borderBottom: '1px solid rgba(0,200,255,0.2)', paddingBottom: '8px', color: '#ffb800', margin: '0 0 16px 0' }}>
              🚑 Pending Ambulances ({pendingAmbulances.length})
            </h3>
            {pendingAmbulances.length === 0 ? (
              <div style={{ color: '#7f8c8d', fontSize: '13px' }}>No pending ambulance registrations.</div>
            ) : (
              pendingAmbulances.map(amb => (
                <div key={amb.id} style={{ background: '#0c203b', padding: '12px', borderRadius: '6px', marginBottom: '12px', border: '1px solid rgba(255,184,0,0.3)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontWeight: 'bold', fontSize: '16px', color: '#ffffff' }}>{amb.vehicleNo} ({amb.type || 'BLS'})</div>
                    <span style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '4px', background: amb.verification_status === 'REJECTED' ? '#ff333322' : '#ffb80022', color: amb.verification_status === 'REJECTED' ? '#ff6666' : '#ffb800' }}>
                      {amb.verification_status || 'PENDING'}
                    </span>
                  </div>
                  <div style={{ fontSize: '13px', color: '#a0c4d6', margin: '4px 0' }}>Driver: {amb.driverName} | Contact: {amb.contactInfo}</div>
                  <div style={{ fontSize: '12px', color: '#8ea8ba' }}>Station: {amb.station_name || 'Unassigned'} | License: {amb.license_number || 'N/A'} {amb.license_expiry ? `(Exp: ${amb.license_expiry})` : ''}</div>
                  <div style={{ fontSize: '12px', color: '#8ea8ba', marginTop: '2px' }}>Oxygen: {amb.oxygen_capacity_liters || 0}L | Equipment: {formatList(amb.equipment_checklist)}</div>
                  <div style={{ fontSize: '12px', color: (amb.latitude != null && amb.longitude != null) ? '#00c8ff' : '#ff6666', margin: '4px 0' }}>
                    GPS Coords: {(amb.latitude != null && amb.longitude != null) ? `[${amb.latitude}, ${amb.longitude}]` : '⚠️ Missing Location'}
                  </div>
                  <input
                    type="text"
                    placeholder="Rejection reason (if rejecting)..."
                    value={rejectReasons[amb.id] || ''}
                    onChange={(e) => setRejectReasons(prev => ({ ...prev, [amb.id]: e.target.value }))}
                    style={{ width: '100%', boxSizing: 'border-box', marginTop: '6px', padding: '6px 8px', fontSize: '12px', background: '#071426', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '4px', color: '#e0f7fc' }}
                  />
                  
                  <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
                    <button onClick={() => handleApprove(amb.id, 'ambulance')} style={{ flex: 1, background: '#00ff8822', border: '1px solid #00ff88', color: '#00ff88', padding: '8px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}>
                      ✓ Approve Unit
                    </button>
                    <button onClick={() => handleReject(amb.id, 'ambulance')} style={{ flex: 1, background: '#ff333322', border: '1px solid #ff3333', color: '#ff3333', padding: '8px', borderRadius: '4px', cursor: 'pointer' }}>
                      ✕ Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Hospitals Column */}
          <div style={{ background: '#08162b', padding: '16px', borderRadius: '8px', border: '1px solid rgba(0,200,255,0.15)' }}>
            <h3 style={{ borderBottom: '1px solid rgba(0,200,255,0.2)', paddingBottom: '8px', color: '#00ff88', margin: '0 0 16px 0' }}>
              🏥 Pending Hospitals ({pendingHospitals.length})
            </h3>
            {pendingHospitals.length === 0 ? (
              <div style={{ color: '#7f8c8d', fontSize: '13px' }}>No pending hospital registrations.</div>
            ) : (
              pendingHospitals.map(hosp => (
                <div key={hosp.id} style={{ background: '#0c203b', padding: '12px', borderRadius: '6px', marginBottom: '12px', border: '1px solid rgba(0,255,136,0.3)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontWeight: 'bold', fontSize: '16px', color: '#ffffff' }}>{hosp.name}</div>
                    <span style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '4px', background: hosp.verification_status === 'REJECTED' ? '#ff333322' : '#00ff8822', color: hosp.verification_status === 'REJECTED' ? '#ff6666' : '#00ff88' }}>
                      {hosp.verification_status || 'PENDING'}
                    </span>
                  </div>
                  <div style={{ fontSize: '13px', color: '#a0c4d6', margin: '4px 0' }}>Contact: {hosp.contact_number} | Email: {hosp.email || 'N/A'}</div>
                  <div style={{ fontSize: '12px', color: '#8ea8ba' }}>License: {hosp.license_number || 'N/A'} | Accreditation: {hosp.accreditation_id || 'N/A'} | Tier: {hosp.trauma_tier || 'N/A'}</div>
                  <div style={{ fontSize: '12px', color: '#8ea8ba', marginTop: '2px' }}>Address: {hosp.address || `${hosp.city || ''}, ${hosp.state || ''}` || 'N/A'}</div>
                  <div style={{ fontSize: '12px', color: (hosp.lat != null && hosp.lng != null) ? '#00c8ff' : '#ff6666', margin: '4px 0' }}>
                    GPS Coords: {(hosp.lat != null && hosp.lng != null) ? `[${hosp.lat}, ${hosp.lng}]` : '⚠️ Missing Location'} | Beds: {hosp.total_beds} (ICU: {hosp.icu_beds}, Vent: {hosp.ventilators || 0})
                  </div>
                  <div style={{ fontSize: '12px', color: '#8ea8ba' }}>Departments: {formatList(hosp.departments)}</div>
                  <input
                    type="text"
                    placeholder="Rejection reason (if rejecting)..."
                    value={rejectReasons[hosp.id] || ''}
                    onChange={(e) => setRejectReasons(prev => ({ ...prev, [hosp.id]: e.target.value }))}
                    style={{ width: '100%', boxSizing: 'border-box', marginTop: '6px', padding: '6px 8px', fontSize: '12px', background: '#071426', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '4px', color: '#e0f7fc' }}
                  />
                  
                  <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
                    <button onClick={() => handleApprove(hosp.id, 'hospital')} style={{ flex: 1, background: '#00ff8822', border: '1px solid #00ff88', color: '#00ff88', padding: '8px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}>
                      ✓ Approve Hospital
                    </button>
                    <button onClick={() => handleReject(hosp.id, 'hospital')} style={{ flex: 1, background: '#ff333322', border: '1px solid #ff3333', color: '#ff3333', padding: '8px', borderRadius: '4px', cursor: 'pointer' }}>
                      ✕ Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Approved Units 2FA Recovery Console */}
      <div style={{ marginTop: '24px', background: '#08162b', padding: '16px', borderRadius: '8px', border: '1px solid rgba(0,200,255,0.18)' }}>
        <h3 style={{ margin: '0 0 12px 0', color: '#00c8ff', fontSize: '14px' }}>
          🔐 ACTIVE VERIFIED UNITS & 2FA AUTHENTICATOR RESET ({verifiedAmbulances.length} Ambulances · {verifiedHospitals.length} Hospitals)
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {verifiedAmbulances.map(a => (
              <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', background: '#0c203b', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 'bold', color: '#fff' }}>{a.vehicleNo} ({a.type || 'BLS'})</div>
                  <div style={{ fontSize: '11px', color: '#8ea8ba' }}>{a.driverName} • {a.station_name || 'Verified'}</div>
                </div>
                <button
                  onClick={() => handleResetUnitMfa(a.id, 'ambulance', a.vehicleNo)}
                  style={{ background: '#ffb80022', border: '1px solid #ffb800', color: '#ffb800', padding: '5px 10px', borderRadius: '4px', fontSize: '11px', cursor: 'pointer', fontWeight: 'bold' }}
                >
                  ↺ Reset 2FA QR
                </button>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {verifiedHospitals.map(h => (
              <div key={h.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', background: '#0c203b', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 'bold', color: '#fff' }}>{h.name}</div>
                  <div style={{ fontSize: '11px', color: '#8ea8ba' }}>Reg: {h.license_number || 'N/A'} • {h.email || h.contact_number || ''}</div>
                </div>
                <button
                  onClick={() => handleResetUnitMfa(h.id, 'hospital', h.name)}
                  style={{ background: '#ffb80022', border: '1px solid #ffb800', color: '#ffb800', padding: '5px 10px', borderRadius: '4px', fontSize: '11px', cursor: 'pointer', fontWeight: 'bold' }}
                >
                  ↺ Reset 2FA QR
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

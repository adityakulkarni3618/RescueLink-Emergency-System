import React, { useState, useEffect, useCallback } from 'react';
import { API_BASE_URL } from '../config/api';

const SERVER_URL = API_BASE_URL;

export default function VerificationPanel({ token, socket }) {
  const [pendingAmbulances, setPendingAmbulances] = useState([]);
  const [pendingHospitals, setPendingHospitals] = useState([]);
  const [allAmbulances, setAllAmbulances] = useState([]);
  const [allHospitals, setAllHospitals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionMessage, setActionMessage] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | PENDING | APPROVED | REJECTED
  const [rejectReasons, setRejectReasons] = useState({});

  // Authority Modals
  const [viewModal, setViewModal] = useState(null); // { unitType, data }
  const [editModal, setEditModal] = useState(null); // { unitType, id, label, form }
  const [editSaving, setEditSaving] = useState(false);
  const [msgModal, setMsgModal] = useState(null); // { unitType, id, label, phone }
  const [msgForm, setMsgForm] = useState({ subject: '', message: '', priority: 'URGENT', sendSms: true });
  const [msgSending, setMsgSending] = useState(false);

  const showStatus = (type, text) => {
    setActionMessage({ type, text });
    setTimeout(() => setActionMessage(null), 5000);
  };

  const fetchAllUnits = useCallback(async () => {
    setLoading(true);
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [pendRes, hospAllRes, ambAllRes] = await Promise.all([
        fetch(`${SERVER_URL}/api/admin/pending-verifications`, { headers }),
        fetch(`${SERVER_URL}/api/hospitals/all`, { headers }),
        fetch(`${SERVER_URL}/api/ambulances/all`, { headers })
      ]);
      const data = await pendRes.json();
      if (data.success) {
        setPendingAmbulances(data.pendingAmbulances || []);
        setPendingHospitals(data.pendingHospitals || []);
      }
      if (hospAllRes.ok) {
        const hList = await hospAllRes.json();
        if (Array.isArray(hList)) setAllHospitals(hList);
      }
      if (ambAllRes.ok) {
        const aList = await ambAllRes.json();
        if (Array.isArray(aList)) setAllAmbulances(aList);
      }
    } catch (err) {
      console.error('[VERIFICATION UI] Fetch error:', err);
      showStatus('error', 'Failed to refresh verification registry.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchAllUnits();
    if (socket) {
      socket.on('unit:verified', fetchAllUnits);
    }
    return () => {
      if (socket) socket.off('unit:verified', fetchAllUnits);
    };
  }, [socket, fetchAllUnits]);

  const handleApprove = async (unitId, unitType) => {
    try {
      const res = await fetch(`${SERVER_URL}/api/admin/approve-unit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ unitId, unitType })
      });
      const data = await res.json();
      if (data.success) {
        showStatus('success', data.message);
        fetchAllUnits();
      } else {
        showStatus('error', data.error || 'Approval failed');
      }
    } catch {
      showStatus('error', 'Approval request failed');
    }
  };

  const handleReject = async (unitId, unitType) => {
    const reason = (rejectReasons[unitId] || '').trim() || 'Invalid or incomplete credentials';
    try {
      const res = await fetch(`${SERVER_URL}/api/admin/reject-unit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ unitId, unitType, reason })
      });
      const data = await res.json();
      if (data.success) {
        showStatus('info', data.message);
        fetchAllUnits();
      } else {
        showStatus('error', data.error || 'Rejection failed');
      }
    } catch {
      showStatus('error', 'Rejection request failed');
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
        showStatus('success', data.message);
        fetchAllUnits();
      } else {
        showStatus('error', data.error || `Failed to reset 2FA for ${label}`);
      }
    } catch {
      showStatus('error', 'Failed to reset unit 2FA');
    }
  };

  const handleSuspendToggle = async (unitId, unitType, currentlyActive, label) => {
    try {
      const endpoint = unitType === 'hospital'
        ? `${SERVER_URL}/api/hospitals/${unitId}/${currentlyActive ? 'suspend' : 'restore'}`
        : `${SERVER_URL}/api/ambulances/${unitId}/${currentlyActive ? 'suspend' : 'restore'}`;
      const res = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        showStatus('success', `${label} ${currentlyActive ? 'suspended' : 'restored'} successfully.`);
        fetchAllUnits();
      } else {
        const d = await res.json().catch(() => ({}));
        showStatus('error', d.error || 'Status update failed');
      }
    } catch {
      showStatus('error', 'Network error updating status');
    }
  };

  const openEditModal = (unitType, item) => {
    if (unitType === 'hospital') {
      setEditModal({
        unitType,
        id: item.id,
        label: item.name,
        form: {
          name: item.name || '',
          license_number: item.license_number || '',
          email: item.email || '',
          contact_number: item.contact_number || '',
          address: item.address || '',
          city: item.city || '',
          state: item.state || '',
          lat: item.lat ?? '',
          lng: item.lng ?? '',
          total_beds: item.total_beds ?? 0,
          icu_beds: item.icu_beds ?? 0,
          ventilators: item.ventilators ?? 0,
          trauma_tier: item.trauma_tier || 'Tier 1',
          accreditation_id: item.accreditation_id || '',
          verification_status: item.verification_status || 'PENDING'
        }
      });
    } else {
      setEditModal({
        unitType,
        id: item.id,
        label: item.vehicleNo,
        form: {
          vehicleNo: item.vehicleNo || '',
          driverName: item.driverName || '',
          type: item.type || 'ALS',
          contactInfo: item.contactInfo || '',
          station_name: item.station_name || '',
          latitude: item.latitude ?? '',
          longitude: item.longitude ?? '',
          licenseNumber: item.license_number || '',
          licenseExpiry: item.license_expiry || '',
          oxygenCapacityLiters: item.oxygen_capacity_liters ?? 0,
          verification_status: item.verification_status || 'PENDING'
        }
      });
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editModal) return;
    setEditSaving(true);
    try {
      const endpoint = editModal.unitType === 'hospital'
        ? `${SERVER_URL}/api/hospitals/${editModal.id}`
        : `${SERVER_URL}/api/ambulances/${editModal.id}/settings`;
      const res = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(editModal.form)
      });
      const data = await res.json();
      if (res.ok) {
        showStatus('success', `Updated details for ${editModal.label}.`);
        setEditModal(null);
        fetchAllUnits();
      } else {
        showStatus('error', data.error || 'Failed to save changes');
      }
    } catch {
      showStatus('error', 'Failed to update entity record');
    } finally {
      setEditSaving(false);
    }
  };

  const openMsgModal = (unitType, item) => {
    const label = unitType === 'hospital' ? item.name : `${item.vehicleNo} (${item.driverName || 'Unit'})`;
    const phone = unitType === 'hospital' ? item.contact_number : item.contactInfo;
    setMsgModal({ unitType, id: item.id, label, phone });
    setMsgForm({
      subject: item.verification_status === 'APPROVED' ? 'War Room Operational Directive' : 'Registration Verification Query',
      message: '',
      priority: 'URGENT',
      sendSms: Boolean(phone)
    });
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!msgModal || !msgForm.message.trim()) return;
    setMsgSending(true);
    try {
      const res = await fetch(`${SERVER_URL}/api/admin/message-unit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          unitId: msgModal.id,
          unitType: msgModal.unitType,
          subject: msgForm.subject,
          message: msgForm.message,
          priority: msgForm.priority,
          sendSms: msgForm.sendSms
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showStatus('success', data.message);
        setMsgModal(null);
      } else {
        showStatus('error', data.error || 'Failed to send War Room message');
      }
    } catch {
      showStatus('error', 'Network error delivering War Room directive');
    } finally {
      setMsgSending(false);
    }
  };

  const handleInitiateCall = (unitType, item) => {
    const phone = unitType === 'hospital' ? item.contact_number : item.contactInfo;
    if (phone) {
      window.location.href = `tel:${String(phone).replace(/\s+/g, '')}`;
      showStatus('info', `Dialing registered hotline ${phone}...`);
    } else {
      showStatus('error', 'No phone hotline recorded for this unit. Use Edit to add one.');
    }
  };

  const handleSendVideoCheck = async (unitType, item) => {
    const roomUrl = `${window.location.origin}/#admin`;
    const label = unitType === 'hospital' ? item.name : item.vehicleNo;
    try {
      const res = await fetch(`${SERVER_URL}/api/admin/message-unit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          unitId: item.id,
          unitType,
          subject: 'War Room Live Inspection Request',
          message: `War Room Commander requests a live video/audio verification check for ${label}. Keep your unit portal active or answer the command call (${roomUrl}).`,
          priority: 'URGENT',
          sendSms: true
        })
      });
      if (res.ok) {
        showStatus('success', `Live Inspection / Call ping sent to ${label}.`);
      }
    } catch {
      showStatus('error', 'Failed to send inspection ping.');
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

  const filterItem = (item, unitType) => {
    const q = searchQuery.trim().toLowerCase();
    const text = unitType === 'hospital'
      ? `${item.name || ''} ${item.license_number || ''} ${item.email || ''} ${item.contact_number || ''} ${item.city || ''}`.toLowerCase()
      : `${item.vehicleNo || ''} ${item.driverName || ''} ${item.license_number || ''} ${item.contactInfo || ''} ${item.station_name || ''}`.toLowerCase();
    const matchesSearch = !q || text.includes(q);
    if (!matchesSearch) return false;
    if (statusFilter === 'ALL') return true;
    const vs = String(item.verification_status || 'PENDING').toUpperCase();
    if (statusFilter === 'PENDING') return vs === 'PENDING' || (!item.is_active && vs !== 'REJECTED');
    if (statusFilter === 'APPROVED') return (vs === 'APPROVED' || vs === 'VERIFIED') && !!item.is_active;
    if (statusFilter === 'REJECTED') return vs === 'REJECTED' || !item.is_active;
    return true;
  };

  const verifiedAmbs = allAmbulances.filter(a => ['APPROVED', 'VERIFIED'].includes(String(a.verification_status || '').toUpperCase()) && filterItem(a, 'ambulance'));
  const verifiedHosps = allHospitals.filter(h => ['APPROVED', 'VERIFIED'].includes(String(h.verification_status || '').toUpperCase()) && filterItem(h, 'hospital'));
  const filteredPendingAmbs = pendingAmbulances.filter(a => filterItem(a, 'ambulance'));
  const filteredPendingHosps = pendingHospitals.filter(h => filterItem(h, 'hospital'));

  const modalOverlayStyle = {
    position: 'fixed', inset: 0, zIndex: 99999,
    background: 'rgba(2, 8, 22, 0.86)', backdropFilter: 'blur(10px)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16
  };
  const modalBoxStyle = {
    width: '100%', maxWidth: 620, maxHeight: '90vh', overflowY: 'auto',
    background: '#071426', border: '1px solid rgba(0, 200, 255, 0.35)',
    borderRadius: 12, padding: 24, boxShadow: '0 20px 60px rgba(0,0,0,0.65)', color: '#e0f7fc'
  };
  const inputStyle = {
    width: '100%', boxSizing: 'border-box', padding: '8px 10px', fontSize: 12,
    background: '#040d1a', border: '1px solid rgba(0, 200, 255, 0.25)',
    borderRadius: 6, color: '#e0f7fc', outline: 'none'
  };
  const smallBtn = (color) => ({
    padding: '6px 10px', borderRadius: 5, fontSize: 11, fontWeight: 700, cursor: 'pointer',
    background: `${color}1a`, border: `1px solid ${color}88`, color, display: 'inline-flex',
    alignItems: 'center', gap: 4, whiteSpace: 'nowrap'
  });

  const renderAuthorityBar = (unitType, item, isPending) => {
    const label = unitType === 'hospital' ? item.name : item.vehicleNo;
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
        <button onClick={() => setViewModal({ unitType, data: item })} style={smallBtn('#00c8ff')} title="Inspect all credentials and telemetry">
          👁 View Details
        </button>
        <button onClick={() => openEditModal(unitType, item)} style={smallBtn('#ffb800')} title="Edit registration credentials & coordinates">
          ✏️ Edit
        </button>
        <button onClick={() => openMsgModal(unitType, item)} style={smallBtn('#a78bfa')} title="Send official War Room directive or SMS">
          💬 Message
        </button>
        <button onClick={() => handleInitiateCall(unitType, item)} style={smallBtn('#00ff88')} title="Call registered hotline">
          📞 Call
        </button>
        <button onClick={() => handleSendVideoCheck(unitType, item)} style={smallBtn('#38bdf8')} title="Send live verification / video check ping">
          📹 Ping Check
        </button>
        <button onClick={() => handleResetUnitMfa(item.id, unitType, label)} style={smallBtn('#f59e0b')} title="Clear 2FA QR so unit can re-scan once">
          ↺ Reset 2FA
        </button>
        {!isPending && (
          <button onClick={() => handleSuspendToggle(item.id, unitType, item.is_active, label)} style={smallBtn(item.is_active ? '#ff5555' : '#00ff88')}>
            {item.is_active ? '⏸ Suspend' : '▶ Restore'}
          </button>
        )}
      </div>
    );
  };

  return (
    <div style={{ padding: '18px', color: '#e0f7fc', background: '#050d1a', borderRadius: '12px', border: '1px solid rgba(0,200,255,0.2)', overflowY: 'auto', flex: 1 }}>
      {/* Header + Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <div>
          <h2 style={{ margin: 0, color: '#00c8ff', display: 'flex', alignItems: 'center', gap: 8, fontSize: 16, fontFamily: "'Orbitron'" }}>
            <span>🛡️</span> WAR ROOM VERIFICATION & UNIT AUTHORITY
          </h2>
          <div style={{ fontSize: 11, color: '#8ea8ba', marginTop: 4 }}>
            Inspect credentials, edit coordinates/capacities, call hotlines, message units live, reset 2FA, or approve/suspend access.
          </div>
        </div>
        <button onClick={fetchAllUnits} style={{ background: '#00c8ff22', border: '1px solid #00c8ff', color: '#00c8ff', padding: '8px 14px', borderRadius: '6px', cursor: 'pointer', fontWeight: 700, fontSize: 12 }}>
          🔄 Refresh All
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 16, alignItems: 'center', background: '#08162b', padding: 12, borderRadius: 8, border: '1px solid rgba(0,200,255,0.12)' }}>
        <input
          type="text"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Search hospital, reg no, vehicle plate, driver, phone, city..."
          style={{ ...inputStyle, flex: 1, minWidth: 220 }}
        />
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { id: 'ALL', label: 'All Units' },
            { id: 'PENDING', label: `Pending (${pendingAmbulances.length + pendingHospitals.length})` },
            { id: 'APPROVED', label: 'Verified & Active' },
            { id: 'REJECTED', label: 'Rejected / Suspended' }
          ].map(f => (
            <button
              key={f.id}
              onClick={() => setStatusFilter(f.id)}
              style={{
                padding: '6px 12px', borderRadius: 6, fontSize: 11, fontWeight: 700, cursor: 'pointer',
                background: statusFilter === f.id ? 'rgba(0,200,255,0.22)' : 'rgba(255,255,255,0.03)',
                border: `1px solid ${statusFilter === f.id ? '#00c8ff' : 'rgba(255,255,255,0.12)'}`,
                color: statusFilter === f.id ? '#00c8ff' : '#8ea8ba'
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {actionMessage && (
        <div style={{
          padding: '12px', borderRadius: '8px', marginBottom: '16px', fontSize: 13, fontWeight: 600,
          background: actionMessage.type === 'success' ? '#00ff8822' : actionMessage.type === 'info' ? '#00c8ff22' : '#ff333322',
          border: `1px solid ${actionMessage.type === 'success' ? '#00ff88' : actionMessage.type === 'info' ? '#00c8ff' : '#ff3333'}`,
          color: actionMessage.type === 'success' ? '#00ff88' : actionMessage.type === 'info' ? '#00c8ff' : '#ff6666'
        }}>
          {actionMessage.text}
        </div>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', padding: '40px', color: '#00c8ff' }}>Loading War Room verification & authority registry...</div>
      ) : (
        <>
          {/* Pending Approvals Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px' }}>
            {/* Pending Ambulances */}
            <div style={{ background: '#08162b', padding: '16px', borderRadius: '8px', border: '1px solid rgba(0,200,255,0.15)' }}>
              <h3 style={{ borderBottom: '1px solid rgba(0,200,255,0.2)', paddingBottom: '8px', color: '#ffb800', margin: '0 0 14px 0', fontSize: 14 }}>
                🚑 Pending Ambulances ({filteredPendingAmbs.length})
              </h3>
              {filteredPendingAmbs.length === 0 ? (
                <div style={{ color: '#7f8c8d', fontSize: '13px' }}>No matching pending ambulance registrations.</div>
              ) : (
                filteredPendingAmbs.map(amb => (
                  <div key={amb.id} style={{ background: '#0c203b', padding: '12px', borderRadius: '8px', marginBottom: '12px', border: '1px solid rgba(255,184,0,0.3)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ fontWeight: 'bold', fontSize: '15px', color: '#ffffff' }}>{amb.vehicleNo} ({amb.type || 'BLS'})</div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <span style={{ fontSize: '10px', padding: '2px 7px', borderRadius: '4px', background: amb.mfa_configured ? '#00ff8822' : '#ffb80022', color: amb.mfa_configured ? '#00ff88' : '#ffb800' }}>
                          {amb.mfa_configured ? '2FA READY' : '2FA UNSCANNED'}
                        </span>
                        <span style={{ fontSize: '10px', padding: '2px 7px', borderRadius: '4px', background: amb.verification_status === 'REJECTED' ? '#ff333322' : '#ffb80022', color: amb.verification_status === 'REJECTED' ? '#ff6666' : '#ffb800' }}>
                          {amb.verification_status || 'PENDING'}
                        </span>
                      </div>
                    </div>
                    <div style={{ fontSize: '13px', color: '#a0c4d6', margin: '4px 0' }}>Driver: {amb.driverName} • 📞 {amb.contactInfo || 'N/A'}</div>
                    <div style={{ fontSize: '12px', color: '#8ea8ba' }}>Station: {amb.station_name || 'Unassigned'} • License: {amb.license_number || 'N/A'}</div>
                    <div style={{ fontSize: '12px', color: (amb.latitude != null && amb.longitude != null) ? '#00c8ff' : '#ff6666', margin: '4px 0' }}>
                      GPS: {(amb.latitude != null && amb.longitude != null) ? `[${amb.latitude}, ${amb.longitude}]` : '⚠️ Missing'} • O₂: {amb.oxygen_capacity_liters || 0}L
                    </div>

                    {renderAuthorityBar('ambulance', amb, true)}

                    <input
                      type="text"
                      placeholder="Rejection reason (optional)..."
                      value={rejectReasons[amb.id] || ''}
                      onChange={(e) => setRejectReasons(prev => ({ ...prev, [amb.id]: e.target.value }))}
                      style={{ ...inputStyle, marginTop: 10 }}
                    />
                    <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                      <button onClick={() => handleApprove(amb.id, 'ambulance')} style={{ flex: 1, background: '#00ff8822', border: '1px solid #00ff88', color: '#00ff88', padding: '8px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>
                        ✓ Approve Unit
                      </button>
                      <button onClick={() => handleReject(amb.id, 'ambulance')} style={{ flex: 1, background: '#ff333322', border: '1px solid #ff3333', color: '#ff3333', padding: '8px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>
                        ✕ Reject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Pending Hospitals */}
            <div style={{ background: '#08162b', padding: '16px', borderRadius: '8px', border: '1px solid rgba(0,200,255,0.15)' }}>
              <h3 style={{ borderBottom: '1px solid rgba(0,200,255,0.2)', paddingBottom: '8px', color: '#00ff88', margin: '0 0 14px 0', fontSize: 14 }}>
                🏥 Pending Hospitals ({filteredPendingHosps.length})
              </h3>
              {filteredPendingHosps.length === 0 ? (
                <div style={{ color: '#7f8c8d', fontSize: '13px' }}>No matching pending hospital registrations.</div>
              ) : (
                filteredPendingHosps.map(hosp => (
                  <div key={hosp.id} style={{ background: '#0c203b', padding: '12px', borderRadius: '8px', marginBottom: '12px', border: '1px solid rgba(0,255,136,0.3)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ fontWeight: 'bold', fontSize: '15px', color: '#ffffff' }}>{hosp.name}</div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <span style={{ fontSize: '10px', padding: '2px 7px', borderRadius: '4px', background: hosp.mfa_configured ? '#00ff8822' : '#ffb80022', color: hosp.mfa_configured ? '#00ff88' : '#ffb800' }}>
                          {hosp.mfa_configured ? '2FA READY' : '2FA UNSCANNED'}
                        </span>
                        <span style={{ fontSize: '10px', padding: '2px 7px', borderRadius: '4px', background: hosp.verification_status === 'REJECTED' ? '#ff333322' : '#00ff8822', color: hosp.verification_status === 'REJECTED' ? '#ff6666' : '#00ff88' }}>
                          {hosp.verification_status || 'PENDING'}
                        </span>
                      </div>
                    </div>
                    <div style={{ fontSize: '13px', color: '#a0c4d6', margin: '4px 0' }}>📞 {hosp.contact_number || 'N/A'} • ✉️ {hosp.email || 'N/A'}</div>
                    <div style={{ fontSize: '12px', color: '#8ea8ba' }}>Reg No: {hosp.license_number || 'N/A'} • Tier: {hosp.trauma_tier || 'N/A'} • NABH: {hosp.accreditation_id || 'N/A'}</div>
                    <div style={{ fontSize: '12px', color: (hosp.lat != null && hosp.lng != null) ? '#00c8ff' : '#ff6666', margin: '4px 0' }}>
                      GPS: {(hosp.lat != null && hosp.lng != null) ? `[${hosp.lat}, ${hosp.lng}]` : '⚠️ Missing'} • Beds: {hosp.total_beds} (ICU: {hosp.icu_beds}, Vent: {hosp.ventilators || 0})
                    </div>

                    {renderAuthorityBar('hospital', hosp, true)}

                    <input
                      type="text"
                      placeholder="Rejection reason (optional)..."
                      value={rejectReasons[hosp.id] || ''}
                      onChange={(e) => setRejectReasons(prev => ({ ...prev, [hosp.id]: e.target.value }))}
                      style={{ ...inputStyle, marginTop: 10 }}
                    />
                    <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                      <button onClick={() => handleApprove(hosp.id, 'hospital')} style={{ flex: 1, background: '#00ff8822', border: '1px solid #00ff88', color: '#00ff88', padding: '8px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>
                        ✓ Approve Hospital
                      </button>
                      <button onClick={() => handleReject(hosp.id, 'hospital')} style={{ flex: 1, background: '#ff333322', border: '1px solid #ff3333', color: '#ff3333', padding: '8px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>
                        ✕ Reject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Approved / Active Fleet & Trauma Centers Governance */}
          <div style={{ marginTop: '20px', background: '#08162b', padding: '16px', borderRadius: '8px', border: '1px solid rgba(0,200,255,0.18)' }}>
            <h3 style={{ margin: '0 0 14px 0', color: '#00c8ff', fontSize: '14px', fontFamily: "'Orbitron'" }}>
              🔐 VERIFIED UNITS & COMMAND GOVERNANCE ({verifiedAmbs.length} Ambulances · {verifiedHosps.length} Hospitals)
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#ffb800' }}>🚑 Approved Ambulances</div>
                {verifiedAmbs.length === 0 ? (
                  <div style={{ fontSize: 12, color: '#7f8c8d' }}>No verified ambulances match current filter.</div>
                ) : verifiedAmbs.map(a => (
                  <div key={a.id} style={{ padding: '12px', background: '#0c203b', borderRadius: '8px', border: `1px solid ${a.is_active ? 'rgba(0,255,136,0.25)' : 'rgba(255,68,68,0.35)'}` }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#fff' }}>{a.vehicleNo} ({a.type || 'BLS'})</div>
                      <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 4, background: a.is_active ? '#00ff8822' : '#ff444422', color: a.is_active ? '#00ff88' : '#ff6666' }}>
                        {a.is_active ? '● ACTIVE' : '⏸ SUSPENDED'}
                      </span>
                    </div>
                    <div style={{ fontSize: '12px', color: '#8ea8ba', marginTop: 3 }}>
                      Driver: {a.driverName} • 📞 {a.contactInfo || 'N/A'} • Station: {a.station_name || 'N/A'}
                    </div>
                    {renderAuthorityBar('ambulance', a, false)}
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#00ff88' }}>🏥 Approved Hospitals</div>
                {verifiedHosps.length === 0 ? (
                  <div style={{ fontSize: 12, color: '#7f8c8d' }}>No verified hospitals match current filter.</div>
                ) : verifiedHosps.map(h => (
                  <div key={h.id} style={{ padding: '12px', background: '#0c203b', borderRadius: '8px', border: `1px solid ${h.is_active ? 'rgba(0,200,255,0.25)' : 'rgba(255,68,68,0.35)'}` }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#fff' }}>{h.name}</div>
                      <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 4, background: h.is_active ? '#00ff8822' : '#ff444422', color: h.is_active ? '#00ff88' : '#ff6666' }}>
                        {h.is_active ? '● ONLINE' : '⏸ SUSPENDED'}
                      </span>
                    </div>
                    <div style={{ fontSize: '12px', color: '#8ea8ba', marginTop: 3 }}>
                      Reg: {h.license_number || 'N/A'} • 📞 {h.contact_number || 'N/A'} • ICU: {h.icu_beds || 0} / Vents: {h.ventilators || 0}
                    </div>
                    {renderAuthorityBar('hospital', h, false)}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* ── MODAL 1: VIEW COMPLETE CREDENTIALS & TELEMETRY DETAILS ── */}
      {viewModal && (() => {
        const d = viewModal.data;
        const isHosp = viewModal.unitType === 'hospital';
        const lat = isHosp ? d.lat : d.latitude;
        const lng = isHosp ? d.lng : d.longitude;
        return (
          <div style={modalOverlayStyle} onClick={() => setViewModal(null)}>
            <div style={modalBoxStyle} onClick={e => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, borderBottom: '1px solid rgba(0,200,255,0.2)', paddingBottom: 10 }}>
                <h3 style={{ margin: 0, color: '#00c8ff', fontFamily: "'Orbitron'", fontSize: 14 }}>
                  👁 {isHosp ? 'HOSPITAL DOSSIER' : 'AMBULANCE DOSSIER'} — {isHosp ? d.name : d.vehicleNo}
                </h3>
                <button onClick={() => setViewModal(null)} style={{ background: 'none', border: 'none', color: '#8ea8ba', fontSize: 20, cursor: 'pointer' }}>×</button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, fontSize: 12 }}>
                {[
                  ['Entity UUID', d.id],
                  ['Verification Status', `${d.verification_status || 'PENDING'} (${d.is_active ? 'ACTIVE' : 'INACTIVE'})`],
                  ['2FA Authenticator', d.mfa_configured ? 'Configured ✓' : 'Awaiting One-Time QR Scan'],
                  isHosp ? ['Hospital Reg / License No.', d.license_number || 'N/A'] : ['Vehicle Plate No.', d.vehicleNo],
                  isHosp ? ['Admin Email', d.email || 'N/A'] : ['Driver Name', d.driverName],
                  ['Hotline / Phone', (isHosp ? d.contact_number : d.contactInfo) || 'N/A'],
                  isHosp ? ['Address / City / State', `${d.address || ''} ${d.city || ''} ${d.state || ''}`.trim() || 'N/A'] : ['Base Station', d.station_name || 'N/A'],
                  ['GPS Coordinates', (lat != null && lng != null) ? `${lat}, ${lng}` : 'Missing'],
                  isHosp ? ['Capacity (Beds / ICU / Vents)', `${d.total_beds || 0} / ${d.icu_beds || 0} / ${d.ventilators || 0}`] : ['Unit Type / O₂ Capacity', `${d.type || 'ALS'} / ${d.oxygen_capacity_liters || 0}L`],
                  isHosp ? ['Trauma Tier / NABH ID', `${d.trauma_tier || 'N/A'} / ${d.accreditation_id || 'N/A'}`] : ['Driver License / Expiry', `${d.license_number || 'N/A'} (${d.license_expiry || 'N/A'})`],
                  isHosp ? ['Departments', formatList(d.departments)] : ['Equipment Checklist', formatList(d.equipment_checklist)],
                  ['Registered On', d.createdAt ? new Date(d.createdAt).toLocaleString() : 'N/A']
                ].map(([k, v]) => (
                  <div key={k} style={{ background: '#0a1c36', padding: 10, borderRadius: 6, border: '1px solid rgba(0,200,255,0.1)' }}>
                    <div style={{ fontSize: 10, color: '#00c8ff', textTransform: 'uppercase', marginBottom: 4 }}>{k}</div>
                    <div style={{ color: '#fff', wordBreak: 'break-word' }}>{v}</div>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 18, justifyContent: 'flex-end' }}>
                {lat != null && lng != null && (
                  <a
                    href={`https://maps.google.com/?q=${lat},${lng}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{ ...smallBtn('#00c8ff'), textDecoration: 'none' }}
                  >
                    🗺️ Verify GPS on Map ↗
                  </a>
                )}
                <button onClick={() => { setViewModal(null); openEditModal(viewModal.unitType, d); }} style={smallBtn('#ffb800')}>✏️ Edit Details</button>
                <button onClick={() => { setViewModal(null); openMsgModal(viewModal.unitType, d); }} style={smallBtn('#a78bfa')}>💬 Send Directive</button>
                <button onClick={() => handleInitiateCall(viewModal.unitType, d)} style={smallBtn('#00ff88')}>📞 Call Now</button>
                <button onClick={() => setViewModal(null)} style={smallBtn('#94a3b8')}>Close</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── MODAL 2: EDIT REGISTRATION CREDENTIALS & CAPACITIES ── */}
      {editModal && (
        <div style={modalOverlayStyle} onClick={() => setEditModal(null)}>
          <form style={modalBoxStyle} onSubmit={handleSaveEdit} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, borderBottom: '1px solid rgba(255,184,0,0.25)', paddingBottom: 10 }}>
              <h3 style={{ margin: 0, color: '#ffb800', fontFamily: "'Orbitron'", fontSize: 14 }}>
                ✏️ EDIT {editModal.unitType.toUpperCase()} — {editModal.label}
              </h3>
              <button type="button" onClick={() => setEditModal(null)} style={{ background: 'none', border: 'none', color: '#8ea8ba', fontSize: 20, cursor: 'pointer' }}>×</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              {Object.entries(editModal.form).map(([key, val]) => (
                <div key={key}>
                  <label style={{ display: 'block', fontSize: 10, color: '#a0c4d6', marginBottom: 4, textTransform: 'uppercase' }}>
                    {key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ')}
                  </label>
                  {key === 'verification_status' ? (
                    <select
                      value={val}
                      onChange={e => setEditModal(prev => ({ ...prev, form: { ...prev.form, [key]: e.target.value } }))}
                      style={inputStyle}
                    >
                      <option value="PENDING">PENDING</option>
                      <option value="APPROVED">APPROVED</option>
                      <option value="REJECTED">REJECTED</option>
                    </select>
                  ) : key === 'type' ? (
                    <select
                      value={val}
                      onChange={e => setEditModal(prev => ({ ...prev, form: { ...prev.form, [key]: e.target.value } }))}
                      style={inputStyle}
                    >
                      <option value="ALS">ALS</option>
                      <option value="BLS">BLS</option>
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={val}
                      onChange={e => setEditModal(prev => ({ ...prev, form: { ...prev.form, [key]: e.target.value } }))}
                      style={inputStyle}
                    />
                  )}
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 18, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setEditModal(null)} style={smallBtn('#94a3b8')}>Cancel</button>
              <button type="submit" disabled={editSaving} style={smallBtn('#00ff88')}>
                {editSaving ? 'Saving...' : '💾 Save Verified Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── MODAL 3: SEND DIRECT WAR ROOM MESSAGE / SMS ── */}
      {msgModal && (
        <div style={modalOverlayStyle} onClick={() => setMsgModal(null)}>
          <form style={modalBoxStyle} onSubmit={handleSendMessage} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, borderBottom: '1px solid rgba(167,139,250,0.3)', paddingBottom: 10 }}>
              <h3 style={{ margin: 0, color: '#a78bfa', fontFamily: "'Orbitron'", fontSize: 14 }}>
                💬 MESSAGE — {msgModal.label}
              </h3>
              <button type="button" onClick={() => setMsgModal(null)} style={{ background: 'none', border: 'none', color: '#8ea8ba', fontSize: 20, cursor: 'pointer' }}>×</button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 10, color: '#a0c4d6', marginBottom: 4 }}>SUBJECT</label>
                <input
                  type="text"
                  required
                  value={msgForm.subject}
                  onChange={e => setMsgForm(prev => ({ ...prev, subject: e.target.value }))}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 10, color: '#a0c4d6', marginBottom: 4 }}>PRIORITY</label>
                <select
                  value={msgForm.priority}
                  onChange={e => setMsgForm(prev => ({ ...prev, priority: e.target.value }))}
                  style={inputStyle}
                >
                  <option value="NORMAL">NORMAL</option>
                  <option value="URGENT">URGENT</option>
                  <option value="CRITICAL">CRITICAL</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 10, color: '#a0c4d6', marginBottom: 4 }}>MESSAGE / VERIFICATION DIRECTIVE</label>
                <textarea
                  rows={4}
                  required
                  value={msgForm.message}
                  onChange={e => setMsgForm(prev => ({ ...prev, message: e.target.value }))}
                  placeholder="Enter instructions, credential clarification request, or dispatch directive..."
                  style={{ ...inputStyle, resize: 'vertical' }}
                />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#cbd5e1', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={msgForm.sendSms}
                  onChange={e => setMsgForm(prev => ({ ...prev, sendSms: e.target.checked }))}
                />
                Also dispatch SMS/WhatsApp alert {msgModal.phone ? `to ${msgModal.phone}` : '(if phone recorded)'}
              </label>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 18, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setMsgModal(null)} style={smallBtn('#94a3b8')}>Cancel</button>
              <button type="submit" disabled={msgSending} style={smallBtn('#a78bfa')}>
                {msgSending ? 'Sending...' : '📤 Send Official Message'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

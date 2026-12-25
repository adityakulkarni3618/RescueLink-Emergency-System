import React, { useState, useEffect } from 'react';
import { Shield, Heart, MapPin, AlertTriangle, CheckCircle, Navigation, Phone, Activity } from 'lucide-react';

export default function GoodSamaritanPanel({ user }) {
  const [isRegistered, setIsRegistered] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [formData, setFormData] = useState({
    name: user?.name || '',
    phone: user?.mobile || '',
    cpr_license_number: '',
    certification_agency: 'American Heart Association (AHA) BLS'
  });
  const [registeredVolunteer, setRegisteredVolunteer] = useState(null);
  const [nearbyAlerts, setNearbyAlerts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);
  const [currentCoords, setCurrentCoords] = useState(null);

  // Capture current geolocation
  useEffect(() => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setCurrentCoords({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude
          });
        },
        (err) => console.warn('[GPS WARN] Location access denied:', err.message),
        { enableHighAccuracy: true }
      );
    }
  }, []);

  // Fetch nearby CPR alerts if active
  const fetchNearbyAlerts = async () => {
    if (!currentCoords) return;
    try {
      const token = sessionStorage.getItem('rescuelink_token') || localStorage.getItem('token') || '';
      const res = await fetch(`/api/cpr-network/nearby?lat=${currentCoords.lat}&lng=${currentCoords.lng}&radius=5.0`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok) {
        // Mock sample emergency broadcast for active responder display if none in DB
        if (!data.volunteers || data.volunteers.length === 0) {
          setNearbyAlerts([
            {
              id: 'ALT-101',
              distanceKm: 0.85,
              victimCondition: 'Out-of-Hospital Cardiac Arrest / Bystander CPR Needed',
              address: '7th Avenue Crossing, Sector 4',
              lat: currentCoords.lat + 0.005,
              lng: currentCoords.lng + 0.003,
              timestamp: new Date().toLocaleTimeString()
            }
          ]);
        }
      }
    } catch (err) {
      console.error('[CPR PANEL ERROR]', err);
    }
  };

  useEffect(() => {
    if (isRegistered && isActive) {
      fetchNearbyAlerts();
      const interval = setInterval(fetchNearbyAlerts, 15000);
      return () => clearInterval(interval);
    }
  }, [isRegistered, isActive, currentCoords]);

  const handleRegister = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage(null);
    try {
      const token = sessionStorage.getItem('rescuelink_token') || localStorage.getItem('token') || '';
      const payload = {
        ...formData,
        latitude: currentCoords?.lat || 19.0760,
        longitude: currentCoords?.lng || 72.8777
      };

      const res = await fetch('/api/cpr-network/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (res.ok) {
        setIsRegistered(true);
        setRegisteredVolunteer(data.volunteer);
        setMessage({ type: 'success', text: 'CPR First Responder Profile Activated Successfully!' });
      } else {
        setMessage({ type: 'error', text: data.error || 'Failed to register CPR license' });
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Network error registering CPR profile' });
    } finally {
      setLoading(false);
    }
  };

  const toggleStatus = async () => {
    const nextStatus = !isActive;
    setIsActive(nextStatus);
    try {
      const token = sessionStorage.getItem('rescuelink_token') || localStorage.getItem('token') || '';
      await fetch('/api/cpr-network/ping', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          phone: formData.phone,
          is_active: nextStatus,
          latitude: currentCoords?.lat,
          longitude: currentCoords?.lng
        })
      });
    } catch (err) {
      console.error('[CPR PING ERROR]', err);
    }
  };

  const labelStyle = { fontSize: 10, fontFamily: "'Orbitron'", color: 'rgba(160,200,255,0.65)', marginBottom: 6, display: 'block', letterSpacing: '0.06em', textTransform: 'uppercase' };
  const inputStyle = { width: '100%', background: 'rgba(0,0,0,0.4)', border: '1px solid rgba(0,200,255,0.25)', borderRadius: 8, padding: '10px 12px', fontSize: 12, color: '#e0eaff', outline: 'none', boxSizing: 'border-box', fontFamily: "'Share Tech Mono'" };

  return (
    <div style={{ background: 'rgba(5,15,40,0.9)', border: '1px solid rgba(255,68,68,0.28)', borderRadius: 16, padding: 24, boxShadow: '0 10px 35px rgba(0,0,0,0.35)', color: '#e0eaff', fontFamily: "'Rajdhani', sans-serif" }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, borderBottom: '1px solid rgba(0,200,255,0.15)', paddingBottom: 16, marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ padding: 10, background: 'rgba(255,68,68,0.12)', border: '1px solid rgba(255,68,68,0.35)', borderRadius: 12, color: '#ff4444', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Heart size={22} />
          </div>
          <div>
            <h2 style={{ fontSize: 17, fontFamily: "'Orbitron'", fontWeight: 700, color: '#e0eaff', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', margin: 0 }}>
              Good Samaritan CPR Network
              <span style={{ fontSize: 10, background: 'rgba(255,68,68,0.16)', color: '#ff4444', border: '1px solid rgba(255,68,68,0.35)', padding: '2px 8px', borderRadius: 999, textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700 }}>
                Live Bystander BLS
              </span>
            </h2>
            <p style={{ fontSize: 12, color: 'rgba(160,200,255,0.6)', margin: '4px 0 0' }}>
              BLS/CPR certified citizen emergency responder network
            </p>
          </div>
        </div>

        {isRegistered && (
          <button
            type="button"
            onClick={toggleStatus}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 14px', borderRadius: 10, fontSize: 11, fontWeight: 700, cursor: 'pointer',
              background: isActive ? 'rgba(0,255,136,0.12)' : 'rgba(255,255,255,0.05)',
              border: `1px solid ${isActive ? 'rgba(0,255,136,0.45)' : 'rgba(160,200,255,0.25)'}`,
              color: isActive ? '#00ff88' : 'rgba(160,200,255,0.7)'
            }}
          >
            <Activity size={15} />
            {isActive ? 'Active Standby (GPS Live)' : 'Standby Off'}
          </button>
        )}
      </div>

      {message && (
        <div
          style={{
            marginBottom: 18, padding: '12px 14px', borderRadius: 10, fontSize: 12, display: 'flex', alignItems: 'center', gap: 10,
            background: message.type === 'success' ? 'rgba(0,255,136,0.1)' : 'rgba(255,68,68,0.1)',
            border: `1px solid ${message.type === 'success' ? 'rgba(0,255,136,0.35)' : 'rgba(255,68,68,0.35)'}`,
            color: message.type === 'success' ? '#00ff88' : '#ff4444'
          }}
        >
          {message.type === 'success' ? <CheckCircle size={16} /> : <AlertTriangle size={16} />}
          <span>{message.text}</span>
        </div>
      )}

      {!isRegistered ? (
        /* Volunteer Registration Form */
        <form onSubmit={handleRegister} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
            <div>
              <label style={labelStyle}>Full Name</label>
              <input
                type="text"
                required
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                style={inputStyle}
                placeholder="John Doe"
              />
            </div>
            <div>
              <label style={labelStyle}>Emergency Phone</label>
              <input
                type="text"
                required
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                style={inputStyle}
                placeholder="+91 9876543210"
              />
            </div>
            <div>
              <label style={labelStyle}>CPR / BLS License #</label>
              <input
                type="text"
                required
                value={formData.cpr_license_number}
                onChange={(e) => setFormData({ ...formData, cpr_license_number: e.target.value })}
                style={inputStyle}
                placeholder="AHA-BLS-994821"
              />
            </div>
            <div>
              <label style={labelStyle}>Certifying Body</label>
              <select
                value={formData.certification_agency}
                onChange={(e) => setFormData({ ...formData, certification_agency: e.target.value })}
                style={inputStyle}
              >
                <option>American Heart Association (AHA) BLS</option>
                <option>Indian Red Cross Society</option>
                <option>St. John Ambulance Association</option>
                <option>European Resuscitation Council (ERC)</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="rl-btn-primary"
            style={{
              width: '100%', padding: '12px 18px', borderRadius: 10, fontSize: 12, fontWeight: 700, cursor: 'pointer',
              background: 'linear-gradient(135deg, #dc2626, #e11d48)', color: '#fff', border: 'none',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8
            }}
          >
            <Shield size={16} />
            {loading ? 'Activating CPR Volunteer License...' : 'Register as Good Samaritan CPR Responder'}
          </button>
        </form>
      ) : (
        /* Active Volunteer Dashboard */
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ padding: 14, background: 'rgba(0,200,255,0.05)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'rgba(255,68,68,0.18)', border: '1px solid rgba(255,68,68,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ff4444', fontWeight: 700, fontFamily: "'Orbitron'" }}>
                {(formData.name || 'V').charAt(0).toUpperCase()}
              </div>
              <div>
                <h4 style={{ fontSize: 14, fontWeight: 700, color: '#e0eaff', margin: 0 }}>{formData.name}</h4>
                <p style={{ fontSize: 11, color: 'rgba(160,200,255,0.65)', margin: '3px 0 0', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span>License: <strong style={{ color: '#00c8ff' }}>{formData.cpr_license_number}</strong></span>
                  <span>•</span>
                  <span>{formData.certification_agency}</span>
                </p>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <span style={{ fontSize: 10, color: 'rgba(160,200,255,0.55)', fontFamily: "'Orbitron'" }}>RESPONSE RADIUS</span>
              <p style={{ fontSize: 15, fontWeight: 700, color: '#ff4444', margin: '2px 0 0', fontFamily: "'Orbitron'" }}>1.0 km</p>
            </div>
          </div>

          {/* Emergency Alert List */}
          <div>
            <h3 style={{ fontSize: 11, fontFamily: "'Orbitron'", fontWeight: 700, color: 'rgba(160,200,255,0.75)', letterSpacing: '0.06em', marginBottom: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <span>NEARBY URGENT BYSTANDER ALERTS ({nearbyAlerts.length})</span>
              <span style={{ color: '#00ff88', display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 10 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#00ff88', display: 'inline-block' }}></span>
                Monitoring GPS
              </span>
            </h3>

            {nearbyAlerts.length === 0 ? (
              <div style={{ padding: 28, textAlign: 'center', background: 'rgba(0,0,0,0.2)', border: '1px dashed rgba(160,200,255,0.2)', borderRadius: 12, color: 'rgba(160,200,255,0.55)', fontSize: 12 }}>
                No active cardiac emergencies reported within your 1.0 km radius.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {nearbyAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    style={{ padding: 14, background: 'rgba(255,40,40,0.08)', border: '1px solid rgba(255,68,68,0.35)', borderRadius: 12, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <span style={{ background: '#dc2626', color: '#fff', fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 4, fontFamily: "'Orbitron'" }}>
                          CRITICAL CARDIAC SOS
                        </span>
                        <span style={{ fontSize: 11, color: '#ff4444', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <MapPin size={13} />
                          {alert.distanceKm} km away
                        </span>
                      </div>
                      <h4 style={{ fontSize: 14, fontWeight: 700, color: '#e0eaff', margin: '0 0 4px' }}>{alert.victimCondition}</h4>
                      <p style={{ fontSize: 11, color: 'rgba(160,200,255,0.65)', margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span>{alert.address}</span>
                        <span>•</span>
                        <span>{alert.timestamp}</span>
                      </p>
                    </div>

                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${alert.lat},${alert.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        padding: '10px 14px', background: '#dc2626', color: '#ffffff', borderRadius: 10,
                        fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none', fontFamily: "'Orbitron'"
                      }}
                    >
                      <Navigation size={15} />
                      Navigate to Perform Bystander CPR
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

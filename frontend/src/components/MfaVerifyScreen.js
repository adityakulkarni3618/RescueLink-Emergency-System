import React, { useState } from 'react';
import { API_BASE_URL } from '../config/api';
import FoldOtpVerification from './ui/FoldOtpVerification';

export function MfaVerifyScreen({ mfaToken, defaultRole, onLoginSuccess, onCancel, ParticleCanvas }) {
  const [totpCode, setTotpCode] = useState('');
  const [useBackupMode, setUseBackupMode] = useState(false);
  const [otpStatus, setOtpStatus] = useState('idle'); // 'idle' | 'checking' | 'success' | 'error'
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const verifyCode = async (submittedCode) => {
    const code = String(submittedCode ?? totpCode).trim();
    if (!code || loading) return;
    setError('');
    setOtpStatus('checking');
    setLoading(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/verify-mfa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mfaToken, totpCode: code })
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Verification failed');
      }

      let viewRole = 'user';
      if (data.user.role === 'doctor' || data.user.role === 'hospital_admin') {
        viewRole = 'hospital';
      } else if (data.user.role === 'paramedic') {
        viewRole = 'ambulance';
      } else if (data.user.role === 'city_admin') {
        viewRole = 'admin';
      } else if (data.user.role === 'family') {
        viewRole = 'family';
      } else if (data.user.role === 'patient') {
        viewRole = 'user';
      }

      if (defaultRole === 'admin' && data.user.role !== 'city_admin') {
        throw new Error('❌ Access Denied: This is the Admin Gateway. Only city administrators can sign in here.');
      }
      if (defaultRole === 'hospital' && viewRole !== 'hospital') {
        throw new Error('❌ Access Denied: This is the Hospital portal. Use the Hospital Gateway to sign in.');
      }
      if (defaultRole === 'ambulance' && viewRole !== 'ambulance') {
        throw new Error('❌ Access Denied: This is the Ambulance portal. Use the Ambulance Gateway to sign in.');
      }

      sessionStorage.setItem('rescuelink_token', data.token);
      sessionStorage.setItem('rescuelink_user', JSON.stringify(data.user));
      localStorage.removeItem('rescuelink_token');
      localStorage.removeItem('rescuelink_user');

      setOtpStatus('success');
      setTimeout(() => {
        onLoginSuccess(viewRole, data.token, data.user);
      }, 950);
    } catch (err) {
      setOtpStatus('error');
      setError(err.message || 'Invalid verification code');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    verifyCode(totpCode);
  };

  const handleCodeChange = (next) => {
    setTotpCode(next);
    if (otpStatus === 'error') {
      setOtpStatus('idle');
      setError('');
    }
  };

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      background: 'radial-gradient(ellipse at 50% 30%, #0a1e3a 0%, #050d1a 70%)',
      fontFamily: "'Rajdhani', sans-serif", padding: '20px',
      position: 'relative', overflow: 'hidden',
    }}>
      {ParticleCanvas && <ParticleCanvas />}
      <div className="scanline" />

      <div style={{
        position: 'absolute', inset: 0, opacity: 0.06,
        backgroundImage: 'linear-gradient(rgba(0,200,255,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(0,200,255,0.5) 1px, transparent 1px)',
        backgroundSize: '40px 40px',
      }} />

      <div style={{ width: '100%', maxWidth: 420, zIndex: 1 }}>
        {!useBackupMode ? (
          <FoldOtpVerification
            value={totpCode}
            onChange={handleCodeChange}
            onComplete={verifyCode}
            status={otpStatus}
            errorMessage={error}
            brandName="RescueLink"
            title="Two-Factor Verification"
            subtitle="Enter the 6-digit code from your authenticator app"
            verifiedTitle="Verified"
            verifiedSubtitle="Trusted RescueLink session authenticated."
            variant="card"
          />
        ) : (
          <div className="rl-custom-ui" style={{
            padding: '32px 28px',
            background: '#ffffff',
            borderRadius: 24,
            boxShadow: '0 24px 60px rgba(0,0,0,0.22)',
            color: '#111827',
          }}>
            <h3 style={{ margin: '0 0 6px', fontSize: 20, fontWeight: 700, textAlign: 'center', color: '#09090b' }}>Recovery Backup Code</h3>
            <p style={{ margin: '0 0 18px', fontSize: 13, color: '#6b7280', textAlign: 'center' }}>
              Enter one of your saved 8-character backup recovery codes
            </p>
            {error && (
              <div style={{ padding: 10, borderRadius: 8, background: '#fff1f2', border: '1px solid #fecdd3', color: '#e11d48', fontSize: 12.5, marginBottom: 14, textAlign: 'center' }}>
                {error}
              </div>
            )}
            <form onSubmit={handleSubmit} className="rl-custom-ui" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <input
                type="text"
                value={totpCode}
                onChange={(e) => handleCodeChange(e.target.value)}
                placeholder="e.g. A1B2C3D4"
                required
                className="rl-custom-ui"
                style={{
                  padding: '12px', background: '#f3f4f6', border: '1px solid rgba(17,24,39,0.12)',
                  borderRadius: 12, color: '#111827', fontSize: 16, textAlign: 'center', letterSpacing: 3, outline: 'none'
                }}
              />
              <button
                type="submit"
                disabled={loading}
                className="rl-custom-ui"
                style={{
                  padding: '13px', background: '#111827', color: '#ffffff', border: 'none',
                  borderRadius: 12, fontWeight: 700, fontSize: 13, cursor: 'pointer'
                }}
              >
                {loading ? 'Checking...' : 'Verify Recovery Code'}
              </button>
            </form>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, padding: '0 6px' }}>
          <button
            type="button"
            className="rl-link-btn"
            onClick={onCancel}
            style={{
              background: 'none', border: 'none',
              fontSize: 12, cursor: 'pointer', textDecoration: 'underline'
            }}
          >
            ← Back to password login
          </button>
          <button
            type="button"
            className="rl-link-btn"
            onClick={() => { setUseBackupMode(!useBackupMode); setTotpCode(''); setOtpStatus('idle'); setError(''); }}
            style={{
              background: 'none', border: 'none',
              fontSize: 12, cursor: 'pointer', textDecoration: 'underline'
            }}
          >
            {useBackupMode ? 'Use 6-digit authenticator OTP' : 'Use 8-char backup code'}
          </button>
        </div>
      </div>
    </div>
  );
}

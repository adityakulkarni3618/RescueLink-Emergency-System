import React, { useEffect, useRef, useState } from 'react';
import DailyIframe from '@daily-co/daily-js';
import axios from 'axios';
import { API_BASE_URL } from '../config/api';

/**
 * Clinical Telemedicine Component: Daily.co SDK with Native WebRTC P2P Audio/Video
 * and inline Jitsi Meet fallback so 2-way calling works reliably for registered & guest SOS missions.
 */
function buildIceConfig() {
  const defaults = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ];
  try {
    const raw = process.env.REACT_APP_ICE_SERVERS;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return { iceServers: [...parsed, ...defaults] };
      }
    }
  } catch {
    // Fallback to STUN defaults if env JSON is malformed
  }
  return { iceServers: defaults };
}

const ICE_CONFIG = buildIceConfig();

const VideoCall = ({ socket, role, missionId: reqId }) => {

  const [inCall, setInCall] = useState(false);
  const [calling, setCalling] = useState(false);
  const [incomingUrl, setIncomingUrl] = useState(null);
  const [incomingOfferSdp, setIncomingOfferSdp] = useState(null);
  const [callerRole, setCallerRole] = useState('');
  const [jitsiUrl, setJitsiUrl] = useState(null);
  const [webrtcMode, setWebrtcMode] = useState('idle'); // 'idle' | 'daily' | 'p2p' | 'jitsi'
  const [mediaMode, setMediaMode] = useState('video'); // 'video' | 'audio'
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [callStatusNote, setCallStatusNote] = useState('');
  const [vitals, setVitals] = useState(null);

  // Peer state
  const [peers, setPeers] = useState({
    userSocket: null,
    ambulanceSocket: null,
    hospitalSocket: null,
    adminSockets: []
  });

  const containerRef = useRef(null);
  const callFrameRef = useRef(null);
  const targetSocketIdRef = useRef(null);
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const pendingIceRef = useRef([]);

  // Poll for peer socket updates
  useEffect(() => {
    if (!socket || !reqId) return;

    const requestPeers = () => {
      socket.emit('get-mission-peers', { reqId });
    };

    requestPeers();
    const interval = setInterval(requestPeers, 4000);

    const handlePeersUpdate = (data) => {
      if (data.error) return;
      setPeers(data);
    };

    socket.on('mission-peers', handlePeersUpdate);

    return () => {
      clearInterval(interval);
      socket.off('mission-peers', handlePeersUpdate);
    };
  }, [socket, reqId]);

  useEffect(() => {
    if (!socket || !reqId) return;

    const handleVitalsUpdate = (data) => {
      if (data && data.reqId === reqId) {
        setVitals(data);
      }
    };

    socket.on('vitals-update', handleVitalsUpdate);
    return () => {
      socket.off('vitals-update', handleVitalsUpdate);
    };
  }, [socket, reqId]);

  const cleanupP2P = () => {
    if (pcRef.current) {
      try { pcRef.current.close(); } catch {}
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      try {
        localStreamRef.current.getTracks().forEach(t => t.stop());
      } catch {}
      localStreamRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    pendingIceRef.current = [];
  };

  const acquireLocalMedia = async (mode) => {
    if (!navigator?.mediaDevices?.getUserMedia) return null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: mode === 'video' ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 360 } } : false
      });
      return stream;
    } catch {
      if (mode === 'video') {
        try {
          return await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } catch {
          return null;
        }
      }
      return null;
    }
  };

  const createPeerConnection = (targetSid, mode) => {
    cleanupP2P();
    const pc = new RTCPeerConnection(ICE_CONFIG);
    pcRef.current = pc;

    pc.onicecandidate = (event) => {
      if (event.candidate && socket) {
        socket.emit('webrtc-ice-candidate', {
          reqId,
          candidate: event.candidate,
          targetSocketId: targetSid
        });
      }
    };

    pc.ontrack = (event) => {
      if (remoteVideoRef.current && event.streams && event.streams[0]) {
        remoteVideoRef.current.srcObject = event.streams[0];
        setInCall(true);
        setCalling(false);
        setCallStatusNote(`LIVE P2P ${mode === 'audio' ? 'AUDIO' : 'VIDEO'}`);
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setInCall(true);
        setCalling(false);
        setCallStatusNote(`LIVE P2P ${mode === 'audio' ? 'AUDIO' : 'VIDEO'}`);
      }
    };

    return pc;
  };

  // WebRTC socket signaling listeners (Daily.co + Native P2P Audio/Video + Jitsi inline fallback)
  useEffect(() => {
    if (!socket || !reqId) return;

    const handleOffer = (data) => {
      if (data.reqId !== reqId) return;
      targetSocketIdRef.current = data.fromSocketId;
      setCallerRole(data.fromRole || 'Emergency Peer');
      if (data.offer && data.offer.sdp) {
        setIncomingOfferSdp(data.offer);
        setMediaMode(data.offer.mediaMode || 'video');
        setIncomingUrl(null);
        setCalling(true);
        setCallStatusNote(`INCOMING ${(data.offer.mediaMode || 'video').toUpperCase()} CALL`);
      } else if (data.offer && data.offer.roomUrl) {
        setIncomingUrl(data.offer.roomUrl);
        setIncomingOfferSdp(null);
        setCalling(true);
        setCallStatusNote('INCOMING SECURE ROOM CALL');
      }
    };

    const handleAnswer = async (data) => {
      if (data.reqId !== reqId || !data.answer?.sdp || !pcRef.current) return;
      try {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(data.answer));
        for (const ice of pendingIceRef.current) {
          try { await pcRef.current.addIceCandidate(new RTCIceCandidate(ice)); } catch {}
        }
        pendingIceRef.current = [];
        setInCall(true);
        setCalling(false);
      } catch (err) {
        console.warn('[WEBRTC ANSWER ERROR]', err.message);
      }
    };

    const handleIce = async (data) => {
      if (data.reqId !== reqId || !data.candidate) return;
      if (pcRef.current && pcRef.current.remoteDescription) {
        try { await pcRef.current.addIceCandidate(new RTCIceCandidate(data.candidate)); } catch {}
      } else {
        pendingIceRef.current.push(data.candidate);
      }
    };

    const handleHangup = (data) => {
      if (data.reqId === reqId) {
        leaveCall();
      }
    };

    socket.on('webrtc-offer', handleOffer);
    socket.on('webrtc-answer', handleAnswer);
    socket.on('webrtc-ice-candidate', handleIce);
    socket.on('webrtc-hangup', handleHangup);

    return () => {
      socket.off('webrtc-offer', handleOffer);
      socket.off('webrtc-answer', handleAnswer);
      socket.off('webrtc-ice-candidate', handleIce);
      socket.off('webrtc-hangup', handleHangup);
      cleanupP2P();
      if (callFrameRef.current) {
        try { callFrameRef.current.destroy(); } catch {}
      }
    };
  }, [socket, reqId]);

  const startNativeP2PCall = async (targetSocketId, preferredMode) => {
    if (typeof RTCPeerConnection === 'undefined') {
      const fallbackUrl = `https://meet.jit.si/RescueLink-${reqId}`;
      setJitsiUrl(fallbackUrl);
      setWebrtcMode('jitsi');
      setInCall(true);
      setCalling(false);
      socket.emit('webrtc-offer', { reqId, offer: { roomUrl: fallbackUrl }, targetSocketId, fromRole: role.toUpperCase() });
      return;
    }

    setWebrtcMode('p2p');
    setCallStatusNote(`CONNECTING P2P ${preferredMode.toUpperCase()}...`);
    const stream = await acquireLocalMedia(preferredMode);
    localStreamRef.current = stream;
    if (localVideoRef.current && stream) {
      localVideoRef.current.srcObject = stream;
    }

    const pc = createPeerConnection(targetSocketId, preferredMode);
    if (stream) {
      stream.getTracks().forEach(track => pc.addTrack(track, stream));
    } else {
      try {
        pc.addTransceiver('audio', { direction: 'recvonly' });
        if (preferredMode === 'video') pc.addTransceiver('video', { direction: 'recvonly' });
      } catch {}
    }

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    setInCall(true);
    setCalling(false);
    setCallStatusNote(stream ? `LIVE P2P ${preferredMode.toUpperCase()} CONNECTED` : 'LIVE P2P RECEIVE-ONLY (NO MIC/CAM DETECTED)');

    socket.emit('webrtc-offer', {
      reqId,
      offer: { type: offer.type, sdp: offer.sdp, mediaMode: preferredMode },
      targetSocketId,
      fromRole: role.toUpperCase()
    });
  };

  const startCall = async (targetSocketId, label, forcedMode = null) => {
    if (!targetSocketId) return;
    const modeToUse = forcedMode || mediaMode;
    targetSocketIdRef.current = targetSocketId;
    setCalling(true);
    setCallStatusNote(`DIALING ${label}...`);

    try {
      const token = sessionStorage.getItem('rescuelink_token') || '';
      if (token && modeToUse === 'video') {
        try {
          const res = await axios.post(`${API_BASE_URL}/api/video/create-room`, { reqId }, {
            headers: { Authorization: `Bearer ${token}` }
          });
          const { url, status } = res.data || {};
          if (url && status === 'LIVE' && !url.includes('jit.si')) {
            joinDailyRoom(url);
            socket.emit('webrtc-offer', {
              reqId,
              offer: { roomUrl: url },
              targetSocketId,
              fromRole: role.toUpperCase()
            });
            return;
          }
        } catch {
          // Daily unavailable / strict pilot without key -> seamlessly fall through to built-in P2P WebRTC
        }
      }

      await startNativeP2PCall(targetSocketId, modeToUse);
    } catch (err) {
      console.warn('[TELEMEDICINE FALLBACK]', err.message);
      const fallbackUrl = `https://meet.jit.si/RescueLink-${reqId}`;
      setJitsiUrl(fallbackUrl);
      setWebrtcMode('jitsi');
      setInCall(true);
      setCalling(false);
      socket.emit('webrtc-offer', { reqId, offer: { roomUrl: fallbackUrl }, targetSocketId, fromRole: role.toUpperCase() });
    }
  };

  const acceptCall = async () => {
    if (incomingOfferSdp) {
      try {
        const modeToUse = incomingOfferSdp.mediaMode || mediaMode;
        const targetSid = targetSocketIdRef.current;
        setWebrtcMode('p2p');
        const stream = await acquireLocalMedia(modeToUse);
        localStreamRef.current = stream;
        if (localVideoRef.current && stream) {
          localVideoRef.current.srcObject = stream;
        }
        const pc = createPeerConnection(targetSid, modeToUse);
        if (stream) {
          stream.getTracks().forEach(track => pc.addTrack(track, stream));
        }
        await pc.setRemoteDescription(new RTCSessionDescription({ type: incomingOfferSdp.type || 'offer', sdp: incomingOfferSdp.sdp }));
        for (const ice of pendingIceRef.current) {
          try { await pc.addIceCandidate(new RTCIceCandidate(ice)); } catch {}
        }
        pendingIceRef.current = [];
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('webrtc-answer', {
          reqId,
          answer: { type: answer.type, sdp: answer.sdp },
          targetSocketId: targetSid
        });
        setIncomingOfferSdp(null);
        setInCall(true);
        setCalling(false);
        setCallStatusNote(`LIVE P2P ${modeToUse.toUpperCase()} CONNECTED`);
      } catch (err) {
        console.warn('[P2P ACCEPT FALLBACK]', err.message);
      }
      return;
    }
    if (!incomingUrl) return;
    joinDailyRoom(incomingUrl);
  };

  const joinDailyRoom = (url) => {
    if (url.includes('jit.si') || url.includes('meet.jit.si')) {
      setJitsiUrl(url);
      setWebrtcMode('jitsi');
      setInCall(true);
      setCalling(false);
      setCallStatusNote('SECURE INLINE VIDEO ROOM');
      return;
    }
    setJitsiUrl(null);
    setWebrtcMode('daily');
    if (callFrameRef.current) {
      callFrameRef.current.destroy();
    }

    const frame = DailyIframe.createFrame(containerRef.current, {
      iframeStyle: {
        width: '100%',
        height: '100%',
        border: 'none',
        borderRadius: '8px'
      },
      showLeaveButton: false,
      showFullscreenButton: true
    });

    callFrameRef.current = frame;

    frame.on('joined-meeting', () => {
      setInCall(true);
      setCalling(false);
    });

    frame.on('left-meeting', () => {
      setInCall(false);
      setCalling(false);
      setIncomingUrl(null);
      setWebrtcMode('idle');
    });

    frame.join({ url });
  };

  const leaveCall = () => {
    if (callFrameRef.current) {
      try { callFrameRef.current.leave(); callFrameRef.current.destroy(); } catch {}
      callFrameRef.current = null;
    }
    cleanupP2P();
    setJitsiUrl(null);
    setWebrtcMode('idle');
    setInCall(false);
    setCalling(false);
    setIncomingUrl(null);
    setIncomingOfferSdp(null);
    setMicMuted(false);
    setCamOff(false);
    setCallStatusNote('');
  };

  const toggleMic = () => {
    const next = !micMuted;
    setMicMuted(next);
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach(t => { t.enabled = !next; });
    }
  };

  const toggleCam = () => {
    const next = !camOff;
    setCamOff(next);
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach(t => { t.enabled = !next; });
    }
  };

  const endCall = () => {
    socket.emit('webrtc-hangup', { reqId, targetSocketId: targetSocketIdRef.current });
    leaveCall();
  };

  // Render caller profile / buttons based on role
  const renderCallButtons = () => {
    if (inCall || calling || incomingUrl) return null;

    const buttonStyle = (active) => ({
      padding: '8px 12px',
      background: active ? 'rgba(0,255,136,0.1)' : 'rgba(255,255,255,0.03)',
      border: `1px solid ${active ? '#00ff88' : 'rgba(255,255,255,0.1)'}`,
      borderRadius: 6,
      color: active ? '#00ff88' : 'rgba(255,255,255,0.3)',
      fontWeight: 'bold',
      fontSize: 10,
      cursor: active ? 'pointer' : 'not-allowed',
      fontFamily: "'Orbitron'",
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      flex: 1
    });

    if (role === 'user') {
      return (
        <div style={{ display: 'flex', gap: 8, width: '100%' }}>
          <button 
            disabled={!peers.ambulanceSocket}
            onClick={() => startCall(peers.ambulanceSocket, 'PARAMEDIC')}
            style={buttonStyle(!!peers.ambulanceSocket)}
          >
            📞 CALL PARAMEDIC
          </button>
          <button 
            disabled={!peers.hospitalSocket}
            onClick={() => startCall(peers.hospitalSocket, 'DOCTOR')}
            style={buttonStyle(!!peers.hospitalSocket)}
          >
            📞 CALL DOCTOR
          </button>
        </div>
      );
    }

    if (role === 'paramedic') {
      return (
        <div style={{ display: 'flex', gap: 8, width: '100%' }}>
          <button 
            disabled={!peers.userSocket}
            onClick={() => startCall(peers.userSocket, 'PATIENT')}
            style={buttonStyle(!!peers.userSocket)}
          >
            📞 CALL PATIENT
          </button>
          <button 
            disabled={!peers.hospitalSocket}
            onClick={() => startCall(peers.hospitalSocket, 'DOCTOR')}
            style={buttonStyle(!!peers.hospitalSocket)}
          >
            📞 CALL DOCTOR
          </button>
        </div>
      );
    }

    if (role === 'hospital') {
      const hasAdmins = peers.adminSockets.length > 0;
      return (
        <div style={{ display: 'flex', gap: 8, width: '100%', flexWrap: 'wrap' }}>
          <button 
            disabled={!peers.userSocket}
            onClick={() => startCall(peers.userSocket, 'PATIENT')}
            style={buttonStyle(!!peers.userSocket)}
          >
            📞 CALL PATIENT
          </button>
          <button 
            disabled={!peers.ambulanceSocket}
            onClick={() => startCall(peers.ambulanceSocket, 'PARAMEDIC')}
            style={buttonStyle(!!peers.ambulanceSocket)}
          >
            📞 CALL PARAMEDIC
          </button>
          <button 
            disabled={!hasAdmins}
            onClick={() => startCall(peers.adminSockets[0], 'WAR ROOM')}
            style={buttonStyle(hasAdmins)}
          >
            📞 CALL WAR ROOM
          </button>
        </div>
      );
    }

    if (role === 'admin') {
      return (
        <div style={{ display: 'flex', gap: 8, width: '100%', flexWrap: 'wrap' }}>
          <button 
            disabled={!peers.userSocket}
            onClick={() => startCall(peers.userSocket, 'PATIENT')}
            style={buttonStyle(!!peers.userSocket)}
          >
            📞 CALL PATIENT
          </button>
          <button 
            disabled={!peers.ambulanceSocket}
            onClick={() => startCall(peers.ambulanceSocket, 'PARAMEDIC')}
            style={buttonStyle(!!peers.ambulanceSocket)}
          >
            📞 CALL PARAMEDIC
          </button>
          <button 
            disabled={!peers.hospitalSocket}
            onClick={() => startCall(peers.hospitalSocket, 'DOCTOR')}
            style={buttonStyle(!!peers.hospitalSocket)}
          >
            📞 CALL DOCTOR
          </button>
        </div>
      );
    }

    return null;
  };

  return (
    <div style={{ 
      background: 'rgba(5,10,30,0.85)', padding: '14px', borderRadius: 10, 
      border: '1px solid rgba(0,200,255,0.18)', marginBottom: 12,
      display: 'flex', flexDirection: 'column', gap: 10,
      width: '100%', boxSizing: 'border-box', overflow: 'hidden'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontFamily: "'Orbitron'", fontSize: 11, color: '#00c8ff', fontWeight: 700, letterSpacing: '0.05em' }}>
            🛰️ CLINICAL TELEMEDICINE
          </div>
          <div style={{ fontSize: 9, color: 'rgba(160,200,255,0.55)', fontFamily: "'Share Tech Mono'", display: 'flex', alignItems: 'center', gap: 6 }}>
            2-Way Audio & Video Link
            {inCall && <span style={{ color: '#00ff88', fontWeight: 'bold' }}>● {callStatusNote || 'ACTIVE'}</span>}
          </div>
        </div>
        
        {/* Connection Control Action Buttons + Audio/Video Mode Switcher */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {!inCall && !calling && (
            <div style={{ display: 'flex', border: '1px solid rgba(0,200,255,0.3)', borderRadius: 4, overflow: 'hidden' }}>
              <button
                type="button"
                onClick={() => setMediaMode('video')}
                style={{
                  padding: '4px 7px', border: 'none', cursor: 'pointer', fontSize: 9, fontFamily: "'Orbitron'",
                  background: mediaMode === 'video' ? '#00c8ff' : 'transparent',
                  color: mediaMode === 'video' ? '#000' : '#00c8ff', fontWeight: 'bold'
                }}
              >
                📹 VID
              </button>
              <button
                type="button"
                onClick={() => setMediaMode('audio')}
                style={{
                  padding: '4px 7px', border: 'none', cursor: 'pointer', fontSize: 9, fontFamily: "'Orbitron'",
                  background: mediaMode === 'audio' ? '#00ff88' : 'transparent',
                  color: mediaMode === 'audio' ? '#000' : '#00ff88', fontWeight: 'bold'
                }}
              >
                🎙️ AUD
              </button>
            </div>
          )}
          {inCall && webrtcMode === 'p2p' && (
            <>
              <button
                type="button"
                onClick={toggleMic}
                style={{
                  padding: '5px 8px', background: micMuted ? 'rgba(255,60,60,0.2)' : 'rgba(0,255,136,0.12)',
                  border: `1px solid ${micMuted ? '#ff4444' : '#00ff88'}`, borderRadius: 4,
                  color: micMuted ? '#ff4444' : '#00ff88', fontSize: 9, cursor: 'pointer', fontFamily: "'Orbitron'"
                }}
              >
                {micMuted ? '🔇 UNMUTE' : '🎙️ MUTE'}
              </button>
              <button
                type="button"
                onClick={toggleCam}
                style={{
                  padding: '5px 8px', background: camOff ? 'rgba(255,184,0,0.18)' : 'rgba(0,200,255,0.12)',
                  border: `1px solid ${camOff ? '#ffb800' : '#00c8ff'}`, borderRadius: 4,
                  color: camOff ? '#ffb800' : '#00c8ff', fontSize: 9, cursor: 'pointer', fontFamily: "'Orbitron'"
                }}
              >
                {camOff ? '📷 CAM OFF' : '📹 CAM ON'}
              </button>
            </>
          )}
          {(incomingUrl || incomingOfferSdp) && !inCall && (
            <button 
              onClick={acceptCall}
              style={{
                padding: '6px 12px', background: '#00ff88', border: 'none', borderRadius: 4,
                color: '#000', fontWeight: 'bold', fontSize: 10, cursor: 'pointer', fontFamily: "'Orbitron'"
              }}
            >
              ACCEPT CALL
            </button>
          )}
          {(inCall || calling || incomingUrl || incomingOfferSdp) && (
            <button 
              onClick={endCall}
              style={{
                padding: '6px 12px', background: 'rgba(255,60,60,0.15)', border: '1px solid rgba(255,60,60,0.3)',
                borderRadius: 4, color: '#ff4444', fontWeight: 'bold', fontSize: 10, cursor: 'pointer', fontFamily: "'Orbitron'"
              }}
            >
              {(incomingUrl || incomingOfferSdp) && !inCall ? 'DECLINE' : 'DISCONNECT'}
            </button>
          )}
        </div>
      </div>

      {/* Selector/Call Buttons */}
      {renderCallButtons()}

      {/* Daily / P2P / Jitsi Video Container */}
      <div 
        ref={containerRef}
        style={{ 
          position: 'relative', 
          width: '100%', 
          aspectRatio: '16/9', 
          background: '#010512', 
          borderRadius: 8, 
          overflow: 'hidden', 
          border: '1px solid rgba(0,200,255,0.1)',
          display: (inCall || calling) ? 'block' : 'none'
        }}
      >
        {calling && !inCall && (
          <div style={{ 
            position: 'absolute', inset: 0, background: 'rgba(2,6,18,0.85)', 
            display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center', justifyContent: 'center',
            color: '#00c8ff', fontFamily: "'Orbitron'", fontSize: 10,
            backdropFilter: 'blur(4px)', zIndex: 5
          }}>
            <div style={{ fontSize: 24, animation: 'pulse 1s infinite' }}>🔔</div>
            {(incomingUrl || incomingOfferSdp) ? `INCOMING CALL FROM ${callerRole}...` : (callStatusNote || 'RINGING REMOTE PEER...')}
          </div>
        )}
        {webrtcMode === 'p2p' && inCall && (
          <div style={{ position: 'absolute', inset: 0, zIndex: 3, background: '#030816' }}>
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              style={{
                position: 'absolute', bottom: 8, left: 8, width: 92, height: 64,
                objectFit: 'cover', borderRadius: 6, border: '1.5px solid #00ff88',
                background: '#000', zIndex: 4
              }}
            />
            <div style={{
              position: 'absolute', top: 10, left: 10, padding: '3px 8px',
              background: 'rgba(0,255,136,0.18)', border: '1px solid rgba(0,255,136,0.4)',
              borderRadius: 4, color: '#00ff88', fontSize: 9, fontFamily: "'Orbitron'"
            }}>
              🔒 {callStatusNote || 'LIVE P2P STREAM'}
            </div>
          </div>
        )}
        {jitsiUrl && (inCall || calling) && (
          <iframe 
            src={jitsiUrl}
            allow="camera; microphone; fullscreen; display-capture; autoplay"
            style={{ width: '100%', height: '100%', border: 'none', position: 'absolute', inset: 0, zIndex: 4 }}
          />
        )}

        {/* Floating Vitals Telemetry HUD Overlay */}
        {inCall && vitals && (
          <div style={{
            position: 'absolute',
            top: 12,
            right: 12,
            zIndex: 10,
            background: 'rgba(2, 6, 20, 0.85)',
            border: '1.5px solid rgba(0, 200, 255, 0.4)',
            borderRadius: 8,
            padding: '10px 14px',
            pointerEvents: 'none',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            minWidth: 140,
            fontFamily: "'Share Tech Mono', monospace"
          }}>
            <div style={{ fontSize: 9, color: '#00c8ff', fontWeight: 'bold', fontFamily: "'Orbitron'", letterSpacing: '0.05em' }}>
              📡 PATIENT TELEMETRY HUD
            </div>
            <div style={{ fontSize: 13, color: '#ff4444', fontWeight: 'bold', display: 'flex', justifyContent: 'space-between' }}>
              <span>❤️ HR:</span> <span>{vitals.heartRate || '---'} BPM</span>
            </div>
            <div style={{ fontSize: 13, color: '#00ff88', fontWeight: 'bold', display: 'flex', justifyContent: 'space-between' }}>
              <span>🫁 SpO2:</span> <span>{vitals.spo2 || '---'}%</span>
            </div>
            <div style={{ fontSize: 13, color: '#ffb800', fontWeight: 'bold', display: 'flex', justifyContent: 'space-between' }}>
              <span>🩸 BP:</span> <span>{vitals.systolic || '---'}/{vitals.diastolic || '---'}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default VideoCall;


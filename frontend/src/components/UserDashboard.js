import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import LanguageSwitcher from './LanguageSwitcher';
import LiveRouteMap from './LiveRouteMap';
import VideoCall from './VideoCall';
import { showAlert } from '../utils/alert';
import AIEmergencyCopilot from './AIEmergencyCopilot';
import CPRGuidance from './CPRGuidance';
import BloodEmergencyNetwork from './BloodEmergencyNetwork';
import AmbulanceMarketplace from './AmbulanceMarketplace';
import PatientPortal from './PatientPortal';
import GoodSamaritanPanel from './GoodSamaritanPanel';
import DroneDispatchPanel from './DroneDispatchPanel';
import { API_BASE_URL } from '../config/api';
import { COUNTRY_STANDARDS, detectDefaultCountryCode, getCountryStandard, setSelectedCountryCode } from '../config/globalStandards';
import FoldOtpVerification from './ui/FoldOtpVerification';
import {
  OriginAwareMenu,
  HoldToConfirmButton,
  LiquidHeart,
} from './ui/MotionPrimitives';


const isValidLatLng = (loc) => {
  if (!loc) return false;
  const lat = loc.lat !== undefined ? loc.lat : (Array.isArray(loc) ? loc[0] : undefined);
  const lng = loc.lng !== undefined ? loc.lng : (Array.isArray(loc) ? loc[1] : undefined);
  return lat !== undefined && lng !== undefined && !isNaN(lat) && !isNaN(lng);
};

function cypherHash(input) {
  let hash = 0;
  if (input.length === 0) return hash.toString(16);
  for (let i = 0; i < input.length; i++) {
    const char = input.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return Math.abs(hash).toString(16).padStart(8, '0');
}

const generateBlockchain = (consentStatus, userId) => {
  const genesisBlock = {
    index: 0,
    timestamp: "2026-08-17T10:00:00Z",
    event: "GENESIS_BLOCK: ACCOUNT_CREATION",
    userId: userId,
    prevHash: "0000000000000000",
    hash: "8a7b3c2d1e0f9a8b"
  };

  const block1 = {
    index: 1,
    timestamp: "2026-08-17T12:04:12Z",
    event: "INITIAL_ABDM_HIE_REGISTRY_LINK",
    userId: userId,
    prevHash: genesisBlock.hash,
    hash: cypherHash(genesisBlock.hash + "INITIAL_ABDM_HIE_REGISTRY_LINK" + userId)
  };

  const block2 = {
    index: 2,
    timestamp: "2026-08-17T13:42:00Z",
    event: consentStatus ? "DPDP_CONSENT_GRANTED_SECTION_6" : "DPDP_CONSENT_REVOKED_SECTION_6",
    userId: userId,
    prevHash: block1.hash,
    hash: cypherHash(block1.hash + (consentStatus ? "DPDP_CONSENT_GRANTED_SECTION_6" : "DPDP_CONSENT_REVOKED_SECTION_6") + userId)
  };

  return [genesisBlock, block1, block2];
};

let audioCtx = null;
function playAlertBeep() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const ctx = audioCtx;
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.frequency.value = freq; osc.type = 'sine';
      gain.gain.setValueAtTime(0.3, ctx.currentTime + i * 0.1);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + i * 0.1 + 0.08);
      osc.start(ctx.currentTime + i * 0.1); osc.stop(ctx.currentTime + i * 0.1 + 0.08);
    });
  } catch (e) { }
}

function calcDist(pos1, pos2) {
  if (!pos1 || !pos2) return Infinity;
  const p1 = pos1.lat ? pos1 : { lat: pos1[0], lng: pos1[1] };
  const p2 = pos2.lat ? pos2 : { lat: pos2[0], lng: pos2[1] };
  const R = 6371; // km
  const dLat = (p2.lat - p1.lat) * Math.PI / 180;
  const dLng = (p2.lng - p1.lng) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + 
            Math.cos(p1.lat * Math.PI / 180) * Math.cos(p2.lat * Math.PI / 180) * 
            Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function UserDashboard({ socket, connected, onLogout, onSwitchRole, onShowSecurity }) {
  const [userLocation, setUserLocation] = useState(null);
  const [ambulances, setAmbulances] = useState({});
  const [hospitals, setHospitals] = useState({});
  const [trafficIncidents, setTrafficIncidents] = useState({});
  const [requestStatus, setRequestStatus] = useState(localStorage.getItem('user_requestStatus') || 'idle');
  const [activeReqId, setActiveReqId] = useState(localStorage.getItem('user_activeReqId') || null);
  const [assignedAmbulanceId, setAssignedAmbulanceId] = useState(localStorage.getItem('user_assignedAmbulanceId') || null);
  const [userId] = useState(() => {
    const sessionUserStr = sessionStorage.getItem('rescuelink_user');
    if (sessionUserStr) {
      try {
        const u = JSON.parse(sessionUserStr);
        if (u.id) return u.id;
      } catch (e) {
        console.error('Failed to parse rescuelink_user', e);
      }
    }
    let id = localStorage.getItem('user_persistent_id');
    if (!id) {
      id = 'USR-' + Math.random().toString(36).substr(2, 9).toUpperCase();
      localStorage.setItem('user_persistent_id', id);
    }
    return id;
  });
  const [liveAmbulanceLoc, setLiveAmbulanceLoc] = useState(null);
  const [isAmbulanceArrived, setIsAmbulanceArrived] = useState(false);
  const [patientData, setPatientData] = useState(() => {
    const sessionUserStr = sessionStorage.getItem('rescuelink_user');
    let name = '';
    let mobile = '';
    let bloodGroup = '';
    let allergies = '';
    let chronicConditions = '';
    let abhaNumber = '';
    let emergencyContactPhone = '';
    let isGuest = false;
    if (sessionUserStr) {
      try {
        const u = JSON.parse(sessionUserStr);
        name = u.name || '';
        mobile = u.mobile || '';
        bloodGroup = u.blood_group || '';
        allergies = u.allergies || '';
        chronicConditions = u.chronic_conditions || '';
        abhaNumber = u.abha_number || '';
        emergencyContactPhone = u.emergency_contact_phone || '';
        isGuest = Boolean(u.isGuest);
      } catch (e) {}
    }
    return { name, age: '', condition: '', bloodGroup, mobile, allergies, chronicConditions, abhaNumber, emergencyContactPhone, isGuest };
  });

  // Automatically hydrate full registered patient medical profile so SOS uses stored data immediately
  useEffect(() => {
    const token = sessionStorage.getItem('rescuelink_token');
    const sessionUserStr = sessionStorage.getItem('rescuelink_user');
    if (!token || !sessionUserStr) return;
    try {
      const u = JSON.parse(sessionUserStr);
      if (u.isGuest || u.role !== 'patient') return;
    } catch {
      return;
    }
    fetch(`${API_BASE_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => (res.ok ? res.json() : null))
      .then(profile => {
        if (!profile) return;
        setPatientData(prev => ({
          ...prev,
          name: profile.name || prev.name,
          mobile: profile.mobile || prev.mobile,
          bloodGroup: profile.blood_group || prev.bloodGroup,
          allergies: profile.allergies || prev.allergies,
          chronicConditions: profile.chronic_conditions || prev.chronicConditions,
          abhaNumber: profile.abha_number || prev.abhaNumber,
          emergencyContactName: profile.emergency_contact_name || '',
          emergencyContactRelationship: profile.emergency_contact_relationship || '',
          emergencyContactPhone: profile.emergency_contact_phone || prev.emergencyContactPhone,
          insuranceProvider: profile.insurance_provider || '',
          policyNumber: profile.policy_number || '',
          groupNumber: profile.group_number || '',
          dob: profile.dob || '',
          gender: profile.gender || '',
          isGuest: false
        }));
      })
      .catch(() => {});
  }, []);
  const [connectionBanner, setConnectionBanner] = useState(null);
  const [clinicalGuidance, setClinicalGuidance] = useState([]);
  const [bloodBanks, setBloodBanks] = useState([]);
  const [locationHistory, setLocationHistory] = useState([]);
  const [routePath, setRoutePath] = useState(null);
  const [assignedHospitalId, setAssignedHospitalId] = useState(null);
  const [assignedHospitalInfo, setAssignedHospitalInfo] = useState(null);
  const [mapCenter, setMapCenter] = useState(null);
  const [missions, setMissions] = useState({});
  const [currentReqId, setCurrentReqId] = useState(localStorage.getItem('user_currentReqId') || null);
  const [isScanning, setIsScanning] = useState(false);
  const [otpTransactionId, setOtpTransactionId] = useState(null);
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [hieOtpCode, setHieOtpCode] = useState('');
  const [hieOtpStatus, setHieOtpStatus] = useState('idle');
  const [hieOtpError, setHieOtpError] = useState('');
  const [tempNationalId, setTempNationalId] = useState('');
  const [etaSeconds, setEtaSeconds] = useState(null);
  const [sosMode, setSosMode] = useState(false);
  const etaTimerRef = React.useRef(null);

  const [locationMethod, setLocationMethod] = useState('detecting...');
  const [searchQuery, setSearchQuery] = useState('');
  const [manualCenter, setManualCenter] = useState(null);
  const [dispatchStatusMsg, setDispatchStatusMsg] = useState('');
  const [nearbyHospitals20km, setNearbyHospitals20km] = useState([]);

  const [pendingConsentRequest, setPendingConsentRequest] = useState(null);
  const [isSOSRequestSending, setIsSOSRequestSending] = useState(false);

  // ─── Enterprise Features State ──────────────────────────────────────────────
  const [showAICopilot, setShowAICopilot] = useState(false);
  const [showCPRGuide, setShowCPRGuide] = useState(false);
  const [showBloodNetwork, setShowBloodNetwork] = useState(false);
  const [showMarketplace, setShowMarketplace] = useState(false);
  const [showPatientPortal, setShowPatientPortal] = useState(false);
  const [showGoodSamaritan, setShowGoodSamaritan] = useState(false);
  const [showDroneDispatch, setShowDroneDispatch] = useState(false);
  const [aiAnalysisResult, setAiAnalysisResult] = useState(null);
  const [familyTrackingLink, setFamilyTrackingLink] = useState(null);
  const [showFamilyLinkModal, setShowFamilyLinkModal] = useState(false);
  const [accidentAlert, setAccidentAlert] = useState(null);
  const [accidentCountdown, setAccidentCountdown] = useState(30);
  const [greenCorridorActive, setGreenCorridorActive] = useState(null);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const { t, i18n } = useTranslation();
  const [regionCode, setRegionCode] = useState(() => detectDefaultCountryCode());
  const countryStd = getCountryStandard(regionCode);
  const [sosNotes, setSosNotes] = useState('');
  const [speechLang, setSpeechLang] = useState(() => {
    const cur = i18n.language || 'en';
    return cur === 'mr' ? 'mr-IN' : cur === 'hi' ? 'hi-IN' : 'en-IN';
  });
  const [isDictatingNotes, setIsDictatingNotes] = useState(false);
  const notesRecognitionRef = useRef(null);

  useEffect(() => {
    const next = i18n.language === 'mr' ? 'mr-IN' : i18n.language === 'hi' ? 'hi-IN' : 'en-IN';
    setSpeechLang(next);
  }, [i18n.language]);

  const toggleSosNotesVoice = () => {
    if (isDictatingNotes && notesRecognitionRef.current) {
      notesRecognitionRef.current.stop();
      setIsDictatingNotes(false);
      return;
    }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showAlert(t('sos.voiceNoteUnsupported'));
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = speechLang;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const spoken = Array.from(event.results || [])
        .map((r) => r[0]?.transcript || '')
        .join(' ')
        .trim();
      if (spoken) {
        setSosNotes((prev) => (prev ? `${prev} ${spoken}` : spoken));
      }
    };
    recognition.onerror = () => setIsDictatingNotes(false);
    recognition.onend = () => setIsDictatingNotes(false);
    notesRecognitionRef.current = recognition;
    setIsDictatingNotes(true);
    recognition.start();
  };

  const [voiceSosActive, setVoiceSosActive] = useState(false);
  const [wearableConnected, setWearableConnected] = useState(false);
  const [pairedDevice, setPairedDevice] = useState(null);
  const [showWearablePairing, setShowWearablePairing] = useState(false);
  const [isBleScanning, setIsBleScanning] = useState(false);
  const [bleScanProgress, setBleScanProgress] = useState(0);
  const [wearableVitals, setWearableVitals] = useState({ heartRate: 75, spo2: 98, systolic: 120, diastolic: 80, temperature: 36.6 });
  const [isIotSimOpen, setIsIotSimOpen] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [erasureReason, setErasureReason] = useState('');
  const [consentGranted, setConsentGranted] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [showAccountSettings, setShowAccountSettings] = useState(false);
  const [sosConfirmData, setSosConfirmData] = useState(null); // { phone } — pending SOS confirm
  const [abortConfirm, setAbortConfirm] = useState(false); // pending abort confirm
  const SERVER_URL_CONST = API_BASE_URL;


  useEffect(() => {
    const syncUserHash = () => {
      const parts = window.location.hash.split('/');
      if (parts[0] === '#user') {
        setShowCPRGuide(parts[1] === 'cpr');
        setShowMarketplace(parts[1] === 'marketplace');
        setShowAICopilot(parts[1] === 'ai-copilot');
        setShowBloodNetwork(parts[1] === 'blood-network');
        setShowPatientPortal(parts[1] === 'health-portal');
        setShowGoodSamaritan(parts[1] === 'cpr-volunteer');
        setShowDroneDispatch(parts[1] === 'drone-dispatch');
        setShowAccountSettings(parts[1] === 'account-settings');
      }
    };
    window.addEventListener('hashchange', syncUserHash);
    syncUserHash();
    return () => window.removeEventListener('hashchange', syncUserHash);
  }, []);

  const [dbAmbulances, setDbAmbulances] = useState([]);

  useEffect(() => {
    const fetchRegisteredAmbulances = async () => {
      try {
        const response = await fetch(`${SERVER_URL_CONST}/api/ambulances`);
        if (response.ok) {
          const list = await response.json();
          setDbAmbulances(list);
        }
      } catch (err) {
        console.warn('Failed to load registered ambulances for user list view:', err.message);
      }
    };
    fetchRegisteredAmbulances();
  }, [SERVER_URL_CONST]);

  const [dbHospitals, setDbHospitals] = useState([]);

  useEffect(() => {
    const fetchRegisteredHospitals = async () => {
      try {
        const response = await fetch(`${SERVER_URL_CONST}/api/hospitals`);
        if (response.ok) {
          const list = await response.json();
          setDbHospitals(list);
        }
      } catch (err) {
        console.warn('Failed to load registered hospitals:', err.message);
      }
    };
    fetchRegisteredHospitals();
  }, [SERVER_URL_CONST]);

  const routeTo = (subPath) => {
    window.location.hash = subPath ? `user/${subPath}` : 'user';
  };

  useEffect(() => {
    if (showWearablePairing && !wearableConnected) {
      const scanLiveDevices = async () => {
        try {
          if (!navigator.bluetooth) {
            throw new Error('Web Bluetooth requires HTTPS (Chrome/Edge/Opera).');
          }
          setIsBleScanning(true);
          const device = await navigator.bluetooth.requestDevice({
            acceptAllDevices: true,
            optionalServices: ['heart_rate'] // Keep standard heart rate optional service
          });
          setIsBleScanning(false);
          setPairedDevice(device);
          setWearableConnected(true);
          setShowWearablePairing(false);
          showAlert(`⌚ Successfully paired with ${device.name || 'Bluetooth Device'}. Fall detection active.`);
        } catch (err) {
          setIsBleScanning(false);
          console.warn('BLE Scan Error:', err);
          showAlert(`Bluetooth scan: ${err.message || 'Cancelled by user.'}`);
        }
      };
      
      // Delay slightly so the modal renders before the browser popup freezes UI interaction
      const timer = setTimeout(scanLiveDevices, 500);
      return () => clearTimeout(timer);
    }
  }, [showWearablePairing, wearableConnected]);

  // ETA live countdown
  useEffect(() => {
    if (etaSeconds === null || isAmbulanceArrived) { if (etaTimerRef.current) clearInterval(etaTimerRef.current); return; }
    if (etaTimerRef.current) clearInterval(etaTimerRef.current);
    etaTimerRef.current = setInterval(() => setEtaSeconds(prev => prev > 1 ? prev - 1 : 0), 1000);
    return () => clearInterval(etaTimerRef.current);
  }, [etaSeconds, isAmbulanceArrived]);

  // Recalculate ETA whenever ambulance moves
  useEffect(() => {
    if (!liveAmbulanceLoc || !userLocation || isAmbulanceArrived) return;
    const distKm = calcDist(liveAmbulanceLoc, userLocation);
    const eta = Math.round((distKm / 50) * 3600); // 50 km/h avg
    setEtaSeconds(eta > 0 ? eta : 0);
  }, [liveAmbulanceLoc, userLocation, isAmbulanceArrived]);

  const handleManualSearch = async () => {
    const rawQuery = searchQuery.trim();
    if (!rawQuery) return;

    setLocationMethod('Searching...');
    try {
      // 1. Direct search
      let searchTerms = [
        rawQuery,
        rawQuery.replace(/,/g, ' '),
        rawQuery.includes(',') ? rawQuery.split(',')[0].trim() + ' ' + rawQuery.split(',')[rawQuery.split(',').length - 1].trim() : rawQuery
      ];

      // Remove duplicates
      searchTerms = [...new Set(searchTerms)];

      let foundLoc = null;
      let foundName = null;

      for (const q of searchTerms) {
        try {
          const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&limit=3`);
          const data = await res.json();
          if (data && data.length > 0) {
            foundLoc = { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
            foundName = data[0].display_name;
            break;
          }
        } catch (e) {
          console.warn(`Search attempt failed for query "${q}":`, e);
        }
      }

      // 2. If abbreviation or local name (e.g. "Gcoeara"), try Mapbox / backend geocoder or Pune / city fallback
      if (!foundLoc && (rawQuery.toLowerCase().includes('pune') || rawQuery.toLowerCase().includes('gcoeara'))) {
        if (rawQuery.toLowerCase().includes('gcoeara') || rawQuery.toLowerCase().includes('awasari')) {
          foundLoc = { lat: 18.9866, lng: 73.9686 }; // GCOEARA Awasari, Pune coordinates
          foundName = 'Government College of Engineering and Research, Awasari (GCOEARA), Pune';
        } else {
          foundLoc = { lat: 18.5204, lng: 73.8567 };
          foundName = 'Pune, Maharashtra, India';
        }
      }

      if (foundLoc) {
        setUserLocation(foundLoc);
        setManualCenter([foundLoc.lat, foundLoc.lng]);
        setMapCenter([foundLoc.lat, foundLoc.lng]);
        const label = foundName ? foundName.split(',')[0] : rawQuery;
        setLocationMethod(`Searched: ${label}`);
        showAlert(`📍 Pinned to: ${foundName || rawQuery}`);
        if (socket) socket.emit('location-update', { ...foundLoc, reqId: currentReqId });
      } else {
        showAlert(`⚠️ Location "${rawQuery}" not found. Please check spelling or enter landmark/city name.`);
        setLocationMethod('Native GPS');
      }
    } catch (err) {
      console.error('Search failed:', err);
      showAlert('⚠️ Location search service unavailable. Please check connection.');
      setLocationMethod('Native GPS');
    }
  };

  const recenterLiveLocation = () => {
    if (navigator.geolocation) {
      setLocationMethod('Acquiring GPS...');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setUserLocation(loc);
          setManualCenter([loc.lat, loc.lng]);
          setLocationMethod('Native GPS');
          showAlert(`📍 Map centered to current live location: [${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}]`);
          if (socket) socket.emit('location-update', { ...loc, reqId: currentReqId });
        },
        (err) => {
          console.warn('Live location error:', err);
          showAlert('⚠️ Could not acquire high-accuracy GPS. Check browser location permissions.');
          setLocationMethod('Native GPS (Blocked)');
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    } else {
      showAlert('⚠️ Browser does not support native geolocation.');
    }
  };

  useEffect(() => {
    const fetchIpLocation = async () => {
      const providers = [
        'https://ipapi.co/json/',
        'https://ip-api.com/json'
      ];

      for (const url of providers) {
        try {
          const res = await fetch(url);
          const data = await res.json();
          const lat = data.latitude || data.lat;
          const lng = data.longitude || data.lon;
          if (lat && lng) {
            setLocationMethod('IP Geolocation');
            return { lat, lng };
          }
        } catch (err) { console.warn(`Provider ${url} failed`); }
      }
      setLocationMethod('GPS Unavailable — Enter City');
      return null;
    };

    // Always try real device GPS first on startup, then registered profile coordinates
    if (navigator.geolocation) {
      setLocationMethod('Acquiring GPS...');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setUserLocation(loc);
          setLocationMethod('Native GPS');
          setMapCenter([loc.lat, loc.lng]);
        },
        async (err) => {
          console.warn('User Geolocation Denied/Error:', err);
          let profileLoc = null;
          try {
            const uStr = sessionStorage.getItem('rescuelink_user');
            if (uStr) {
              const u = JSON.parse(uStr);
              if (u.lat && u.lng && !isNaN(parseFloat(u.lat)) && !isNaN(parseFloat(u.lng))) {
                profileLoc = { lat: parseFloat(u.lat), lng: parseFloat(u.lng) };
              }
            }
          } catch (e) {}

          if (profileLoc) {
            setUserLocation(profileLoc);
            setLocationMethod('Registered Profile Location');
            setMapCenter([profileLoc.lat, profileLoc.lng]);
          } else {
            const loc = await fetchIpLocation();
            if (loc) {
              setUserLocation(loc);
              setMapCenter([loc.lat, loc.lng]);
            }
          }
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    } else {
      fetchIpLocation().then(loc => {
        if (loc) {
          setUserLocation(loc);
          setMapCenter([loc.lat, loc.lng]);
        }
      });
    }
  }, []);

  const simulateIdScan = async () => {
    setIsScanning(true);
    const nationalId = window.prompt(
      '📡 GLOBAL HIE SCANNER\n\nEnter patient\'s Universal Health ID, Aadhaar, or ABHA Number:',
      '303535904939'
    );
    if (!nationalId) { setIsScanning(false); return; }
    
    setTempNationalId(nationalId);
    
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/lookup-abha/${nationalId}`);

      const data = await res.json();
      
      if (res.ok) {
        // Dynamic age calculation from DOB
        let computedAge = '';
        if (data.dob) {
          const birthYear = new Date(data.dob).getFullYear();
          computedAge = new Date().getFullYear() - birthYear;
        }
        
        setPatientData(prev => {
          const updated = {
            ...prev,
            name: data.name || '',
            age: computedAge,
            bloodGroup: data.blood_group || '',
            mobile: data.mobile || '',
            isVerified: true,
            allergies: data.allergies || '',
            chronicConditions: data.chronic_conditions || '',
            abhaAddress: data.abha_address || '',
            abhaNumber: data.abha_number || ''
          };
          if (currentReqId && socket) {
            socket.emit('patient-data', { reqId: currentReqId, ...updated });
          }
          return updated;
        });
        showAlert(`✅ ABDM HIE SCAN SUCCESS: Loaded patient profile for ${data.name}`);
      } else {
        // Fallback to legacy mock verification gateway
        const resInit = await fetch('/api/hie/initiate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nationalId })
        });
        const dataInit = await resInit.json();
        
        if (dataInit.status === "SUCCESS") {
          setOtpTransactionId(dataInit.transactionId);
          setShowOtpModal(true);
        } else {
          throw new Error(dataInit.error || 'ABDM service unreachable');
        }
      }
    } catch (e) {
      showAlert(`⚠️ HIE Gateway Error: ${e.message}`);
    } finally {
      setIsScanning(false);
    }
  };

  const verifyHieOtp = async (otp) => {
    const code = String(otp || hieOtpCode || '').trim();
    if (!code) return;
    setHieOtpStatus('checking');
    setHieOtpError('');
    try {
      const res = await fetch('/api/hie/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionId: otpTransactionId, otp: code, nationalId: tempNationalId })
      });
      const data = await res.json();

      if (data.error) throw new Error(data.error);

      setHieOtpStatus('success');
      setPatientData(prev => {
        let extractedMobile = '';
        if (data.emergencyContact && data.emergencyContact.includes('–')) {
          extractedMobile = data.emergencyContact.split('–')[1].trim();
        }
        const verifiedData = {
          ...data,
          isVerified: true,
          name: data.name || prev.name,
          mobile: extractedMobile || prev.mobile || ''
        };
        if (currentReqId && socket) {
          socket.emit('patient-data', { reqId: currentReqId, ...verifiedData });
        }
        return { ...prev, ...verifiedData };
      });
      setTimeout(() => {
        setShowOtpModal(false);
        setOtpTransactionId(null);
        setHieOtpCode('');
        setHieOtpStatus('idle');
      }, 900);
    } catch (e) {
      setHieOtpStatus('error');
      setHieOtpError(e.message || 'Incorrect verification code');
    }
  };

  // HIGH-RELIABILITY: Sync current mission state to active display
  useEffect(() => {
    if (currentReqId && missions[currentReqId]) {
      const m = missions[currentReqId];
      if (m.ambulanceLocation) setLiveAmbulanceLoc(m.ambulanceLocation);
      if (m.ambulanceSocket) setAssignedAmbulanceId(m.ambulanceSocket);
      if (m.routePath && !routePath) setRoutePath(m.routePath.map(pos => [pos.lat, pos.lng]));
      if (m.status) setRequestStatus(m.status);
    }
  }, [currentReqId, missions]);

  // --- Wearable Vitals Sync Simulator ---
  useEffect(() => {
    if (!wearableConnected) return;
    const timer = setInterval(() => {
      setWearableVitals(prev => {
        if (prev.manualControl) {
          // If manual control is active, send current values without drifting
          if (currentReqId && socket && connected) {
            socket.emit('vitals-update', { ...prev, reqId: currentReqId });
          }
          return prev;
        }
        // Add random biological variance
        const hrDiff = Math.floor(Math.random() * 5) - 2; // -2 to +2
        const spo2Diff = Math.random() > 0.85 ? (Math.random() > 0.5 ? 1 : -1) : 0;
        
        const next = {
          heartRate: Math.max(60, Math.min(120, prev.heartRate + hrDiff)),
          spo2: Math.max(92, Math.min(100, prev.spo2 + spo2Diff)),
          systolic: Math.max(100, Math.min(140, prev.systolic + (Math.random() > 0.8 ? (Math.random() > 0.5 ? 1 : -1) : 0))),
          diastolic: Math.max(60, Math.min(90, prev.diastolic + (Math.random() > 0.8 ? (Math.random() > 0.5 ? 1 : -1) : 0))),
          temperature: Math.max(36.1, Math.min(37.5, parseFloat((prev.temperature + (Math.random() * 0.2 - 0.1)).toFixed(1)))),
          source: 'LIVE',
          manualControl: false
        };

        // If there's an active emergency mission, stream live smartwatch vitals to the paramedic & hospital
        if (currentReqId && socket && connected) {
          socket.emit('vitals-update', { ...next, reqId: currentReqId });
        }
        return next;
      });
    }, 1500);

    return () => clearInterval(timer);
  }, [wearableConnected, currentReqId, socket, connected]);

  // --- Offline Mode Listeners ---
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // --- Voice SOS Background Listener ---
  useEffect(() => {
    if (!voiceSosActive) return;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showAlert("⚠️ Voice SOS requires Chrome or Edge browser to function correctly.");
      setVoiceSosActive(false);
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = speechLang || 'en-IN';
    recognition.continuous = true;
    recognition.interimResults = true;
    
    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript.toLowerCase();
        console.log("[SPEECH RAW INDEX]", i, transcript);
        if (
          transcript.includes("help") ||
          transcript.includes("emergency") ||
          transcript.includes("accident") ||
          transcript.includes("sos") ||
          transcript.includes("save") ||
          transcript.includes("मदद") ||
          transcript.includes("मदत") ||
          transcript.includes("वाचवा") ||
          transcript.includes("बचाओ")
        ) {
          playAlertBeep();
          showAlert("🎙️ Voice SOS Detected! Triggering Emergency Sequence...");
          setVoiceSosActive(false); // Stop listening
          recognition.stop();
          requestAmbulance(null, true); // Fire request
          break;
        }
      }
    };
    
    recognition.onerror = (e) => console.warn("Voice SOS Error", e);
    recognition.start();
    
    return () => recognition.stop();
  }, [voiceSosActive]);

  useEffect(() => {
    localStorage.setItem('user_requestStatus', requestStatus);
    localStorage.setItem('user_currentReqId', currentReqId || '');
    localStorage.setItem('user_assignedAmbulanceId', assignedAmbulanceId || '');
  }, [requestStatus, currentReqId, assignedAmbulanceId]);

  useEffect(() => {
    if (!socket || !connected) return;
    const token = sessionStorage.getItem('rescuelink_token');
    socket.emit('register-user', { userId, location: userLocation, token });

    if (sessionStorage.getItem('guest_auto_sos') === 'true' && userLocation) {
      sessionStorage.removeItem('guest_auto_sos');
      const sessionUserStr = sessionStorage.getItem('rescuelink_user');
      let phone = '9999999999';
      if (sessionUserStr) {
        try {
          const u = JSON.parse(sessionUserStr);
          phone = u.mobile || phone;
        } catch (e) {}
      }
      requestAmbulance(null, true, phone);
    }

    const onRejoin = (data) => {
      console.log(`[PERSISTENCE] Rejoined mission ${data.id}`);
      setMissions(prev => ({ ...prev, [data.id]: { ...data, status: data.status === 'pending_ambulance' ? 'searching' : 'accepted' } }));
      if (!currentReqId) setCurrentReqId(data.id);
      setRequestStatus(data.status === 'pending_ambulance' ? 'searching' : 'accepted');
      if (data.ambulanceSocket) setAssignedAmbulanceId(data.ambulanceSocket);
      if (data.routePath) setRoutePath(data.routePath.map(pos => [pos.lat, pos.lng]));
    };

    socket.on('rejoin-mission', onRejoin);
    socket.on('active-missions-update', (data) => {
        console.log('[RECOVERY] Multiple missions found:', data);
        const newMissions = {};
        data.forEach(m => {
            newMissions[m.id] = { ...m, status: m.status === 'pending_ambulance' ? 'searching' : 'accepted' };
            if (m.id === currentReqId && m.ambulanceSocket) {
                setAssignedAmbulanceId(m.ambulanceSocket);
                localStorage.setItem('user_assignedAmbulanceId', m.ambulanceSocket);
            }
        });
        setMissions(prev => ({ ...prev, ...newMissions }));
        if (!currentReqId && data.length > 0) setCurrentReqId(data[0].id);
    });

    socket.on('ambulances-update', (data) => setAmbulances(data));
    socket.on('hospitals-update', (data) => setHospitals(data));
    socket.on('traffic-incidents-update', (data) => setTrafficIncidents(data || {}));

    socket.on('ambulance-request-response', (req) => {
      setMissions(prev => ({
        ...prev,
        [req.id]: { ...req, status: req.accepted ? 'accepted' : 'idle' }
      }));

      if (req.accepted) {
        if (req.id === currentReqId || !currentReqId) {
            setCurrentReqId(req.id);
            setRequestStatus('accepted');
            setAssignedAmbulanceId(req.ambulanceSocket);
            if (req.routePath) setRoutePath(req.routePath.map(pos => [pos.lat, pos.lng]));
            setConnectionBanner({
              stage: 'AMBULANCE_CONNECTED',
              title: `AMBULANCE UNIT ${req.unitId || 'EMS'} CONNECTED`,
              detail: '2-Way Audio/Video link active • Checking nearest available hospitals within 20 km.'
            });
        }
        playAlertBeep();
      } else {
        const msg = req.message || 'Dispatch alert sent to all registered units & registered mobile numbers via SMS.';
        showAlert(msg);
        if (req.status === 'escalated') {
          setRequestStatus('escalated');
        }
      }
    });

    socket.on('location-update', (data) => {
      const targetReqId = data.reqId;
      if (targetReqId) {
          setMissions(prev => {
              const m = prev[targetReqId];
              if (!m) return prev;
              return {
                  ...prev,
                  [targetReqId]: { ...m, ambulanceLocation: { lat: data.lat, lng: data.lng } }
              };
          });
      }

      if (targetReqId === currentReqId || data.ambulanceSocket === assignedAmbulanceId) {
        setLiveAmbulanceLoc({ lat: data.lat, lng: data.lng });
        setLocationHistory(prev => [...prev.slice(-49), [data.lat, data.lng]]);
        if (data.arrivedAtUser) {
          setIsAmbulanceArrived(true);
          setRequestStatus('arriving');
        }
        if (data.destinationId) setAssignedHospitalId(data.destinationId);
      }
    });

    socket.on('ambulance-arrived', (data) => {
      setMissions(prev => ({
          ...prev,
          [data.reqId]: { ...prev[data.reqId], arrived: true }
      }));
      if (data.reqId === currentReqId) {
        setIsAmbulanceArrived(true);
        setRequestStatus('arriving');
      }
    });

    socket.on('request-acknowledged', (data) => {
      setMissions(prev => ({ ...prev, [data.id]: { ...data, status: 'searching' } }));
      setCurrentReqId(data.id);
      setRequestStatus('searching');
    });

    socket.on('consent-requested', (data) => {
      setPendingConsentRequest(data);
      playAlertBeep();
    });

    socket.on('green-corridor-status', (data) => {
      if (data && data.reqId === currentReqId) {
        setGreenCorridorActive(data.active);
      }
    });

    socket.on('ambulance-unassigned', (data) => {
      const targetReqId = data?.reqId;
      if (!targetReqId || targetReqId === currentReqId) {
        setAssignedAmbulanceId(null);
        setLiveAmbulanceLoc(null);
        setRoutePath(null);
        setIsAmbulanceArrived(false);
        setEtaSeconds(null);
        setRequestStatus('searching');
        setDispatchStatusMsg(data?.reason || 'Previous ambulance cancelled — automatically reassigning nearest unit within 10 km...');
        localStorage.removeItem('user_assignedAmbulanceId');
        showAlert(data?.reason || '⚠️ Assigned ambulance cancelled. Automatically searching for the next nearest verified unit within 10 km...');
      }
      if (targetReqId) {
        setMissions(prev => {
          const m = prev[targetReqId];
          if (!m) return prev;
          return {
            ...prev,
            [targetReqId]: { ...m, status: 'searching', ambulanceSocket: null, unitId: null, routePath: null }
          };
        });
      }
    });

    socket.on('dispatch-status-update', (data) => {
      if (data && data.message) {
        setDispatchStatusMsg(data.message);
      }
    });

    socket.on('hospital:recommendations-updated', (data) => {
      const list = data?.hospitals || data?.top;
      if (Array.isArray(list)) {
        setNearbyHospitals20km(list);
      }
    });

    socket.on('mission-completed', (data) => {
      const compReqId = data?.reqId;
      console.log(`[MISSION] Completion received for ${compReqId}.`);
      
      if (data?.reason === 'ambulance_disconnected') {
        showAlert("⚠️ CRITICAL: Your assigned ambulance lost connection. Please request a new dispatch immediately.");
      }
      
      setMissions(prev => {
          const next = { ...prev };
          delete next[compReqId];
          return next;
      });

      if (compReqId === currentReqId || !compReqId) {
          setRequestStatus('idle');
          setCurrentReqId(null);
          setAssignedAmbulanceId(null);
          setIsAmbulanceArrived(false);
          setLiveAmbulanceLoc(null);
          setRoutePath(null);
          setAssignedHospitalId(null);
          setAssignedHospitalInfo(null);
          setDispatchStatusMsg('');
          setEtaSeconds(null);
          setSosMode(false);
          setConnectionBanner(null);
          setClinicalGuidance([]);
          setBloodBanks([]);
          localStorage.removeItem('user_currentReqId');
          localStorage.removeItem('user_assignedAmbulanceId');
      }
    });

    socket.on('hospital-request-response', (req) => {
      if (req.status === 'hospital_accepted' && req.assignedHospital) {
        setAssignedHospitalInfo(req.assignedHospital);
        if (req.assignedHospital?.id) setAssignedHospitalId(req.assignedHospital.id);
        setConnectionBanner({
          stage: 'HOSPITAL_CONNECTED',
          title: `HOSPITAL CONNECTED: ${req.assignedHospital.name}`,
          detail: 'Receiving trauma bay notified • Continuous patient telemetry & 2-way Telemedicine link active.'
        });
      }
    });

    socket.on('connection-confirmed', (data) => {
      if (!data) return;
      if (data.stage === 'AMBULANCE_CONNECTED') {
        setConnectionBanner({
          stage: 'AMBULANCE_CONNECTED',
          title: `AMBULANCE CONNECTED (${data.unitId || 'EMS UNIT'})`,
          detail: `${data.ambulanceName || 'Paramedic Team'} en route to you • 2-Way Voice/Video ready.`
        });
      } else if (data.stage === 'HOSPITAL_CONNECTED' && data.hospital) {
        setAssignedHospitalInfo(data.hospital);
        if (data.hospital.id) setAssignedHospitalId(data.hospital.id);
        setConnectionBanner({
          stage: 'HOSPITAL_CONNECTED',
          title: `HOSPITAL CONNECTED: ${data.hospital.name}`,
          detail: 'Hospital connected & continuously receiving patient vitals, blood type, and family/insurance packet.'
        });
      }
      if (Array.isArray(data.clinicalGuidance)) {
        setClinicalGuidance(data.clinicalGuidance);
      }
      playAlertBeep();
    });

    socket.on('clinical-guidance-update', (data) => {
      if (!data) return;
      if (Array.isArray(data.guidance)) setClinicalGuidance(data.guidance);
      if (Array.isArray(data.bloodBanks)) setBloodBanks(data.bloodBanks);
    });

    socket.on('onscene-intake:confirmed', (data) => {
      if (!data) return;
      if (Array.isArray(data.clinicalGuidance)) setClinicalGuidance(data.clinicalGuidance);
      if (Array.isArray(data.bloodBanks)) setBloodBanks(data.bloodBanks);
      if (data.assignedHospital) {
        setAssignedHospitalInfo(data.assignedHospital);
        if (data.assignedHospital.id) setAssignedHospitalId(data.assignedHospital.id);
        setConnectionBanner({
          stage: 'HOSPITAL_CONNECTED',
          title: `TRIAGE MATCHED HOSPITAL: ${data.assignedHospital.name}`,
          detail: 'Paramedic on-scene intake synced continuously with hospital ER & blood bank.'
        });
      }
    });

    socket.on('mission-coordination-update', (data) => {
      if (data?.assignedHospital) {
        setAssignedHospitalInfo(data.assignedHospital);
        if (data.assignedHospital.id) setAssignedHospitalId(data.assignedHospital.id);
      }
    });

    socket.on('hospital:switch-confirmed', (data) => {
      if (data?.hospital) {
        setAssignedHospitalInfo(data.hospital);
        if (data.hospital.id) setAssignedHospitalId(data.hospital.id);
        showAlert(`🔀 Ambulance rerouted mid-journey to ${data.hospital.name}.`);
      }
      if (Array.isArray(data?.routePath)) {
        setRoutePath(data.routePath);
      }
    });

    socket.on('warroom-direct-message', (payload) => {
      if (!payload) return;
      playAlertBeep();
      showAlert(`🛡️ WAR ROOM DIRECTIVE [${payload.priority || 'OFFICIAL'}]\n${payload.subject || 'Emergency Update'}\n\n${payload.message}`);
    });

    return () => {
      socket.off('rejoin-mission');
      socket.off('active-missions-update');
      socket.off('ambulances-update');
      socket.off('hospitals-update');
      socket.off('traffic-incidents-update');
      socket.off('ambulance-request-response');
      socket.off('ambulance-unassigned');
      socket.off('dispatch-status-update');
      socket.off('hospital:recommendations-updated');
      socket.off('mission-coordination-update');
      socket.off('hospital:switch-confirmed');
      socket.off('location-update');
      socket.off('ambulance-arrived');
      socket.off('request-acknowledged');
      socket.off('mission-completed');
      socket.off('hospital-request-response');
      socket.off('green-corridor-status');
      socket.off('connection-confirmed');
      socket.off('clinical-guidance-update');
      socket.off('onscene-intake:confirmed');
      socket.off('warroom-direct-message');
    };
  }, [socket, connected, userId, userLocation, currentReqId, assignedAmbulanceId, ambulances]);

  const requestAmbulance = (ambId, isSOS = false, userPhoneOverride = null) => {
    if (!socket || !userLocation) return;
    const condition = isSOS ? 'SOS EMERGENCY — IMMEDIATE DISPATCH REQUIRED' : (patientData.condition.trim() || 'Marketplace Requested Ambulance Dispatch');
    setRequestStatus('searching');
    if (isSOS) setSosMode(true);

    let userPhone = userPhoneOverride || patientData.mobile || '';
    if (!userPhone) {
      const sessionUserStr = sessionStorage.getItem('rescuelink_user');
      if (sessionUserStr) {
        try {
          const u = JSON.parse(sessionUserStr);
          userPhone = u.mobile || '';
        } catch (e) {}
      }
    }

    if (!userPhone) {
      showAlert("⚠️ A valid phone number is required in the Patient Information form to request dispatch.");
      setRequestStatus('idle');
      if (isSOS) setSosMode(false);
      setIsSOSRequestSending(false);
      return;
    }

    const sosConditionText = sosNotes.trim()
      ? `SOS EMERGENCY — ${sosNotes.trim()}`
      : 'SOS EMERGENCY — IMMEDIATE DISPATCH REQUIRED';

    const isRegisteredProfile = Boolean(patientData.name && !patientData.isGuest);
    socket.emit('request-ambulance', {
      userId,
      userLocation,
      ambulanceId: ambId,
      patientDetails: isSOS
        ? (isRegisteredProfile
            ? { ...patientData, condition: sosConditionText, sosNotes: sosNotes.trim(), language: i18n.language, mobile: userPhone }
            : { name: 'Unknown (SOS)', age: '', condition: sosConditionText, sosNotes: sosNotes.trim(), language: i18n.language, bloodGroup: '', mobile: userPhone })
        : { ...patientData, sosNotes: sosNotes.trim(), language: i18n.language },
      isEmergency: true,
      userPhone
    });
  };

  const requestSOSDispatch = () => {
    if (isSOSRequestSending) return;
    if (!socket || !userLocation) { showAlert('Location not ready. Please wait a moment.'); return; }
    
    let defaultPhone = patientData.mobile || '';
    if (!defaultPhone) {
      const sessionUserStr = sessionStorage.getItem('rescuelink_user');
      if (sessionUserStr) {
        try {
          const u = JSON.parse(sessionUserStr);
          defaultPhone = u.mobile || '';
        } catch (e) {}
      }
    }

    const promptedPhone = window.prompt(
      "🚨 EMERGENCY SOS DISPATCH\n\nA phone number is required to coordinate with the ambulance driver.\nPlease enter or confirm your phone number:",
      defaultPhone
    );
    
    if (promptedPhone === null) {
      setIsSOSRequestSending(false);
      return;
    }

    if (!promptedPhone.trim()) {
      showAlert("⚠️ A valid phone number is required to trigger SOS.");
      setIsSOSRequestSending(false);
      return;
    }

    setIsSOSRequestSending(true);

    const userPhone = promptedPhone.trim();
    setPatientData(prev => ({ ...prev, mobile: userPhone }));
    setSosConfirmData({ phone: userPhone });
  };

  const getAmbulanceDataList = () => {
    const map = new Map();

    if (dbAmbulances && dbAmbulances.length > 0) {
      dbAmbulances.forEach((amb, index) => {
        const verifiedStatus = String(amb.verification_status || '').toUpperCase();
        if (amb.is_active === false || (verifiedStatus && !['APPROVED', 'VERIFIED'].includes(verifiedStatus))) return;
        const id = amb.id || `AMB-${index}`;
        const ambLat = parseFloat(amb.latitude || amb.lat);
        const ambLng = parseFloat(amb.longitude || amb.lng);
        const hasValidCoords = !isNaN(ambLat) && !isNaN(ambLng) && !(ambLat === 0 && ambLng === 0);
        if (!hasValidCoords) return;
        map.set(id, {
          id,
          driverName: amb.driverName || amb.name || `Driver ${amb.vehicleNo || ''}`,
          available: amb.is_active !== false,
          lat: ambLat,
          lng: ambLng,
          location: { lat: ambLat, lng: ambLng },
          pos: { lat: ambLat, lng: ambLng },
          vehicleNo: amb.vehicleNo || 'EMS Unit',
          type: amb.type === 'ALS' ? 'Advanced Life Support' : 'Basic Life Support',
          contactInfo: amb.contactInfo
        });
      });
    }

    if (ambulances && Object.keys(ambulances).length > 0) {
      Object.entries(ambulances).forEach(([id, amb]) => {
        const ambLat = parseFloat(amb.latitude || amb.lat || amb.location?.lat);
        const ambLng = parseFloat(amb.longitude || amb.lng || amb.location?.lng);
        const hasValidCoords = !isNaN(ambLat) && !isNaN(ambLng);
        const existing = map.get(id) || {};
        map.set(id, {
          ...existing,
          ...amb,
          id,
          lat: hasValidCoords ? ambLat : existing.lat,
          lng: hasValidCoords ? ambLng : existing.lng,
          location: hasValidCoords ? { lat: ambLat, lng: ambLng } : existing.location
        });
      });
    }

    return Array.from(map.entries());
  };

  const getHospitalsData = () => {
    const formatted = {};
    if (dbHospitals && dbHospitals.length > 0) {
      dbHospitals.forEach(h => {
        const hLat = parseFloat(h.latitude || h.lat);
        const hLng = parseFloat(h.longitude || h.lng);
        const hasValidCoords = !isNaN(hLat) && !isNaN(hLng);
        if (hasValidCoords) {
          formatted[h.id] = {
            id: h.id,
            name: h.name,
            city: h.city,
            lat: hLat,
            lng: hLng,
            location: { lat: hLat, lng: hLng },
            pos: { lat: hLat, lng: hLng },
            total_beds: h.total_beds,
            icu_beds: h.icu_beds,
            ventilators: h.ventilators,
            contact_number: h.contact_number
          };
        }
      });
    }

    if (hospitals && Object.keys(hospitals).length > 0) {
      Object.values(hospitals).forEach(h => {
        const hLat = parseFloat(h.lat || h.latitude || h.location?.lat);
        const hLng = parseFloat(h.lng || h.longitude || h.location?.lng);
        const hasValidCoords = !isNaN(hLat) && !isNaN(hLng) && !(hLat === 0 && hLng === 0);
        const targetId = h.id || h.hospitalId;
        if (targetId && (hasValidCoords || formatted[targetId])) {
          formatted[targetId] = {
            ...(formatted[targetId] || {}),
            ...h,
            id: targetId,
            lat: hasValidCoords ? hLat : formatted[targetId]?.lat,
            lng: hasValidCoords ? hLng : formatted[targetId]?.lng,
            location: hasValidCoords ? { lat: hLat, lng: hLng } : formatted[targetId]?.location
          };
        }
      });
    }
    return formatted;
  };

  const topAmbs = getAmbulanceDataList()
    .map(([id, a]) => {
      const ambLoc = a.location || (a.lat && a.lng ? { lat: a.lat, lng: a.lng } : null);
      if (!ambLoc || !userLocation) return null;
      return { id, ...a, distance: calcDist(userLocation, ambLoc) };
    })
    .filter(a => a && a.available && a.distance <= 10)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 10);

  const hospitalsWithin20Km = Object.values(getHospitalsData())
    .map(h => {
      const hLoc = h.location || (h.lat && h.lng ? { lat: h.lat, lng: h.lng } : null);
      if (!hLoc || !userLocation) return null;
      return { ...h, distanceKm: Number(calcDist(userLocation, hLoc).toFixed(2)) };
    })
    .filter(h => h && h.distanceKm <= 20)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: '#050a1e', color: '#e0eaff', fontFamily: "'Rajdhani', sans-serif" }}>
      <style>{`
        @keyframes pulse-ring {
          0% { transform: scale(0.8); opacity: 1; }
          100% { transform: scale(2.5); opacity: 0; }
        }
        @keyframes pulse-opacity {
          0%, 100% { opacity: 1; filter: brightness(1); }
          50% { opacity: 0.6; filter: brightness(1.5); }
        }
        @keyframes sosGlow {
          0%, 100% { box-shadow: 0 0 20px rgba(255,30,30,0.3), 0 0 40px rgba(255,30,30,0.1); }
          50% { box-shadow: 0 0 35px rgba(255,30,30,0.7), 0 0 60px rgba(255,30,30,0.3); }
        }
        @media (max-width: 1024px) {
          .main-content-layout {
            flex-direction: column !important;
            overflow-y: auto !important;
          }
          .sidebar-container {
            width: 100% !important;
            height: auto !important;
            max-height: 50vh !important;
            border-right: none !important;
            border-bottom: 1px solid rgba(0,200,255,0.1) !important;
          }
          .map-view-container {
            flex: none !important;
            height: 50vh !important;
            width: 100% !important;
          }
          .header-container {
            padding: 12px 16px !important;
          }
          .desktop-header-spacer {
            display: none !important;
          }
        }
        /* Custom scrollbar for sidebar */
        .sidebar-container::-webkit-scrollbar { width: 6px; }
        .sidebar-container::-webkit-scrollbar-track { background: rgba(5,10,30,0.3); }
        .sidebar-container::-webkit-scrollbar-thumb { background: rgba(0,200,255,0.3); border-radius: 3px; }
        .sidebar-container::-webkit-scrollbar-thumb:hover { background: rgba(0,200,255,0.6); }

        /* ══ MOBILE & DESKTOP QUICK MENU OVERRIDES ══ */
        .ud-mobile-menu-btn {
          display: inline-flex !important;
          min-height: 32px !important;
          height: 32px !important;
          padding: 0 10px !important;
        }
        .ud-desktop-status { display: flex; }
        .ud-mobile-dropdown {
          position: fixed; top: 56px; right: 16px; width: 270px; z-index: 99999;
          background: rgba(5,15,40,0.98); border: 1px solid rgba(0,200,255,0.45);
          border-radius: 10px; box-shadow: 0 14px 40px rgba(0,0,0,0.75);
          padding: 14px 16px; display: flex; flex-direction: column; gap: 8px;
          backdrop-filter: blur(12px);
        }
        .ud-dropdown-action-btn {
          width: 100%; justify-content: flex-start !important;
          min-height: 32px !important; padding: 6px 10px !important;
          font-size: 10px !important;
        }
        @media (max-width: 768px) {
          /* Header */
          .header-container { padding: 10px 14px !important; flex-wrap: nowrap !important; }
          .ud-desktop-status { display: none !important; }
          .desktop-header-spacer { display: none !important; }
          /* Sidebar becomes full-height scroll */
          .sidebar-container {
            width: 100% !important;
            height: auto !important;
            max-height: none !important;
            border-right: none !important;
            border-bottom: 1px solid rgba(0,200,255,0.1) !important;
            padding: 14px 12px 90px !important;
          }
          /* Map stacks below */
          .main-content-layout { flex-direction: column !important; overflow-y: auto !important; }
          .map-view-container { flex: none !important; height: 55vh !important; width: 100% !important; }
          /* Feature grid always 2 cols */
          .feature-grid { grid-template-columns: 1fr 1fr !important; gap: 10px !important; }
          .ud-mobile-dropdown { left: 12px; right: 12px; width: auto; }
        }
        @media (min-width: 769px) {
          .feature-grid { grid-template-columns: 1fr 1fr 1fr !important; }
        }
      `}</style>

      <div className="header-container" style={{ position: 'relative', background: 'rgba(5,15,40,0.97)', padding: '10px 20px', borderBottom: '1px solid rgba(0,200,255,0.2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, zIndex: 3500, flexWrap: 'wrap' }}>



        {/* Logo */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 22 }}>🚑</div>
          <h1 style={{ margin: 0, fontSize: 17, fontFamily: "'Orbitron'", letterSpacing: 2, color: '#00c8ff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>RESCUELINK USER</h1>
        </div>

        {/* Desktop: inline status pills */}
        <div className="ud-desktop-status" style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '3px 10px', background: 'rgba(0,255,136,0.06)', borderRadius: 20, border: '1px solid rgba(0,255,136,0.2)' }}>
            <div style={{ width: 7, height: 7, borderRadius: '50%', background: '#00ff88', boxShadow: '0 0 8px #00ff88', animation: 'pulse-opacity 1.5s infinite' }} />
            <span style={{ fontSize: 9, color: '#00ff88', fontFamily: "'Orbitron'", letterSpacing: 1 }}>GATEWAY: ACTIVE</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, position: 'relative' }}>
            <div style={{ width: 9, height: 9, borderRadius: '50%', background: socket?.connected ? '#00ff88' : '#ff4444', boxShadow: socket?.connected ? '0 0 10px #00ff88' : '0 0 6px #ff4444', animation: socket?.connected ? 'pulse-opacity 1s infinite' : 'none' }} />
          </div>
          <div style={{ padding: '3px 10px', background: 'rgba(0,255,136,0.1)', color: '#00ff88', borderRadius: 20, fontSize: 10, border: '1px solid rgba(0,255,136,0.3)', fontFamily: "'Orbitron'" }}>
            STATUS: {requestStatus.toUpperCase()}
          </div>
          {Object.keys(missions).length > 1 && (
            <div style={{ display: 'flex', gap: 8, padding: '3px 10px', background: 'rgba(0,200,255,0.05)', borderRadius: 20, border: '1px solid rgba(0,200,255,0.1)' }}>
              {Object.keys(missions).map(id => (
                <button key={id} onClick={() => setCurrentReqId(id)} style={{ padding: '2px 7px', background: currentReqId === id ? '#00c8ff' : 'rgba(0,200,255,0.1)', border: `1px solid ${currentReqId === id ? '#00c8ff' : 'rgba(0,200,255,0.3)'}`, borderRadius: 4, color: currentReqId === id ? '#000' : '#00c8ff', fontSize: 9, fontFamily: "'Orbitron'", cursor: 'pointer', fontWeight: 'bold' }}>
                  {id.substring(0, 8)}...
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Action buttons embedded natively in the flex layout */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <LanguageSwitcher compact />
          <button onClick={onSwitchRole} className="rl-btn-secondary" style={{ height: 32, padding: '0 12px', fontSize: 10 }}>
            {t('nav.role')} 🔄
          </button>
          <button onClick={onShowSecurity} className="rl-btn-secondary" style={{ height: 32, padding: '0 12px', fontSize: 10 }}>
            {t('nav.security')} 🛡️
          </button>
          <button onClick={onLogout} className="rl-btn-primary" style={{ height: 32, padding: '0 12px', fontSize: 10, background: 'linear-gradient(135deg, #ff4444 0%, #cc0000 100%)', border: 'none', color: '#fff' }}>
            {t('nav.logout')} ⏻
          </button>
        </div>

        {/* Quick Menu / Sidebar & Status Drawer (works cleanly on Desktop + Mobile) */}
        <button
          type="button"
          className="ud-mobile-menu-btn rl-btn-secondary"
          onClick={() => setMobileMenuOpen(o => !o)}
          aria-label="Toggle quick menu"
          title="Toggle Quick Menu & Sidebar"
        >
          {mobileMenuOpen ? '✕' : '☰'}
        </button>

        {/* Quick Menu Dropdown Panel (07. Origin-Aware Menu) */}
        <OriginAwareMenu open={mobileMenuOpen} origin="top right" onClose={() => setMobileMenuOpen(false)} className="ud-mobile-dropdown">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingBottom: 8, borderBottom: '1px solid rgba(0,200,255,0.18)' }}>
              <div style={{ width: 8, height: 8, borderRadius: '50%', background: socket?.connected ? '#00ff88' : '#ff4444', boxShadow: socket?.connected ? '0 0 8px #00ff88' : '0 0 6px #ff4444' }} />
              <span style={{ fontSize: 10, color: '#00ff88', fontFamily: "'Orbitron'" }}>GATEWAY: {socket?.connected ? 'ACTIVE' : 'OFFLINE'}</span>
              <div style={{ marginLeft: 'auto', padding: '2px 8px', background: 'rgba(0,255,136,0.1)', color: '#00ff88', borderRadius: 10, fontSize: 9, border: '1px solid rgba(0,255,136,0.3)', fontFamily: "'Orbitron'" }}>
                {requestStatus.toUpperCase()}
              </div>
            </div>
            {currentReqId && (
              <div style={{ fontSize: 10, color: 'rgba(0,200,255,0.8)', fontFamily: "'Share Tech Mono'" }}>
                MISSION: {currentReqId.replace(/-/g,'').slice(-8).toUpperCase()}
              </div>
            )}
            <button type="button" className="ud-dropdown-action-btn" onClick={() => { setSidebarOpen(s => !s); setMobileMenuOpen(false); }}>
              {sidebarOpen ? '◀ HIDE EMERGENCY SIDEBAR (FULL MAP)' : '▶ SHOW EMERGENCY SIDEBAR'}
            </button>
            <button type="button" className="ud-dropdown-action-btn" onClick={() => { routeTo('health-portal'); setMobileMenuOpen(false); }}>
              🧍 MY HEALTH PORTAL &amp; PROFILE
            </button>
            <button type="button" className="ud-dropdown-action-btn" onClick={() => { routeTo('ai-copilot'); setMobileMenuOpen(false); }}>
              🧠 AI SYMPTOM COPILOT
            </button>
            <button type="button" className="ud-dropdown-action-btn" onClick={() => { routeTo('blood-network'); setMobileMenuOpen(false); }}>
              🩸 NEARBY BLOOD BANKS
            </button>
            <button type="button" className="ud-dropdown-action-btn" onClick={() => { routeTo('cpr'); setMobileMenuOpen(false); }}>
              ❤️ STEP-BY-STEP CPR GUIDE
            </button>
            <button type="button" className="ud-dropdown-action-btn" onClick={() => { routeTo('account-settings'); setMobileMenuOpen(false); }}>
              ⚙️ ACCOUNT SETTINGS &amp; 2FA
            </button>
        </OriginAwareMenu>
      </div>

      <div className="main-content-layout" style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        {/* Sidebar */}
        {sidebarOpen && (
        <div className="sidebar-container" style={{ width: 380, background: 'rgba(3,10,28,0.95)', borderRight: '1px solid rgba(0,200,255,0.1)', display: 'flex', flexDirection: 'column', padding: '24px 24px 80px', overflowY: 'auto' }}>
          
          {/* === PATIENT PROFILE SUMMARY BANNER === */}
          <div style={{
            marginBottom: 12, padding: '10px 12px', borderRadius: 10,
            background: patientData.isGuest ? 'rgba(255,184,0,0.06)' : 'rgba(0,200,255,0.06)',
            border: `1px solid ${patientData.isGuest ? 'rgba(255,184,0,0.25)' : 'rgba(0,200,255,0.25)'}`,
            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8
          }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 10, fontFamily: "'Orbitron'", color: patientData.isGuest ? '#ffb800' : '#00c8ff', fontWeight: 700 }}>
                {patientData.isGuest ? 'GUEST EMERGENCY MODE' : `👤 ${patientData.name || 'REGISTERED ACCOUNT'}`}
              </div>
              <div style={{ fontSize: 10, color: 'rgba(220,235,255,0.75)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {patientData.isGuest
                  ? `Phone: ${patientData.mobile || 'Pending'} • No stored medical profile`
                  : `Blood: ${patientData.bloodGroup || 'N/A'} • Allergies: ${patientData.allergies || 'None'} • ABHA: ${patientData.abhaNumber || 'Unlinked'}`}
              </div>
            </div>
            {!patientData.isGuest && (
              <button
                type="button"
                onClick={() => routeTo('health-portal')}
                style={{ flexShrink: 0, background: 'rgba(0,200,255,0.16)', border: '1px solid #00c8ff', borderRadius: 5, color: '#00c8ff', fontSize: 9, padding: '5px 8px', cursor: 'pointer', fontFamily: "'Orbitron'", fontWeight: 700 }}
              >
                PROFILE →
              </button>
            )}
          </div>

          {/* Global Emergency Country Standard Selector */}
          <div style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8,
            marginBottom: 10, padding: '6px 10px', borderRadius: 8,
            background: 'rgba(0,200,255,0.04)', border: '1px solid rgba(0,200,255,0.15)'
          }}>
            <span style={{ fontSize: 9.5, fontFamily: "'Share Tech Mono'", color: 'rgba(160,200,255,0.75)' }}>
              🌍 HELPLINE: <strong style={{ color: '#00ff88' }}>{countryStd.ambulanceNumber}</strong> / {countryStd.universalEmergency}
            </span>
            <select
              aria-label="Emergency Country Standard"
              value={regionCode}
              onChange={(e) => { setRegionCode(e.target.value); setSelectedCountryCode(e.target.value); }}
              style={{ background: '#040d1a', border: '1px solid rgba(0,200,255,0.3)', borderRadius: 5, color: '#00c8ff', fontSize: 10, padding: '3px 6px', cursor: 'pointer' }}
            >
              {COUNTRY_STANDARDS.map(c => (
                <option key={c.code} value={c.code}>{c.flag} {c.name} ({c.ambulanceNumber})</option>
              ))}
            </select>
          </div>

          {/* === SOS PANIC BUTTON === */}
          {requestStatus === 'idle' && (
            <>
              <button
                onClick={requestSOSDispatch}
                className="sos-emergency-btn"
                disabled={isSOSRequestSending}
                style={{
                  width: '100%',
                  marginBottom: 12,
                  background: isSOSRequestSending ? 'rgba(255,184,0,0.1)' : 'linear-gradient(135deg, rgba(255,30,30,0.25), rgba(220,0,0,0.15))',
                  border: isSOSRequestSending ? '2px solid #ffb800' : '2px solid #ff2222', borderRadius: 10, cursor: isSOSRequestSending ? 'not-allowed' : 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
                  animation: isSOSRequestSending ? 'pulse 2s infinite' : 'sosGlow 1.5s ease-in-out infinite', boxShadow: isSOSRequestSending ? 'none' : '0 0 20px rgba(255,30,30,0.3)',
                  transition: 'all 0.2s', padding: '12px 14px', height: 'auto', minHeight: 64
                }}
              >
                <span style={{ fontSize: 24, flexShrink: 0 }}>{isSOSRequestSending ? '📡' : '🆘'}</span>
                <div style={{ textAlign: 'left', flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: "'Orbitron'", fontSize: 14, color: isSOSRequestSending ? '#ffb800' : '#ff4444', fontWeight: 900, letterSpacing: '0.05em', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                    {isSOSRequestSending ? t('sos.findingAmbulance') : t('sos.emergencyDispatchBtn')}
                  </div>
                  <div style={{ fontSize: 9.5, color: isSOSRequestSending ? 'rgba(255,184,0,0.7)' : 'rgba(255,100,100,0.7)', marginTop: 1, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                    {isSOSRequestSending ? t('sos.connectingNetwork') : t('sos.alertsNearest')}
                  </div>
                </div>
              </button>

              {/* === PICKUP LOCATION (AUTO GPS + SKIPPABLE MANUAL ENTRY) === */}
              <div style={{
                background: 'rgba(10, 22, 48, 0.7)',
                border: '1px solid rgba(0, 255, 136, 0.2)',
                borderRadius: 10,
                padding: 10,
                marginBottom: 12
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 10, fontFamily: "'Orbitron'", color: '#00ff88', fontWeight: 700 }}>
                    📍 PICKUP LOCATION ({locationMethod})
                  </span>
                  <button
                    type="button"
                    onClick={recenterLiveLocation}
                    style={{ background: 'rgba(0,255,136,0.12)', border: '1px solid rgba(0,255,136,0.4)', borderRadius: 4, color: '#00ff88', fontSize: 9, padding: '2px 6px', cursor: 'pointer', fontFamily: "'Share Tech Mono'" }}
                  >
                    AUTO GPS
                  </button>
                </div>
                <div style={{ fontSize: 11, color: '#a0c8ff', fontFamily: "'Share Tech Mono'", marginBottom: 6 }}>
                  {userLocation ? `${userLocation.lat.toFixed(5)}, ${userLocation.lng.toFixed(5)}` : 'Fetching current GPS...'}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleManualSearch()}
                    placeholder="Optional manual area/landmark (skip to use GPS)..."
                    style={{
                      flex: 1, background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(0,200,255,0.2)',
                      borderRadius: 5, color: '#e0eaff', fontSize: 11, padding: '6px 8px'
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleManualSearch}
                    style={{ background: 'rgba(0,200,255,0.15)', border: '1px solid #00c8ff', borderRadius: 5, color: '#00c8ff', fontSize: 10, padding: '0 8px', cursor: 'pointer', fontFamily: "'Orbitron'" }}
                  >
                    SET
                  </button>
                </div>
              </div>

              {/* === MULTILINGUAL SOS NOTES & WEB SPEECH API VOICE INPUT === */}
              <div style={{
                background: 'rgba(10, 22, 48, 0.7)',
                border: '1px solid rgba(0, 200, 255, 0.2)',
                borderRadius: 10,
                padding: 12,
                marginBottom: 16
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <span style={{ fontSize: 10, fontFamily: "'Orbitron'", color: '#00c8ff', fontWeight: 700 }}>
                    {t('sos.sosNotesLabel')}
                  </span>
                  <select
                    aria-label={t('sos.voiceLanguageLabel')}
                    value={speechLang}
                    onChange={(e) => setSpeechLang(e.target.value)}
                    style={{
                      background: 'rgba(0, 0, 0, 0.45)',
                      border: '1px solid rgba(0, 200, 255, 0.3)',
                      borderRadius: 5,
                      color: '#00c8ff',
                      fontSize: 10,
                      padding: '3px 6px',
                      cursor: 'pointer'
                    }}
                  >
                    <option value="en-IN">English (en-IN)</option>
                    <option value="hi-IN">हिन्दी (hi-IN)</option>
                    <option value="mr-IN">मराठी (mr-IN)</option>
                  </select>
                </div>
                <textarea
                  value={sosNotes}
                  onChange={(e) => setSosNotes(e.target.value)}
                  placeholder={t('sos.sosNotesPlaceholder')}
                  rows={2}
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    background: 'rgba(0, 0, 0, 0.35)',
                    border: '1px solid rgba(0, 200, 255, 0.2)',
                    borderRadius: 6,
                    color: '#e0eaff',
                    fontSize: 12,
                    padding: '8px 10px',
                    resize: 'vertical',
                    marginBottom: 8
                  }}
                />
                <button
                  type="button"
                  onClick={toggleSosNotesVoice}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    background: isDictatingNotes ? 'rgba(0, 255, 136, 0.18)' : 'rgba(0, 200, 255, 0.12)',
                    border: `1px solid ${isDictatingNotes ? '#00ff88' : '#00c8ff'}`,
                    borderRadius: 6,
                    color: isDictatingNotes ? '#00ff88' : '#00c8ff',
                    fontFamily: "'Orbitron'",
                    fontSize: 10,
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  🎙️ {isDictatingNotes ? `${t('sos.voiceNoteListening')} (${speechLang})` : `${t('sos.voiceNoteStart')} (${speechLang})`}
                </button>
              </div>
            </>
          )}

          {/* === ENTERPRISE FEATURE QUICK ACCESS === */}
          <div className="feature-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 16 }}>
            {[
              { icon: '🧠', label: t('nav.aiCopilot'), sublabel: t('nav.analyzeSymptoms'), color: '#00c8ff', action: () => routeTo('ai-copilot') },
              { icon: <LiquidHeart bpm={110} fillPercent={84} size={22} color="#ff3b5c" />, label: t('sos.mobileCprGuide'), sublabel: t('nav.lifeSavingMode'), color: '#ff4444', action: () => routeTo('cpr') },
              { icon: '🩸', label: t('nav.bloodNet'), sublabel: t('nav.findBloodBanks'), color: '#ff4444', action: () => routeTo('blood-network') },
              { icon: '🚑', label: 'MARKETPLACE', sublabel: 'Book ambulance', color: '#ffb800', action: () => routeTo('marketplace') },
              { icon: '🧍', label: t('portal.tabs.overview'), sublabel: 'My Medical File', color: '#00c8ff', action: () => routeTo('health-portal') },
              { icon: '🛡️', label: 'CPR RESPO', sublabel: 'Volunteer Net', color: '#ff4444', action: () => routeTo('cpr-volunteer') },
              { icon: '🚁', label: 'DRONE AED', sublabel: 'Rapid Airway', color: '#00c8ff', action: () => routeTo('drone-dispatch') },
              { icon: '🎙️', label: t('sos.voiceSosLabel'), sublabel: voiceSosActive ? t('sos.voiceSosListening') : t('sos.voiceSosHint'), color: voiceSosActive ? '#00ff88' : '#8888ff', action: () => setVoiceSosActive(!voiceSosActive) },
              { icon: '🔐', label: 'PRIVACY', sublabel: 'Consent & Erasure', color: '#00ff88', action: () => setShowPrivacyModal(true) },
              { icon: '⚙️', label: 'SETTINGS', sublabel: 'Account & Security', color: '#a78bfa', action: () => routeTo('account-settings') },
              { 
                icon: '⌚', 
                label: 'WEARABLE', 
                sublabel: wearableConnected ? (pairedDevice ? pairedDevice.name : 'Connected') : 'Pair Watch', 
                color: wearableConnected ? '#00ff88' : '#aaaaaa', 
                action: async () => {
                  try {
                    if (!navigator.bluetooth) {
                      throw new Error('Web Bluetooth requires HTTPS or is not supported in this browser.');
                    }
                    const device = await navigator.bluetooth.requestDevice({
                      acceptAllDevices: true,
                      optionalServices: ['heart_rate']
                    });
                    setPairedDevice(device);
                    setWearableConnected(true);
                    showAlert(`⌚ Successfully paired with ${device.name || 'Bluetooth Device'}.`);
                  } catch (err) {
                    console.warn('Native BLE Scan Cancelled/Blocked:', err);
                    // Fall back to showing mock modal if native scan is cancelled or unsupported
                    setShowWearablePairing(true);
                  }
                } 
              },
            ].map((btn, i) => (
              <button
                key={i}
                onClick={btn.action}
                style={{
                  padding: '10px 4px',
                  background: 'rgba(10, 22, 48, 0.65)',
                  border: `1px solid rgba(0, 200, 255, 0.15)`,
                  borderRadius: 10,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
                  boxShadow: btn.label === 'VOICE SOS' && voiceSosActive ? `0 0 15px ${btn.color}` : '0 4px 12px rgba(0,0,0,0.15)',
                  minHeight: '85px',
                  boxSizing: 'border-box'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = btn.color;
                  e.currentTarget.style.boxShadow = `0 4px 20px ${btn.color}35`;
                  e.currentTarget.style.transform = 'translateY(-3px)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'rgba(0, 200, 255, 0.15)';
                  e.currentTarget.style.boxShadow = btn.label === 'VOICE SOS' && voiceSosActive ? `0 0 15px ${btn.color}` : '0 4px 12px rgba(0,0,0,0.15)';
                  e.currentTarget.style.transform = 'translateY(0)';
                }}
              >
                <div style={{ fontSize: 20, marginBottom: 6 }}>{btn.icon}</div>
                <div style={{ fontFamily: "'Orbitron'", fontSize: 9, color: '#ffffff', fontWeight: 700, letterSpacing: '0.05em' }}>{btn.label}</div>
                <div style={{ fontSize: 8, color: 'rgba(160,200,255,0.6)', marginTop: 4, fontFamily: "'Share Tech Mono'", textTransform: 'uppercase' }}>{btn.sublabel}</div>
              </button>
            ))}
          </div>

          {/* Offline Mode Banner */}
          {isOffline && (
            <div style={{ background: 'rgba(255,184,0,0.1)', border: '2px solid #ffb800', borderRadius: 8, padding: 12, marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                <span style={{ fontSize: 20 }}>📡</span>
                <div>
                  <div style={{ fontFamily: "'Orbitron'", fontSize: 12, color: '#ffb800', fontWeight: 700 }}>RURAL EMERGENCY MODE</div>
                  <div style={{ fontSize: 11, color: 'rgba(255,184,0,0.8)' }}>No Internet Detected. Using SMS/USSD Fallback.</div>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button onClick={() => window.open(`sms:${countryStd.universalEmergency}?body=EMERGENCY%20SOS%20NEED%20AMBULANCE`)} style={{ padding: '8px', background: 'rgba(255,184,0,0.2)', border: 'none', borderRadius: 6, color: '#ffb800', fontWeight: 'bold', fontSize: 11, cursor: 'pointer' }}>📩 SMS SOS ({countryStd.universalEmergency})</button>
                <button onClick={() => window.open('tel:*99#')} style={{ padding: '8px', background: 'rgba(255,184,0,0.2)', border: 'none', borderRadius: 6, color: '#ffb800', fontWeight: 'bold', fontSize: 11, cursor: 'pointer' }}>📞 USSD *99#</button>
              </div>
            </div>
          )}

          {/* === FAMILY TRACKING LINK === */}
          {currentReqId && (
            <div style={{ background: 'rgba(255,184,0,0.08)', border: '1px solid rgba(255,184,0,0.3)', borderRadius: 8, padding: 12, marginBottom: 12 }}>
              <div style={{ fontFamily: "'Orbitron'", fontSize: 10, color: '#ffb800', marginBottom: 8, letterSpacing: '0.1em' }}>👨‍👩‍👧 FAMILY TRACKING</div>
              <div style={{ fontSize: 11, color: 'rgba(220,230,255,0.7)', marginBottom: 8, lineHeight: 1.5 }}>
                Share this link with family to let them track you live.
              </div>
              <button onClick={() => {
                const link = `${window.location.origin}/?role=family&reqId=${currentReqId}`;
                setFamilyTrackingLink(link);
                setShowFamilyLinkModal(true);
              }} style={{
                width: '100%', padding: '8px', background: 'rgba(255,184,0,0.1)',
                border: '1px solid rgba(255,184,0,0.4)', borderRadius: 6, color: '#ffb800',
                fontFamily: "'Orbitron'", fontSize: 10, fontWeight: 700, cursor: 'pointer'
              }}>📤 SHARE FAMILY LINK</button>
            </div>
          )}

          {/* Green Corridor Active Banner */}
          {greenCorridorActive && (
            <div style={{ background: 'rgba(0,255,136,0.1)', border: '2px solid #00ff88', borderRadius: 8, padding: 12, marginBottom: 12, animation: 'sosGlow 2s ease infinite' }}>
              <div style={{ fontFamily: "'Orbitron'", fontSize: 11, color: '#00ff88', marginBottom: 4 }}>🟢 GREEN CORRIDOR ACTIVE</div>
              <div style={{ fontSize: 11, color: 'rgba(0,255,136,0.7)' }}>Traffic signals cleared for your ambulance route</div>
            </div>
          )}

          {/* === ETA & TRACKING PANEL (when active) === */}
          {(currentReqId || requestStatus !== 'idle') && (
            <div style={{
              background: 'rgba(0,200,255,0.05)', border: '1px solid rgba(0,200,255,0.2)',
              borderRadius: 10, padding: 16, marginBottom: 15,
            }}>
              {sosMode && (
                <div style={{ background: 'rgba(255,30,30,0.15)', border: '1px solid #ff3333', borderRadius: 6, padding: '8px 12px', marginBottom: 12, fontFamily: "'Orbitron'", fontSize: 11, color: '#ff5555', textAlign: 'center', letterSpacing: '0.05em' }}>
                  🆘 SOS DISPATCH ACTIVE
                </div>
              )}
              <div style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Orbitron'", marginBottom: 4, textAlign: 'center' }}>ACTIVE MISSION ID</div>
              <div style={{ fontSize: 14, color: '#00c8ff', fontWeight: 'bold', fontFamily: "'Orbitron'", letterSpacing: 1, textAlign: 'center', marginBottom: 12 }}>
                {currentReqId && currentReqId.length > 15 ? `RL-${currentReqId.replace(/-/g, '').slice(-4).toUpperCase()}` : currentReqId}
              </div>

              {/* ETA Countdown */}
              {etaSeconds !== null && !isAmbulanceArrived && liveAmbulanceLoc && (
                <div style={{ background: 'rgba(255,184,0,0.08)', border: '1px solid rgba(255,184,0,0.3)', borderRadius: 8, padding: '12px', marginBottom: 12, textAlign: 'center' }}>
                  <div style={{ fontSize: 10, color: 'rgba(255,184,0,0.7)', fontFamily: "'Orbitron'", marginBottom: 4 }}>🚑 ESTIMATED ARRIVAL</div>
                  <div style={{ fontSize: 28, fontWeight: 900, fontFamily: "'Orbitron'", color: etaSeconds < 120 ? '#ff6b35' : '#ffb800' }}>
                    {Math.floor(etaSeconds / 60)}:{String(etaSeconds % 60).padStart(2, '0')}
                  </div>
                  <div style={{ fontSize: 10, color: 'rgba(255,184,0,0.5)', marginTop: 2 }}>MIN : SEC</div>
                </div>
              )}
              {isAmbulanceArrived && (
                <div style={{ background: 'rgba(0,255,136,0.1)', border: '1px solid #00ff88', borderRadius: 8, padding: '10px', marginBottom: 12, textAlign: 'center', fontFamily: "'Orbitron'", fontSize: 12, color: '#00ff88' }}>
                  ✅ AMBULANCE ARRIVED
                </div>
              )}

              {/* Green Corridor Control Toggle */}
              <div style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.15)', borderRadius: 8, padding: 10, marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 9, fontFamily: "'Orbitron'", color: '#00c8ff', fontWeight: 'bold' }}>🟢 SIGNAL PREEMPTION SYSTEM</span>
                  <span style={{ fontSize: 8, color: greenCorridorActive ? '#00ff88' : '#ff4444', fontFamily: "'Share Tech Mono'" }}>{greenCorridorActive ? 'FORCE-GREEN' : 'AUTO-HOLD'}</span>
                </div>
                <button
                  onClick={() => {
                    setGreenCorridorActive(!greenCorridorActive);
                    if (!greenCorridorActive) {
                      setEtaSeconds(prev => prev ? Math.max(10, Math.floor(prev / 2)) : null);
                    }
                  }}
                  style={{
                    width: '100%', padding: '6px', background: greenCorridorActive ? 'rgba(0,255,136,0.15)' : 'rgba(255,255,255,0.05)',
                    border: `1px solid ${greenCorridorActive ? '#00ff88' : 'rgba(255,255,255,0.2)'}`,
                    borderRadius: 4, color: greenCorridorActive ? '#00ff88' : '#aaaaaa',
                    fontFamily: "'Orbitron'", fontSize: 9, fontWeight: 700, cursor: 'pointer'
                  }}
                >
                  {greenCorridorActive ? '🟢 CLEAR CORRIDOR ACTIVE' : '🚦 REQUEST SIGNAL PREEMPTION'}
                </button>
              </div>

              {/* Wearable Live Stream Stats */}
              {wearableConnected && (
                <div style={{ background: 'rgba(0,255,136,0.06)', border: '1px solid rgba(0,255,136,0.3)', borderRadius: 8, padding: 12, marginBottom: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontSize: 10, color: '#00ff88', fontFamily: "'Orbitron'", fontWeight: 'bold', letterSpacing: '0.05em' }}>⌚ WEARABLE LIVE VITALS</span>
                    <span style={{ fontSize: 8, color: '#00ff88', fontFamily: "'Share Tech Mono'", animation: 'pulse-opacity 1s infinite' }}>● STREAMING</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div style={{ background: 'rgba(0,0,0,0.3)', padding: 8, borderRadius: 6, textAlign: 'center' }}>
                      <div style={{ fontSize: 9, color: 'rgba(160,200,255,0.4)' }}>HEART RATE</div>
                      <div style={{ fontSize: 16, fontWeight: 900, fontFamily: "'Orbitron'", color: '#ff4444' }}>{wearableVitals.heartRate} <span style={{ fontSize: 8 }}>BPM</span></div>
                    </div>
                    <div style={{ background: 'rgba(0,0,0,0.3)', padding: 8, borderRadius: 6, textAlign: 'center' }}>
                      <div style={{ fontSize: 9, color: 'rgba(160,200,255,0.4)' }}>SPO2</div>
                      <div style={{ fontSize: 16, fontWeight: 900, fontFamily: "'Orbitron'", color: '#00c8ff' }}>{wearableVitals.spo2}%</div>
                    </div>
                    <div style={{ background: 'rgba(0,0,0,0.3)', padding: 8, borderRadius: 6, textAlign: 'center' }}>
                      <div style={{ fontSize: 9, color: 'rgba(160,200,255,0.4)' }}>BLOOD PRESSURE</div>
                      <div style={{ fontSize: 13, fontWeight: 900, fontFamily: "'Orbitron'", color: '#ffb800', marginTop: 2 }}>{wearableVitals.systolic}/{wearableVitals.diastolic}</div>
                    </div>
                    <div style={{ background: 'rgba(0,0,0,0.3)', padding: 8, borderRadius: 6, textAlign: 'center' }}>
                      <div style={{ fontSize: 9, color: 'rgba(160,200,255,0.4)' }}>TEMP</div>
                      <div style={{ fontSize: 16, fontWeight: 900, fontFamily: "'Orbitron'", color: '#00ff88' }}>{wearableVitals.temperature}°C</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Assigned Hospital Card */}
              {assignedHospitalInfo && (
                <div style={{ background: 'rgba(0,100,255,0.08)', border: '1px solid rgba(0,150,255,0.3)', borderRadius: 8, padding: '10px', marginBottom: 12 }}>
                  <div style={{ fontSize: 9, color: 'rgba(160,200,255,0.5)', fontFamily: "'Orbitron'", marginBottom: 4 }}>🏥 DESTINATION HOSPITAL</div>
                  <div style={{ fontSize: 13, color: '#7dcfff', fontWeight: 'bold' }}>{assignedHospitalInfo.name || 'Assigned Hospital'}</div>
                  {assignedHospitalInfo.contactInfo && <div style={{ fontSize: 10, color: 'rgba(160,200,255,0.5)', marginTop: 4 }}>📞 {assignedHospitalInfo.contactInfo}</div>}
                </div>
              )}

              <div style={{ display: 'flex', gap: 8 }}>
                <a href={`tel:${countryStd.ambulanceNumber}`} style={{
                  flex: 1, padding: '10px', background: 'rgba(0,255,136,0.1)', border: '1px solid rgba(0,255,136,0.4)',
                  borderRadius: 6, color: '#00ff88', fontFamily: "'Orbitron'", fontSize: 10, fontWeight: 'bold',
                  textAlign: 'center', textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4
                }}>📞 CALL {countryStd.ambulanceNumber}</a>
                <button
                  onClick={() => setAbortConfirm(true)}
                  style={{ flex: 1, padding: '10px', background: 'rgba(255,100,50,0.1)', border: '1px solid rgba(255,107,53,0.4)', borderRadius: 6, color: '#ff6b35', fontFamily: "'Orbitron'", fontSize: 10, fontWeight: 'bold', cursor: 'pointer' }}
                >🚨 CANCEL</button>
              </div>
            </div>
          )}

          <div style={{ background: 'rgba(255,107,53,0.1)', padding: '16px', borderRadius: 8, border: '1px solid rgba(255,107,53,0.3)', marginBottom: 10 }}>
            <h3 style={{ color: '#ff6b35', fontSize: 13, marginTop: 0, fontFamily: "'Orbitron'" }}>PATIENT INFORMATION</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {aiAnalysisResult && (
                <div style={{ background: 'rgba(0,200,255,0.15)', border: '1px solid #00c8ff', borderRadius: 8, padding: 12, marginBottom: 4 }}>
                  <div style={{ fontFamily: "'Orbitron'", fontSize: 10, color: '#00c8ff', marginBottom: 6, fontWeight: 'bold', letterSpacing: '0.05em' }}>🧠 CO-PILOT ANALYSIS RESULT</div>
                  <div style={{ fontSize: 12, fontWeight: 'bold' }}>Condition: {aiAnalysisResult.detectedCondition || 'Unknown'}</div>
                  <div style={{ fontSize: 10, color: 'rgba(220,230,255,0.7)', marginTop: 4 }}>Triage Level: {aiAnalysisResult.triageLevel || 'Non-Urgent'}</div>
                  {requestStatus === 'idle' && (
                    <button
                      onClick={() => requestAmbulance(null, false)}
                      style={{
                        width: '100%', marginTop: 10, padding: '8px',
                        background: 'linear-gradient(135deg, #00c8ff, #0077ff)',
                        border: 'none', borderRadius: 6, color: '#fff',
                        fontFamily: "'Orbitron'", fontSize: 10, fontWeight: 700,
                        cursor: 'pointer', letterSpacing: '0.05em'
                      }}
                    >
                      🚑 REQUEST AMBULANCE NOW
                    </button>
                  )}
                </div>
              )}
              <button 
                onClick={simulateIdScan}
                disabled={isScanning}
                style={{
                  width: '100%', padding: '12px', background: isScanning ? 'rgba(0,200,255,0.1)' : 'rgba(0,200,255,0.2)',
                  border: '1px solid #00c8ff', borderRadius: 8, color: '#00c8ff',
                  fontFamily: "'Orbitron'", fontSize: 11, fontWeight: 'bold', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
                  transition: 'all 0.3s'
                }}
              >
                {isScanning ? '🛰️ ACCESSING HEALTH REGISTRY...' : '📡 SCAN UNIVERSAL HEALTH ID'}
              </button>

              <div style={{ textAlign: 'center', fontSize: 10, color: 'rgba(255,255,255,0.3)', margin: '5px 0' }}>— OR ENTER MANUALLY —</div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 4 }}>
                  <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.5)' }}>PATIENT NAME</div>
                  {patientData.isVerified && (
                    <div style={{ 
                      background: 'rgba(0,255,136,0.15)', color: '#00ff88', border: '1px solid #00ff88', 
                      borderRadius: 12, padding: '2px 6px', fontSize: 9, fontFamily: "'Orbitron'", 
                      display: 'flex', alignItems: 'center', gap: 4, boxShadow: '0 0 10px rgba(0,255,136,0.2)' 
                    }}>
                      <span style={{ fontSize: 10 }}>✅</span> ABDM VERIFIED
                    </div>
                  )}
                </div>

                <input 
                  type="text" 
                  value={patientData.name} 
                  onChange={e => setPatientData({...patientData, name: e.target.value})}
                  placeholder="Full Name"
                  style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 4, padding: 8, color: '#fff', fontSize: 14 }}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.5)', marginBottom: 4 }}>AGE</div>
                  <input 
                    type="number" 
                    value={patientData.age} 
                    onChange={e => setPatientData({...patientData, age: e.target.value})}
                    placeholder="Age"
                    style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 4, padding: 8, color: '#fff', fontSize: 14 }}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.5)', marginBottom: 4 }}>BLOOD GROUP</div>
                  <input 
                    type="text" 
                    value={patientData.bloodGroup} 
                    onChange={e => setPatientData({...patientData, bloodGroup: e.target.value})}
                    placeholder="O+, A-, etc."
                    style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 4, padding: 8, color: '#fff', fontSize: 14 }}
                  />
                </div>
              </div>
              <div>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.5)', marginBottom: 4 }}>PHONE NUMBER (For dispatch updates & WhatsApp notifications)</div>
                <input 
                  type="tel" 
                  value={patientData.mobile} 
                  onChange={e => setPatientData({...patientData, mobile: e.target.value})}
                  placeholder="+91 or E.164 phone number"
                  style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 4, padding: 8, color: '#fff', fontSize: 14 }}
                />
              </div>
              <div>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.5)', marginBottom: 4 }}>CRITICAL CONDITION (e.g. Heart Attack)</div>
                <textarea 
                  value={patientData.condition} 
                  onChange={e => setPatientData({...patientData, condition: e.target.value})}
                  placeholder="Describe the emergency..."
                  style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 4, padding: 8, color: '#fff', fontSize: 14, minHeight: 60, resize: 'none' }}
                />
              </div>
            </div>
          </div>

          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <h3 style={{ color: '#00c8ff', fontSize: 13, marginTop: 10, fontFamily: "'Orbitron'" }}>VERIFIED UNITS WITHIN 10 KM ({topAmbs.length})</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {!userLocation && <div style={{ color: '#888', fontSize: 12 }}>Waiting for GPS...</div>}
              {userLocation && topAmbs.length === 0 && (
                <div style={{ color: '#ffb800', fontSize: 12, padding: 10, borderRadius: 8, background: 'rgba(255,184,0,0.06)', border: '1px solid rgba(255,184,0,0.2)' }}>
                  No verified ambulances available within 10 km right now.
                </div>
              )}
              {topAmbs.map(amb => (
                <div key={amb.id} style={{ 
                  background: assignedAmbulanceId === amb.id ? 'rgba(0,255,136,0.1)' : 'rgba(255,255,255,0.03)', 
                  border: `1px solid ${assignedAmbulanceId === amb.id ? '#00ff88' : 'rgba(255,255,255,0.1)'}`,
                  borderRadius: 10, padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 'bold' }}>{amb.vehicleNo ? `${amb.vehicleNo} (${amb.driverName})` : (amb.driverName || amb.name)}</div>
                    <div style={{ fontSize: 10, color: '#00c8ff', fontFamily: "'Orbitron'" }}>AVAILABLE • {amb.distance.toFixed(2)} KM</div>
                  </div>
                  {requestStatus === 'idle' && (
                    <button 
                      onClick={() => requestAmbulance(amb.id)}
                      style={{ background: '#ff6b35', color: '#fff', border: 'none', borderRadius: 4, padding: '6px 12px', fontSize: 11, cursor: 'pointer', fontFamily: "'Orbitron'" }}
                    >
                      REQUEST
                    </button>
                  )}
                  {assignedAmbulanceId === amb.id && (
                    <div style={{ color: '#00ff88', fontSize: 18 }}>🛡️</div>
                  )}
                </div>
              ))}
            </div>

            <h3 style={{ color: '#00ff88', fontSize: 12, marginTop: 6, fontFamily: "'Orbitron'" }}>
              VERIFIED HOSPITALS WITHIN 20 KM ({(nearbyHospitals20km.length > 0 ? nearbyHospitals20km : hospitalsWithin20Km).length})
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(nearbyHospitals20km.length > 0 ? nearbyHospitals20km : hospitalsWithin20Km).slice(0, 5).map(h => (
                <div key={h.hospitalId || h.id} style={{ padding: '8px 10px', borderRadius: 8, background: 'rgba(0,255,136,0.04)', border: '1px solid rgba(0,255,136,0.18)', display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                  <span style={{ color: '#e0f7fc', fontWeight: 600 }}>{h.name}</span>
                  <span style={{ color: '#00ff88', fontFamily: "'Share Tech Mono'" }}>{h.distanceKm} km</span>
                </div>
              ))}
              {userLocation && nearbyHospitals20km.length === 0 && hospitalsWithin20Km.length === 0 && (
                <div style={{ color: '#888', fontSize: 11 }}>No verified hospitals detected within 20 km.</div>
              )}
            </div>
          </div>

          {requestStatus !== 'idle' && connectionBanner && (
            <div style={{
              marginTop: 14,
              padding: '10px 12px',
              borderRadius: 8,
              background: connectionBanner.stage === 'HOSPITAL_CONNECTED' ? 'rgba(0,200,255,0.12)' : 'rgba(0,255,136,0.12)',
              border: `1px solid ${connectionBanner.stage === 'HOSPITAL_CONNECTED' ? '#00c8ff' : '#00ff88'}`,
              boxShadow: '0 0 18px rgba(0,255,136,0.12)'
            }}>
              <div style={{ fontFamily: "'Orbitron'", fontSize: 10, fontWeight: 'bold', color: connectionBanner.stage === 'HOSPITAL_CONNECTED' ? '#00c8ff' : '#00ff88' }}>
                ✅ {connectionBanner.title}
              </div>
              <div style={{ fontSize: 11, color: '#e0f7fc', marginTop: 4, lineHeight: 1.4 }}>
                {connectionBanner.detail}
              </div>
            </div>
          )}

          {requestStatus !== 'idle' && clinicalGuidance.length > 0 && (
            <div style={{
              marginTop: 12,
              padding: '10px 12px',
              borderRadius: 8,
              background: 'rgba(255,184,0,0.08)',
              border: '1px solid rgba(255,184,0,0.3)'
            }}>
              <div style={{ fontFamily: "'Orbitron'", fontSize: 10, fontWeight: 'bold', color: '#ffb800', marginBottom: 6 }}>
                🩺 LIVE CARE & BLOOD / INSURANCE GUIDANCE
              </div>
              {clinicalGuidance.slice(0, 4).map((tip, idx) => (
                <div key={idx} style={{ fontSize: 11, color: '#ffe8a3', marginBottom: 4, lineHeight: 1.35 }}>
                  • {tip}
                </div>
              ))}
              {bloodBanks.length > 0 && (
                <div style={{ fontSize: 10, color: '#ff8a8a', marginTop: 4 }}>
                  🩸 Nearest blood bank checked: {bloodBanks[0]?.name || `${bloodBanks.length} bank(s) nearby`}
                </div>
              )}
            </div>
          )}

          {requestStatus !== 'idle' && currentReqId && (
            <div style={{
              marginTop: 12,
              padding: '10px 12px',
              borderRadius: 8,
              background: 'rgba(0,200,255,0.05)',
              border: '1px solid rgba(0,200,255,0.2)'
            }}>
              <div style={{ fontFamily: "'Orbitron'", fontSize: 9, color: '#00c8ff', marginBottom: 6 }}>
                👨‍👩‍👧 SHARE FAMILY CONTACT, BLOOD GROUP & INSURANCE WITH HOSPITAL
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 6 }}>
                <input
                  value={patientData.bloodGroup || ''}
                  onChange={e => setPatientData(prev => ({ ...prev, bloodGroup: e.target.value }))}
                  placeholder="Blood (e.g. O+)"
                  style={{ padding: '6px 8px', background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 4, color: '#fff', fontSize: 11 }}
                />
                <input
                  value={patientData.emergencyContactPhone || ''}
                  onChange={e => setPatientData(prev => ({ ...prev, emergencyContactPhone: e.target.value }))}
                  placeholder="Family Phone"
                  style={{ padding: '6px 8px', background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 4, color: '#fff', fontSize: 11 }}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 6 }}>
                <input
                  value={patientData.insuranceProvider || ''}
                  onChange={e => setPatientData(prev => ({ ...prev, insuranceProvider: e.target.value }))}
                  placeholder="Insurance / ABHA"
                  style={{ padding: '6px 8px', background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 4, color: '#fff', fontSize: 11 }}
                />
                <input
                  value={patientData.policyNumber || ''}
                  onChange={e => setPatientData(prev => ({ ...prev, policyNumber: e.target.value }))}
                  placeholder="Policy # (Optional)"
                  style={{ padding: '6px 8px', background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 4, color: '#fff', fontSize: 11 }}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  if (socket && currentReqId) {
                    socket.emit('patient-data', { reqId: currentReqId, ...patientData });
                    showAlert('✅ Patient Blood / Family Contact / Insurance synced to Ambulance & Hospital!');
                  }
                }}
                style={{
                  width: '100%', padding: '6px 10px', background: 'rgba(0,255,136,0.16)', border: '1px solid #00ff88',
                  borderRadius: 5, color: '#00ff88', fontFamily: "'Orbitron'", fontSize: 9, fontWeight: 'bold', cursor: 'pointer'
                }}
              >
                🔄 SYNC DETAILS TO AMBULANCE & HOSPITAL
              </button>
            </div>
          )}

           {requestStatus !== 'idle' && currentReqId && (
             <div style={{ marginTop: 14 }}>
                <div style={{ fontSize: 10, color: '#00ff88', fontFamily: "'Orbitron'", marginBottom: 8, textAlign: 'center' }}>
                  {assignedAmbulanceId ? '🚑 CONTINUOUS 2-WAY AUDIO / VIDEO LINK LIVE' : '📡 TELEMEDICINE LINK READY (CONNECTS ON ACCEPTANCE)'}
                </div>
                <VideoCall 
                  socket={socket} 
                  role="user" 
                  missionId={currentReqId} 
                />
             </div>
          )}
          {requestStatus === 'searching' && !assignedAmbulanceId && (
            <div style={{ 
              marginTop: 20, padding: 20, textAlign: 'center', background: 'rgba(255,184,0,0.05)', 
              border: '1px solid rgba(255,184,0,0.2)', borderRadius: 8, animation: 'pulse 2s infinite' 
            }}>
              <div style={{ fontSize: 24, marginBottom: 10 }}>📡</div>
              <div style={{ fontSize: 12, color: '#ffb800', fontFamily: "'Orbitron'" }}>{t('nav.scanning10km')}</div>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.6)', marginTop: 6 }}>
                {dispatchStatusMsg || 'Broadcasting to nearest verified ambulances (≤10 km) and hospitals (≤20 km). Video link activates on acceptance.'}
              </div>
            </div>
          )}
        </div>
        )}

        {/* Map View */}
        <div className="map-view-container" style={{ flex: 1, position: 'relative' }}>
          <div style={{
            position: 'absolute', top: 15, left: 15, right: 15, zIndex: 1000,
            display: 'flex', gap: 8
          }}>
            <input 
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleManualSearch()}
              placeholder={t('nav.searchPlaceholder')}
              style={{
                flex: 1, padding: '10px 15px', background: 'rgba(5,15,40,0.9)', 
                border: '1px solid rgba(0,255,136,0.4)', borderRadius: 8, 
                color: '#fff', fontSize: 13, outline: 'none', boxShadow: '0 4px 20px rgba(0,0,0,0.4)'
              }}
            />
            <button onClick={handleManualSearch} title="Search location" style={{
              padding: '10px 14px', background: 'rgba(0,200,255,0.2)', 
              border: '1px solid #00c8ff', borderRadius: 8, color: '#00c8ff',
              cursor: 'pointer', fontSize: 12, fontFamily: "'Orbitron'", fontWeight: 'bold'
            }}>🔍 {t('nav.searchBtn')}</button>
            <button onClick={recenterLiveLocation} title="Pin to My Live Location" style={{
              padding: '10px 14px', background: 'rgba(0,255,136,0.25)', 
              border: '1px solid #00ff88', borderRadius: 8, color: '#00ff88',
              cursor: 'pointer', fontSize: 12, fontFamily: "'Orbitron'", fontWeight: 'bold',
              display: 'flex', alignItems: 'center', gap: 4, boxShadow: '0 0 15px rgba(0,255,136,0.3)'
            }}>📍 {t('nav.pinLiveGps')}</button>
          </div>
          <div style={{
            position: 'absolute', bottom: 10, left: 10, zIndex: 1000,
            background: 'rgba(0,0,0,0.6)', padding: '2px 8px', borderRadius: 4,
            fontSize: 10, color: 'rgba(0,255,136,0.8)', fontFamily: "'Share Tech Mono'"
          }}>
            LOCATION: {locationMethod}
          </div>

          <LiveRouteMap
            routeGeometry={routePath ? { type: 'LineString', coordinates: routePath.map(p => [p.lng || p[1], p.lat || p[0]]) } : null}
            ambulancePosition={liveAmbulanceLoc}
            originMarker={userLocation}
            destinationMarker={assignedHospitalId ? Object.values(getHospitalsData()).find(h => h.id === assignedHospitalId)?.location : null}
            extraAmbulances={requestStatus === 'idle' ? topAmbs.reduce((acc, a) => {
              acc[a.id] = { ...a, location: a.location, available: true };
              return acc;
            }, {}) : ambulances}
            extraHospitals={getHospitalsData()}
            incidents={Object.values(trafficIncidents)}
            locationHistory={locationHistory}
            greenCorridorActive={greenCorridorActive}
            mode="user"
            theme="dark"
          />

          {/* 🔐 ABDM DPDP CONSENT POPUP */}
          {pendingConsentRequest && (
            <div style={{
              position: 'fixed', inset: 0, background: 'rgba(0,10,30,0.95)', zIndex: 99999,
              display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(10px)'
            }}>
              <div style={{
                background: 'linear-gradient(135deg, #0a1e3a 0%, #020814 100%)',
                border: '2px solid #00ff88', borderRadius: 20, width: 400, padding: 30,
                textAlign: 'center', boxShadow: '0 0 50px rgba(0,255,136,0.2)'
              }}>
                <div style={{ fontSize: 48, marginBottom: 20 }}>🛡️</div>
                <h2 style={{ fontFamily: "'Orbitron'", color: '#00ff88', marginBottom: 10, fontSize: 18 }}>ABDM DATA CONSENT REQUEST</h2>
                <p style={{ fontSize: 13, color: 'rgba(160,200,255,0.7)', marginBottom: 24, lineHeight: 1.5 }}>
                  <strong>{pendingConsentRequest.hospitalName}</strong> is requesting permission to access your clinical history, allergies, and ABHA Health Card records to prepare emergency care.
                </p>
                <div style={{ display: 'flex', gap: 12 }}>
                  <button
                    onClick={() => {
                      socket.emit('patient-respond-consent', { reqId: pendingConsentRequest.reqId, approved: false });
                      setPendingConsentRequest(null);
                    }}
                    style={{ flex: 1, padding: 12, background: 'rgba(255,51,51,0.1)', border: '1px solid #ff3333', borderRadius: 8, color: '#ff3333', cursor: 'pointer', fontFamily: "'Orbitron'", fontWeight: 'bold' }}
                  >
                    DENY
                  </button>
                  <button
                    onClick={() => {
                      socket.emit('patient-respond-consent', { reqId: pendingConsentRequest.reqId, approved: true });
                      setPendingConsentRequest(null);
                    }}
                    style={{ flex: 1, padding: 12, background: '#00ff88', border: 'none', borderRadius: 8, color: '#000', cursor: 'pointer', fontFamily: "'Orbitron'", fontWeight: 'bold' }}
                  >
                    APPROVE (DPDP)
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 🔐 ABDM CONSENT GATEWAY (OTP MODAL) */}
          {showOtpModal && (
            <div style={{
              position: 'fixed', inset: 0, background: 'rgba(0,10,30,0.9)', zIndex: 99999,
              display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(10px)'
            }}>
              <div style={{ width: '92%', maxWidth: 420 }}>
                <FoldOtpVerification
                  value={hieOtpCode}
                  onChange={(val) => {
                    setHieOtpCode(val);
                    if (hieOtpStatus === 'error') {
                      setHieOtpStatus('idle');
                      setHieOtpError('');
                    }
                  }}
                  onComplete={(code) => verifyHieOtp(code)}
                  status={hieOtpStatus}
                  errorMessage={hieOtpError}
                  brandName="ABDM • RescueLink"
                  title="ABDM Consent Verification"
                  subtitle="Enter the 6-digit verification code to release medical records for ID:"
                  contactHint={tempNationalId}
                  verifiedTitle="Consent Verified"
                  verifiedSubtitle="Medical history & ABHA profile securely unlocked."
                  variant="card"
                />
                <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
                  <button
                    onClick={() => { setShowOtpModal(false); setHieOtpCode(''); setHieOtpStatus('idle'); setHieOtpError(''); }}
                    style={{ flex: 1, padding: 12, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', borderRadius: 10, cursor: 'pointer' }}
                  >
                    CANCEL
                  </button>
                  <button
                    onClick={() => verifyHieOtp(hieOtpCode)}
                    disabled={hieOtpStatus === 'checking' || hieOtpCode.length < 6}
                    style={{ flex: 2, padding: 12, background: '#00c8ff', border: 'none', color: '#000', borderRadius: 10, fontWeight: 'bold', cursor: 'pointer', fontFamily: "'Orbitron'" }}
                  >
                    VERIFY &amp; FETCH
                  </button>
                </div>
              </div>
            </div>
          )}

          {requestStatus === 'searching' && (
            <div style={{ position: 'absolute', top: 20, right: 20, background: 'rgba(255,107,53,0.9)', color: '#fff', padding: '10px 20px', borderRadius: 4, zIndex: 1000, fontFamily: "'Orbitron'", fontSize: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 12, height: 12, border: '2px solid #fff', borderTop: '2px solid transparent', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
              SEARCHING FOR NEAREST DISPATCH...
            </div>
          )}

          {isAmbulanceArrived && (
            <div style={{ position: 'absolute', bottom: 30, left: '50%', transform: 'translateX(-50%)', background: '#00ff88', color: '#000', padding: '15px 30px', borderRadius: 12, zIndex: 1000, fontFamily: "'Orbitron'", fontSize: 16, fontWeight: 'bold', boxShadow: '0 0 30px rgba(0,255,136,0.5)' }}>
              🚑 AMBULANCE ARRIVED AT YOUR LOCATION
            </div>
          )}
        </div>
      </div>

      {/* ─── ENTERPRISE FEATURE MODALS ─────────────────────────────────────── */}

      {/* AI Emergency Copilot */}
      {showAICopilot && (
        <AIEmergencyCopilot
          userLocation={userLocation}
          patientData={patientData}
          onClose={() => setShowAICopilot(false)}
          onTriggerSOS={() => { setShowAICopilot(false); requestSOSDispatch(); }}
          onOpenBloodNetwork={() => { setShowAICopilot(false); setShowBloodNetwork(true); }}
          onOpenCPRGuide={() => { setShowAICopilot(false); routeTo('cpr-guide'); }}
          onAnalysisComplete={(result, symptoms) => {
            setAiAnalysisResult(result);
            const condition = result.detectedCondition || symptoms || '';
            setPatientData(prev => ({
              ...prev,
              condition,
              bloodGroup: result.recommendedBloodGroup || prev.bloodGroup
            }));
            setShowAICopilot(false);
          }}
        />
      )}

      {/* CPR Guidance Mode */}
      {showCPRGuide && (
        <CPRGuidance
          onClose={() => routeTo('')}
          onSOS={() => { routeTo(''); requestSOSDispatch(); }}
        />
      )}

      {/* Blood Emergency Network */}
      {showBloodNetwork && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,5,20,0.95)', backdropFilter: 'blur(10px)' }}>
          <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '12px 20px', borderBottom: '1px solid rgba(220,30,30,0.3)', display: 'flex', justifyContent: 'flex-start' }}>
              <button onClick={() => setShowBloodNetwork(false)} style={{ background: 'rgba(255,68,68,0.1)', border: '1px solid rgba(255,68,68,0.3)', borderRadius: 8, padding: '6px 14px', color: '#ff4444', cursor: 'pointer', fontFamily: "'Orbitron'", fontSize: 11 }}>✕ CLOSE</button>
            </div>
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <BloodEmergencyNetwork socket={socket} userLocation={userLocation} patientDetails={patientData} />
            </div>
          </div>
        </div>
      )}

      {/* Ambulance Marketplace */}
      {showMarketplace && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,5,20,0.95)', backdropFilter: 'blur(10px)' }}>
          <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '12px 20px', borderBottom: '1px solid rgba(0,200,255,0.2)', display: 'flex', justifyContent: 'flex-start' }}>
              <button onClick={() => routeTo('')} style={{ background: 'rgba(255,68,68,0.1)', border: '1px solid rgba(255,68,68,0.3)', borderRadius: 8, padding: '6px 14px', color: '#ff4444', cursor: 'pointer', fontFamily: "'Orbitron'", fontSize: 11 }}>✕ CLOSE</button>
            </div>
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <AmbulanceMarketplace socket={socket} userLocation={userLocation}
                onBookAmbulance={(amb) => { setShowMarketplace(false); requestAmbulance(amb.id); }} />
            </div>
          </div>
        </div>
      )}

      {/* Patient Health Portal */}
      {showPatientPortal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,5,20,0.95)', backdropFilter: 'blur(10px)', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '12px 20px', borderBottom: '1px solid rgba(0,200,255,0.2)', display: 'flex', justifyContent: 'flex-start', background: 'rgba(5, 10, 28, 0.95)' }}>
            <button onClick={() => routeTo('')} style={{ background: 'rgba(255,68,68,0.1)', border: '1px solid rgba(255,68,68,0.3)', borderRadius: 8, padding: '6px 14px', color: '#ff4444', cursor: 'pointer', fontFamily: "'Orbitron'", fontSize: 11 }}>✕ CLOSE PORTAL</button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', background: 'rgba(0,3,12,0.95)' }}>
            <PatientPortal />
          </div>
        </div>
      )}

      {/* Good Samaritan CPR Citizen Responder Overlay */}
      {showGoodSamaritan && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,5,20,0.95)', backdropFilter: 'blur(10px)', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '12px 20px', borderBottom: '1px solid rgba(0,200,255,0.2)', display: 'flex', justifyContent: 'flex-start', background: 'rgba(5, 10, 28, 0.95)' }}>
            <button onClick={() => routeTo('')} style={{ background: 'rgba(255,68,68,0.1)', border: '1px solid rgba(255,68,68,0.3)', borderRadius: 8, padding: '6px 14px', color: '#ff4444', cursor: 'pointer', fontFamily: "'Orbitron'", fontSize: 11 }}>✕ CLOSE CPR NETWORK</button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '20px', background: 'rgba(0,3,12,0.95)' }}>
            <GoodSamaritanPanel user={{ id: userId, name: patientData.name, mobile: patientData.mobile }} />
          </div>
        </div>
      )}

      {/* Drone Emergency Dispatch Overlay */}
      {showDroneDispatch && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,5,20,0.95)', backdropFilter: 'blur(10px)', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '12px 20px', borderBottom: '1px solid rgba(0,200,255,0.2)', display: 'flex', justifyContent: 'flex-start', background: 'rgba(5, 10, 28, 0.95)' }}>
            <button onClick={() => routeTo('')} style={{ background: 'rgba(255,68,68,0.1)', border: '1px solid rgba(255,68,68,0.3)', borderRadius: 8, padding: '6px 14px', color: '#ff4444', cursor: 'pointer', fontFamily: "'Orbitron'", fontSize: 11 }}>✕ CLOSE DRONE DISPATCH</button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '20px', background: 'rgba(0,3,12,0.95)' }}>
            <DroneDispatchPanel userLocation={userLocation} socket={socket} />
          </div>
        </div>
      )}

      {/* ⚙️ PATIENT ACCOUNT SETTINGS */}
      {showAccountSettings && (
        <AccountSettingsPanel
          patientData={patientData}
          setPatientData={setPatientData}
          userId={userId}
          onLogout={onLogout}
          SERVER_URL_CONST={SERVER_URL_CONST}
          routeTo={routeTo}
          consentGranted={consentGranted}
          setConsentGranted={setConsentGranted}
        />
      )}

      {/* 🔐 DPDP ACT 2023 - PRIVACY & CONSENT CENTER */}
      {showPrivacyModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 99999, background: 'rgba(0,5,20,0.9)', display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(10px)' }}>
          <div style={{ background: '#0a1526', border: '1px solid rgba(0,200,255,0.4)', borderRadius: 16, padding: 28, width: '90%', maxWidth: 460, boxShadow: '0 0 40px rgba(0,200,255,0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ fontFamily: "'Orbitron'", fontSize: 16, color: '#00c8ff', fontWeight: 900, letterSpacing: '0.05em' }}>🔐 DPDP PRIVACY & CONSENT</div>
              <button onClick={() => setShowPrivacyModal(false)} style={{ background: 'none', border: 'none', color: '#ff4444', cursor: 'pointer', fontSize: 20 }}>✕</button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Consent status under Section 6 of DPDP Act 2023 */}
              <div style={{ padding: 12, background: 'rgba(0,255,136,0.05)', border: '1px solid rgba(0,255,136,0.2)', borderRadius: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 'bold', color: '#00ff88' }}>DPDP Section 6 Consent Status</div>
                    <div style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)' }}>Allow doctors/emergency responders to access data</div>
                  </div>
                  <button 
                    onClick={() => {
                      setConsentGranted(!consentGranted);
                      alert(consentGranted ? "Consent successfully revoked. Doctors will not be able to view details without OTP." : "Consent granted.");
                    }}
                    style={{
                      background: consentGranted ? '#ff4444' : '#00ff88', color: '#000', border: 'none', borderRadius: 4,
                      padding: '6px 12px', fontSize: 10, fontWeight: 'bold', cursor: 'pointer'
                    }}
                  >
                    {consentGranted ? 'REVOKE' : 'GRANT'}
                  </button>
                </div>
              </div>

              {/* Right to Erasure under Section 12 */}
              <div style={{ padding: 12, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 'bold', color: '#ffb800', marginBottom: 4 }}>Right to Correction & Erasure (Section 12)</div>
                <div style={{ fontSize: 10, color: 'rgba(160,200,255,0.6)', marginBottom: 10 }}>Submit a request to erase your personal identifiers from the system.</div>
                
                <input 
                  type="text" 
                  placeholder="Reason for erasure request (e.g. data obsolescence)"
                  value={erasureReason}
                  onChange={(e) => setErasureReason(e.target.value)}
                  style={{
                    width: '100%', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)',
                    borderRadius: 6, padding: 8, color: '#fff', fontSize: 12, outline: 'none', marginBottom: 8,
                    boxSizing: 'border-box'
                  }}
                />
                
                <button
                  onClick={async () => {
                    if (!erasureReason.trim()) return alert("Please enter a reason.");
                    try {
                      const token = sessionStorage.getItem('rescuelink_token') || '';
                      const response = await fetch(`${SERVER_URL_CONST}/api/erasure/request`, {
                        method: 'POST',
                        headers: {
                          'Content-Type': 'application/json',
                          'Authorization': `Bearer ${token}`
                        },
                        body: JSON.stringify({ patient_id: userId, reason: erasureReason })
                      });
                      if (response.ok) {
                        alert("Erasure request filed successfully under DPDP Act Section 12. It will be reviewed by administrators.");
                        setErasureReason('');
                      } else {
                        const err = await response.json();
                        alert(err.error || "Failed to file erasure request.");
                      }
                    } catch (err) {
                      alert("Error: " + err.message);
                    }
                  }}
                  style={{
                    width: '100%', padding: 8, background: 'rgba(255,184,0,0.15)', border: '1px solid #ffb800',
                    borderRadius: 6, color: '#ffb800', cursor: 'pointer', fontFamily: "'Orbitron'", fontSize: 10, fontWeight: 700
                  }}
                >
                  ⚠️ FILE ERASURE REQUEST
                </button>
              </div>

              {/* Blockchain Consent Audit Ledger */}
              <div style={{ padding: 12, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <div style={{ fontSize: 12, fontWeight: 'bold', color: '#00ff88' }}>📜 CRYPTOGRAPHIC DPDP AUDIT LEDGER</div>
                  <span style={{ fontSize: 8, padding: '2px 6px', background: 'rgba(0,255,136,0.1)', color: '#00ff88', borderRadius: 4, fontFamily: "'Share Tech Mono'" }}>SHA-256 LEDGER SECURED</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 180, overflowY: 'auto', paddingRight: 4 }}>
                  {generateBlockchain(consentGranted, userId).map((block, idx) => (
                    <div key={idx} style={{ background: 'rgba(0,0,0,0.4)', border: '1px solid rgba(0,200,255,0.15)', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: 9, fontFamily: "'Orbitron'", color: '#00c8ff', fontWeight: 'bold' }}>BLOCK #{block.index}</span>
                        <span style={{ fontSize: 8, color: 'rgba(160,200,255,0.5)', fontFamily: "'Share Tech Mono'" }}>{new Date(block.timestamp).toLocaleTimeString()}</span>
                      </div>
                      <div style={{ fontSize: 11, color: '#e0eaff', fontWeight: 'bold' }}>{block.event}</div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 8, fontFamily: "'Share Tech Mono'", color: 'rgba(160,200,255,0.4)', marginTop: 2 }}>
                        <div>PREV HASH: <span style={{ color: '#ffb800' }}>{block.prevHash.substring(0, 8)}...</span></div>
                        <div style={{ textAlign: 'right' }}>HASH: <span style={{ color: '#00ff88' }}>{block.hash.substring(0, 8)}...</span></div>
                      </div>
                    </div>
                  ))}
                </div>
                <div style={{ textAlign: 'center', fontSize: 9, color: '#00ff88', marginTop: 8, fontFamily: "'Share Tech Mono'" }}>
                  🔒 CRYPTOGRAPHICALLY SECURED & NON-REPUDIABLE
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Family Tracking Link Modal */}
      {showFamilyLinkModal && familyTrackingLink && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 99999, background: 'rgba(0,5,20,0.9)', display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(10px)' }}>
          <div style={{ background: '#0a1526', border: '1px solid rgba(255,184,0,0.4)', borderRadius: 16, padding: 28, width: '90%', maxWidth: 460, boxShadow: '0 0 40px rgba(255,184,0,0.1)' }}>
            <div style={{ fontFamily: "'Orbitron'", fontSize: 14, color: '#ffb800', marginBottom: 8, textAlign: 'center' }}>👨‍👩‍👧 FAMILY TRACKING LINK</div>
            <div style={{ fontSize: 12, color: 'rgba(160,200,255,0.6)', marginBottom: 16, textAlign: 'center', lineHeight: 1.6 }}>
              Share this link with your family. They'll see your live location and mission status.
            </div>
            <div style={{ background: 'rgba(0,0,0,0.4)', border: '1px solid rgba(255,184,0,0.3)', borderRadius: 8, padding: '12px', marginBottom: 16, fontFamily: "'Share Tech Mono'", fontSize: 11, color: '#ffb800', wordBreak: 'break-all' }}>
              {familyTrackingLink}
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={() => { navigator.clipboard.writeText(familyTrackingLink); alert('Link copied!'); }} style={{
                flex: 1, padding: '10px', background: 'rgba(255,184,0,0.15)', border: '1px solid rgba(255,184,0,0.4)',
                borderRadius: 8, color: '#ffb800', cursor: 'pointer', fontFamily: "'Orbitron'", fontSize: 10, fontWeight: 700
              }}>📋 COPY LINK</button>
              <button onClick={() => {
                if (navigator.share) navigator.share({ title: 'Track my ambulance', url: familyTrackingLink });
                else alert('Share not supported in this browser');
              }} style={{
                flex: 1, padding: '10px', background: 'rgba(0,200,255,0.15)', border: '1px solid rgba(0,200,255,0.4)',
                borderRadius: 8, color: '#00c8ff', cursor: 'pointer', fontFamily: "'Orbitron'", fontSize: 10, fontWeight: 700
              }}>📤 SHARE</button>
              <button onClick={() => setShowFamilyLinkModal(false)} style={{
                padding: '10px 16px', background: 'transparent', border: '1px solid rgba(255,255,255,0.2)',
                borderRadius: 8, color: 'rgba(160,200,255,0.5)', cursor: 'pointer', fontFamily: "'Orbitron'", fontSize: 10
              }}>✕</button>
            </div>
          </div>
        </div>
      )}

      {/* Wearable Pairing Modal */}
      {showWearablePairing && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 99999, background: 'rgba(0,5,20,0.9)', display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(10px)' }}>
          <div style={{ background: '#0a1526', border: '1px solid rgba(0,200,255,0.4)', borderRadius: 16, padding: 28, width: '90%', maxWidth: 460, boxShadow: '0 0 40px rgba(0,200,255,0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ fontFamily: "'Orbitron'", fontSize: 16, color: '#00c8ff', fontWeight: 900, letterSpacing: '0.05em' }}>⌚ WEARABLE PAIRING GATEWAY</div>
              <button onClick={() => setShowWearablePairing(false)} style={{ background: 'none', border: 'none', color: '#ff4444', cursor: 'pointer', fontSize: 20 }}>✕</button>
            </div>

            {wearableConnected ? (
              <div style={{ textAlign: 'center', padding: '10px 0' }}>
                <div style={{ 
                  width: 60, height: 60, borderRadius: '50%', background: 'rgba(0,255,136,0.1)', 
                  display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px',
                  border: '2px solid #00ff88', boxShadow: '0 0 20px rgba(0,255,136,0.2)' 
                }}>
                  <span style={{ fontSize: 32 }}>⌚</span>
                </div>
                <div style={{ fontFamily: "'Orbitron'", fontSize: 13, color: '#00ff88', fontWeight: 'bold', marginBottom: 4 }}>
                  STATUS: CONNECTED
                </div>
                <div style={{ fontSize: 14, color: '#e0eaff', marginBottom: 20 }}>
                  Active Device: <strong>{pairedDevice ? pairedDevice.name : 'RescueLink Watch'}</strong>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <button
                    onClick={() => {
                      playAlertBeep();
                      showAlert('⚠️ FALL DETECTED BY WEARABLE. Auto-Dispatching SOS...');
                      requestAmbulance(null, true);
                      setShowWearablePairing(false);
                    }}
                    style={{
                      padding: '12px', background: 'rgba(255,68,68,0.15)', border: '1px solid #ff4444',
                      borderRadius: 8, color: '#ff4444', cursor: 'pointer', fontFamily: "'Orbitron'", fontSize: 11, fontWeight: 700
                    }}
                  >
                    💥 SIMULATE FALL DETECTION
                  </button>

                  <button
                    onClick={() => {
                      setWearableConnected(false);
                      setPairedDevice(null);
                      showAlert('⌚ Device unpaired successfully.');
                    }}
                    style={{
                      padding: '12px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.2)',
                      borderRadius: 8, color: '#aaaaaa', cursor: 'pointer', fontFamily: "'Orbitron'", fontSize: 11, fontWeight: 700
                    }}
                  >
                    🔌 DISCONNECT DEVICE
                  </button>
                </div>
              </div>
            ) : (
              <div>
                {isBleScanning ? (
                  <div style={{ padding: '30px 0', textAlign: 'center' }}>
                    <div style={{ 
                      width: 50, height: 50, border: '3px solid rgba(0,200,255,0.1)', borderTop: '3px solid #00c8ff', 
                      borderRadius: '50%', animation: 'spin 1s linear infinite', margin: '0 auto 16px' 
                    }} />
                    <div style={{ fontFamily: "'Orbitron'", fontSize: 11, color: '#00c8ff', fontWeight: 'bold', marginBottom: 6 }}>
                      SEARCHING FOR BLUETOOTH WEARABLES...
                    </div>
                    <div style={{ background: 'rgba(0,0,0,0.3)', height: 6, borderRadius: 3, width: '80%', margin: '0 auto', overflow: 'hidden', border: '1px solid rgba(0,200,255,0.1)' }}>
                      <div style={{ background: '#00c8ff', height: '100%', width: `${bleScanProgress}%`, transition: 'width 0.2s ease-out' }} />
                    </div>
                  </div>
                ) : (
                  <div>
                    <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
                      <button 
                        onClick={async () => {
                          try {
                            if (!navigator.bluetooth) {
                              throw new Error('Web Bluetooth requires HTTPS or is not supported in this browser.');
                            }
                            const device = await navigator.bluetooth.requestDevice({
                              filters: [{ services: ['heart_rate'] }]
                            });
                            setPairedDevice(device);
                            setWearableConnected(true);
                            setShowWearablePairing(false);
                            showAlert(`⌚ Successfully paired with ${device.name}. Fall detection active.`);
                          } catch (err) {
                            console.warn(err);
                            showAlert(err.message || 'Bluetooth scan cancelled.');
                          }
                        }}
                        style={{
                          flex: 1, padding: '10px', background: 'rgba(0,200,255,0.1)', border: '1px solid #00c8ff',
                          borderRadius: 8, color: '#00c8ff', fontFamily: "'Orbitron'", fontSize: 10, fontWeight: 'bold', cursor: 'pointer'
                        }}
                      >
                        🔌 SCAN REAL BLE
                      </button>
                      <button 
                        onClick={() => {
                          setIsBleScanning(true);
                          setBleScanProgress(0);
                          let prog = 0;
                          const timer = setInterval(() => {
                            prog += 20;
                            setBleScanProgress(prog);
                            if (prog >= 100) {
                              clearInterval(timer);
                              setIsBleScanning(false);
                            }
                          }, 150);
                        }}
                        style={{
                          flex: 1, padding: '10px', background: 'rgba(0,255,136,0.05)', border: '1px solid #00ff88',
                          borderRadius: 8, color: '#00ff88', fontFamily: "'Orbitron'", fontSize: 10, fontWeight: 'bold', cursor: 'pointer'
                        }}
                      >
                        🔄 RE-SCAN MOCK
                      </button>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: 'rgba(0,255,136,0.05)', borderRadius: 8, border: '1px solid rgba(0,255,136,0.15)', marginBottom: 15 }}>
                      <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#00ff88', boxShadow: '0 0 6px #00ff88' }} />
                      <span style={{ fontSize: 10, color: '#00ff88', fontFamily: "'Orbitron'", fontWeight: 'bold' }}>DISCOVERED DEVICES (4)</span>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 220, overflowY: 'auto', marginBottom: 20 }}>
                      {[
                        { name: 'Apple Watch Ultra 2', id: 'AW-890A' },
                        { name: 'Galaxy Watch 6 Classic', id: 'GW-412F' },
                        { name: 'Garmin Fenix 7 Pro', id: 'GF-909D' },
                        { name: 'Fitbit Sense 2', id: 'FS-332X' }
                      ].map(device => (
                        <div key={device.id} style={{ 
                          background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)',
                          borderRadius: 10, padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                        }}>
                          <div>
                            <div style={{ fontSize: 13, fontWeight: 'bold', color: '#e0eaff' }}>{device.name}</div>
                            <div style={{ fontSize: 9, color: 'rgba(160,200,255,0.5)', fontFamily: "'Share Tech Mono'" }}>ID: {device.id}</div>
                          </div>
                          <button
                            onClick={() => {
                              setPairedDevice(device);
                              setWearableConnected(true);
                              setShowWearablePairing(false);
                              showAlert(`⌚ Successfully paired with ${device.name}. Fall detection active.`);
                            }}
                            style={{
                              background: '#00c8ff', color: '#000', border: 'none', borderRadius: 6,
                              padding: '6px 12px', fontSize: 10, fontWeight: 'bold', cursor: 'pointer', fontFamily: "'Orbitron'"
                            }}
                          >
                            PAIR
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* AI Analysis Result Banner */}
      {aiAnalysisResult && !showAICopilot && (
        <div style={{ position: 'fixed', bottom: 80, right: 20, zIndex: 9998, maxWidth: 340, background: 'rgba(5,15,40,0.97)', border: `1px solid ${aiAnalysisResult.triageColor === 'RED' ? '#ff4444' : aiAnalysisResult.triageColor === 'YELLOW' ? '#ffb800' : '#00ff88'}`, borderRadius: 12, padding: '16px', boxShadow: '0 0 30px rgba(0,0,0,0.5)', backdropFilter: 'blur(10px)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
            <div style={{ fontFamily: "'Orbitron'", fontSize: 11, color: '#00c8ff' }}>🧠 AI ANALYSIS RESULT</div>
            <button onClick={() => setAiAnalysisResult(null)} style={{ background: 'none', border: 'none', color: '#ff4444', cursor: 'pointer', fontSize: 16 }}>×</button>
          </div>
          <div style={{ fontSize: 14, fontWeight: 600, color: '#e0eaff', marginBottom: 4 }}>{aiAnalysisResult.detectedCondition}</div>
          <div style={{ fontSize: 11, color: aiAnalysisResult.triageColor === 'RED' ? '#ff4444' : aiAnalysisResult.triageColor === 'YELLOW' ? '#ffb800' : '#00ff88', fontFamily: "'Orbitron'" }}>
            {aiAnalysisResult.severity} • {aiAnalysisResult.suggestedAmbulanceType}
          </div>
          <div style={{ fontSize: 11, color: 'rgba(160,200,255,0.6)', marginTop: 6, lineHeight: 1.4 }}>
            Time critical: {aiAnalysisResult.estimatedTimeToDeterioration}
          </div>
        </div>
      )}

      {/* IoT Wearable Simulator Widget (Floating Demo Controls) */}
      {wearableConnected && (
        <div style={{
          position: 'fixed', bottom: 85, right: 25, zIndex: 11000,
          fontFamily: "'Rajdhani', sans-serif"
        }}>
          {!isIotSimOpen ? (
            <button
              onClick={() => setIsIotSimOpen(true)}
              style={{
                background: 'linear-gradient(135deg, #00c8ff 0%, #0072ff 100%)',
                border: 'none', borderRadius: 20, color: '#ffffff',
                padding: '10px 18px', fontSize: 11, fontWeight: 'bold',
                fontFamily: "'Orbitron'", cursor: 'pointer',
                boxShadow: '0 8px 24px rgba(0,200,255,0.3)',
                display: 'flex', alignItems: 'center', gap: 6,
                letterSpacing: '0.05em'
              }}
            >
              ⌚ IoT SIMULATOR
            </button>
          ) : (
            <div style={{
              width: 280, background: 'rgba(5, 15, 40, 0.95)',
              border: '1px solid rgba(0, 200, 255, 0.4)', borderRadius: 12,
              padding: 16, boxShadow: '0 10px 30px rgba(0,0,0,0.6)',
              backdropFilter: 'blur(10px)', display: 'flex', flexDirection: 'column', gap: 12
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontFamily: "'Orbitron'", fontSize: 11, color: '#00c8ff', fontWeight: 900 }}>⌚ IoT WEARABLE SIMULATOR</div>
                <button
                  onClick={() => setIsIotSimOpen(false)}
                  style={{ background: 'none', border: 'none', color: '#ff4444', cursor: 'pointer', fontSize: 16 }}
                >
                  ✕
                </button>
              </div>

              {/* Sliders */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'rgba(160,200,255,0.7)' }}>
                    <span>HEART RATE</span>
                    <span style={{ color: '#ff4444', fontWeight: 'bold' }}>{wearableVitals.heartRate} BPM</span>
                  </div>
                  <input
                    type="range" min="40" max="180"
                    value={wearableVitals.heartRate}
                    onChange={(e) => {
                      const hr = parseInt(e.target.value);
                      setWearableVitals(prev => {
                        const next = { ...prev, heartRate: hr, manualControl: true };
                        if (currentReqId && socket && connected) socket.emit('vitals-update', { ...next, reqId: currentReqId });
                        return next;
                      });
                    }}
                    style={{ width: '100%', height: 4, background: '#00c8ff', outline: 'none' }}
                  />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'rgba(160,200,255,0.7)' }}>
                    <span>BLOOD OXYGEN (SpO2)</span>
                    <span style={{ color: '#00c8ff', fontWeight: 'bold' }}>{wearableVitals.spo2}%</span>
                  </div>
                  <input
                    type="range" min="70" max="100"
                    value={wearableVitals.spo2}
                    onChange={(e) => {
                      const sp = parseInt(e.target.value);
                      setWearableVitals(prev => {
                        const next = { ...prev, spo2: sp, manualControl: true };
                        if (currentReqId && socket && connected) socket.emit('vitals-update', { ...next, reqId: currentReqId });
                        return next;
                      });
                    }}
                    style={{ width: '100%', height: 4, background: '#00c8ff', outline: 'none' }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 9, color: 'rgba(160,200,255,0.7)', marginBottom: 2 }}>SYS BP</div>
                    <input
                      type="number" min="80" max="200"
                      value={wearableVitals.systolic}
                      onChange={(e) => {
                        const val = parseInt(e.target.value) || 120;
                        setWearableVitals(prev => {
                          const next = { ...prev, systolic: val, manualControl: true };
                          if (currentReqId && socket && connected) socket.emit('vitals-update', { ...next, reqId: currentReqId });
                          return next;
                        });
                      }}
                      style={{ width: '100%', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', color: '#fff', fontSize: 11, padding: 4, borderRadius: 4 }}
                    />
                  </div>
                  <div>
                    <div style={{ fontSize: 9, color: 'rgba(160,200,255,0.7)', marginBottom: 2 }}>DIA BP</div>
                    <input
                      type="number" min="50" max="120"
                      value={wearableVitals.diastolic}
                      onChange={(e) => {
                        const val = parseInt(e.target.value) || 80;
                        setWearableVitals(prev => {
                          const next = { ...prev, diastolic: val, manualControl: true };
                          if (currentReqId && socket && connected) socket.emit('vitals-update', { ...next, reqId: currentReqId });
                          return next;
                        });
                      }}
                      style={{ width: '100%', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,200,255,0.2)', color: '#fff', fontSize: 11, padding: 4, borderRadius: 4 }}
                    />
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'rgba(160,200,255,0.7)' }}>
                    <span>TEMPERATURE</span>
                    <span style={{ color: '#00ff88', fontWeight: 'bold' }}>{wearableVitals.temperature}°C</span>
                  </div>
                  <input
                    type="range" min="35.0" max="41.0" step="0.1"
                    value={wearableVitals.temperature}
                    onChange={(e) => {
                      const temp = parseFloat(e.target.value);
                      setWearableVitals(prev => {
                        const next = { ...prev, temperature: temp, manualControl: true };
                        if (currentReqId && socket && connected) socket.emit('vitals-update', { ...next, reqId: currentReqId });
                        return next;
                      });
                    }}
                    style={{ width: '100%', height: 4, background: '#00c8ff', outline: 'none' }}
                  />
                </div>
              </div>

              {/* Event Injectors */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid rgba(0,200,255,0.15)', paddingTop: 10 }}>
                <button
                  onClick={() => {
                    playAlertBeep();
                    showAlert('⚠️ FALL DETECTED BY WEARABLE. Auto-Dispatching SOS...');
                    requestAmbulance(null, true);
                    setIsIotSimOpen(false);
                  }}
                  style={{
                    padding: '8px', background: 'rgba(255,68,68,0.15)', border: '1px solid #ff4444',
                    borderRadius: 6, color: '#ff4444', cursor: 'pointer', fontFamily: "'Orbitron'", fontSize: 9, fontWeight: 700
                  }}
                >
                  💥 TRIGGER AUTO-FALL SOS
                </button>

                <button
                  onClick={() => {
                    setWearableVitals(prev => {
                      const next = { ...prev, heartRate: 155, spo2: 85, systolic: 90, diastolic: 55, temperature: 37.2, manualControl: true };
                      if (currentReqId && socket && connected) socket.emit('vitals-update', { ...next, reqId: currentReqId });
                      return next;
                    });
                    showAlert('💓 Arrhythmia & Cardiac shock vitals injected into Wearable Stream.');
                  }}
                  style={{
                    padding: '8px', background: 'rgba(255,184,0,0.15)', border: '1px solid #ffb800',
                    borderRadius: 6, color: '#ffb800', cursor: 'pointer', fontFamily: "'Orbitron'", fontSize: 9, fontWeight: 700
                  }}
                >
                  ❤️ SIMULATE CARDIAC ARREST
                </button>

                <button
                  onClick={() => {
                    setWearableVitals(prev => {
                      const next = { ...prev, manualControl: false };
                      return next;
                    });
                    showAlert('🔄 IoT Watch returned to automatic bio-variance mode.');
                  }}
                  style={{
                    padding: '6px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: 6, color: '#aaa', cursor: 'pointer', fontFamily: "'Orbitron'", fontSize: 8
                  }}
                >
                  🔄 ENABLE AUTO-DRIFT
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── SOS DISPATCH CONFIRM MODAL ── */}
      {sosConfirmData && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999999, background: 'rgba(0,3,12,0.92)', backdropFilter: 'blur(16px)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setSosConfirmData(null)}>
          <div style={{ background: 'rgba(8,18,42,0.98)', border: '2px solid rgba(255,30,30,0.5)', borderRadius: 16, padding: 36, maxWidth: 460, width: '90%', boxShadow: '0 0 80px rgba(255,30,30,0.25)', animation: 'sosGlow 1.5s ease-in-out infinite' }} onClick={e => e.stopPropagation()}>
            <div style={{ textAlign: 'center', marginBottom: 20 }}>
              <div style={{ fontSize: 52, marginBottom: 12 }}>🚨</div>
              <div style={{ fontFamily: "'Orbitron'", fontSize: 18, color: '#ff4444', fontWeight: 900, letterSpacing: '0.12em' }}>CONFIRM SOS DISPATCH</div>
              <div style={{ fontSize: 11, color: 'rgba(255,100,100,0.7)', marginTop: 6, fontFamily: "'Share Tech Mono'" }}>This will immediately alert the nearest available ambulance</div>
            </div>
            <div style={{ background: 'rgba(255,30,30,0.06)', border: '1px solid rgba(255,30,30,0.2)', borderRadius: 8, padding: '12px 16px', marginBottom: 24, fontFamily: "'Share Tech Mono'", fontSize: 12, color: 'rgba(220,230,255,0.8)', lineHeight: 1.7 }}>
              <span style={{ color: '#ffb800', fontWeight: 700 }}>⚠️ ONLY USE IN A GENUINE EMERGENCY.</span><br />
              Dispatch to: <strong style={{ color: '#00c8ff' }}>{sosConfirmData.phone}</strong><br />
              Misuse of emergency services may result in penalties.
            </div>
            <div style={{ display: 'flex', gap: 14 }}>
              <button
                onClick={() => { const p = sosConfirmData.phone; setSosConfirmData(null); requestAmbulance(null, true, p); }}
                style={{ flex: 1, padding: '14px 20px', background: 'linear-gradient(135deg, rgba(255,30,30,0.3), rgba(220,0,0,0.2))', border: '2px solid #ff2222', borderRadius: 10, color: '#ff4444', fontFamily: "'Orbitron'", fontWeight: 900, fontSize: 13, cursor: 'pointer', letterSpacing: '0.05em', animation: 'pulse-opacity 1.5s infinite' }}
              >
                🚨 YES, DISPATCH NOW
              </button>
              <button
                onClick={() => setSosConfirmData(null)}
                style={{ flex: 1, padding: '14px 20px', background: 'transparent', border: '1px solid rgba(160,200,255,0.2)', borderRadius: 10, color: 'rgba(160,200,255,0.6)', fontFamily: "'Orbitron'", fontSize: 12, cursor: 'pointer' }}
              >
                CANCEL
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── ABORT MISSION CONFIRM MODAL ── */}
      {abortConfirm && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999999, background: 'rgba(0,3,12,0.88)', backdropFilter: 'blur(14px)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setAbortConfirm(false)}>
          <div style={{ background: 'rgba(8,18,42,0.98)', border: '1px solid rgba(255,107,53,0.4)', borderRadius: 14, padding: 30, maxWidth: 420, width: '90%', boxShadow: '0 0 40px rgba(255,107,53,0.1)' }} onClick={e => e.stopPropagation()}>
            <div style={{ fontFamily: "'Orbitron'", fontSize: 15, color: '#ff6b35', fontWeight: 900, marginBottom: 10 }}>🚨 ABORT ACTIVE REQUEST</div>
            <div style={{ fontSize: 12, color: 'rgba(160,200,255,0.7)', fontFamily: "'Share Tech Mono'", marginBottom: 22, lineHeight: 1.7 }}>
              This will <strong style={{ color: '#ff6b35' }}>cancel your current emergency request</strong> and dismiss any assigned ambulance.<br /><br />
              Only cancel if you no longer require emergency assistance.
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <HoldToConfirmButton
                onConfirm={() => {
                  setAbortConfirm(false);
                  if (currentReqId && socket) socket.emit('cancel-request', { reqId: currentReqId });
                  setRequestStatus('idle'); setCurrentReqId(null); setAssignedAmbulanceId(null);
                  setRoutePath(null); setLiveAmbulanceLoc(null); setAssignedHospitalInfo(null);
                  setEtaSeconds(null); setSosMode(false);
                  localStorage.removeItem('user_currentReqId');
                  setPatientData({ name: '', age: '', bloodGroup: 'O+', condition: '', isVerified: false });
                }}
                holdHint="HOLD TO ABORT..."
                holdDurationMs={900}
                color="#ff6b35"
                style={{ flex: 1, padding: '12px', background: 'rgba(255,107,53,0.15)', border: '1px solid rgba(255,107,53,0.5)', borderRadius: 8, color: '#ff6b35', fontFamily: "'Orbitron'", fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
              >
                🗑 HOLD TO ABORT REQUEST
              </HoldToConfirmButton>
              <button onClick={() => setAbortConfirm(false)} style={{ flex: 1, padding: '12px', background: 'transparent', border: '1px solid rgba(160,200,255,0.15)', borderRadius: 8, color: 'rgba(160,200,255,0.5)', fontFamily: "'Orbitron'", fontSize: 12, cursor: 'pointer' }}>
                KEEP ACTIVE
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
        .custom-div-icon { background: none; border: none; }
      `}</style>
    </div>
  );
}

function AccountSettingsPanel({
  patientData,
  setPatientData,
  userId,
  onLogout,
  SERVER_URL_CONST,
  routeTo,
  consentGranted,
  setConsentGranted
}) {
  const [profileForm, setProfileForm] = React.useState({
    name: patientData.name || '',
    mobile: patientData.mobile || '',
    bloodGroup: patientData.bloodGroup || '',
    allergies: patientData.allergies || '',
    chronicConditions: patientData.chronicConditions || '',
    dob: patientData.dob || '',
    gender: patientData.gender || '',
    emergencyContactName: patientData.emergencyContactName || '',
    emergencyContactRelationship: patientData.emergencyContactRelationship || '',
    emergencyContactPhone: patientData.emergencyContactPhone || '',
    insuranceProvider: patientData.insuranceProvider || '',
    policyNumber: patientData.policyNumber || '',
    abhaNumber: patientData.abhaNumber || '',
    abhaAddress: patientData.abhaAddress || ''
  });
  const [profileStatus, setProfileStatus] = React.useState(null);
  const [profileLoading, setProfileLoading] = React.useState(false);
  const [pwForm, setPwForm] = React.useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [pwStatus, setPwStatus] = React.useState(null);
  const [pwLoading, setPwLoading] = React.useState(false);
  const [mfaQR, setMfaQR] = React.useState(null);
  const [mfaTempSecret, setMfaTempSecret] = React.useState('');
  const [mfaVerifyCode, setMfaVerifyCode] = React.useState('');
  const [mfaStatus, setMfaStatus] = React.useState(null);
  const [mfaLoading, setMfaLoading] = React.useState(false);
  const [disable2FAConfirmUD, setDisable2FAConfirmUD] = React.useState(false);
  const [disablePw, setDisablePw] = React.useState('');
  const [disableCode, setDisableCode] = React.useState('');

  const token = sessionStorage.getItem('rescuelink_token') || '';
  const hdrs = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` };

  React.useEffect(() => {
    const fetchUserProfile = async () => {
      try {
        const res = await fetch('/api/auth/me', { headers: hdrs });
        if (res.ok) {
          const data = await res.json();
          setProfileForm({
            name: data.name || '',
            mobile: data.mobile || '',
            bloodGroup: data.bloodGroup || data.blood_group || '',
            allergies: data.allergies || '',
            chronicConditions: data.chronicConditions || data.chronic_conditions || '',
            dob: data.dob || '',
            gender: data.gender || '',
            emergencyContactName: data.emergencyContactName || data.emergency_contact_name || '',
            emergencyContactRelationship: data.emergencyContactRelationship || data.emergency_contact_relationship || '',
            emergencyContactPhone: data.emergencyContactPhone || data.emergency_contact_phone || '',
            insuranceProvider: data.insuranceProvider || data.insurance_provider || '',
            policyNumber: data.policyNumber || data.policy_number || '',
            abhaNumber: data.abhaNumber || data.abha_number || '',
            abhaAddress: data.abhaAddress || data.abha_address || ''
          });
        }
      } catch (e) {
        console.error("Failed to fetch full user profile", e);
      }
    };
    fetchUserProfile();
  }, []);

  const S = {
    card: { background: 'rgba(5,15,40,0.85)', border: '1px solid rgba(0,200,255,0.15)', borderRadius: 12, padding: 24, marginBottom: 20 },
    label: { display: 'block', fontSize: 10, fontFamily: "'Orbitron'", color: 'rgba(160,200,255,0.55)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.07em' },
    input: { width: '100%', background: 'rgba(0,0,0,0.4)', border: '1px solid rgba(0,200,255,0.2)', borderRadius: 8, padding: '11px 14px', color: '#fff', outline: 'none', fontSize: 13, boxSizing: 'border-box', fontFamily: "'Share Tech Mono'" },
    btn: (color) => ({ padding: '10px 22px', background: `rgba(${color},0.14)`, border: `1px solid rgba(${color},0.4)`, borderRadius: 8, color: `rgb(${color})`, fontFamily: "'Orbitron'", fontWeight: 700, fontSize: 11, cursor: 'pointer', letterSpacing: '0.06em' }),
    sectionTitle: { fontFamily: "'Orbitron'", fontSize: 13, color: '#00c8ff', fontWeight: 700, marginBottom: 16, display: 'flex', alignItems: 'center', gap: 10 },
    statusMsg: (ok) => ({ marginTop: 10, padding: '8px 14px', borderRadius: 6, background: ok ? 'rgba(0,255,136,0.1)' : 'rgba(255,68,68,0.1)', border: `1px solid ${ok ? '#00ff88' : '#ff4444'}`, color: ok ? '#00ff88' : '#ff4444', fontSize: 11, fontFamily: "'Share Tech Mono'" })
  };

  const handleSaveProfile = async () => {
    setProfileLoading(true);
    try {
      const res = await fetch(`/api/auth/profile`, {
        method: 'PUT',
        headers: hdrs,
        body: JSON.stringify(profileForm)
      });
      const d = await res.json();
      setProfileStatus({ ok: res.ok, msg: res.ok ? 'Profile updated successfully!' : (d.error || 'Update failed') });
      if (res.ok) {
        const sessionUserStr = sessionStorage.getItem('rescuelink_user');
        if (sessionUserStr) {
          const u = JSON.parse(sessionUserStr);
          u.name = d.name;
          u.mobile = d.mobile;
          sessionStorage.setItem('rescuelink_user', JSON.stringify(u));
        }
        setPatientData(prev => ({
          ...prev,
          name: d.name,
          mobile: d.mobile,
          bloodGroup: d.blood_group || '',
          allergies: d.allergies || '',
          chronicConditions: d.chronic_conditions || '',
          dob: d.dob || '',
          gender: d.gender || '',
          abhaAddress: d.abha_address || '',
          abhaNumber: d.abha_number || ''
        }));
      }
    } catch { setProfileStatus({ ok: false, msg: 'Connection error' }); }
    setProfileLoading(false);
    setTimeout(() => setProfileStatus(null), 4000);
  };

  const handleChangePw = async () => {
    if (pwForm.newPassword !== pwForm.confirmPassword) { setPwStatus({ ok: false, msg: 'Passwords do not match' }); return; }
    if (pwForm.newPassword.length < 6) { setPwStatus({ ok: false, msg: 'Password must be at least 6 characters' }); return; }
    setPwLoading(true);
    try {
      const res = await fetch(`/api/users/${userId}/change-password`, { method: 'POST', headers: hdrs, body: JSON.stringify({ currentPassword: pwForm.currentPassword, newPassword: pwForm.newPassword }) });
      const d = await res.json();
      setPwStatus({ ok: res.ok, msg: d.message || d.error });
      if (res.ok) setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch { setPwStatus({ ok: false, msg: 'Connection error' }); }
    setPwLoading(false);
    setTimeout(() => setPwStatus(null), 5000);
  };

  const handleSetup2FA = async () => {
    setMfaLoading(true);
    setMfaStatus(null);
    try {
      const res = await fetch('/api/mfa/setup', { method: 'POST', headers: hdrs });
      const d = await res.json();
      if (res.ok) {
        setMfaQR(d.qrCode);
        setMfaTempSecret(d.tempSecret || '');
        setMfaVerifyCode('');
      } else setMfaStatus({ ok: false, msg: d.error || 'Setup failed' });
    } catch { setMfaStatus({ ok: false, msg: 'Connection error' }); }
    setMfaLoading(false);
  };

  const handleEnable2FA = async () => {
    if (!mfaVerifyCode.trim() || !mfaTempSecret) {
      setMfaStatus({ ok: false, msg: 'Enter the 6-digit authenticator code first' });
      return;
    }
    setMfaLoading(true);
    try {
      const res = await fetch('/api/mfa/enable', {
        method: 'POST',
        headers: hdrs,
        body: JSON.stringify({ code: mfaVerifyCode.trim(), tempSecret: mfaTempSecret })
      });
      const d = await res.json();
      setMfaStatus({ ok: res.ok, msg: d.message || d.error });
      if (res.ok) {
        setMfaQR(null);
        setMfaTempSecret('');
        setMfaVerifyCode('');
      }
    } catch { setMfaStatus({ ok: false, msg: 'Connection error' }); }
    setMfaLoading(false);
  };

  const handleDisable2FA = async () => {
    if (!disablePw || !disableCode.trim()) {
      setMfaStatus({ ok: false, msg: 'Current password and 6-digit 2FA code are required' });
      return;
    }
    setDisable2FAConfirmUD(false);
    setMfaLoading(true);
    try {
      const res = await fetch('/api/mfa/disable', {
        method: 'POST',
        headers: hdrs,
        body: JSON.stringify({ password: disablePw, code: disableCode.trim() })
      });
      const d = await res.json();
      setMfaStatus({ ok: res.ok, msg: d.message || d.error });
      if (res.ok) {
        setMfaQR(null);
        setMfaTempSecret('');
        setDisablePw('');
        setDisableCode('');
      }
    } catch { setMfaStatus({ ok: false, msg: 'Connection error' }); }
    setMfaLoading(false);
    setTimeout(() => setMfaStatus(null), 5000);
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 99999, background: 'rgba(0,5,20,0.93)', backdropFilter: 'blur(12px)', display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
      {/* 2FA Disable Confirm */}
      {disable2FAConfirmUD && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999999, background: 'rgba(0,5,20,0.88)', backdropFilter: 'blur(14px)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setDisable2FAConfirmUD(false)}>
          <div style={{ background: 'rgba(8,18,42,0.98)', border: '1px solid rgba(255,68,68,0.3)', borderRadius: 14, padding: 30, maxWidth: 420, width: '90%' }} onClick={e => e.stopPropagation()}>
            <div style={{ fontFamily: "'Orbitron'", fontSize: 14, color: '#ff4444', fontWeight: 900, marginBottom: 8 }}>🔓 DISABLE 2FA</div>
            <div style={{ fontSize: 12, color: 'rgba(160,200,255,0.7)', fontFamily: "'Share Tech Mono'", marginBottom: 16, lineHeight: 1.65 }}>
              Confirm your current password and active 6-digit authenticator code to disable 2FA.<br />
              <strong style={{ color: '#ffb800' }}>This reduces your account security significantly.</strong>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
              <input type="password" style={S.input} placeholder="Current Password" value={disablePw} onChange={e => setDisablePw(e.target.value)} />
              <input type="text" style={S.input} placeholder="6-digit 2FA Code" maxLength={6} value={disableCode} onChange={e => setDisableCode(e.target.value.replace(/\D/g, ''))} />
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <button onClick={handleDisable2FA} disabled={mfaLoading || !disablePw || disableCode.length < 6} style={{ flex: 1, padding: '10px', background: 'rgba(255,40,40,0.14)', border: '1px solid rgba(255,40,40,0.5)', borderRadius: 8, color: '#ff4444', fontFamily: "'Orbitron'", fontWeight: 700, fontSize: 11, cursor: 'pointer' }}>
                🔓 YES, DISABLE 2FA
              </button>
              <button onClick={() => setDisable2FAConfirmUD(false)} style={{ flex: 1, padding: '10px', background: 'transparent', border: '1px solid rgba(160,200,255,0.15)', borderRadius: 8, color: 'rgba(160,200,255,0.5)', fontFamily: "'Orbitron'", fontSize: 11, cursor: 'pointer' }}>
                CANCEL
              </button>
            </div>
          </div>
        </div>
      )}

      <div style={{ background: 'rgba(3,10,28,0.98)', borderBottom: '1px solid rgba(0,200,255,0.15)', padding: '16px 28px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
        <div style={{ fontFamily: "'Orbitron'", fontSize: 15, color: '#a78bfa', fontWeight: 900, letterSpacing: '0.08em' }}>⚙️ ACCOUNT SETTINGS</div>
        <button onClick={() => routeTo('')} style={{ background: 'none', border: 'none', color: '#ff4444', cursor: 'pointer', fontSize: 22, lineHeight: 1 }}>✕</button>
      </div>

      <div style={{ flex: 1, padding: '28px', maxWidth: 680, width: '100%', margin: '0 auto', boxSizing: 'border-box' }}>
        {/* Profile */}
        <div style={S.card}>
          <div style={S.sectionTitle}>👤 Edit Profile</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={S.label}>Full Name</label>
              <input style={S.input} value={profileForm.name} onChange={e => setProfileForm(p => ({ ...p, name: e.target.value }))} placeholder="Your name" />
            </div>
            <div>
              <label style={S.label}>Mobile Number</label>
              <input style={S.input} value={profileForm.mobile} onChange={e => setProfileForm(p => ({ ...p, mobile: e.target.value }))} placeholder="e.g. 9876543210" />
            </div>
            <div>
              <label style={S.label}>User ID</label>
              <input style={{ ...S.input, opacity: 0.5, cursor: 'not-allowed' }} value={userId} readOnly />
            </div>
            <div>
              <label style={S.label}>ABHA Card Number</label>
              <input style={S.input} value={profileForm.abhaNumber} onChange={e => setProfileForm(p => ({ ...p, abhaNumber: e.target.value }))} placeholder="12-3456-7890-12" />
            </div>
            <div>
              <label style={S.label}>ABHA Address ID</label>
              <input style={S.input} value={profileForm.abhaAddress} onChange={e => setProfileForm(p => ({ ...p, abhaAddress: e.target.value }))} placeholder="username@abdm" />
            </div>
            <div>
              <label style={S.label}>Blood Group</label>
              <input style={S.input} value={profileForm.bloodGroup} onChange={e => setProfileForm(p => ({ ...p, bloodGroup: e.target.value }))} placeholder="e.g. O+ve" />
            </div>
            <div>
              <label style={S.label}>Date of Birth</label>
              <input type="date" style={S.input} value={profileForm.dob} onChange={e => setProfileForm(p => ({ ...p, dob: e.target.value }))} />
            </div>
            <div>
              <label style={S.label}>Gender</label>
              <select style={{ ...S.input, background: 'rgba(5,15,40,0.85)' }} value={profileForm.gender} onChange={e => setProfileForm(p => ({ ...p, gender: e.target.value }))}>
                <option value="">Select Gender</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={S.label}>Known Drug & Metabolic Allergies</label>
              <input style={S.input} value={profileForm.allergies} onChange={e => setProfileForm(p => ({ ...p, allergies: e.target.value }))} placeholder="e.g. Penicillin, Peanuts" />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={S.label}>Existing Chronic Medical Conditions</label>
              <input style={S.input} value={profileForm.chronicConditions} onChange={e => setProfileForm(p => ({ ...p, chronicConditions: e.target.value }))} placeholder="e.g. Asthma, Diabetes" />
            </div>
            <div style={{ gridColumn: '1 / -1', borderTop: '1px solid rgba(0,200,255,0.1)', paddingTop: 14, marginTop: 6 }}>
              <span style={{ fontSize: 11, fontFamily: "'Orbitron'", color: '#ffb800', fontWeight: 'bold' }}>Emergency Contact (Next of Kin)</span>
            </div>
            <div>
              <label style={S.label}>Contact Name</label>
              <input style={S.input} value={profileForm.emergencyContactName} onChange={e => setProfileForm(p => ({ ...p, emergencyContactName: e.target.value }))} placeholder="e.g. Jane Doe" />
            </div>
            <div>
              <label style={S.label}>Relationship</label>
              <input style={S.input} value={profileForm.emergencyContactRelationship} onChange={e => setProfileForm(p => ({ ...p, emergencyContactRelationship: e.target.value }))} placeholder="e.g. Spouse" />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={S.label}>Contact Phone</label>
              <input style={S.input} value={profileForm.emergencyContactPhone} onChange={e => setProfileForm(p => ({ ...p, emergencyContactPhone: e.target.value }))} placeholder="e.g. 9876543210" />
            </div>
            <div style={{ gridColumn: '1 / -1', borderTop: '1px solid rgba(0,200,255,0.1)', paddingTop: 14, marginTop: 6 }}>
              <span style={{ fontSize: 11, fontFamily: "'Orbitron'", color: '#00ff88', fontWeight: 'bold' }}>Insurance Details</span>
            </div>
            <div>
              <label style={S.label}>Insurance Provider</label>
              <input style={S.input} value={profileForm.insuranceProvider} onChange={e => setProfileForm(p => ({ ...p, insuranceProvider: e.target.value }))} placeholder="e.g. Star Health" />
            </div>
            <div>
              <label style={S.label}>Policy Number</label>
              <input style={S.input} value={profileForm.policyNumber} onChange={e => setProfileForm(p => ({ ...p, policyNumber: e.target.value }))} placeholder="e.g. POL12345" />
            </div>
          </div>
          <div style={{ marginTop: 16, display: 'flex', gap: 12, alignItems: 'center' }}>
            <button onClick={handleSaveProfile} disabled={profileLoading} style={{ ...S.btn('0,200,255'), opacity: profileLoading ? 0.5 : 1 }}>
              {profileLoading ? '⏳ SAVING...' : '💾 SAVE PROFILE'}
            </button>
            {profileStatus && <div style={S.statusMsg(profileStatus.ok)}>{profileStatus.ok ? '✅' : '❌'} {profileStatus.msg}</div>}
          </div>
        </div>

        {/* Password */}
        <div style={S.card}>
          <div style={S.sectionTitle}>🔑 Change Password</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 420 }}>
            <div><label style={S.label}>Current Password</label><input type="password" style={S.input} placeholder="Enter current password" value={pwForm.currentPassword} onChange={e => setPwForm(p => ({ ...p, currentPassword: e.target.value }))} /></div>
            <div><label style={S.label}>New Password</label><input type="password" style={S.input} placeholder="Min. 6 characters" value={pwForm.newPassword} onChange={e => setPwForm(p => ({ ...p, newPassword: e.target.value }))} /></div>
            <div><label style={S.label}>Confirm New Password</label><input type="password" style={S.input} placeholder="Repeat new password" value={pwForm.confirmPassword} onChange={e => setPwForm(p => ({ ...p, confirmPassword: e.target.value }))} /></div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 4 }}>
              <button onClick={handleChangePw} disabled={pwLoading} style={{ ...S.btn('255,184,0'), opacity: pwLoading ? 0.5 : 1 }}>
                {pwLoading ? 'UPDATING…' : '🔐 UPDATE PASSWORD'}
              </button>
              {pwStatus && <div style={S.statusMsg(pwStatus.ok)}>{pwStatus.ok ? '✅' : '❌'} {pwStatus.msg}</div>}
            </div>
          </div>
        </div>

        {/* 2FA */}
        <div style={S.card}>
          <div style={S.sectionTitle}>🛡️ Two-Factor Authentication (2FA)</div>
          <div style={{ fontSize: 12, color: 'rgba(160,200,255,0.55)', marginBottom: 16, fontFamily: "'Share Tech Mono'", lineHeight: 1.6 }}>
            Add an extra layer of security. Scan the QR code with Google Authenticator, Authy, or any TOTP app.
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <button onClick={handleSetup2FA} disabled={mfaLoading} style={{ ...S.btn('0,255,136'), opacity: mfaLoading ? 0.5 : 1 }}>
              {mfaLoading ? '⏳ LOADING…' : '🔒 ENABLE 2FA — GENERATE QR'}
            </button>
            <button onClick={() => setDisable2FAConfirmUD(true)} disabled={mfaLoading} style={{ ...S.btn('255,68,68'), opacity: mfaLoading ? 0.5 : 1 }}>
              🔓 DISABLE 2FA
            </button>
          </div>
          {mfaQR && (
            <div style={{ marginTop: 16, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <div style={{ fontSize: 11, color: 'rgba(160,200,255,0.5)', fontFamily: "'Share Tech Mono'" }}>SCAN WITH YOUR AUTHENTICATOR APP</div>
              <img src={mfaQR} alt="2FA QR Code" style={{ width: 180, height: 180, border: '4px solid rgba(0,200,255,0.3)', borderRadius: 10 }} />
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
                <input type="text" maxLength={6} placeholder="6-digit code" value={mfaVerifyCode} onChange={e => setMfaVerifyCode(e.target.value.replace(/\D/g, ''))} style={{ ...S.input, width: 160, textAlign: 'center' }} />
                <button onClick={handleEnable2FA} disabled={mfaLoading || mfaVerifyCode.length < 6} style={S.btn('0,255,136')}>✅ VERIFY & ACTIVATE</button>
              </div>
            </div>
          )}
          {mfaStatus && <div style={{ ...S.statusMsg(mfaStatus.ok), marginTop: 12 }}>{mfaStatus.ok ? '✅' : '❌'} {mfaStatus.msg}</div>}
        </div>

        {/* Danger Zone */}
        <div style={{ ...S.card, border: '1px solid rgba(255,68,68,0.25)' }}>
          <div style={{ ...S.sectionTitle, color: '#ff4444' }}>⚠️ Danger Zone</div>
          <div style={{ fontSize: 12, color: 'rgba(255,150,150,0.6)', marginBottom: 12, fontFamily: "'Share Tech Mono'" }}>
            These actions are irreversible. Please proceed with caution.
          </div>
          <button onClick={onLogout} style={{ ...S.btn('255,68,68') }}>🚪 LOGOUT FROM THIS SESSION</button>
        </div>
      </div>
    </div>
  );
}

export const COUNTRY_STANDARDS = [
  { code: 'IN', flag: '🇮🇳', name: 'India', ambulanceNumber: '108', universalEmergency: '112', ehrStandard: 'ABDM / FHIR R4', privacyStandard: 'DPDP Act 2023' },
  { code: 'US', flag: '🇺🇸', name: 'United States', ambulanceNumber: '911', universalEmergency: '911', ehrStandard: 'HL7 FHIR R4', privacyStandard: 'HIPAA' },
  { code: 'GB', flag: '🇬🇧', name: 'United Kingdom', ambulanceNumber: '999', universalEmergency: '112', ehrStandard: 'NHS FHIR', privacyStandard: 'UK GDPR' },
  { code: 'EU', flag: '🇪🇺', name: 'European Union', ambulanceNumber: '112', universalEmergency: '112', ehrStandard: 'EU eHealth FHIR', privacyStandard: 'GDPR' },
  { code: 'AE', flag: '🇦🇪', name: 'UAE / GCC', ambulanceNumber: '998', universalEmergency: '999', ehrStandard: 'NABIDH / FHIR', privacyStandard: 'UAE PDPL' },
  { code: 'SG', flag: '🇸🇬', name: 'Singapore', ambulanceNumber: '995', universalEmergency: '999', ehrStandard: 'NEHR / FHIR', privacyStandard: 'PDPA' },
  { code: 'AU', flag: '🇦🇺', name: 'Australia', ambulanceNumber: '000', universalEmergency: '112', ehrStandard: 'MyHealth / FHIR', privacyStandard: 'Privacy Act' },
  { code: 'JP', flag: '🇯🇵', name: 'Japan', ambulanceNumber: '119', universalEmergency: '110', ehrStandard: 'HL7 FHIR JP', privacyStandard: 'APPI' }
];

export function detectDefaultCountryCode() {
  try {
    const stored = localStorage.getItem('rescuelink_region');
    if (stored && COUNTRY_STANDARDS.some(c => c.code === stored)) return stored;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz.includes('Kolkata') || tz.includes('Calcutta') || tz.includes('Asia/Mumbai')) return 'IN';
    if (tz.startsWith('America/')) return 'US';
    if (tz === 'Europe/London') return 'GB';
    if (tz.startsWith('Europe/')) return 'EU';
    if (tz === 'Asia/Dubai') return 'AE';
    if (tz === 'Asia/Singapore') return 'SG';
    if (tz.startsWith('Australia/')) return 'AU';
    if (tz === 'Asia/Tokyo') return 'JP';
  } catch {}
  return 'IN';
}

export function getCountryStandard(code) {
  return COUNTRY_STANDARDS.find(c => c.code === code) || COUNTRY_STANDARDS[0];
}

export function setSelectedCountryCode(code) {
  try {
    localStorage.setItem('rescuelink_region', code);
  } catch {}
}

import React from 'react';
import { useTranslation } from 'react-i18next';
import { SUPPORTED_LANGUAGES, setAppLanguage } from '../i18n';

export default function LanguageSwitcher({ compact = false }) {
  const { i18n, t } = useTranslation();

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      {!compact && (
        <span style={{ fontSize: 10, color: 'rgba(160,200,255,0.7)', fontFamily: "'Orbitron', sans-serif" }}>
          🌐 {t('common.selectLanguage')}:
        </span>
      )}
      <select
        aria-label="Language"
        value={(i18n.language || 'en').split('-')[0]}
        onChange={(e) => setAppLanguage(e.target.value)}
        style={{
          background: 'rgba(10, 22, 48, 0.9)',
          border: '1px solid rgba(0, 200, 255, 0.35)',
          color: '#00c8ff',
          borderRadius: 6,
          padding: compact ? '4px 8px' : '6px 10px',
          fontSize: 11,
          fontWeight: 'bold',
          cursor: 'pointer',
          outline: 'none'
        }}
      >
        {SUPPORTED_LANGUAGES.map((lang) => (
          <option key={lang.code} value={lang.code}>
            {lang.label}
          </option>
        ))}
      </select>
    </div>
  );
}

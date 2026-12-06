import i18n from 'i18next';
import en from './locales/en.json';
import hi from './locales/hi.json';
import mr from './locales/mr.json';

export type SupportedLanguage = 'en' | 'hi' | 'mr';

export const SUPPORTED_LANGUAGES: { code: SupportedLanguage; label: string; speechLocale: string }[] = [
  { code: 'en', label: 'English', speechLocale: 'en-IN' },
  { code: 'hi', label: 'हिन्दी', speechLocale: 'hi-IN' },
  { code: 'mr', label: 'मराठी', speechLocale: 'mr-IN' }
];

i18n.init({
  resources: {
    en: { translation: en },
    hi: { translation: hi },
    mr: { translation: mr }
  },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false
  }
});

export function setMobileLanguage(code: SupportedLanguage) {
  i18n.changeLanguage(code);
}

export default i18n;

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import hi from './locales/hi.json';
import mr from './locales/mr.json';

export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English', speechLocale: 'en-IN' },
  { code: 'hi', label: 'हिन्दी', speechLocale: 'hi-IN' },
  { code: 'mr', label: 'मराठी', speechLocale: 'mr-IN' }
];

const savedLang = typeof window !== 'undefined' ? localStorage.getItem('rescuelink_lang') : null;
const initialLang = savedLang && ['en', 'hi', 'mr'].includes(savedLang) ? savedLang : 'en';

i18n
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
      hi: { translation: hi },
      mr: { translation: mr }
    },
    lng: initialLang,
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false
    }
  });

export function setAppLanguage(langCode) {
  if (!['en', 'hi', 'mr'].includes(langCode)) return;
  i18n.changeLanguage(langCode);
  if (typeof window !== 'undefined') {
    localStorage.setItem('rescuelink_lang', langCode);
  }
}

export default i18n;

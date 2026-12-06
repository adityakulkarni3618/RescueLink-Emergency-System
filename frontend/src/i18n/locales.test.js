import en from './locales/en.json';
import hi from './locales/hi.json';
import mr from './locales/mr.json';

function collectKeys(obj, prefix = '') {
  return Object.entries(obj).flatMap(([k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === 'object' && !Array.isArray(v) ? collectKeys(v, key) : [key];
  });
}

describe('Multilingual SOS, Patient Portal, and CPR locales (en, hi, mr)', () => {
  test('en, hi, and mr locale JSON files share complete translation key parity', () => {
    const enKeys = collectKeys(en).sort();
    const hiKeys = collectKeys(hi).sort();
    const mrKeys = collectKeys(mr).sort();

    expect(hiKeys).toEqual(enKeys);
    expect(mrKeys).toEqual(enKeys);
    expect(en.speechLocale).toBe('en-IN');
    expect(hi.speechLocale).toBe('hi-IN');
    expect(mr.speechLocale).toBe('mr-IN');
  });
});

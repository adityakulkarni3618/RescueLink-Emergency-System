import React from 'react';
import { View, TouchableOpacity, Text, StyleSheet } from 'react-native';
import { SUPPORTED_LANGUAGES, SupportedLanguage, setMobileLanguage } from '../i18n';

interface Props {
  currentLang: string;
  onChange?: (lang: SupportedLanguage) => void;
}

export default function LanguageSwitcher({ currentLang, onChange }: Props) {
  const handleSelect = (code: SupportedLanguage) => {
    setMobileLanguage(code);
    if (onChange) onChange(code);
  };

  return (
    <View style={styles.row}>
      {SUPPORTED_LANGUAGES.map((lang) => {
        const active = currentLang === lang.code;
        return (
          <TouchableOpacity
            key={lang.code}
            onPress={() => handleSelect(lang.code)}
            style={[styles.pill, active && styles.pillActive]}
          >
            <Text style={[styles.text, active && styles.textActive]}>{lang.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8
  },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(0, 200, 255, 0.3)',
    backgroundColor: 'rgba(7, 22, 44, 0.6)'
  },
  pillActive: {
    borderColor: '#00c8ff',
    backgroundColor: 'rgba(0, 200, 255, 0.2)'
  },
  text: {
    color: 'rgba(160, 200, 255, 0.7)',
    fontSize: 11,
    fontWeight: 'bold'
  },
  textActive: {
    color: '#00c8ff'
  }
});

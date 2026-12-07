import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Animated, ScrollView } from 'react-native';
import i18n, { SupportedLanguage } from '../../i18n';
import LanguageSwitcher from '../../components/LanguageSwitcher';

export default function CPRGuideScreen() {
  const [pulse] = useState(new Animated.Value(1));
  const [lang, setLang] = useState<SupportedLanguage>((i18n.language as SupportedLanguage) || 'en');

  useEffect(() => {
    // CPR chest compression rhythm (100-120 beats per minute = ~1 beat per 550ms)
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.3, duration: 150, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1.0, duration: 400, useNativeDriver: true })
      ])
    ).start();
  }, []);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <LanguageSwitcher currentLang={lang} onChange={setLang} />
      <Text style={[styles.title, { marginTop: 16 }]}>{i18n.t('cpr.mobileTitle', { lng: lang })}</Text>
      <Text style={styles.subtitle}>{i18n.t('cpr.mobileSubtitle', { lng: lang })}</Text>

      <Animated.View style={[styles.rhythmIndicator, { transform: [{ scale: pulse }] }]}>
        <Text style={styles.pulseText}>{i18n.t('cpr.pushLabel', { lng: lang })}</Text>
      </Animated.View>

      <View style={styles.instructions}>
        <Text style={styles.step}>1. {i18n.t('cpr.steps.1.title', { lng: lang })} — {i18n.t('cpr.steps.1.desc', { lng: lang })}</Text>
        <Text style={styles.step}>2. {i18n.t('cpr.steps.3.title', { lng: lang })} — {i18n.t('cpr.steps.3.desc', { lng: lang })}</Text>
        <Text style={styles.step}>3. {i18n.t('cpr.steps.4.title', { lng: lang })} — {i18n.t('cpr.steps.4.desc', { lng: lang })}</Text>
        <Text style={styles.step}>4. {i18n.t('cpr.steps.5.title', { lng: lang })} — {i18n.t('cpr.steps.5.desc', { lng: lang })}</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#050d1a',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20
  },
  title: {
    fontSize: 18,
    color: '#ff1a1a',
    fontWeight: 'bold',
    fontFamily: 'Orbitron_700Bold',
    letterSpacing: 2,
    marginBottom: 8
  },
  subtitle: {
    fontSize: 12,
    color: 'rgba(160, 200, 255, 0.6)',
    textAlign: 'center',
    marginBottom: 40
  },
  rhythmIndicator: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: '#ff1a1a',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#ff1a1a',
    shadowOpacity: 0.6,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 0 },
    marginBottom: 40
  },
  pulseText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 16,
    letterSpacing: 1
  },
  instructions: {
    width: '100%',
    backgroundColor: 'rgba(7,22,44,0.6)',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(0,200,255,0.15)'
  },
  step: {
    color: '#e0eaff',
    fontSize: 14,
    marginBottom: 10,
    lineHeight: 20
  }
});

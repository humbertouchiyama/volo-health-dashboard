import { Redirect } from 'expo-router';
import { NavigationBar } from 'expo-navigation-bar';
import { useEffect, useState } from 'react';
import { LogBox, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { resolveScenario, setActiveScenario, type Scenario } from './scenario';

export function VisualScenario({ state }: { state: string | undefined }) {
  const scenario = resolveScenario(state);
  return scenario ? <ActiveScenario scenario={scenario} /> : <Redirect href="/" />;
}

function ActiveScenario({ scenario }: { scenario: Scenario }) {
  useState(() => {
    setActiveScenario(scenario, { silent: true });
    LogBox.ignoreAllLogs();
    return null;
  });
  useEffect(() => {
    setActiveScenario(scenario);
    if (Platform.OS === 'android') NavigationBar.setHidden(true);
  }, [scenario]);

  return scenario.route ? <Redirect href={scenario.route} /> : <Calibration />;
}

function Calibration() {
  const { top, right, bottom, left } = useSafeAreaInsets();
  const zero = top === 0 && right === 0 && bottom === 0 && left === 0;

  return (
    <View style={styles.full} testID={zero ? 'visual-ready' : 'visual-insets'}>
      <Text style={styles.label}>
        {zero ? 'VISUAL SMOKE' : `INSETS ${top} ${right} ${bottom} ${left}`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0A0A0C' },
  label: { color: '#8B8D94' },
});

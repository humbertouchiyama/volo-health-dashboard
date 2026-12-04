import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts, useColors } from '@/constants/theme';
import { sourceName } from '@/shared/health-blocked/blocked-view';

import { useConnect } from '../hooks/use-connect';
import { IntroRings } from './intro-rings';
import { StepHeader } from './step-header';

export function ConnectScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { os, phase, connect, skip } = useConnect();
  const source = sourceName(os);
  const requesting = phase === 'requesting';
  const label = `Connect ${source}`;

  return (
    <View style={[styles.screen, { backgroundColor: colors.surface }]}>
      <StepHeader step={1} onSkip={skip} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}>
        <IntroRings source={os === 'ios' ? 'HEALTH' : 'HC'} />
        <Text style={[styles.step, { color: colors.muted }]}>STEP 1 OF 4 · {source.toUpperCase()}</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.fg }]}>
          {"Your blood says where you stand. Your days say how you'll move."}
        </Text>
        <Text style={[styles.body, { color: colors.textBody }]}>
          {`Connect ${source} so Volo can tie your steps, workouts, heart rate and sleep to your VOLO™ Scores, and build a weekly plan around the areas that need it.`}
        </Text>
        <View style={styles.spacer} />
        <View style={styles.notes}>
          <Note mark="R" text={`Read only. Volo never writes to ${source}.`} />
          <Note mark="C" text="You choose each data type, and can change it any time." />
        </View>
        {phase === 'failed' && (
          <Text accessibilityRole="alert" style={[styles.failure, { color: colors.warn }]}>
            {`Couldn't open ${source}. Try again.`}
          </Text>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled: requesting }}
          disabled={requesting}
          onPress={connect}
          style={({ pressed }) => [styles.button, { backgroundColor: colors.accentLight }, (pressed || requesting) && styles.dim]}>
          <Text style={[styles.buttonLabel, { color: colors.onAccent }]}>{label}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function Note({ mark, text }: { mark: string; text: string }) {
  const colors = useColors();
  return (
    <View style={styles.note}>
      <Text style={[styles.mark, { color: colors.accent }]}>{mark}</Text>
      <Text style={[styles.noteText, { color: colors.textBody }]}>{text}</Text>
    </View>
  );
}

// Sizes from the isIntro block of Connect.dc.html.
const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, paddingTop: 24, paddingHorizontal: 20 },
  step: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1, marginTop: 8 },
  title: { fontFamily: Fonts.light, fontSize: 30, lineHeight: 34.5, letterSpacing: -0.3, marginTop: 10 },
  body: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 23.25, marginTop: 14 },
  spacer: { flex: 1, minHeight: 24 },
  notes: { gap: 10 },
  note: { flexDirection: 'row', gap: 10 },
  mark: { fontFamily: Fonts.monoMedium, fontSize: 11, lineHeight: 14.5 },
  noteText: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16.5 },
  failure: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 19, marginTop: 16, marginBottom: -12 },
  button: { height: 52, borderRadius: 6, marginTop: 22, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontFamily: Fonts.medium, fontSize: 16 },
  dim: { opacity: 0.6 },
});

import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts, useColors } from '@/constants/theme';
import { sourceName } from '@/shared/health-blocked/blocked-view';

import { useConnect } from '../hooks/use-connect';
import { ChooseDataScreen } from './choose-data-screen';
import { DeclinedScreen } from './declined-screen';
import { IntroRings } from './intro-rings';
import { StepHeader } from './step-header';

export function ConnectScreen() {
  const colors = useColors();
  const connect = useConnect();
  const { os, step, skip } = connect;

  return (
    <View style={[styles.screen, { backgroundColor: colors.surface }]}>
      <StepHeader step={step === 'intro' ? 1 : 2} onSkip={skip} />
      {step === 'intro' && <Intro os={os} onContinue={connect.choose} />}
      {step === 'choose' && (
        <ChooseDataScreen
          os={os}
          selected={connect.selected}
          phase={connect.phase}
          onToggle={connect.toggle}
          onContinue={connect.connect}
        />
      )}
      {step === 'declined' && (
        <DeclinedScreen
          os={os}
          onRetry={connect.retry}
          onOpenSettings={connect.openSettings}
          onContinue={connect.continueWithout}
        />
      )}
    </View>
  );
}

function Intro({ os, onContinue }: { os: string; onContinue(): void }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const source = sourceName(os);
  const label = `Continue with ${source}`;

  return (
    <ScrollView
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
      showsVerticalScrollIndicator={false}>
      <IntroRings source={os === 'ios' ? 'HEALTH' : 'HC'} />
      <Text style={[styles.step, { color: colors.muted }]}>STEP 1 OF 4 · {source.toUpperCase()}</Text>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.fg }]}>
        {"Your blood shows where you stand. Your days show where you're heading."}
      </Text>
      <Text style={[styles.body, { color: colors.textBody }]}>
        {`Link ${source} so Volo can line up your steps, workouts, heart rate and sleep with your VOLO Scores, and build a weekly plan around the areas that need it.`}
      </Text>
      <View style={styles.spacer} />
      <View style={styles.notes}>
        <Note mark="01" text={`Read only. Volo never writes to ${source}.`} />
        <Note mark="02" text="You choose each data type, and can change it any time." />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onContinue}
        style={({ pressed }) => [styles.button, { backgroundColor: colors.accentLight }, pressed && styles.dim]}>
        <Text style={[styles.buttonLabel, { color: colors.onAccent }]}>{label}</Text>
      </Pressable>
    </ScrollView>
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
  mark: { width: 22, fontFamily: Fonts.monoMedium, fontSize: 11, lineHeight: 14.5 },
  noteText: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16.5 },
  button: { height: 52, borderRadius: 6, marginTop: 22, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontFamily: Fonts.medium, fontSize: 16 },
  dim: { opacity: 0.6 },
});

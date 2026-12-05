import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts, useColors } from '@/constants/theme';
import { sourceName } from '@/shared/health-blocked/blocked-view';

type Props = { os: string; onRetry(): void; onOpenSettings(): void; onContinue(): void };

export function DeclinedScreen({ os, onRetry, onOpenSettings, onContinue }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const ios = os === 'ios';

  return (
    <ScrollView
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
      showsVerticalScrollIndicator={false}>
      <Text style={[styles.label, { color: colors.warn }]}>NOT CONNECTED</Text>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.fg }]}>
        {"That's fine. Your scores still work."}
      </Text>
      <Text style={[styles.body, { color: colors.textBody }]}>
        {`VOLO Scores come from your blood. Without ${sourceName(os)}, you won't get a weekly plan or see how your activity lines up with your results.`}
      </Text>
      {ios && (
        <Text style={[styles.note, { color: colors.muted }]}>
          {"iPhone keeps your Health choices private, so Volo can't see what you allowed. Volo only asks once, so to allow access later go to Settings › Health › Data Access & Devices › Volo."}
        </Text>
      )}
      <View style={styles.spacer} />
      {ios ? (
        <Filled label="Open Settings" onPress={onOpenSettings} />
      ) : (
        <>
          <Text style={[styles.hint, { color: colors.muted }]}>If Android stops asking, turn Volo on in Health Connect settings.</Text>
          <Filled label="Try again" onPress={onRetry} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open Health Connect settings"
            onPress={onOpenSettings}
            style={({ pressed }) => [styles.outlined, { borderColor: colors.lineStrong }, pressed && styles.dim]}>
            <Text style={[styles.secondaryLabel, { color: colors.fg }]}>Open Health Connect settings</Text>
          </Pressable>
        </>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Continue without it"
        onPress={onContinue}
        style={({ pressed }) => [styles.link, pressed && styles.dim]}>
        <Text style={[styles.secondaryLabel, { color: colors.accent }]}>Continue without it</Text>
      </Pressable>
    </ScrollView>
  );
}

function Filled({ label, onPress }: { label: string; onPress(): void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.filled, { backgroundColor: colors.accentLight }, pressed && styles.dim]}>
      <Text style={[styles.filledLabel, { color: colors.onAccent }]}>{label}</Text>
    </Pressable>
  );
}

// Sizes from the isDenied block of Connect.dc.html.
const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingTop: 24, paddingHorizontal: 20 },
  label: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1 },
  title: { fontFamily: Fonts.light, fontSize: 28, lineHeight: 33.6, marginTop: 10 },
  body: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 23.25, marginTop: 12 },
  note: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 21.7, marginTop: 12 },
  spacer: { flex: 1, minHeight: 24 },
  hint: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 19.5, marginBottom: 12 },
  filled: { height: 52, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  filledLabel: { fontFamily: Fonts.medium, fontSize: 16 },
  outlined: { height: 48, marginTop: 8, borderRadius: 6, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  link: { height: 48, marginTop: 8, alignItems: 'center', justifyContent: 'center' },
  secondaryLabel: { fontFamily: Fonts.regular, fontSize: 15 },
  dim: { opacity: 0.6 },
});

import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts, useColors } from '@/constants/theme';
import { formatDayMonth } from '@/shared/health/local-date';

import { useHealthAccess, type BlockedKind } from './use-health-access';

const PLAY_APP = 'market://details?id=com.google.android.apps.healthdata';
const PLAY_WEB = 'https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata';
const READ_FAILED_COPY = 'Something went wrong while reading your data. Nothing was changed. Try again.';
const TITLE_DENIED = "Volo can't read your activity";

type Copy = { source: string; title: string; body: string; primary?: string; secondary?: string };

export function sourceName(os: string): 'Health Connect' | 'Apple Health' {
  return os === 'ios' ? 'Apple Health' : 'Health Connect';
}

function copyFor(kind: BlockedKind, os: string): Copy {
  if (kind === 'unsupported') {
    return {
      source: 'APPLE HEALTH · NOT AVAILABLE',
      title: "Apple Health isn't available",
      body: 'This device does not support Apple Health.',
    };
  }
  if (kind === 'notInstalled') {
    return {
      source: 'HEALTH CONNECT · NOT INSTALLED',
      title: 'Health Connect needs installing',
      body: 'On Android 13 and earlier, Health Connect is a separate app from Google Play. It is where Volo reads steps, workouts and sleep from your other apps.',
      primary: 'Get it on Google Play',
      secondary: 'Log workouts by hand instead',
    };
  }
  // iOS 'denied' only means never asked.
  if (os === 'ios') {
    return {
      source: 'APPLE HEALTH · NOT CONNECTED',
      title: TITLE_DENIED,
      body: "Volo doesn't have access to Apple Health yet. Connect it and your activity shows up here.",
      primary: 'Connect Apple Health',
      secondary: 'Why Volo asks for this',
    };
  }
  return {
    source: 'HEALTH CONNECT · ACCESS OFF',
    title: TITLE_DENIED,
    body: 'Access was turned off in Health Connect. Nothing was deleted. Turn it back on and Volo picks up where it stopped.',
    primary: 'Open Health Connect',
    secondary: 'Why Volo asks for this',
  };
}

function pausedLine(kind: BlockedKind, lastData: string | null): string {
  const last = lastData ? formatDayMonth(lastData).toUpperCase() : kind === 'notInstalled' ? 'NONE' : null;
  return last ? `Weekly plan paused · last data ${last}` : 'Weekly plan paused';
}

type BlockedProps = { kind: BlockedKind; os: string; lastData: string | null; onPrimary?: () => void };

export function BlockedView({ kind, os, lastData, onPrimary }: BlockedProps) {
  const colors = useColors();
  const copy = copyFor(kind, os);
  return (
    <ActivityFrame>
      <View style={styles.sourceRow}>
        <View style={[styles.dot, { backgroundColor: colors.warn }]} />
        <Text style={[styles.source, { color: colors.warn }]}>{copy.source}</Text>
      </View>
      <Text style={[styles.heading, { color: colors.fg }]}>{copy.title}</Text>
      <Text style={[styles.body, { color: colors.textBody }]}>{copy.body}</Text>
      <Text style={[styles.section, { color: colors.muted, borderBottomColor: colors.line }]}>WHAT STILL WORKS</Text>
      <Text style={[styles.works, styles.worksFirst, { color: colors.textSoft }]}>
        VOLO™ Scores, VOLO™ Age and lab results
      </Text>
      <Text style={[styles.works, { color: colors.muted }]}>{pausedLine(kind, lastData)}</Text>
      <View style={styles.spacer} />
      {copy.primary && onPrimary && <PrimaryButton label={copy.primary} onPress={onPrimary} />}
      {copy.secondary && (
        // Drawn as designed, with no action (Q3).
        <Pressable accessibilityRole="button" accessibilityLabel={copy.secondary} style={styles.secondary}>
          <Text style={[styles.secondaryLabel, { color: colors.accent }]}>{copy.secondary}</Text>
        </Pressable>
      )}
    </ActivityFrame>
  );
}

export function HealthGate({ children, os = Platform.OS }: { children: ReactNode; os?: string }) {
  const colors = useColors();
  const state = useHealthAccess();

  switch (state.status) {
    case 'checking':
      return <View testID="health-checking" style={[styles.screen, { backgroundColor: colors.surface }]} />;
    case 'granted':
      return <>{children}</>;
    case 'error': {
      const message = state.settingsFailure
        ? (state.settingsFailure.message ?? `Couldn't open ${sourceName(os)}. Try again.`)
        : READ_FAILED_COPY;
      return (
        <ActivityFrame>
          <Text style={[styles.body, styles.failure, { color: colors.textBody }]}>{message}</Text>
          <View style={styles.spacer} />
          <PrimaryButton label="Try again" onPress={state.retry} />
        </ActivityFrame>
      );
    }
    case 'blocked': {
      const actions: Record<BlockedKind, (() => void) | undefined> = {
        denied: os === 'ios' ? () => router.push('/connect') : state.openSettings,
        notInstalled: () => void openPlayStore(),
        unsupported: undefined,
      };
      return <BlockedView kind={state.kind} os={os} lastData={state.lastData} onPrimary={actions[state.kind]} />;
    }
  }
}

async function openPlayStore(): Promise<void> {
  try {
    await Linking.openURL(PLAY_APP);
  } catch {
    // Nothing can open either link: stay on the view.
    await Linking.openURL(PLAY_WEB).catch(() => {});
  }
}

function ActivityFrame({ children }: { children: ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: colors.surface }]}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 22 }]}
      showsVerticalScrollIndicator={false}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.fg }]}>
        Activity
      </Text>
      {children}
    </ScrollView>
  );
}

function PrimaryButton({ label, onPress }: { label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.primary, { backgroundColor: colors.accentLight }, pressed && styles.pressed]}>
      <Text style={[styles.primaryLabel, { color: colors.onAccent }]}>{label}</Text>
    </Pressable>
  );
}

// Sizes from StateHealth.dc.html.
const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 20, paddingBottom: 20 },
  title: { fontFamily: Fonts.light, fontSize: 30, lineHeight: 38, letterSpacing: -0.3 },
  sourceRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  source: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1 },
  heading: { fontFamily: Fonts.light, fontSize: 26, lineHeight: 31, marginTop: 34 },
  body: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 23.25, marginTop: 12 },
  failure: { marginTop: 34 },
  section: {
    fontFamily: Fonts.monoMedium,
    fontSize: 11,
    lineHeight: 14.5,
    letterSpacing: 1.1,
    marginTop: 26,
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  works: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 26.5 },
  worksFirst: { marginTop: 8 },
  spacer: { flex: 1, minHeight: 24 },
  primary: { height: 52, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  primaryLabel: { fontFamily: Fonts.medium, fontSize: 16 },
  secondary: { height: 48, marginTop: 6, alignItems: 'center', justifyContent: 'center' },
  secondaryLabel: { fontFamily: Fonts.regular, fontSize: 14 },
  pressed: { opacity: 0.8 },
});

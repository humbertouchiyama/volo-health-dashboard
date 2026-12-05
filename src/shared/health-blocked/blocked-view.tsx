import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts, useColors } from '@/constants/theme';
import { formatDayMonth } from '@/shared/health/local-date';
import { PressFeedback } from '@/shared/motion/press-feedback';

import { useHealthAccess, type BlockedKind } from './use-health-access';

const PLAY_APP = 'market://details?id=com.google.android.apps.healthdata';
const PLAY_WEB = 'https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata';
const READ_FAILED_COPY = 'Something went wrong while reading your data. Nothing was changed. Try again.';
const TITLE_DENIED = "Volo can't read your activity";

type ViewKind = BlockedKind | 'noData'; // noData: iOS read nothing, access unknown
type Copy = { source: string; title: string; body: string; steps?: string[]; primary?: string; secondary?: string };

export function sourceName(os: string): 'Health Connect' | 'Apple Health' {
  return os === 'ios' ? 'Apple Health' : 'Health Connect';
}

export function syncAge(syncedAt: number, now: number): string {
  const minutes = Math.floor((now - syncedAt) / 60_000);
  return minutes < 1 ? 'JUST NOW' : minutes < 60 ? `${minutes} MIN AGO` : `${Math.floor(minutes / 60)} H AGO`;
}

// The platform travels only when a dev render forces it (u11 AC 1).
export function openManage(os: string): void {
  router.push(os === Platform.OS ? '/manage' : { pathname: '/manage', params: { platform: os } });
}

// Disconnected in Volo: the source line leads back to Manage (u11 AC 16).
function stoppedCopy(copy: Copy, os: string): Copy {
  const source = `${sourceName(os).toUpperCase()} · DISCONNECTED ›`;
  return os === 'ios' ? { ...copy, source } : { ...copy, source, primary: 'Reconnect Health Connect' };
}

function copyFor(kind: ViewKind, os: string): Copy {
  if (kind === 'noData') {
    return {
      source: 'APPLE HEALTH · NO DATA SEEN',
      title: "We aren't seeing any Apple Health data",
      body: "iPhone doesn't tell apps whether access is off or there's simply no data. If you expected data, check these:",
      steps: [
        'Settings › Health › Data Access & Devices › Volo',
        'Turn on Steps, Workouts, Heart Rate and Sleep',
        'In the Health app, confirm your watch or phone is recording',
      ],
      primary: 'Open Settings',
      secondary: 'Check again',
    };
  }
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
  // iOS 'denied' means never asked, or disconnected in Volo (stoppedCopy then swaps the source line).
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
    body: 'Volo has no access in Health Connect. Allow it to see your activity.',
    primary: 'Open Health Connect',
    secondary: 'Why Volo asks for this',
  };
}

export const blockedTitle = (kind: BlockedKind, os: string): string => copyFor(kind, os).title;

function pausedLine(kind: ViewKind, lastData: string | null): string {
  const never = kind === 'notInstalled' || kind === 'noData';
  const last = lastData ? formatDayMonth(lastData).toUpperCase() : never ? 'NONE' : null;
  return last ? `Weekly plan paused · last data ${last}` : 'Weekly plan paused';
}

type BlockedProps = {
  kind: ViewKind;
  os: string;
  lastData: string | null;
  stopped?: boolean;
  onPrimary?: () => void;
  onSecondary?: () => void;
  onSource?: () => void;
  secondaryDisabled?: boolean;
  notice?: string;
};

export function BlockedView({ kind, os, lastData, stopped, onPrimary, onSecondary, onSource, secondaryDisabled, notice }: BlockedProps) {
  const colors = useColors();
  const copy = stopped ? stoppedCopy(copyFor(kind, os), os) : copyFor(kind, os);
  const source = (
    <>
      <View style={[styles.dot, { backgroundColor: colors.warn }]} />
      <Text style={[styles.source, { color: colors.warn }]}>{copy.source}</Text>
    </>
  );
  return (
    <ActivityFrame>
      {onSource ? (
        <PressFeedback accessibilityRole="link" accessibilityLabel={copy.source} onPress={onSource} hitSlop={12} style={styles.sourceRow}>
          {source}
        </PressFeedback>
      ) : (
        <View style={styles.sourceRow}>{source}</View>
      )}
      <Text style={[styles.heading, { color: colors.fg }]}>{copy.title}</Text>
      <Text style={[styles.body, { color: colors.textBody }]}>{copy.body}</Text>
      {copy.steps && (
        <View style={[styles.steps, { borderTopColor: colors.line }]}>
          {copy.steps.map((step, i) => (
            <View key={step} style={[styles.step, { borderBottomColor: colors.line }]}>
              <Text style={[styles.stepNumber, { color: colors.accent }]}>{`0${i + 1}`}</Text>
              <Text style={[styles.stepText, { color: colors.textSoft }]}>{step}</Text>
            </View>
          ))}
        </View>
      )}
      <Text style={[styles.section, { color: colors.muted, borderBottomColor: colors.line }]}>WHAT STILL WORKS</Text>
      <Text style={[styles.works, styles.worksFirst, { color: colors.textSoft }]}>
        VOLO Scores, VOLO Age and lab results
      </Text>
      <Text style={[styles.works, { color: colors.muted }]}>{pausedLine(kind, lastData)}</Text>
      <View style={styles.spacer} />
      {notice !== undefined && <Text style={[styles.notice, { color: colors.textBody }]}>{notice}</Text>}
      {copy.primary && onPrimary && <PrimaryButton label={copy.primary} onPress={onPrimary} />}
      {copy.secondary && (
        // Without onSecondary it is drawn as designed, with no action (Q3).
        <PressFeedback
          accessibilityRole="button"
          accessibilityLabel={copy.secondary}
          accessibilityState={{ disabled: secondaryDisabled === true }}
          disabled={secondaryDisabled}
          onPress={onSecondary}
          style={[styles.secondary, secondaryDisabled && styles.dimmed]}>
          <Text style={[styles.secondaryLabel, { color: colors.accent }]}>{copy.secondary}</Text>
        </PressFeedback>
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
        denied: os === 'ios' || state.stopped ? () => router.push('/connect') : state.openSettings,
        notInstalled: () => void openPlayStore(),
        unsupported: undefined,
      };
      return (
        <BlockedView
          kind={state.kind}
          os={os}
          lastData={state.lastData}
          stopped={state.stopped}
          onPrimary={actions[state.kind]}
          onSource={state.stopped ? () => openManage(os) : undefined}
        />
      );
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
    <PressFeedback
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.primary, { backgroundColor: colors.accentLight }]}>
      <Text style={[styles.primaryLabel, { color: colors.onAccent }]}>{label}</Text>
    </PressFeedback>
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
  steps: { marginTop: 20, borderTopWidth: 1 },
  step: { flexDirection: 'row', gap: 14, paddingVertical: 13, borderBottomWidth: 1 },
  stepNumber: { fontFamily: Fonts.monoMedium, fontSize: 11, lineHeight: 14.5, width: 20, paddingTop: 2 },
  stepText: { flex: 1, fontFamily: Fonts.regular, fontSize: 14, lineHeight: 21 },
  notice: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 19.5, textAlign: 'center', marginBottom: 12 },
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
  dimmed: { opacity: 0.8 },
});

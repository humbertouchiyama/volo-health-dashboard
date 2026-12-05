import { router, useLocalSearchParams } from 'expo-router';
import type { ReactElement, ReactNode } from 'react';
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts, useColors } from '@/constants/theme';
import { BlockedView, sourceName } from '@/shared/health-blocked/blocked-view';
import { useSettingsLink } from '@/shared/health-blocked/use-health-access';
import { useHealthRepository } from '@/shared/health/repository-context';
import { STATUS_COLOR } from '@/shared/scores/score-status';
import { MessageBlock, usePulse } from '@/shared/ui/load-states';

import { useActivity } from '../hooks/use-activity';
import { MetricSection } from './metric-chart';
import { SessionList } from './session-list';
import { WeekPlan } from './week-plan';

// Footer color from Move.dc.html.
const FINE_PRINT = '#7A7C84';
const FOOTER = 'Plans are suggestions linked to your scores, not medical advice. Check with your doctor before changing how hard you train.';

export function sourceLine(os: string, syncedAt: number, now: number): string {
  const minutes = Math.floor((now - syncedAt) / 60_000);
  const age = minutes < 1 ? 'JUST NOW' : minutes < 60 ? `${minutes} MIN AGO` : `${Math.floor(minutes / 60)} H AGO`;
  return `${sourceName(os).toUpperCase()} · SYNCED ${age} ›`;
}

function partialLine(os: string, types: number): string {
  return `${sourceName(os).toUpperCase()} · ${os === 'ios' ? 'NO SLEEP DATA' : `${types} OF 4 TYPES`}`;
}

// u11 repoints this one place.
const openManage = () => router.push('/connect');

// Dev renders may force iOS copy; a release build never does.
function useOs(forced: string | undefined): string {
  const params = useLocalSearchParams<{ platform?: string }>();
  return forced ?? (__DEV__ && params.platform === 'ios' ? 'ios' : Platform.OS);
}

export function ActivityScreen(props: { os?: string }): ReactElement {
  'use no memo'; // a kept element would skip the clock and last-data reads inside it
  const os = useOs(props.os);
  const state = useActivity();
  const repository = useHealthRepository();
  const settings = useSettingsLink();
  const colors = useColors();
  switch (state.status) {
    case 'loading':
      return (
        <Frame>
          <Skeleton />
        </Frame>
      );
    case 'error':
      return (
        <Frame>
          <SourceLine text={`${sourceName(os).toUpperCase()} ›`} color={colors.muted} dot={colors.muted} />
          <View style={styles.message}>
            <MessageBlock text={state.message} action="Try again" onPress={state.retry} />
          </View>
        </Frame>
      );
    case 'empty':
    case 'ready': {
      // HealthKit hides denial, so an empty iOS read may mean no access.
      if (os === 'ios' && state.nothingSeen) {
        return (
          <BlockedView
            kind="noData"
            os={os}
            lastData={repository.getLastDataDate()}
            onPrimary={settings.open}
            onSecondary={() => {
              settings.clear();
              state.refresh();
            }}
            secondaryDisabled={state.refreshing}
            onSource={openManage}
            notice={settings.failed ? "Couldn't open Settings. Try again." : undefined}
          />
        );
      }
      const { noSleep } = state.view;
      return (
        <Frame>
          {noSleep ? (
            <SourceLine text={partialLine(os, noSleep.types)} color={STATUS_COLOR.excellent} />
          ) : (
            <SyncedLine os={os} syncedAt={state.syncedAt} />
          )}
          <WeekPlan letters={state.view.letters} rows={state.view.plan} />
          <MetricSection view={state.view} os={os} />
          <SessionList rows={state.view.sessions} />
          <Text style={styles.footer}>{FOOTER}</Text>
        </Frame>
      );
    }
  }
}

function Frame({ children }: { children: ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { backgroundColor: colors.surface, paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.fg }]}>
          Activity
        </Text>
        {children}
      </ScrollView>
    </View>
  );
}

function SyncedLine({ os, syncedAt }: { os: string; syncedAt: number }) {
  'use no memo'; // the compiler would freeze the device clock read below
  const colors = useColors();
  return <SourceLine text={sourceLine(os, syncedAt, new Date().getTime())} color={colors.muted} />;
}

function SourceLine({ text, color, dot = STATUS_COLOR.excellent }: { text: string; color: string; dot?: string }) {
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={text} onPress={openManage} style={styles.source}>
      <View style={[styles.dot, { backgroundColor: dot }]} />
      <Text style={[styles.sourceText, { color }]}>{text}</Text>
    </Pressable>
  );
}

function Skeleton() {
  const colors = useColors();
  const opacity = usePulse();
  const bar = [styles.bar, { backgroundColor: colors.surface2 }];
  return (
    <Animated.View testID="activity-loading" accessible accessibilityLabel="Loading your activity" aria-busy style={{ opacity }}>
      <View style={[bar, { width: 230, height: 11, marginTop: 12 }]} />
      <View style={[bar, { width: 140, height: 11, marginTop: 36, marginBottom: 8 }]} />
      {[0, 1, 2].map((i) => (
        <View key={i} style={[bar, styles.barRow]} />
      ))}
      <View style={[bar, { width: 180, height: 44, marginTop: 34 }]} />
      <View style={[bar, { height: 140, marginTop: 14 }]} />
    </Animated.View>
  );
}

// Sizes from Move.dc.html.
const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 22, paddingHorizontal: 20, paddingBottom: 28 },
  title: { fontFamily: Fonts.light, fontSize: 30, lineHeight: 38, letterSpacing: -0.3 },
  source: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, marginTop: 2 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  sourceText: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1 },
  footer: { fontFamily: Fonts.regular, fontSize: 12, lineHeight: 18, color: FINE_PRINT, marginTop: 18 },
  message: { marginHorizontal: -20 },
  bar: { borderRadius: 3 },
  barRow: { height: 52, marginTop: 8 },
});

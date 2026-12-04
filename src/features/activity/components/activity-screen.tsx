import { router } from 'expo-router';
import type { ReactElement, ReactNode } from 'react';
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts, useColors } from '@/constants/theme';
import { sourceName } from '@/shared/health-blocked/blocked-view';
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

export function ActivityScreen({ os = Platform.OS }: { os?: string }): ReactElement {
  'use no memo'; // a kept SourceLine element would skip the clock read inside it
  const state = useActivity();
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
          <View style={styles.message}>
            <MessageBlock text={state.message} action="Try again" onPress={state.retry} />
          </View>
        </Frame>
      );
    case 'empty':
    case 'ready':
      return (
        <Frame>
          <SourceLine os={os} syncedAt={state.syncedAt} />
          <WeekPlan letters={state.view.letters} rows={state.view.plan} />
          <MetricSection view={state.view} />
          <SessionList rows={state.view.sessions} />
          <Text style={styles.footer}>{FOOTER}</Text>
        </Frame>
      );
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

function SourceLine({ os, syncedAt }: { os: string; syncedAt: number }) {
  'use no memo'; // the compiler would freeze the device clock read below
  const colors = useColors();
  const line = sourceLine(os, syncedAt, new Date().getTime());
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={line} onPress={() => router.push('/connect')} style={styles.source}>
      <View style={[styles.dot, { backgroundColor: STATUS_COLOR.excellent }]} />
      <Text style={[styles.sourceText, { color: colors.muted }]}>{line}</Text>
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

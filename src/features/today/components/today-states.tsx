import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { Fonts, useColors } from '@/constants/theme';

import type { TodayState } from '../hooks/use-today';
import { clockTime, hoursMinutes, orDash, savedTime, thousands } from './format';
import { TodayHeader, TodayIntro } from './today-header';

// Sizes and state colors from StateScores.dc.html.
const SKELETON_RINGS = [140, 160, 180, 200, 220, 240, 260].map((score) => 18 + ((score - 120) / 160) * 122);
const BANNER = { fill: '#1E1A12', line: '#3A2F1E', text: '#F5D9A8', button: '#5A4628' };
const RING = '#1A1B1F';
const WIFI_OFF =
  'M2 8.8a15 15 0 0 1 4.2-2.6M10.7 5.1A15 15 0 0 1 22 8.8M5 12.6a10 10 0 0 1 5.2-2.6M16.8 11.4a10 10 0 0 1 2.2 1.2M8.5 16.4a5 5 0 0 1 7 0M12 20h.01M2 2l20 20';

function Screen({ children, top = true }: { children: React.ReactNode; top?: boolean }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return <View style={[styles.screen, { backgroundColor: colors.surface, paddingTop: top ? insets.top : 0 }]}>{children}</View>;
}

export function TodayLoading() {
  const colors = useColors();
  const opacity = usePulse();
  const bar = [styles.bar, { backgroundColor: colors.surface2 }];
  return (
    <Screen>
      <TodayHeader />
      <Animated.View accessible accessibilityLabel="Loading your scores" aria-busy style={[styles.body, { opacity }]}>
        <View style={[bar, { width: 150, height: 11 }]} />
        <View style={[bar, { width: 260, height: 26, marginTop: 12 }]} />
        <View style={[bar, { width: 200, height: 26, marginTop: 8 }]} />
        <Svg width={350} height={350} viewBox="0 0 360 360" style={styles.rings}>
          {SKELETON_RINGS.map((r) => (
            <Circle key={r} cx={180} cy={180} r={r} fill="none" stroke={RING} strokeWidth={1} />
          ))}
          <Circle cx={180} cy={180} r={34} fill={colors.surface} stroke={colors.line} />
        </Svg>
        <View style={[bar, { width: 140, height: 10, marginTop: 10 }]} />
        <View style={[bar, { height: 52, marginTop: 14 }]} />
        <View style={[bar, { height: 52, marginTop: 8 }]} />
      </Animated.View>
    </Screen>
  );
}

// Opacity 1 to 0.45 and back over 1.6 s; still under reduce motion.
function usePulse(): Animated.Value {
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let live = true;
    const half = (toValue: number) =>
      Animated.timing(opacity, { toValue, duration: 800, easing: Easing.inOut(Easing.ease), useNativeDriver: true });
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!live || reduce) return;
      loop = Animated.loop(Animated.sequence([half(0.45), half(1)]));
      loop.start();
    });
    return () => {
      live = false;
      loop?.stop();
    };
  }, [opacity]);
  return opacity;
}

export function TodayOffline({ state }: { state: Extract<TodayState, { status: 'offline' }> }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { model, savedAt, activityReadAt, retry } = state;
  const { activity, report, date } = model;
  const stats = [
    { name: 'STEPS', value: orDash(activity.steps, thousands) },
    { name: 'ZONE 2', value: `${orDash(activity.zone2Today)} min` },
    { name: 'SLEEP', value: orDash(activity.sleepMinutes, hoursMinutes) },
  ];
  return (
    <Screen top={false}>
      <View style={[styles.banner, { paddingTop: insets.top + 10 }]}>
        <Svg width={16} height={16} viewBox="0 0 24 24">
          <Path d={WIFI_OFF} fill="none" stroke={colors.warn} strokeWidth={1.8} strokeLinecap="round" />
        </Svg>
        <Text accessibilityLiveRegion="polite" style={styles.bannerText}>
          {`Offline · showing what was saved at ${savedTime(savedAt, date)}`}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry"
          onPress={retry}
          hitSlop={6}
          style={({ pressed }) => [styles.retry, pressed && styles.pressed]}>
          <Text style={[styles.retryLabel, { color: colors.warn }]}>Retry</Text>
        </Pressable>
      </View>
      <TodayHeader initials={report.profile.initials} />
      <ScrollView contentContainerStyle={[styles.body, styles.offlineBody]} showsVerticalScrollIndicator={false}>
        <TodayIntro date={date} report={report} />
        <Text style={[styles.note, { color: colors.textBody, borderColor: colors.line }]}>
          {"Scores come from your last test, so they're current. Today's activity may be behind."}
        </Text>
        <View style={[styles.stats, { borderBottomColor: colors.line }]}>
          {stats.map((stat) => (
            <View key={stat.name} style={styles.stat}>
              <Text style={[styles.statName, { color: colors.muted }]}>{stat.name}</Text>
              <Text style={[styles.statValue, { color: colors.muted }]}>{stat.value}</Text>
              {activityReadAt !== null && (
                <Text style={[styles.asOf, { color: colors.warn }]}>{`AS OF ${clockTime(activityReadAt)}`}</Text>
              )}
            </View>
          ))}
        </View>
        <Text style={[styles.section, { color: colors.muted, borderBottomColor: colors.line }]}>AVAILABLE OFFLINE</Text>
        <Text style={[styles.item, styles.firstItem, { color: colors.textSoft }]}>All scores, VOLO™ Age and lab results</Text>
        <Text style={[styles.item, { color: colors.textSoft }]}>Your weekly plan</Text>
        <Text style={[styles.item, { color: colors.muted }]}>Booking and sharing need a connection</Text>
      </ScrollView>
    </Screen>
  );
}

export function TodayMessage({ text, retry }: { text: string; retry(): void }) {
  const colors = useColors();
  return (
    <Screen>
      <TodayHeader />
      <View style={styles.message}>
        <Text style={[styles.messageText, { color: colors.textBody }]}>{text}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Try again"
          onPress={retry}
          style={({ pressed }) => [styles.primary, { backgroundColor: colors.accentLight }, pressed && styles.pressed]}>
          <Text style={[styles.primaryLabel, { color: colors.onAccent }]}>Try again</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20 },
  offlineBody: { paddingTop: 7.5 },
  bar: { borderRadius: 3 },
  rings: { marginTop: 5.5 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
    paddingBottom: 10,
    backgroundColor: BANNER.fill,
    borderBottomWidth: 1,
    borderBottomColor: BANNER.line,
  },
  bannerText: { flex: 1, fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16.5, color: BANNER.text },
  retry: { height: 32, paddingHorizontal: 10, borderRadius: 4, borderWidth: 1, borderColor: BANNER.button, justifyContent: 'center' },
  retryLabel: { fontFamily: Fonts.medium, fontSize: 12 },
  note: {
    fontFamily: Fonts.regular,
    fontSize: 13,
    lineHeight: 19.5,
    marginTop: 19,
    paddingTop: 11,
    paddingBottom: 13,
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  stats: { flexDirection: 'row', paddingVertical: 16, borderBottomWidth: 1 },
  stat: { flex: 1, paddingRight: 10 },
  statName: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 0.88 },
  statValue: { fontFamily: Fonts.light, fontSize: 24, lineHeight: 30, marginTop: 4 },
  asOf: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, marginTop: 6 },
  section: {
    fontFamily: Fonts.monoMedium,
    fontSize: 11,
    lineHeight: 14.5,
    letterSpacing: 1.1,
    marginTop: 24,
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  item: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 26.6 },
  firstItem: { marginTop: 6.5 },
  message: { paddingHorizontal: 20, paddingTop: 34, gap: 24 },
  messageText: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 23.25 },
  primary: { height: 52, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  primaryLabel: { fontFamily: Fonts.medium, fontSize: 16 },
  pressed: { opacity: 0.8 },
});

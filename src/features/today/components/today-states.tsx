import { Animated, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { Fonts, useColors } from '@/constants/theme';
import { MessageBlock, usePulse } from '@/shared/ui/load-states';
import { SavedBanner } from '@/shared/ui/saved-banner';

import type { TodayState } from '../hooks/use-today';
import { clockTime, hoursMinutes, orDash, savedTime, thousands } from './format';
import { radius } from './score-map';
import { HealthGapLine } from './today-activity';
import { TodayHeader, TodayIntro } from './today-header';

// Sizes and state colors from StateScores.dc.html.
const SKELETON_RINGS = [140, 160, 180, 200, 220, 240, 260].map(radius);
const RING = '#1A1B1F';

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

type OfflineProps = { state: Extract<TodayState, { status: 'offline' }>; onOpenActivity(): void };

export function TodayOffline({ state, onOpenActivity }: OfflineProps) {
  const colors = useColors();
  const { model, savedAt, activityReadAt, retry } = state;
  const { activity, gap, report, date } = model;
  const stats = [
    { name: 'STEPS', value: orDash(activity.steps, thousands) },
    { name: 'ZONE 2', value: `${orDash(activity.zone2Today)} min` },
    { name: 'SLEEP', value: orDash(activity.sleepMinutes, hoursMinutes) },
  ];
  return (
    <Screen top={false}>
      <SavedBanner text={`You're offline. Showing data from ${savedTime(savedAt, date)}.`} onRetry={retry} />
      <TodayHeader initials={report.profile.initials} />
      <ScrollView contentContainerStyle={[styles.body, styles.offlineBody]} showsVerticalScrollIndicator={false}>
        <TodayIntro date={date} report={report} />
        <Text style={[styles.note, { color: colors.textBody, borderColor: colors.line }]}>
          {"Scores come from your last test, so they're current. Today's activity may be behind."}
        </Text>
        {gap && <HealthGapLine gap={gap} onPress={onOpenActivity} />}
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
        <Text style={[styles.item, styles.firstItem, { color: colors.textSoft }]}>All scores, VOLO Age and lab results</Text>
        <Text style={[styles.item, { color: colors.textSoft }]}>Your weekly plan</Text>
        <Text style={[styles.item, { color: colors.muted }]}>Booking and sharing need a connection</Text>
      </ScrollView>
    </Screen>
  );
}

export function TodayMessage({ text, retry }: { text: string; retry(): void }) {
  return (
    <Screen>
      <TodayHeader />
      <MessageBlock text={text} action="Try again" onPress={retry} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20 },
  offlineBody: { paddingTop: 7.5 },
  bar: { borderRadius: 3 },
  rings: { marginTop: 5.5 },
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
  pressed: { opacity: 0.8 },
});

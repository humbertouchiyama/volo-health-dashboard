import { useState } from 'react';
import { Platform, StyleSheet, Text, View, type ViewProps } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { Fonts, useColors } from '@/constants/theme';
import { READ_FAILED } from '@/shared/health/types';
import { blockedTitle } from '@/shared/health-blocked/blocked-view';
import type { LabsReport } from '@/shared/labs/types';
import { useDrawIn } from '@/shared/motion/draw-in';
import { PressFeedback } from '@/shared/motion/press-feedback';
import { STATUS_COLOR } from '@/shared/scores/score-status';

import type { ActivityGap, TodayActivity } from '../hooks/use-today';
import { DASH, hoursMinutes, orDash, thousands } from './format';
import { type DrawMemory, useAlreadyDrawn } from './score-map';

type Metric = 'steps' | 'heart' | 'sleep';
type Props = {
  activity: TodayActivity;
  gap: ActivityGap | null;
  report: LabsReport;
  onOpen(): void;
  onOpenMetric(metric: Metric): void;
  memory: DrawMemory;
  seen: boolean; // the block has been on screen
};

const barWidth = (value: number | null, target: number | undefined) =>
  `${value === null || !target ? 0 : Math.min(100, Math.round((value / target) * 100))}%` as const;

function coachingText(activity: TodayActivity, report: LabsReport, goal: number | undefined): string {
  const { planItem, reason } = report.summary.coaching;
  if (planItem !== 'zone2' || goal === undefined || activity.zone2Week === null) return reason;
  const left = Math.max(goal - activity.zone2Week, 0);
  return left === 0 ? `Zone 2 target met this week. ${reason}` : `${left} min of Zone 2 left this week. ${reason}`;
}

// Why the activity values are missing; Activity owns the way out.
export function HealthGapLine({ gap, onPress }: { gap: ActivityGap; onPress(): void }) {
  const colors = useColors();
  return (
    <PressFeedback testID="today-health-gap" accessibilityRole="link" onPress={onPress} style={styles.gap}>
      <Text style={[styles.gapLabel, { color: colors.warn }]}>{gap === 'failed' ? READ_FAILED : blockedTitle(gap, Platform.OS)}</Text>
    </PressFeedback>
  );
}

export function TodayActivityBlock({ activity, gap, report, onOpen, onOpenMetric, memory, seen }: Props) {
  const colors = useColors();
  const { plan, summary } = report;
  const goal = plan.items.find((item) => item.id === 'zone2')?.goal;
  const area = report.areas.find((a) => a.id === summary.coaching.area);
  const areaColor = area ? STATUS_COLOR[area.status] : colors.muted;

  return (
    <View style={styles.block}>
      <View style={[styles.heading, { borderBottomColor: colors.line }]}>
        <Text style={[styles.section, { color: colors.muted }]}>Today</Text>
        <PressFeedback accessibilityRole="link" onPress={onOpen} style={styles.link}>
          <Text style={[styles.linkLabel, { color: colors.accent }]}>All activity</Text>
        </PressFeedback>
      </View>
      {gap && <HealthGapLine gap={gap} onPress={onOpen} />}
      <View style={[styles.stats, { borderBottomColor: colors.line }]}>
        <Stat
          id="steps"
          memory={memory}
          seen={seen}
          onPress={() => onOpenMetric('steps')}
          name="STEPS"
          value={orDash(activity.steps, thousands)}
          bar={barWidth(activity.steps, plan.stepGoal)}
          note={`of ${thousands(plan.stepGoal)}`}
        />
        <Stat
          id="zone2"
          memory={memory}
          seen={seen}
          onPress={() => onOpenMetric('heart')}
          name="ZONE 2"
          value={orDash(activity.zone2Today)}
          unit=" min"
          bar={barWidth(activity.zone2Week, goal)}
          barColor={STATUS_COLOR.poor}
          note={`${orDash(activity.zone2Week)} of ${goal ?? DASH} this week`}
        />
        <Stat
          id="sleep"
          memory={memory}
          seen={seen}
          onPress={() => onOpenMetric('sleep')}
          name="SLEEP"
          value={orDash(activity.sleepMinutes, hoursMinutes)}
          bar={barWidth(activity.sleepMinutes, plan.sleepGoalMinutes)}
          note={activity.restingBpm === null ? `RHR ${DASH}` : `RHR ${activity.restingBpm} bpm`}
        />
      </View>
      <PressFeedback
        testID="today-coaching"
        accessibilityRole="link"
        onPress={onOpen}
        style={[styles.coaching, { borderBottomColor: colors.line }]}>
        {area && <Text style={[styles.tag, { color: areaColor, borderColor: areaColor }]}>{area.shortName}</Text>}
        <Text style={[styles.coachingText, { color: colors.textSoft }]}>{coachingText(activity, report, goal)}</Text>
      </PressFeedback>
    </View>
  );
}

type StatProps = {
  id: 'steps' | 'zone2' | 'sleep';
  name: string;
  value: string;
  unit?: string;
  bar: `${number}%`;
  barColor?: string;
  note: string;
  onPress(): void;
  memory: DrawMemory;
  seen: boolean;
};

function Stat({ id, name, value, unit, bar, barColor, note, onPress, memory, seen }: StatProps) {
  const colors = useColors();
  const [drawing, setDrawing] = useState(false);
  // Latched: starts when the bar first has a width in a seen block, and stays (u4 spec).
  if (!drawing && seen && bar !== '0%') setDrawing(true);
  const fill = { testID: `bar-${id}`, style: [styles.fill, { width: bar, backgroundColor: barColor ?? colors.fg }] };
  return (
    <PressFeedback
      testID={`today-stat-${id}`}
      accessibilityRole="link"
      onPress={onPress}
      hitSlop={{ top: 16, bottom: 16 }}
      style={[styles.stat, id !== 'steps' && [styles.divided, { borderLeftColor: colors.line }], id === 'sleep' && styles.last]}>
      <Text style={[styles.name, { color: colors.muted }]}>{name}</Text>
      <Text style={[styles.value, { color: colors.fg }]}>
        {value}
        {unit && <Text style={[styles.unit, { color: colors.muted }]}>{unit}</Text>}
      </Text>
      <View style={[styles.track, { backgroundColor: colors.line }]}>
        {drawing ? <DrawnFill {...fill} id={id} memory={memory} /> : <View {...fill} />}
      </View>
      <Text style={[styles.note, { color: colors.muted }]}>{note}</Text>
    </PressFeedback>
  );
}

function DrawnFill({ id, memory, style, ...props }: ViewProps & { id: StatProps['id']; memory: DrawMemory }) {
  const draw = useDrawIn();
  const still = useAlreadyDrawn(memory, id);
  const grow = useAnimatedStyle(() => ({ transform: [{ scaleX: still ? 1 : draw.get() }] }));
  return <Animated.View {...props} style={[style, grow]} />;
}

// Sizes from Today.dc.html.
const styles = StyleSheet.create({
  block: { paddingHorizontal: 20, paddingTop: 28 },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingBottom: 8, borderBottomWidth: 1 },
  section: { fontFamily: Fonts.monoMedium, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1, textTransform: 'uppercase' },
  link: { minHeight: 44, justifyContent: 'center', marginVertical: -12 },
  linkLabel: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16.5 },
  gap: { minHeight: 44, justifyContent: 'center' },
  gapLabel: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16.5 },
  stats: { flexDirection: 'row', paddingVertical: 16, borderBottomWidth: 1 },
  stat: { flex: 1, paddingRight: 12 },
  divided: { paddingLeft: 12, borderLeftWidth: 1 },
  last: { paddingRight: 0 },
  name: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 0.88 },
  value: { fontFamily: Fonts.light, fontSize: 24, lineHeight: 30, marginTop: 4, fontVariant: ['tabular-nums'] },
  unit: { fontSize: 13 },
  track: { height: 2, marginTop: 8 },
  fill: { height: 2, transformOrigin: 'left' },
  note: { fontFamily: Fonts.regular, fontSize: 12, lineHeight: 15, marginTop: 6 },
  coaching: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 16, borderBottomWidth: 1 },
  tag: {
    fontFamily: Fonts.monoMedium,
    fontSize: 11,
    lineHeight: 14.5,
    borderWidth: 1,
    borderRadius: 3,
    paddingVertical: 2,
    paddingHorizontal: 5,
    marginTop: 2,
  },
  coachingText: { flex: 1, fontFamily: Fonts.regular, fontSize: 14, lineHeight: 20.3 },
});

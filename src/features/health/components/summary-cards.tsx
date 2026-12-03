import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';

import { Spacing, useColors } from '@/constants/theme';

import { parseLocalDate } from '../data/local-date';
import type { DetailMetric } from '../hooks/use-detail';
import type { HeartRateSample, SleepSession, SleepStage, TodaySummary } from '../types';

export const STEP_GOAL = 8000;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const STAGE_ORDER: SleepStage['kind'][] = ['deep', 'light', 'rem', 'awake', 'unknown'];
const SPARK = { width: 300, height: 36, padding: 4 };

export function weekday(localDate: string): string {
  return WEEKDAYS[new Date(...parseLocalDate(localDate)).getDay()];
}

export function formatDate(localDate: string): string {
  const [, monthIndex, day] = parseLocalDate(localDate);
  return `${weekday(localDate)} ${day} ${MONTHS[monthIndex]}`;
}

export function formatTime(instant: string): string {
  const date = new Date(instant);
  return [date.getHours(), date.getMinutes()].map((part) => String(part).padStart(2, '0')).join(':');
}

export function formatDuration(session: SleepSession): string {
  const minutes = Math.round(elapsed(session) / 60_000);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function elapsed({ start, end }: { start: string; end: string }): number {
  return Date.parse(end) - Date.parse(start);
}

export function formatCount(count: number): string {
  return count.toLocaleString('en-US');
}

function sparklinePoints(values: number[]): string {
  const min = values.reduce((a, b) => Math.min(a, b));
  const range = values.reduce((a, b) => Math.max(a, b)) - min;
  const { width, height, padding } = SPARK;
  return values
    .map((value, i) => {
      const x = (i * width) / (values.length - 1);
      const y = range === 0 ? height / 2 : height - padding - ((value - min) / range) * (height - 2 * padding);
      return `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`;
    })
    .join(' ');
}

export function SummaryCards({ data, onOpen }: { data: TodaySummary; onOpen: (metric: DetailMetric) => void }) {
  return (
    <>
      <StepsCard steps={data.steps} onPress={() => onOpen('steps')} />
      <HeartRateCard samples={data.heartRate} onPress={() => onOpen('heart-rate')} />
      <SleepCard session={data.sleep} onPress={() => onOpen('sleep')} />
    </>
  );
}

function StepsCard({ steps, onPress }: { steps: number | null; onPress: () => void }) {
  const colors = useColors();
  if (steps === null) return <NoDataCard title="Steps" onPress={onPress} />;
  const percent = Math.min(100, Math.round((steps / STEP_GOAL) * 100));

  return (
    <Card title="Steps" onPress={onPress}>
      <BigValue value={formatCount(steps)} unit={`of ${formatCount(STEP_GOAL)}`} />
      <View style={[styles.progress, { backgroundColor: colors.line }]}>
        <View style={[styles.fill, { width: `${percent}%`, backgroundColor: colors.accent }]} />
      </View>
      <Meta>{`${percent}% of daily goal`}</Meta>
    </Card>
  );
}

function HeartRateCard({ samples, onPress }: { samples: HeartRateSample[]; onPress: () => void }) {
  const colors = useColors();
  if (samples.length === 0) return <NoDataCard title="Heart rate" onPress={onPress} />;
  const values = samples.map((sample) => sample.bpm);
  const resting = values.reduce((a, b) => Math.min(a, b));

  return (
    <Card title="Heart rate" onPress={onPress}>
      <BigValue value={String(values[values.length - 1])} unit="bpm now" />
      {values.length > 1 && (
        <Svg
          testID="heart-rate-sparkline"
          width="100%"
          height={SPARK.height}
          viewBox={`0 0 ${SPARK.width} ${SPARK.height}`}
          preserveAspectRatio="none"
          style={styles.sparkline}>
          <Polyline
            points={sparklinePoints(values)}
            fill="none"
            stroke={colors.accent}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </Svg>
      )}
      <Meta>{`Resting ${resting} bpm today`}</Meta>
    </Card>
  );
}

function SleepCard({ session, onPress }: { session: SleepSession | null; onPress: () => void }) {
  if (session === null) return <NoDataCard title="Sleep" onPress={onPress} />;

  return (
    <Card title="Sleep" onPress={onPress}>
      <BigValue value={formatDuration(session)} />
      <StageBar stages={session.stages} />
      <Meta>{`Last night, ${formatTime(session.start)} to ${formatTime(session.end)}`}</Meta>
    </Card>
  );
}

export function StageBar({ stages, height }: { stages: SleepStage[]; height?: number }) {
  const colors = useColors();
  const stageColors: Record<SleepStage['kind'], string> = {
    deep: colors.accent,
    light: colors.accentLight,
    rem: colors.warn,
    awake: colors.line,
    unknown: colors.line,
  };
  const segments = STAGE_ORDER.map((kind) => ({
    kind,
    duration: stages.filter((stage) => stage.kind === kind).reduce((total, stage) => total + elapsed(stage), 0),
  })).filter((segment) => segment.duration > 0);
  if (segments.length === 0) return null;

  return (
    <View style={[styles.stageBar, height !== undefined && { height }]}>
      {segments.map(({ kind, duration }) => (
        <View key={kind} testID={`sleep-stage-${kind}`} style={{ flex: duration, backgroundColor: stageColors[kind] }} />
      ))}
    </View>
  );
}

function Card({ title, onPress, children }: { title: string; onPress: () => void; children: ReactNode }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.card, { backgroundColor: colors.surface2, borderColor: colors.line }]}>
      <Text style={[styles.cardTitle, { color: colors.muted }]}>{title}</Text>
      {children}
    </Pressable>
  );
}

function NoDataCard({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Card title={title} onPress={onPress}>
      <Meta>No data</Meta>
    </Card>
  );
}

function BigValue({ value, unit }: { value: string; unit?: string }) {
  const colors = useColors();
  return (
    <View style={styles.bigRow}>
      <Text style={[styles.big, { color: colors.fg }]}>{value}</Text>
      {unit !== undefined && <Text style={[styles.unit, { color: colors.muted }]}>{unit}</Text>}
    </View>
  );
}

function Meta({ children }: { children: string }) {
  const colors = useColors();
  return <Text style={[styles.meta, { color: colors.muted }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 14 },
  cardTitle: { fontSize: 12, fontWeight: '600', letterSpacing: 0.7, textTransform: 'uppercase', marginBottom: 6 },
  bigRow: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.one },
  big: { fontSize: 30, fontWeight: '700', fontVariant: ['tabular-nums'] },
  unit: { fontSize: 13, fontWeight: '500' },
  meta: { fontSize: 12, marginTop: 6 },
  progress: { height: 6, borderRadius: 3, marginTop: 10, overflow: 'hidden' },
  fill: { height: '100%' },
  sparkline: { marginTop: Spacing.two },
  stageBar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', marginTop: 10, gap: Spacing.half },
});

import { useState } from 'react';
import { type LayoutRectangle, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import Svg, { Circle, Line, Rect, Text as SvgText } from 'react-native-svg';

import { Fonts, useColors } from '@/constants/theme';
import { useDrawIn } from '@/shared/motion/draw-in';
import { SlidingUnderline } from '@/shared/motion/sliding-underline';
import { STATUS_COLOR } from '@/shared/scores/score-status';

import type { ActivityView, Metric, SleepRow } from '../hooks/use-activity';
import { SleepNoData } from './sleep-no-data';

type MetricId = 'steps' | 'heart' | 'sleep';
const TABS: [MetricId, string][] = [
  ['steps', 'Steps'],
  ['heart', 'Heart'],
  ['sleep', 'Sleep'],
];

// Geometry and drawing colors from Move.dc.html; the viewBox is 350 wide.
const WIDTH = 350;
const PLOT = 120;
const CHART_HEIGHT = 140;
const SLEEP_HEIGHT = 120;
const BAR = 22;
const GAP = (WIDTH - 7 * BAR) / 6;
const barX = (i: number) => i * (BAR + GAP);
const STEPS_TOP = 14000;
const BPM_MIN = 40;
const BPM_MAX = 180;
const COLORS = { bar: '#2E2F35', range: '#3A2A27', goal: '#5C5F68', row: '#16171A' };
const SLEEP_X = 44;
const STAGES: Record<SleepRow, { label: string; y: number; color: string }> = {
  awake: { label: 'AWAKE', y: 14, color: '#5C5F68' },
  rem: { label: 'REM', y: 40, color: '#A99EFF' },
  light: { label: 'LIGHT', y: 66, color: '#4F5DA8' },
  deep: { label: 'DEEP', y: 92, color: '#7FB8FF' },
};

export function MetricSection({ view, os, metric, at }: { view: ActivityView; os: string; metric?: string; at?: string }) {
  const colors = useColors();
  const asked = TABS.find(([id]) => id === metric)?.[0];
  const request = asked && `${asked}:${at ?? ''}`;
  const [chart, setChart] = useState({ request, id: asked ?? 'steps' });
  if (asked && request !== chart.request) setChart({ request, id: asked }); // each tile tap applies once (u3 spec)
  const selected = chart.id;
  const [boxes, setBoxes] = useState<Partial<Record<MetricId, LayoutRectangle>>>({});
  const box = boxes[selected];
  const draw = useDrawIn(); // once per section: switching tabs does not replay it (u4 spec)
  const reveal = useAnimatedStyle(() => ({ width: `${draw.get() * 100}%` }));
  const shown: Metric = view[selected];
  const noSleep = selected === 'sleep' ? view.noSleep : null;
  return (
    <View style={styles.block}>
      <View accessibilityRole="tablist" style={[styles.tabs, { borderBottomColor: colors.line }]}>
        {TABS.map(([id, label]) => (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: id === selected }}
            onPress={() => setChart({ ...chart, id })}
            onLayout={(event) => {
              const { layout } = event.nativeEvent;
              setBoxes((all) => ({ ...all, [id]: layout }));
            }}
            /* The tab keeps its own mark until the underline has a box (u4 spec). */
            style={[styles.tab, { borderBottomColor: !box && id === selected ? colors.accent : 'transparent' }]}>
            <Text style={[styles.tabLabel, { color: id === selected ? colors.fg : colors.muted }]}>{label}</Text>
          </Pressable>
        ))}
        {box && <SlidingUnderline x={box.x} y={box.y + box.height - 2} width={box.width} color={colors.accent} />}
      </View>
      {noSleep ? (
        <SleepNoData letters={view.letters} os={os} detail={noSleep.detail} />
      ) : (
        <>
          <View style={styles.headline}>
            <View>
              <Text style={[styles.kicker, { color: colors.muted }]}>{shown.kicker}</Text>
              <View style={styles.value}>
                <Text style={[styles.big, { color: colors.fg }]}>{shown.big}</Text>
                {shown.unit !== '' && <Text style={[styles.unit, { color: colors.muted }]}>{shown.unit}</Text>}
              </View>
            </View>
            {shown.link !== '' && <Text style={[styles.link, { color: shown.linked ? colors.accent : colors.muted }]}>{shown.link}</Text>}
          </View>
          <Text style={[styles.sub, { color: colors.textBody }]}>{shown.sub}</Text>
          {/* Clips the chart from the left; the Svg keeps its width (u4 spec). */}
          <Animated.View testID="metric-reveal" style={[styles.reveal, reveal]}>
            {selected === 'steps' && <StepsChart letters={view.letters} steps={view.steps} />}
            {selected === 'heart' && <HeartChart letters={view.letters} heart={view.heart} />}
            {selected === 'sleep' && <SleepChart sleep={view.sleep} />}
          </Animated.View>
        </>
      )}
    </View>
  );
}

function Chart({ height, label, children }: { height: number; label: string; children: React.ReactNode }) {
  const width = useWindowDimensions().width - 40;
  return (
    <Svg
      width={width}
      height={(width * height) / WIDTH}
      viewBox={`0 0 ${WIDTH} ${height}`}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={styles.chart}>
      {children}
    </Svg>
  );
}

function StepsChart({ letters, steps }: { letters: string[]; steps: ActivityView['steps'] }) {
  const colors = useColors();
  const { values, goal } = steps;
  const top = Math.max(STEPS_TOP, goal ?? 0, ...values.map((value) => value ?? 0));
  const y = (value: number) => PLOT - (value / top) * (PLOT - 6);
  const described = values.map((value, i) => `${letters[i]} ${value ?? 'no data'}`).join(', ');
  return (
    <Chart height={CHART_HEIGHT} label={`Steps, last 7 days: ${described}`}>
      {goal !== null && <Reference y={y(goal)} label={`GOAL ${goal / 1000}K`} />}
      {values.map(
        (value, i) =>
          value !== null && (
            <Rect
              key={i}
              testID="step-bar"
              x={barX(i)}
              y={y(value)}
              width={BAR}
              height={PLOT - y(value)}
              rx={1.5}
              fill={i === values.length - 1 ? colors.fg : COLORS.bar}
            />
          ),
      )}
      <DayLetters letters={letters} />
    </Chart>
  );
}

function HeartChart({ letters, heart }: { letters: string[]; heart: ActivityView['heart'] }) {
  const colors = useColors();
  const { days, reference } = heart;
  const y = (bpm: number) => PLOT - ((Math.min(BPM_MAX, Math.max(BPM_MIN, bpm)) - BPM_MIN) / (BPM_MAX - BPM_MIN)) * (PLOT - 6);
  const described = days
    .map((day, i) => {
      const range = day.low !== null && day.high !== null ? `${day.low} to ${day.high}` : null;
      const parts = [day.resting === null ? null : `resting ${day.resting}`, range && `range ${range}`].filter(Boolean);
      return `${letters[i]} ${parts.length ? parts.join(', ') : 'no data'}`;
    })
    .join('; ');
  return (
    <Chart height={CHART_HEIGHT} label={`Heart rate, last 7 days: ${described}`}>
      {reference !== null && <Reference y={y(reference)} />}
      {days.map(({ low, high, resting }, i) => {
        const today = i === days.length - 1;
        return [
          low !== null && high !== null && (
            <Rect
              key={`range-${i}`}
              testID="heart-bar"
              x={barX(i) + 7}
              y={y(high)}
              width={8}
              height={y(low) - y(high)}
              rx={1.5}
              fill={today ? STATUS_COLOR.poor : COLORS.range}
            />
          ),
          resting !== null && (
            <Circle
              key={`resting-${i}`}
              testID="resting-dot"
              cx={barX(i) + BAR / 2}
              cy={y(resting)}
              r={4}
              fill={colors.surface}
              stroke={today ? colors.fg : colors.muted}
              strokeWidth={2}
            />
          ),
        ];
      })}
      <DayLetters letters={letters} />
    </Chart>
  );
}

function SleepChart({ sleep }: { sleep: ActivityView['sleep'] }) {
  const colors = useColors();
  const { segments, axis } = sleep;
  const x = (fraction: number) => SLEEP_X + fraction * (WIDTH - SLEEP_X);
  const label = axis ? `Sleep stages last night from ${axis[0]} to ${axis[2]}` : 'No sleep stages last night';
  const text = { fill: colors.muted, fontFamily: Fonts.mono, fontSize: 11 };
  return (
    <Chart height={SLEEP_HEIGHT} label={label}>
      {Object.values(STAGES).map((stage) => [
        <Line key={`line-${stage.label}`} x1={SLEEP_X} x2={WIDTH} y1={stage.y} y2={stage.y} stroke={COLORS.row} strokeWidth={1} />,
        <SvgText key={stage.label} x={0} y={stage.y + 3} {...text}>
          {stage.label}
        </SvgText>,
      ])}
      {segments.map(({ row, from, to }, i) => (
        <Rect
          key={i}
          testID="sleep-segment"
          x={x(from)}
          y={STAGES[row].y - 5}
          width={Math.max(1, x(to) - x(from) - 1)}
          height={10}
          rx={1.5}
          fill={STAGES[row].color}
        />
      ))}
      {axis?.map((time, i) => (
        <SvgText key={i} x={x(i / 2)} y={116} textAnchor={(['start', 'middle', 'end'] as const)[i]} {...text}>
          {time}
        </SvgText>
      ))}
    </Chart>
  );
}

// The dashed goal or resting line. The heart chart gives no label: the last range bar would cover it.
function Reference({ y, label }: { y: number; label?: string }) {
  const colors = useColors();
  return (
    <>
      <Line testID="goal-line" x1={0} x2={WIDTH} y1={y} y2={y} stroke={COLORS.goal} strokeWidth={1} strokeDasharray="3 3" />
      {label !== undefined && (
        <SvgText x={WIDTH} y={y - 4} textAnchor="end" fill={colors.muted} fontFamily={Fonts.mono} fontSize={11}>
          {label}
        </SvgText>
      )}
    </>
  );
}

function DayLetters({ letters }: { letters: string[] }) {
  const colors = useColors();
  return letters.map((letter, i) => (
    <SvgText
      key={i}
      x={barX(i) + BAR / 2}
      y={136}
      textAnchor="middle"
      fill={i === letters.length - 1 ? colors.fg : colors.muted}
      fontFamily={Fonts.mono}
      fontSize={11}>
      {letter}
    </SvgText>
  ));
}

// Sizes from Move.dc.html.
const styles = StyleSheet.create({
  block: { marginTop: 25.5 },
  tabs: { flexDirection: 'row', gap: 22, borderBottomWidth: 1 },
  tab: { paddingTop: 11, paddingBottom: 10, borderBottomWidth: 2 },
  tabLabel: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 19 },
  headline: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', paddingTop: 16 },
  kicker: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 0.88 },
  value: { flexDirection: 'row', alignItems: 'baseline', marginTop: 4, top: -3 },
  big: { fontFamily: Fonts.extraLight, fontSize: 44, lineHeight: 44, fontVariant: ['tabular-nums'] },
  unit: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 18, marginLeft: 6 },
  link: { maxWidth: 120, textAlign: 'right', fontFamily: Fonts.mono, fontSize: 11, lineHeight: 16.5 },
  sub: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16.5, marginTop: 8 },
  chart: { marginTop: 14.5 },
  reveal: { overflow: 'hidden' },
});

import { Fragment, type ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import { useColors } from '@/constants/theme';

import { weekday } from '../data/local-date';
import type { HeartRateSample, StepsDay } from '../types';
import { formatCount } from './summary-cards';

// Geometry from docs/mockup.html.
const WIDTH = 320;
const HEIGHT = 170;
const BASE = HEIGHT - 22;
const PLOT = BASE - 8;
const BAR_WIDTH = 28;
const INSET = 10;
const HOURS = ['00', '06', '12', '18', '24'];

export function stepsScale(days: StepsDay[]) {
  const highest = days.reduce((top, day) => Math.max(top, day.count), 0);
  const max = Math.max(1, Math.ceil(highest / 2000)) * 2000;
  return { max, ticks: [0, max / 2, max] };
}

export function heartRateScale(samples: HeartRateSample[]) {
  const values = samples.map((sample) => sample.bpm);
  const min = Math.floor((values.reduce((a, b) => Math.min(a, b)) - 10) / 10) * 10;
  const max = Math.ceil((values.reduce((a, b) => Math.max(a, b)) + 10) / 10) * 10;
  return { min, max, ticks: [min, Math.round((min + max) / 2), max] };
}

const round = (value: number) => Math.round(value * 10) / 10;

const tickLabel = (steps: number) => (steps === 0 ? '0' : `${formatCount(steps / 1000)}k`);

function timeX(instant: string): number {
  const date = new Date(instant);
  const minutes = date.getHours() * 60 + date.getMinutes();
  return round(INSET + (minutes / 1440) * (WIDTH - 2 * INSET));
}

export function StepsChart({ days, today }: { days: StepsDay[]; today: string }) {
  const colors = useColors();
  const { max, ticks } = stepsScale(days);
  const y = (count: number) => round(BASE - (count / max) * PLOT);
  const gap = (WIDTH - days.length * BAR_WIDTH) / (days.length + 1);

  return (
    <Chart label="Steps per day, last 7 days">
      <Grid ticks={ticks.map((tick) => ({ y: y(tick), label: tickLabel(tick) }))} />
      {days.map((day, i) => {
        const x = round(gap + i * (BAR_WIDTH + gap));
        return (
          <Fragment key={day.date}>
            <Rect
              testID={`steps-bar-${day.date}`}
              x={x}
              y={y(day.count)}
              width={BAR_WIDTH}
              height={round(BASE - y(day.count))}
              rx={4}
              fill={day.date === today ? colors.accent : colors.accentLight}
            />
            <AxisLabel x={x + BAR_WIDTH / 2}>{weekday(day.date)}</AxisLabel>
          </Fragment>
        );
      })}
    </Chart>
  );
}

export function HeartRateChart({ samples }: { samples: HeartRateSample[] }) {
  const colors = useColors();
  const { min, max, ticks } = heartRateScale(samples);
  const y = (bpm: number) => round(BASE - ((bpm - min) / (max - min)) * PLOT);
  const points = [...samples]
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
    .map((sample) => ({ x: timeX(sample.time), y: y(sample.bpm) }));

  return (
    <Chart label="Heart rate samples, today">
      <Grid ticks={ticks.map((tick) => ({ y: y(tick), label: String(tick) }))} />
      {HOURS.map((hour, i) => (
        <AxisLabel key={hour} x={INSET + (i * (WIDTH - 2 * INSET)) / (HOURS.length - 1)}>
          {hour}
        </AxisLabel>
      ))}
      {points.length === 1 ? (
        <Circle testID="heart-rate-dot" cx={points[0].x} cy={points[0].y} r={3} fill={colors.accent} />
      ) : (
        <Polyline
          testID="heart-rate-line"
          points={points.map((point) => `${point.x},${point.y}`).join(' ')}
          fill="none"
          stroke={colors.accent}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
    </Chart>
  );
}

function Chart({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ aspectRatio: WIDTH / HEIGHT }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
        {children}
      </Svg>
    </View>
  );
}

function Grid({ ticks }: { ticks: { y: number; label: string }[] }) {
  const colors = useColors();
  return ticks.map((tick) => (
    <Fragment key={tick.label}>
      <Line x1={0} x2={WIDTH} y1={tick.y} y2={tick.y} stroke={colors.line} strokeWidth={1} />
      <SvgText x={0} y={tick.y - 3} fontSize={10} fill={colors.muted}>
        {tick.label}
      </SvgText>
    </Fragment>
  ));
}

function AxisLabel({ x, children }: { x: number; children: string }) {
  const colors = useColors();
  return (
    <SvgText x={x} y={HEIGHT - 6} fontSize={10} textAnchor="middle" fill={colors.muted}>
      {children}
    </SvgText>
  );
}

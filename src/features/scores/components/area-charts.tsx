import { StyleSheet, Text, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';
import Svg, { Circle, Line, Path, Polyline, Text as SvgText } from 'react-native-svg';

import { Fonts, useColors } from '@/constants/theme';
import { monthShort } from '@/shared/health/local-date';
import { useDrawIn } from '@/shared/motion/draw-in';
import { PressFeedback } from '@/shared/motion/press-feedback';

import type { AreaView } from '../hooks/use-scores';

// Drawing colors from Area.dc.html.
const CURVE = '#5C5F68';
const BASELINE = '#24252A';
const AXIS = '#3A3B40';
const POTENTIAL = '#6E7078';
const TICKS = [150, 200, 250];

// Design geometry (spec u4, Area).
const X = (v: number) => ((Math.min(280, Math.max(130, v)) - 130) / 150) * 350;
const Y = (v: number) => 124 - Math.exp(-0.5 * ((v - 200) / 22) ** 2) * 92;

export function curveGeometry(score: number, potential: number) {
  const s = Math.min(280, Math.max(130, score));
  const line: string[] = [];
  for (let v = 130; v <= 280; v += 2) line.push(`${X(v).toFixed(1)},${Y(v).toFixed(1)}`);
  const fill: string[] = [];
  for (let v = 130; v < s; v += 1) fill.push(`${X(v).toFixed(1)},${Y(v).toFixed(1)}`);
  fill.push(`${X(s).toFixed(1)},${Y(s).toFixed(1)}`);
  return {
    curve: `M${line.join(' L')}`,
    area: `M0,124 L${fill.join(' L')} L${X(s).toFixed(1)},124 Z`,
    youX: X(s),
    youY: Y(s),
    potX: Math.min(340, X(potential)),
  };
}

// The label leaves its line rather than be cut at the edge or struck through by the YOU marker.
export function potentialLabelX(youX: number, potX: number): number {
  const x = Math.max(30, Math.min(320, potX));
  if (Math.abs(x - youX) > 31) return x;
  return youX >= 66 ? youX - 36 : youX + 36;
}

// The YOU label stays whole when the marker sits on an edge.
export const youLabelX = (youX: number) => Math.max(10, Math.min(340, youX));

export function historyGeometry(scores: number[]) {
  const lo = Math.min(185, ...scores.map((s) => s - 5));
  const hi = Math.max(215, ...scores.map((s) => s + 5));
  const y = (v: number) => 76 - ((v - lo) / (hi - lo)) * 58;
  const x = (i: number) => (scores.length === 1 ? 175 : 16 + (i * 318) / (scores.length - 1));
  return { avgY: y(200), points: scores.map((v, i) => ({ x: x(i), y: y(v), value: v })) };
}

// Reveals the chart left to right without animating SVG props.
function ChartCover({ progress }: { progress: SharedValue<number> }) {
  const colors = useColors();
  const shrink = useAnimatedStyle(() => ({ transform: [{ scaleX: 1 - progress.get() }] }));
  return <Animated.View testID="chart-cover" pointerEvents="none" style={[styles.cover, { backgroundColor: colors.surface }, shrink]} />;
}

type CurveProps = { score: number; potential: number; color: string; label: string };

export function DistributionCurve({ score, potential, color, label }: CurveProps) {
  const colors = useColors();
  const progress = useDrawIn();
  const { curve, area, youX, youY, potX } = curveGeometry(score, potential);
  const text = { textAnchor: 'middle', fontFamily: Fonts.mono, fontSize: 11 } as const;
  return (
    <View style={styles.curve}>
      <Svg width="100%" height="100%" viewBox="0 0 350 150" accessible accessibilityRole="image" accessibilityLabel={label}>
        <Path d={area} fill={color} fillOpacity={0.16} />
        <Path testID="area-curve" d={curve} fill="none" stroke={CURVE} strokeWidth={1.2} />
        <Line x1={0} x2={350} y1={124} y2={124} stroke={BASELINE} />
        {TICKS.map((tick) => {
          const average = tick === 200;
          return [
            <Line key={`${tick}-mark`} x1={X(tick)} x2={X(tick)} y1={124} y2={average ? 118 : 120} stroke={AXIS} />,
            <SvgText key={`${tick}-label`} x={X(tick)} y={142} fill={average ? colors.fg : colors.muted} {...text}>
              {average ? 'AVG 200' : String(tick)}
            </SvgText>,
          ];
        })}
        <Line x1={potX} x2={potX} y1={30} y2={124} stroke={POTENTIAL} strokeDasharray={[3, 3]} />
        <SvgText x={potentialLabelX(youX, potX)} y={22} fill={colors.muted} {...text}>
          POTENTIAL
        </SvgText>
        <Line testID="area-curve-you" x1={youX} x2={youX} y1={12} y2={124} stroke={color} strokeWidth={1.5} />
        <Circle cx={youX} cy={youY} r={4.5} fill={colors.surface} stroke={color} strokeWidth={2} />
        <SvgText x={youLabelX(youX)} y={8} fill={color} {...text}>
          YOU
        </SvgText>
      </Svg>
      <ChartCover progress={progress} />
    </View>
  );
}

const signed = (points: number) => `${points > 0 ? '+' : points < 0 ? '−' : ''}${Math.abs(points)}`;

// One button per driver; the bar grows from the centre, 24 points fill a half.
export function DriverBars({ drivers, onPress }: { drivers: AreaView['drivers']; onPress(name: string): void }) {
  const colors = useColors();
  const progress = useDrawIn();
  return drivers.map(({ name, value, points }, i) => {
    const color = points < 0 ? colors.crit : '#3DBE7A';
    const width = Math.min(Math.abs(points) / 24, 1) * 50;
    const size = `${Math.abs(points)} ${Math.abs(points) === 1 ? 'point' : 'points'}`;
    return (
      <PressFeedback
        key={`${i}-${name}`}
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${value}, ${points < 0 ? 'lowers' : 'raises'} your score by ${size}`}
        onPress={() => onPress(name)}
        style={[styles.driver, { borderBottomColor: colors.surface2 }]}>
        <View style={styles.driverName}>
          <Text style={[styles.name, { color: colors.fg }]}>{name}</Text>
          <Text style={[styles.value, { color: colors.muted }]}>{value}</Text>
        </View>
        <View style={styles.plot}>
          <View style={styles.centre} />
          <DriverBar progress={progress} lowers={points < 0} width={width} color={color} />
        </View>
        <Text style={[styles.points, { color }]}>{signed(points)}</Text>
      </PressFeedback>
    );
  });
}

type BarProps = { progress: SharedValue<number>; lowers: boolean; width: number; color: string };

// Grows out of the centre line.
function DriverBar({ progress, lowers, width, color }: BarProps) {
  const grow = useAnimatedStyle(() => ({ transform: [{ scaleX: progress.get() }] }));
  const place = { left: `${lowers ? 50 - width : 50}%`, width: `${width}%`, backgroundColor: color } as const;
  return <Animated.View testID="driver-bar" style={[styles.bar, place, { transformOrigin: lowers ? 'right' : 'left' }, grow]} />;
}

export function HistoryChart({ history, color, label }: { history: AreaView['history']; color: string; label: string }) {
  const colors = useColors();
  const progress = useDrawIn();
  const { avgY, points } = historyGeometry(history.map((test) => test.score));
  return (
    <View style={styles.history}>
      <Svg width="100%" height="100%" viewBox="0 0 350 96" accessible accessibilityRole="image" accessibilityLabel={label}>
        <Line x1={0} x2={350} y1={avgY} y2={avgY} stroke={AXIS} strokeDasharray={[3, 3]} />
        <SvgText x={350} y={avgY - 4} textAnchor="end" fill={colors.muted} fontFamily={Fonts.mono} fontSize={11}>
          200
        </SvgText>
        <Polyline
          testID="area-history-line"
          points={points.map(({ x, y }) => `${x},${y.toFixed(1)}`).join(' ')}
          fill="none"
          stroke={color}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
        {points.map(({ x, y, value }, i) => [
          <Circle key={`${i}-dot`} cx={x} cy={y} r={3} fill={color} />,
          <SvgText
            key={`${i}-value`}
            x={x}
            y={y - 8}
            textAnchor="middle"
            fill={colors.textSoft}
            fontFamily={Fonts.mono}
            fontSize={11}>
            {String(value)}
          </SvgText>,
          <SvgText
            key={`${i}-month`}
            x={x}
            y={94}
            textAnchor="middle"
            fill={colors.muted}
            fontFamily={Fonts.mono}
            fontSize={11}>
            {monthShort(history[i].date).toUpperCase()}
          </SvgText>,
        ])}
      </Svg>
      <ChartCover progress={progress} />
    </View>
  );
}

// Sizes from Area.dc.html.
const styles = StyleSheet.create({
  curve: { width: '100%', aspectRatio: 350 / 150, marginTop: 11 },
  history: { width: '100%', aspectRatio: 350 / 96, marginTop: 8 },
  cover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, transformOrigin: 'right' },
  driver: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, borderBottomWidth: 1, boxSizing: 'content-box' },
  driverName: { width: 102 },
  name: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 17.5 },
  value: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, marginTop: 2 },
  plot: { flex: 1, height: 14 },
  centre: { position: 'absolute', left: '50%', top: -6, bottom: -6, width: 1, backgroundColor: AXIS },
  bar: { position: 'absolute', top: 3, height: 8 },
  points: { width: 34, textAlign: 'right', fontFamily: Fonts.monoMedium, fontSize: 12, lineHeight: 16 },
});

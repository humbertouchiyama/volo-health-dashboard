import { StyleSheet, View, type DimensionValue } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Line, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import { Fonts, useColors } from '@/constants/theme';
import { useDrawIn } from '@/shared/motion/draw-in';
import { AGE_COLOR, ageDelta } from '@/shared/scores/age-delta';

import type { BioAgeView } from '../hooks/use-bio-age';

// Drawing colors from BioAge.dc.html.
const MAJOR_TICK = '#5C5F68';
const MINOR_TICK = '#2A2B30';
const BASELINE = '#24252A';
const CALENDAR = '#6E7078';
const TICKS = Array.from({ length: 26 }, (_, i) => 25 + i);

// Design geometry (spec u10).
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const rulerX = (age: number) => 4 + ((clamp(age, 25, 50) - 25) / 25) * 342;
export const trackPercent = (age: number) => ((clamp(age, 28, 44) - 28) / 16) * 100;
export function paceGeometry(points: { bio: number; calendar: number }[]) {
  const all = points.flatMap((p) => [p.bio, p.calendar]);
  const hi = Math.max(...all);
  const span = hi - Math.min(...all) || 1;
  const y = (v: number) => 18 + ((hi - v) / span) * 62;
  const x = (i: number) => (points.length === 1 ? 175 : 16 + (i * 318) / (points.length - 1));
  return points.map((p, i) => ({ x: x(i), bioY: y(p.bio), calendarY: y(p.calendar) }));
}

const mono = { fontFamily: Fonts.mono, fontSize: 11 } as const;

// A surface-coloured cover that shrinks to the right as the chart draws in (u3 spec).
function Wipe({ progress, testID }: { progress: SharedValue<number>; testID: string }) {
  const colors = useColors();
  const shrink = useAnimatedStyle(() => ({ transform: [{ scaleX: 1 - progress.get() }] }));
  return <Animated.View testID={testID} aria-hidden style={[styles.wipe, { backgroundColor: colors.surface }, shrink]} />;
}

export function AgeRuler({ bio, age }: { bio: number; age: number }) {
  const colors = useColors();
  const progress = useDrawIn();
  const bioX = rulerX(bio);
  const youX = rulerX(age);
  const diff = ageDelta(bio, age);
  const older = diff > 0;
  const color = diff === 0 ? colors.muted : older ? AGE_COLOR.older : AGE_COLOR.younger;
  // Each label sits on the outer side of its marker.
  const side = older ? 1 : -1;
  return (
    <View style={styles.ruler}>
      <Svg
        testID="bio-age-ruler"
        width="100%"
        height={70}
        viewBox="-4 0 358 70"
        accessible
        accessibilityRole="image"
        accessibilityLabel={`Age ruler from 25 to 50. VOLO Age ${bio.toFixed(1)}, your age ${age}`}>
        <Rect testID="bio-age-ruler-band" x={Math.min(bioX, youX)} y={22} width={Math.abs(youX - bioX)} height={16} fill={color} fillOpacity={0.16} />
        {TICKS.map((tick) => (
          <Line
            key={tick}
            x1={rulerX(tick)}
            x2={rulerX(tick)}
            y1={38}
            y2={tick % 5 === 0 ? 24 : 31}
            stroke={tick % 5 === 0 ? MAJOR_TICK : MINOR_TICK}
            strokeWidth={1}
          />
        ))}
        {TICKS.filter((tick) => tick % 5 === 0).map((tick) => (
          <SvgText key={tick} testID="bio-age-ruler-number" x={rulerX(tick)} y={57} textAnchor="middle" fill={colors.muted} {...mono}>
            {String(tick)}
          </SvgText>
        ))}
        <Line testID="bio-age-ruler-you" x1={youX} x2={youX} y1={10} y2={40} stroke={colors.fg} strokeWidth={1.5} />
        <SvgText x={youX - side * 4} y={8} textAnchor={older ? 'end' : 'start'} fill={colors.fg} {...mono}>
          {`YOU ${age}`}
        </SvgText>
        <Line testID="bio-age-ruler-volo" x1={bioX} x2={bioX} y1={10} y2={40} stroke={color} strokeWidth={2} />
        <SvgText testID="bio-age-ruler-label" x={bioX + side * 4} y={8} textAnchor={older ? 'start' : 'end'} fill={color} {...mono}>
          {`VOLO ${bio.toFixed(1)}`}
        </SvgText>
      </Svg>
      <Wipe testID="ruler-wipe" progress={progress} />
    </View>
  );
}

export function PaceChart({ points }: { points: NonNullable<BioAgeView['pace']>['points'] }) {
  const colors = useColors();
  const progress = useDrawIn();
  const drawn = paceGeometry(points);
  const first = points[0];
  const last = points[points.length - 1];
  const start = drawn[0];
  const end = drawn[drawn.length - 1];
  const at = (x: number, y: number) => `${x},${y.toFixed(1)}`;
  const calendar = drawn.map((p) => at(p.x, p.calendarY));
  const volo = drawn.map((p) => at(p.x, p.bioY));
  const label = `Calendar age ${first.calendar.toFixed(1)} to ${last.calendar.toFixed(1)} and VOLO Age ${first.bio.toFixed(1)} to ${last.bio.toFixed(1)} across ${points.length} tests`;
  return (
    <View style={styles.pace}>
      <Svg width="100%" height={130} viewBox="0 0 350 130" accessible accessibilityRole="image" accessibilityLabel={label}>
        <Line x1={0} x2={350} y1={112} y2={112} stroke={BASELINE} />
        <Polyline testID="bio-age-pace-calendar" points={calendar.join(' ')} fill="none" stroke={CALENDAR} strokeWidth={1.2} strokeDasharray={[4, 3]} />
        <SvgText x={end.x} y={end.calendarY - 6} textAnchor="end" fill={colors.muted} {...mono}>
          {`CALENDAR ${last.calendar.toFixed(1)}`}
        </SvgText>
        <Polygon points={[...calendar, ...[...volo].reverse()].join(' ')} fill={AGE_COLOR.younger} fillOpacity={0.08} />
        <Polyline testID="bio-age-pace-volo" points={volo.join(' ')} fill="none" stroke={AGE_COLOR.younger} strokeWidth={2} strokeLinejoin="round" />
        {drawn.map((p, i) => (
          <Circle key={i} cx={p.x} cy={p.bioY} r={i === drawn.length - 1 ? 4 : 3} fill={AGE_COLOR.younger} />
        ))}
        <SvgText x={end.x} y={end.bioY + 17} textAnchor="end" fill={AGE_COLOR.younger} fontFamily={Fonts.regular} fontSize={12}>
          {last.bio.toFixed(1)}
        </SvgText>
        <SvgText x={start.x} y={start.bioY + 14} textAnchor="start" fill={colors.textSoft} fontFamily={Fonts.regular} fontSize={11}>
          {first.bio.toFixed(1)}
        </SvgText>
        {drawn.map((p, i) => (
          <SvgText key={i} x={p.x} y={126} textAnchor="middle" fill={colors.muted} {...mono}>
            {points[i].month}
          </SvgText>
        ))}
      </Svg>
      <Wipe testID="pace-wipe" progress={progress} />
    </View>
  );
}

const percent = (value: number): DimensionValue => `${value}%`;

// One area against your age: a tick at your age, a bar and a dot to the area's age.
export function AreaTrack({ bioAge, age }: { bioAge: number; age: number }) {
  const colors = useColors();
  const diff = ageDelta(bioAge, age);
  const you = trackPercent(age);
  const area = trackPercent(bioAge);
  const color = diff === 0 ? colors.muted : diff > 0 ? AGE_COLOR.older : AGE_COLOR.younger;
  const progress = useDrawIn();
  const grow = useAnimatedStyle(() => ({ transform: [{ scaleX: progress.get() }] }));
  const fade = useAnimatedStyle(() => ({ opacity: progress.get() }));
  return (
    <View style={styles.track}>
      <View style={styles.trackLine} />
      <View testID="area-track-you" style={[styles.you, { left: percent(you) }]} />
      <Animated.View
        testID="area-track-span"
        style={[
          styles.span,
          { left: percent(Math.min(you, area)), width: percent(Math.abs(area - you)), backgroundColor: color },
          { transformOrigin: bioAge > age ? 'left' : 'right' },
          grow,
        ]}
      />
      <Animated.View testID="area-track-dot" style={[styles.dot, { left: percent(area), backgroundColor: color }, fade]} />
    </View>
  );
}

// Sizes from BioAge.dc.html.
const styles = StyleSheet.create({
  ruler: { height: 70, marginTop: 22, marginHorizontal: -4 },
  pace: { height: 130, marginTop: 8 },
  wipe: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, transformOrigin: 'right', pointerEvents: 'none' },
  track: { flex: 1, height: 14 },
  trackLine: { position: 'absolute', left: 0, right: 0, top: 6, height: 1, backgroundColor: BASELINE },
  you: { position: 'absolute', top: -4, width: 1, height: 22, backgroundColor: MAJOR_TICK },
  span: { position: 'absolute', top: 5, height: 3 },
  dot: { position: 'absolute', top: 1, width: 11, height: 11, marginLeft: -5.5, borderRadius: 6 },
});

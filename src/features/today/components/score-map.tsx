import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedProps } from 'react-native-reanimated';
import Svg, { Circle, type CircleProps, Line, Path, type PathProps, Polygon, Text as SvgText } from 'react-native-svg';

import { Fonts, useColors } from '@/constants/theme';
import type { Area, AreaId } from '@/shared/labs/types';
import { useDrawIn } from '@/shared/motion/draw-in';
import { STATUS_COLOR } from '@/shared/scores/score-status';

type Props = {
  areas: Area[];
  selected: AreaId;
  onSelect(id: AreaId): void;
  bioAge: { value: number; delta: number }; // delta: years above (+) or below (−) calendar age
  previousMonth: string | null; // null with a single test
  onOpenAge(): void;
  memory: DrawMemory;
};

type DrawId = 'map' | 'steps' | 'zone2' | 'sleep';
export type DrawMemory = ReturnType<typeof createDrawMemory>;

// What this screen mount has drawn: a surface swapped out and back stays final (u4 spec).
export function createDrawMemory() {
  const drawn = new Set<DrawId>();
  return { has: (id: DrawId) => drawn.has(id), mark: (id: DrawId) => void drawn.add(id) };
}

export function useAlreadyDrawn(memory: DrawMemory, id: DrawId): boolean {
  const [already] = useState(() => memory.has(id));
  useEffect(() => memory.mark(id), [memory, id]);
  return already;
}

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

// Geometry and drawing colors from Today.dc.html; the viewBox is -10 0 380 360.
const WIDTH = 380;
const HEIGHT = 360;
const LEFT = -10;
const C = 180;
const RINGS = Array.from({ length: 15 }, (_, i) => 140 + i * 10);
const LINES = { ring: '#17181B', peer: '#5C5F68', spoke: '#1C1D21', previous: '#6E7078' };

export const radius = (score: number) => 18 + ((score - 130) / 150) * 122;
const angle = (i: number) => -Math.PI / 2 + (i * Math.PI) / 4;
const point = (i: number, r: number) => ({ x: C + Math.cos(angle(i)) * r, y: C + Math.sin(angle(i)) * r });
const corner = ({ x, y }: { x: number; y: number }) => `${x.toFixed(1)},${y.toFixed(1)}`;
const polygon = (scores: number[]) => scores.map((score, i) => corner(point(i, radius(score)))).join(' ');

function labelPlace(i: number) {
  const { x, y } = point(i, 150);
  const anchor = x - C > 20 ? ('start' as const) : x - C < -20 ? ('end' as const) : ('middle' as const);
  const labelY = y - C < -100 ? y - 10 : y - C > 100 ? y + 2 : y - 6;
  return { anchor, x: x + (anchor === 'start' ? -6 : anchor === 'end' ? 6 : 0), y: labelY };
}

const latest = (area: Area) => area.scores[area.scores.length - 1];
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

function areaLabel(area: Area, previousMonth: string | null): string {
  const base = `${area.name}, ${latest(area)}, ${capital(area.status)}`;
  if (previousMonth === null || area.scores.length < 2) return base;
  const change = latest(area) - area.scores[area.scores.length - 2];
  if (change === 0) return `${base}, unchanged since ${previousMonth}`;
  return `${base}, ${change > 0 ? 'up' : 'down'} ${Math.abs(change)} since ${previousMonth}`;
}

function ageTexts({ value, delta }: Props['bioAge']) {
  const years = Math.round(delta * 10) / 10;
  const size = Math.abs(years).toFixed(1);
  const age = value.toFixed(1);
  const sign = years < 0 ? '−' : years > 0 ? '+' : '';
  const compared = years === 0 ? 'the same as your age' : `${size} years ${years < 0 ? 'younger' : 'older'} than your age`;
  return { age, years, short: `${sign}${size} Y`, label: `VOLO Age ${age}, ${compared}. Open VOLO Age` };
}

type Drawing = { draw: SharedValue<number>; still: boolean };

// The current test grows from the centre; the static values are the final ones (u4 spec).
function GrowingShape({ scores, draw, still, ...props }: Drawing & { scores: number[] } & PathProps) {
  const ends = scores.map((score, i) => point(i, radius(score)));
  const grow = useAnimatedProps(() => {
    const p = still ? 1 : draw.get();
    return { d: `M${ends.map(({ x, y }) => `${(C + (x - C) * p).toFixed(1)},${(C + (y - C) * p).toFixed(1)}`).join(' ')}z` };
  });
  return <AnimatedPath {...props} d={`M${polygon(scores)}z`} animatedProps={grow} />;
}

function GrowingNode({ x, y, draw, still, ...props }: Drawing & { x: number; y: number } & CircleProps) {
  const grow = useAnimatedProps(() => {
    const p = still ? 1 : draw.get();
    return { cx: C + (x - C) * p, cy: C + (y - C) * p };
  });
  return <AnimatedCircle {...props} cx={x} cy={y} animatedProps={grow} />;
}

export function ScoreMap({ areas, selected, onSelect, bioAge, previousMonth, onOpenAge, memory }: Props) {
  const colors = useColors();
  const draw = useDrawIn();
  const still = useAlreadyDrawn(memory, 'map');
  const window = useWindowDimensions();
  const scale = Math.min(1, (window.width - 10) / WIDTH);
  const age = ageTexts(bioAge);
  const ageColor = age.years < 0 ? STATUS_COLOR.excellent : age.years > 0 ? STATUS_COLOR.poor : colors.muted;
  const hasPrevious = previousMonth !== null && areas.every((area) => area.scores.length > 1);
  const summary = `Score map of ${areas.length} health areas against the average of 200: ${areas
    .map((area) => `${area.name} ${latest(area)}`)
    .join(', ')}`;
  // A square centred on (x, y) in viewBox units.
  const target = (x: number, y: number, size: number) => ({
    left: (x - LEFT - size / 2) * scale,
    top: (y - size / 2) * scale,
    width: size * scale,
    height: size * scale,
  });

  return (
    <View style={[styles.map, { width: WIDTH * scale, height: HEIGHT * scale }]}>
      <Svg
        width={WIDTH * scale}
        height={HEIGHT * scale}
        viewBox={`${LEFT} 0 ${WIDTH} ${HEIGHT}`}
        accessible
        accessibilityRole="image"
        accessibilityLabel={summary}>
        {RINGS.map((score) => (
          <Circle
            key={score}
            cx={C}
            cy={C}
            r={radius(score)}
            fill="none"
            stroke={score === 200 ? LINES.peer : LINES.ring}
            strokeWidth={score === 200 ? 1.2 : 1}
            strokeDasharray={score === 200 ? [4, 3] : undefined}
          />
        ))}
        {areas.map((area, i) => {
          const end = point(i, 140);
          const on = area.id === selected;
          return (
            <Line
              key={area.id}
              x1={C}
              y1={C}
              x2={end.x}
              y2={end.y}
              stroke={on ? STATUS_COLOR[area.status] : LINES.spoke}
              strokeWidth={on ? 1.5 : 1}
            />
          );
        })}
        {hasPrevious && (
          <Polygon
            points={polygon(areas.map((area) => area.scores[area.scores.length - 2]))}
            fill="none"
            stroke={LINES.previous}
            strokeWidth={1}
            strokeDasharray={[3, 3]}
          />
        )}
        <GrowingShape
          scores={areas.map(latest)}
          draw={draw}
          still={still}
          fill={colors.radarFill}
          fillOpacity={0.14}
          stroke={colors.fg}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
        {areas.map((area, i) => {
          const on = area.id === selected;
          const color = STATUS_COLOR[area.status];
          const node = point(i, radius(latest(area)));
          const label = labelPlace(i);
          return [
            <GrowingNode
              key={`${area.id}-node`}
              x={node.x}
              y={node.y}
              draw={draw}
              still={still}
              r={on ? 6 : 4}
              fill={on ? color : colors.surface}
              stroke={color}
              strokeWidth={2}
              opacity={on ? 1 : 0.7}
            />,
            <SvgText
              key={`${area.id}-name`}
              x={label.x}
              y={label.y + 2}
              textAnchor={label.anchor}
              fill={on ? colors.fg : colors.muted}
              fontFamily={Fonts.mono}
              fontSize={11}>
              {area.shortName}
            </SvgText>,
            <SvgText
              key={`${area.id}-score`}
              x={label.x}
              y={label.y + (on ? 25 : 23)}
              textAnchor={label.anchor}
              fill={color}
              fontFamily={Fonts.regular}
              fontSize={on ? 18 : 16}
              opacity={on ? 1 : 0.7}>
              {String(latest(area))}
            </SvgText>,
          ];
        })}
        <SvgText x={212} y={108} fill={colors.muted} fontFamily={Fonts.mono} fontSize={11}>
          AVG 200
        </SvgText>
        <Circle cx={C} cy={C} r={44} fill={colors.surface} stroke={colors.lineStrong} />
        <SvgText x={C} y={164} textAnchor="middle" fill={colors.muted} fontFamily={Fonts.mono} fontSize={11}>
          AGE
        </SvgText>
        <SvgText x={C} y={189} textAnchor="middle" fill={colors.fg} fontFamily={Fonts.light} fontSize={24}>
          {age.age}
        </SvgText>
        <SvgText x={C} y={206} textAnchor="middle" fill={ageColor} fontFamily={Fonts.mono} fontSize={11}>
          {age.short}
        </SvgText>
      </Svg>
      {areas.map((area, i) => {
        const { x, y } = point(i, 122);
        return (
          <Pressable
            key={area.id}
            accessibilityRole="button"
            accessibilityLabel={areaLabel(area, previousMonth)}
            accessibilityState={{ selected: area.id === selected }}
            onPress={() => onSelect(area.id)}
            style={[styles.target, target(x, y, 72)]}
          />
        );
      })}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={age.label}
        onPress={onOpenAge}
        style={[styles.target, target(C, C, 88), { borderRadius: 44 * scale }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  map: { alignSelf: 'center', marginTop: 5.5 },
  target: { position: 'absolute' },
});

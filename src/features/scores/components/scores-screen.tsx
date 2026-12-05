import { router } from 'expo-router';
import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type DimensionValue,
  type LayoutChangeEvent,
  type LayoutRectangle,
} from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Fonts, useColors } from '@/constants/theme';
import { formatDayMonth, monthName } from '@/shared/health/local-date';
import { CountUp } from '@/shared/motion/count-up';
import { useDrawIn } from '@/shared/motion/draw-in';
import { PressFeedback } from '@/shared/motion/press-feedback';
import { SlidingUnderline } from '@/shared/motion/sliding-underline';
import { AGE_COLOR, ageDelta } from '@/shared/scores/age-delta';
import { scoreChange, STATUS_COLOR } from '@/shared/scores/score-status';
import { SavedBanner } from '@/shared/ui/saved-banner';
import { ScoreStateView } from '@/shared/ui/score-state-view';

import { ageDiffLabel, useScores, type AreaView, type ScoresView } from '../hooks/use-scores';

type Mode = 'score' | 'age';

// Drawing colors from ScoreMap.dc.html.
const TRACK = '#24252A';
const AVERAGE = '#5C5F68';
const POTENTIAL = '#6E7078';
const ROOM = '#62656E';
const FINE_PRINT = '#7A7C84';
const SHARE = 'M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5';

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const scoreAt = (score: number) => clamp((score - 130) / 150) * 100;
const ageAt = (age: number) => clamp((age - 25) / 25) * 100;
const percent = (value: number): DimensionValue => `${value}%`;
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const whole = (value: number) => String(Math.round(value));

export function ScoresScreen() {
  const state = useScores();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<Mode>('score');
  // Scores count up only before the first mode switch (u3 spec).
  const [switched, setSwitched] = useState(false);
  const [boxes, setBoxes] = useState<Partial<Record<Mode, LayoutRectangle>>>({});
  const select = (next: Mode) => {
    if (next === mode) return;
    setSwitched(true);
    setMode(next);
  };
  const measure = (key: Mode) => (e: LayoutChangeEvent) => {
    const box = e.nativeEvent.layout;
    setBoxes((all) => {
      const old = all[key];
      const same = old?.x === box.x && old.y === box.y && old.width === box.width && old.height === box.height;
      return same ? all : { ...all, [key]: box };
    });
  };
  const box = boxes[mode];
  const saved = state.status === 'ready' ? state.savedLabel : undefined;
  const screen = [styles.screen, { backgroundColor: colors.surface, paddingTop: saved ? 0 : insets.top }];

  if (state.status !== 'ready') {
    return (
      <View style={screen}>
        <View style={styles.stateHeader}>
          <Header />
        </View>
        <ScoreStateView state={state} />
      </View>
    );
  }
  const { data } = state;
  return (
    <View testID="scores-root" style={screen}>
      {saved !== undefined && <SavedBanner text={saved} onRetry={state.retry} />}
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Header data={data} />
        <View accessibilityRole="tablist" style={[styles.tabs, { borderBottomColor: colors.line }]}>
          <ModeTab label="VOLO™ Score" selected={mode === 'score'} onPress={() => select('score')} onLayout={measure('score')} />
          <ModeTab label="VOLO™ Age" selected={mode === 'age'} onPress={() => select('age')} onLayout={measure('age')} />
          {box && <SlidingUnderline x={box.x} y={box.y + box.height - 2} width={box.width} color={colors.accent} />}
        </View>
        <ColumnHead mode={mode} age={data.age} />
        {data.areas.map((area) => (
          <AreaRow key={area.id} area={area} mode={mode} age={data.age} counts={!switched} />
        ))}
        <Legend mode={mode} />
        <Text style={[styles.note, { color: colors.textBody }]}>{mode === 'score' ? data.scoresNote : data.ageNote}</Text>
        {data.modelLine && <Text style={styles.model}>{data.modelLine}</Text>}
      </ScrollView>
    </View>
  );
}

function Header({ data }: { data?: ScoresView }) {
  const colors = useColors();
  return (
    <View style={styles.header}>
      <View style={styles.grow}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.fg }]}>
          Scores
        </Text>
        {data && (
          <Text style={[styles.subtitle, { color: colors.muted }]}>
            {`${data.areas.length} AREAS · VS ${data.peer.label} · ${formatDayMonth(data.testDate)}`.toUpperCase()}
          </Text>
        )}
      </View>
      {/* Drawn as designed, with no action (Q3). */}
      <PressFeedback accessibilityRole="button" accessibilityLabel="Share scores" style={styles.share}>
        <Svg width={20} height={20} viewBox="0 0 24 24">
          <Path d={SHARE} fill="none" stroke={colors.fg} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </PressFeedback>
    </View>
  );
}

type ModeTabProps = { label: string; selected: boolean; onPress(): void; onLayout(e: LayoutChangeEvent): void };

function ModeTab({ label, selected, onPress, onLayout }: ModeTabProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      onLayout={onLayout}
      style={styles.tab}>
      <Text style={[styles.tabLabel, { color: selected ? colors.fg : colors.muted }]}>{label}</Text>
    </Pressable>
  );
}

function ColumnHead({ mode, age }: { mode: Mode; age: number }) {
  const colors = useColors();
  const ticks =
    mode === 'score'
      ? [
          { at: scoreAt(150), label: '150' },
          { at: scoreAt(200), label: 'AVG 200', strong: true },
          { at: scoreAt(250), label: '250' },
        ]
      : [
          { at: ageAt(30), label: '30' },
          { at: ageAt(age), label: `YOU ${age}`, strong: true },
          { at: ageAt(45), label: '45' },
        ];
  return (
    <View style={styles.head}>
      <Text style={[styles.headLabel, { color: colors.muted }]}>{mode === 'score' ? 'LOWEST FIRST' : 'YEARS'}</Text>
      <View style={styles.ticks}>
        {ticks.map((tick) => (
          <Text key={tick.label} style={[styles.tick, { left: percent(tick.at), color: tick.strong ? colors.fg : colors.muted }]}>
            {tick.label}
          </Text>
        ))}
      </View>
      <View style={styles.valueColumn} />
    </View>
  );
}

// What one row draws and reads out, per mode; positions are percent of the track.
function scoreRow(area: AreaView) {
  const previous = area.history.length > 1 ? area.history[area.history.length - 2] : null;
  const moved = area.previousScore === null ? null : scoreChange(area.score, area.previousScore);
  let label = `${area.name}, ${area.score}, ${capital(area.status)}`;
  if (moved && previous) {
    const direction = moved.change === 0 ? 'unchanged' : `${moved.change > 0 ? 'up' : 'down'} ${Math.abs(moved.change)}`;
    label += `, ${direction} since ${monthName(previous.date)}`;
  }
  return {
    status: area.status.toUpperCase(),
    color: STATUS_COLOR[area.status],
    mid: scoreAt(200),
    from: scoreAt(area.score),
    to: scoreAt(area.potential),
    dot: scoreAt(area.score),
    span: ROOM,
    potential: scoreAt(area.potential),
    value: String(area.score),
    delta: moved && { text: moved.label, color: moved.color },
    label,
  };
}

function ageRow(area: AreaView, age: number, muted: string) {
  const years = ageDelta(area.bioAge, age);
  const older = years > 0;
  const color = years === 0 ? muted : older ? AGE_COLOR.older : AGE_COLOR.younger;
  const value = area.bioAge.toFixed(1);
  const compared = years === 0 ? 'the same as your age' : `${Math.abs(years).toFixed(1)} years ${older ? 'older' : 'younger'}`;
  return {
    status: years === 0 ? 'SAME' : older ? 'OLDER' : 'YOUNGER',
    color,
    mid: ageAt(age),
    from: ageAt(age),
    to: ageAt(area.bioAge),
    dot: ageAt(area.bioAge),
    span: color,
    potential: null,
    value,
    delta: { text: ageDiffLabel(years), color },
    label: `${area.name}, VOLO Age ${value}, ${compared}`,
  };
}

function AreaRow({ area, mode, age, counts }: { area: AreaView; mode: Mode; age: number; counts: boolean }) {
  const colors = useColors();
  const progress = useDrawIn();
  const grow = useAnimatedStyle(() => ({ transform: [{ scaleX: progress.get() }] }));
  const fade = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const row = mode === 'score' ? scoreRow(area) : ageRow(area, age, colors.muted);
  const open = () =>
    mode === 'score' ? router.push({ pathname: '/area/[id]', params: { id: area.id } }) : router.push('/age');
  return (
    <PressFeedback
      testID={`row-${area.id}`}
      accessibilityRole="button"
      accessibilityLabel={row.label}
      onPress={open}
      style={[styles.row, { borderTopColor: colors.line }]}>
      <View style={styles.nameColumn}>
        <Text style={[styles.name, { color: colors.fg }]}>{area.name}</Text>
        <Text style={[styles.status, { color: row.color }]}>{row.status}</Text>
      </View>
      <View style={styles.plot}>
        <View style={styles.track} />
        <View style={[styles.average, { left: percent(row.mid) }]} />
        <Animated.View
          testID={`span-${area.id}`}
          style={[
            styles.span,
            { left: percent(Math.min(row.from, row.to)), width: percent(Math.abs(row.to - row.from)), backgroundColor: row.span },
            { transformOrigin: row.to >= row.from ? 'left' : 'right' },
            grow,
          ]}
        />
        {row.potential !== null && (
          <PotentialRing testID={`potential-${area.id}`} at={row.potential} progress={progress} />
        )}
        <Animated.View testID={`dot-${area.id}`} style={[styles.dot, { left: percent(row.dot), backgroundColor: row.color }, fade]} />
      </View>
      <View style={styles.valueColumn}>
        {counts && mode === 'score' ? (
          <CountUp value={area.score} format={whole} style={[styles.value, { color: colors.fg }]} />
        ) : (
          <Text style={[styles.value, { color: colors.fg }]}>{row.value}</Text>
        )}
        {row.delta && <Text style={[styles.delta, { color: row.delta.color }]}>{row.delta.text}</Text>}
      </View>
    </PressFeedback>
  );
}

// Its own animated style: the ring remounts on a mode switch and must start from the current progress.
function PotentialRing({ testID, at, progress }: { testID: string; at: number; progress: SharedValue<number> }) {
  const colors = useColors();
  const fade = useAnimatedStyle(() => ({ opacity: progress.get() }));
  return <Animated.View testID={testID} style={[styles.potential, { left: percent(at), backgroundColor: colors.surface }, fade]} />;
}

function Legend({ mode }: { mode: Mode }) {
  const colors = useColors();
  const items =
    mode === 'score'
      ? [
          { label: 'YOUR SCORE', mark: styles.scoreMark },
          { label: 'POTENTIAL', mark: styles.potentialMark },
          { label: 'ROOM TO GAIN', mark: styles.roomMark },
        ]
      : [
          { label: 'YOUNGER', mark: styles.youngerMark },
          { label: 'OLDER', mark: styles.olderMark },
        ];
  return (
    <View style={[styles.legend, { borderTopColor: colors.line }]}>
      {items.map((item) => (
        <View key={item.label} style={styles.legendItem}>
          <View testID={`legend-${item.label}`} style={item.mark} />
          <Text style={[styles.legendLabel, { color: colors.muted }]}>{item.label}</Text>
        </View>
      ))}
    </View>
  );
}

// Sizes from ScoreMap.dc.html.
const styles = StyleSheet.create({
  screen: { flex: 1 },
  grow: { flex: 1 },
  content: { paddingTop: 22, paddingHorizontal: 20, paddingBottom: 28 },
  stateHeader: { paddingTop: 22, paddingHorizontal: 20 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  title: { fontFamily: Fonts.light, fontSize: 30, lineHeight: 38, letterSpacing: -0.3 },
  subtitle: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1, marginTop: 6.5 },
  share: { width: 44, height: 44, marginTop: -6, marginRight: -10, alignItems: 'center', justifyContent: 'center' },
  tabs: { flexDirection: 'row', gap: 22, marginTop: 20, borderBottomWidth: 1 },
  tab: { paddingTop: 12, paddingBottom: 10, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabLabel: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 19 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 13, paddingBottom: 7 },
  headLabel: { width: 92, fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 0.88 },
  ticks: { flex: 1, height: 12 },
  tick: {
    position: 'absolute',
    top: 0,
    width: 64,
    marginLeft: -32,
    textAlign: 'center',
    fontFamily: Fonts.mono,
    fontSize: 11,
    lineHeight: 14.5,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, borderTopWidth: 1, boxSizing: 'content-box' },
  nameColumn: { width: 92 },
  name: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 19 },
  status: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 0.66, marginTop: 1.5, marginBottom: 1.5 },
  plot: { flex: 1, height: 24 },
  track: { position: 'absolute', left: 0, right: 0, top: 11, height: 1, backgroundColor: TRACK },
  average: { position: 'absolute', top: 3, width: 1, height: 18, backgroundColor: AVERAGE },
  span: { position: 'absolute', top: 10, height: 3 },
  potential: { position: 'absolute', top: 7, width: 11, height: 11, marginLeft: -5, borderRadius: 6, borderWidth: 1, borderColor: POTENTIAL },
  dot: { position: 'absolute', top: 6, width: 12, height: 12, marginLeft: -6, borderRadius: 6 },
  valueColumn: { width: 52, alignItems: 'flex-end' },
  value: { fontFamily: Fonts.light, fontSize: 22, lineHeight: 24, fontVariant: ['tabular-nums'], marginTop: -1.5, marginBottom: 1.5 },
  delta: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, paddingTop: 13, borderTopWidth: 1 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendLabel: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5 },
  scoreMark: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#E4E4E7' },
  potentialMark: { width: 9, height: 9, borderRadius: 5, borderWidth: 1, borderColor: POTENTIAL },
  roomMark: { width: 14, height: 3, backgroundColor: ROOM },
  youngerMark: { width: 14, height: 3, backgroundColor: AGE_COLOR.younger },
  olderMark: { width: 14, height: 3, backgroundColor: AGE_COLOR.older },
  note: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 21.7, marginTop: 23 },
  model: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, color: FINE_PRINT, marginTop: 18 },
});

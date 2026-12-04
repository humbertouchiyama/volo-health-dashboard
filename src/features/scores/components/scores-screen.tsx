import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View, type DimensionValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Fonts, useColors } from '@/constants/theme';
import { formatDayMonth, monthName } from '@/shared/health/local-date';
import { scoreChange, STATUS_COLOR } from '@/shared/scores/score-status';
import { MessageBlock, usePulse } from '@/shared/ui/load-states';

import { ageDiffLabel, useScores, type AreaView, type ScoresState, type ScoresView } from '../hooks/use-scores';

type Mode = 'score' | 'age';

// Drawing colors from ScoreMap.dc.html.
const TRACK = '#24252A';
const AVERAGE = '#5C5F68';
const POTENTIAL = '#6E7078';
const HEADROOM = '#3A3B40';
const YOUNGER = '#7FB8FF';
const FINE_PRINT = '#7A7C84';
const SHARE = 'M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5';

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const scoreAt = (score: number) => clamp((score - 140) / 140) * 100;
const ageAt = (age: number) => clamp((age - 25) / 25) * 100;
const percent = (value: number): DimensionValue => `${value}%`;
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

export function ScoresScreen() {
  const state = useScores();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<Mode>('score');
  const screen = [styles.screen, { backgroundColor: colors.surface, paddingTop: insets.top }];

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
    <View style={screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Header data={data} />
        <View accessibilityRole="tablist" style={[styles.tabs, { borderBottomColor: colors.line }]}>
          <ModeTab label="VOLO™ Score" selected={mode === 'score'} onPress={() => setMode('score')} />
          <ModeTab label="VOLO™ Age" selected={mode === 'age'} onPress={() => setMode('age')} />
        </View>
        <ColumnHead mode={mode} age={data.age} />
        {data.areas.map((area) => (
          <AreaRow key={area.id} area={area} mode={mode} age={data.age} />
        ))}
        <Legend mode={mode} />
        <Text style={[styles.note, { color: colors.textBody }]}>{mode === 'score' ? data.scoresNote : data.ageNote}</Text>
        <Text style={styles.model}>{data.modelLine}</Text>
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
      <Pressable accessibilityRole="button" accessibilityLabel="Share scores" style={styles.share}>
        <Svg width={20} height={20} viewBox="0 0 24 24">
          <Path d={SHARE} fill="none" stroke={colors.fg} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Pressable>
    </View>
  );
}

function ModeTab({ label, selected, onPress }: { label: string; selected: boolean; onPress(): void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.tab, { borderBottomColor: selected ? colors.accent : 'transparent' }]}>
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
    span: TRACK,
    potential: scoreAt(area.potential),
    value: String(area.score),
    delta: moved && { text: moved.label, color: moved.color },
    label,
  };
}

function ageRow(area: AreaView, age: number, olderColor: string) {
  const years = Math.round((area.bioAge - age) * 10) / 10;
  const older = years > 0;
  const color = older ? olderColor : YOUNGER;
  const value = area.bioAge.toFixed(1);
  const compared = years === 0 ? 'the same as your age' : `${Math.abs(years).toFixed(1)} years ${older ? 'older' : 'younger'}`;
  return {
    status: older ? 'OLDER' : 'YOUNGER',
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

function AreaRow({ area, mode, age }: { area: AreaView; mode: Mode; age: number }) {
  const colors = useColors();
  const row = mode === 'score' ? scoreRow(area) : ageRow(area, age, colors.warn);
  const open = () =>
    mode === 'score' ? router.push({ pathname: '/area/[id]', params: { id: area.id } }) : router.push('/age' as Href); // u10 adds /age
  return (
    <Pressable
      testID={`row-${area.id}`}
      accessibilityRole="button"
      accessibilityLabel={row.label}
      onPress={open}
      style={({ pressed }) => [styles.row, { borderTopColor: colors.line }, pressed && styles.pressed]}>
      <View style={styles.nameColumn}>
        <Text style={[styles.name, { color: colors.fg }]}>{area.name}</Text>
        <Text style={[styles.status, { color: row.color }]}>{row.status}</Text>
      </View>
      <View style={styles.plot}>
        <View style={styles.track} />
        <View style={[styles.average, { left: percent(row.mid) }]} />
        <View
          style={[
            styles.span,
            { left: percent(Math.min(row.from, row.to)), width: percent(Math.abs(row.to - row.from)), backgroundColor: row.span },
          ]}
        />
        {row.potential !== null && (
          <View testID={`potential-${area.id}`} style={[styles.potential, { left: percent(row.potential), backgroundColor: colors.surface }]} />
        )}
        <View testID={`dot-${area.id}`} style={[styles.dot, { left: percent(row.dot), backgroundColor: row.color }]} />
      </View>
      <View style={styles.valueColumn}>
        <Text style={[styles.value, { color: colors.fg }]}>{row.value}</Text>
        {row.delta && <Text style={[styles.delta, { color: row.delta.color }]}>{row.delta.text}</Text>}
      </View>
    </Pressable>
  );
}

function Legend({ mode }: { mode: Mode }) {
  const colors = useColors();
  const items =
    mode === 'score'
      ? [
          { label: 'YOUR SCORE', mark: styles.scoreMark },
          { label: 'POTENTIAL', mark: styles.potentialMark },
          { label: 'HEADROOM', mark: styles.headroomMark },
        ]
      : [
          { label: 'YOUNGER', mark: styles.youngerMark },
          { label: 'OLDER', mark: [styles.olderMark, { backgroundColor: colors.warn }] },
        ];
  return (
    <View style={[styles.legend, { borderTopColor: colors.line }]}>
      {items.map((item) => (
        <View key={item.label} style={styles.legendItem}>
          <View style={item.mark} />
          <Text style={[styles.legendLabel, { color: colors.muted }]}>{item.label}</Text>
        </View>
      ))}
    </View>
  );
}

// Loading, error and empty bodies, shared by Scores and Area; no error text from below is shown.
export function ScoreStateView({ state }: { state: Exclude<ScoresState, { status: 'ready' }> }) {
  switch (state.status) {
    case 'loading':
      return <Skeleton />;
    case 'error':
      return <MessageBlock text="Could not load your results" action="Try again" onPress={state.retry} />;
    case 'empty':
      return <MessageBlock text="No results yet" action="Refresh" onPress={state.retry} />;
  }
}

function Skeleton() {
  const colors = useColors();
  const opacity = usePulse();
  const bar = [styles.bar, { backgroundColor: colors.surface2 }];
  return (
    <Animated.View testID="scores-loading" accessible accessibilityLabel="Loading your results" aria-busy style={[styles.skeleton, { opacity }]}>
      <View style={[bar, { width: 190, height: 11 }]} />
      <View style={[bar, { width: 240, height: 26, marginTop: 14, marginBottom: 12 }]} />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <View key={i} style={[bar, styles.barRow]} />
      ))}
    </Animated.View>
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
  tab: { paddingTop: 12, paddingBottom: 10, borderBottomWidth: 2 },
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
  headroomMark: { width: 14, height: 3, backgroundColor: HEADROOM },
  youngerMark: { width: 14, height: 3, backgroundColor: YOUNGER },
  olderMark: { width: 14, height: 3 },
  note: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 21.7, marginTop: 23 },
  model: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, color: FINE_PRINT, marginTop: 18 },
  skeleton: { paddingHorizontal: 20, paddingTop: 20 },
  bar: { borderRadius: 3 },
  barRow: { height: 52, marginTop: 8 },
  pressed: { opacity: 0.7 },
});

import { Redirect, router } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Fonts, useColors } from '@/constants/theme';
import { formatDayMonth } from '@/shared/health/local-date';
import { DISCLAIMER } from '@/shared/scores/disclaimer';
import { percentileForAge, scoreChange, STATUS_COLOR, type AreaId } from '@/shared/scores/score-status';
import { ScoreStateView } from '@/shared/ui/score-state-view';

import { useScores, type AreaView, type ScoresView } from '../hooks/use-scores';
import { DistributionCurve, DriverBars, HistoryChart } from './area-charts';

const FINE_PRINT = '#7A7C84';

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/scores'));
const openLabs = () => router.dismissTo('/labs');
const openActivity = () => router.dismissTo('/activity');
const select = (id: AreaId) => router.setParams({ id });

export function AreaScreen({ id }: { id: string }) {
  const state = useScores();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const area = state.status === 'ready' ? state.data.areas.find((a) => a.id === id) : undefined;

  if (state.status === 'ready' && !area) return <Redirect href="/scores" />;

  return (
    <View style={[styles.screen, { backgroundColor: colors.surface, paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to scores" onPress={goBack} style={styles.back}>
          <Svg width={20} height={20} viewBox="0 0 24 24">
            <Path d="m15 18-6-6 6-6" fill="none" stroke={colors.fg} strokeWidth={1.5} strokeLinecap="round" />
          </Svg>
        </Pressable>
        <Text style={[styles.eyebrow, { color: colors.muted }]}>SCORES /</Text>
      </View>
      {state.status !== 'ready' ? (
        <ScoreStateView state={state} />
      ) : (
        area && (
          <>
            <AreaChips areas={state.data.areas} selected={area.id} />
            <AreaDetail area={area} peer={state.data.peer} bottom={insets.bottom} />
          </>
        )
      )}
    </View>
  );
}

function AreaChips({ areas, selected }: { areas: AreaView[]; selected: AreaId }) {
  const colors = useColors();
  const scroller = useRef<ScrollViewInstance>(null);
  const offsets = useRef(new Map<AreaId, number>());
  const reveal = useCallback((id: AreaId) => {
    const x = offsets.current.get(id);
    if (x !== undefined) scroller.current?.scrollTo({ x: x - 20, animated: false });
  }, []);
  // onLayout does not fire again when only the selection moves.
  useEffect(() => reveal(selected), [reveal, selected]);

  return (
    <View style={[styles.chipBar, { borderBottomColor: colors.line }]}>
      <ScrollView
        ref={scroller}
        horizontal
        accessibilityRole="tablist"
        accessibilityLabel="Health area"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}>
        {areas.map((area) => {
          const on = area.id === selected;
          return (
            <Pressable
              key={area.id}
              accessibilityRole="tab"
              accessibilityLabel={area.name}
              accessibilityState={{ selected: on }}
              onPress={() => select(area.id)}
              onLayout={(event) => {
                offsets.current.set(area.id, event.nativeEvent.layout.x);
                if (on) reveal(area.id);
              }}
              style={[styles.chip, { borderBottomColor: on ? STATUS_COLOR[area.status] : 'transparent' }]}>
              <Text style={[styles.chipLabel, { color: on ? colors.fg : colors.muted }]}>{area.name}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const monthOf = (date: string) => formatDayMonth(date).split(' ')[1].toUpperCase();

function AreaDetail({ area, peer, bottom }: { area: AreaView; peer: ScoresView['peer']; bottom: number }) {
  const colors = useColors();
  const color = STATUS_COLOR[area.status];
  const { name, score, previousScore, potential, history } = area;
  const percentile = percentileForAge(score, peer.mean, peer.sd);
  const people = peer.label.split(' ')[0].toLowerCase();
  const previous = history.length > 1 ? history[history.length - 2] : null;
  const moved = previousScore === null ? null : scoreChange(score, previousScore);
  const tests = history.length;
  const counted = tests === 1 ? 'one test' : `${tests === 4 ? 'four' : tests} tests`;

  return (
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 32 + bottom }]} showsVerticalScrollIndicator={false}>
      <View style={styles.summary}>
        <View>
          <Text style={[styles.status, { color }]}>{`${area.status} · ${name}`.toUpperCase()}</Text>
          <Text style={[styles.score, { color: colors.fg }]}>{score}</Text>
        </View>
        <View style={styles.side}>
          <Text style={[styles.potentialLabel, { color: colors.muted }]}>POTENTIAL</Text>
          <Text style={[styles.potential, { color: colors.textBody }]}>{potential}</Text>
          {moved && previous && (
            <Text style={[styles.delta, { color: moved.color }]}>
              {`${moved.change === 0 ? 'NO CHANGE' : moved.label} SINCE ${monthOf(previous.date)}`}
            </Text>
          )}
        </View>
      </View>

      <View style={styles.distribution}>
        <Text style={[styles.higher, { color: colors.fg }]}>
          Higher than <Text style={{ color }}>{`${percentile}%`}</Text>
          {` of ${people} aged ${peer.ageFrom}–${peer.ageTo}`}
        </Text>
        <DistributionCurve
          score={score}
          potential={potential}
          color={color}
          label={`Score distribution for ${people} ${peer.ageFrom} to ${peer.ageTo}. Your ${name} score of ${score} is higher than ${percentile} percent of them.`}
        />
      </View>

      <Heading style={styles.drivers}>{"WHAT'S DRIVING IT · POINTS"}</Heading>
      <View style={styles.directions}>
        <Text style={[styles.direction, { color: colors.muted }]}>← LOWERS</Text>
        <Text style={[styles.direction, { color: colors.muted }]}>RAISES →</Text>
      </View>
      <DriverBars drivers={area.drivers} onPress={openLabs} />
      <Text style={[styles.footnote, { color: colors.muted }]}>
        Points above or below the peer average. Add them to 200 to get your score.
      </Text>

      <Heading style={styles.section}>{tests === 1 ? 'LAST TEST' : `LAST ${tests} TESTS`}</Heading>
      <HistoryChart history={history} color={color} label={`${name} score over ${counted}: ${history.map((t) => t.score).join(', ')}`} />

      <Heading style={styles.section}>WHAT MOVES IT</Heading>
      {area.actions.map((action, i) => (
        <Pressable
          key={`${i}-${action}`}
          accessibilityRole="link"
          onPress={openActivity}
          style={({ pressed }) => [styles.action, { borderBottomColor: colors.line }, pressed && styles.pressed]}>
          <Text style={[styles.number, { color: colors.accent }]}>{String(i + 1).padStart(2, '0')}</Text>
          <Text style={[styles.actionText, { color: colors.textSoft }]}>{action}</Text>
        </Pressable>
      ))}
      <Text style={styles.disclaimer}>{DISCLAIMER}</Text>
    </ScrollView>
  );
}

function Heading({ children, style }: { children: string; style: { marginTop: number } }) {
  const colors = useColors();
  return (
    <Text accessibilityRole="header" style={[styles.heading, style, { color: colors.muted, borderBottomColor: colors.line }]}>
      {children}
    </Text>
  );
}

// Sizes from Area.dc.html.
const styles = StyleSheet.create({
  screen: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: 10, paddingHorizontal: 12 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1 },
  chipBar: { borderBottomWidth: 1 },
  chips: { gap: 20, paddingHorizontal: 20 },
  chip: { paddingTop: 13, paddingBottom: 12.5, borderBottomWidth: 2 },
  chipLabel: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 19 },
  content: { paddingTop: 22, paddingHorizontal: 20 },
  summary: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  status: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1 },
  score: {
    fontFamily: Fonts.extraLight,
    fontSize: 76,
    lineHeight: 72,
    letterSpacing: -2.28,
    fontVariant: ['tabular-nums'],
    marginTop: 5,
  },
  side: { alignItems: 'flex-end', paddingBottom: 5 },
  potentialLabel: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 0.88 },
  potential: { fontFamily: Fonts.light, fontSize: 22, lineHeight: 28 },
  delta: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, marginTop: 4 },
  distribution: { marginTop: 24 },
  higher: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 21.75 },
  heading: {
    fontFamily: Fonts.monoMedium,
    fontSize: 11,
    lineHeight: 14.5,
    letterSpacing: 1.1,
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  drivers: { marginTop: 26 },
  section: { marginTop: 28 },
  directions: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 10, paddingBottom: 2, paddingLeft: 112 },
  direction: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5 },
  footnote: { fontFamily: Fonts.regular, fontSize: 12, lineHeight: 18, marginTop: 9 },
  action: { flexDirection: 'row', gap: 14, paddingVertical: 14, borderBottomWidth: 1 },
  number: { width: 22, paddingTop: 2, fontFamily: Fonts.monoMedium, fontSize: 11, lineHeight: 14.5 },
  actionText: { flex: 1, fontFamily: Fonts.regular, fontSize: 14, lineHeight: 21 },
  disclaimer: { fontFamily: Fonts.regular, fontSize: 12, lineHeight: 18, color: FINE_PRINT, marginTop: 18 },
  pressed: { opacity: 0.7 },
});

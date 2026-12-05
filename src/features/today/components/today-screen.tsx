import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Polyline } from 'react-native-svg';

import { Fonts, useColors } from '@/constants/theme';
import { formatDayMonth, monthName } from '@/shared/health/local-date';
import type { Area, AreaId } from '@/shared/labs/types';
import { PressFeedback } from '@/shared/motion/press-feedback';
import { DISCLAIMER } from '@/shared/scores/disclaimer';
import { ordinal, percentileForAge, scoreChange, STATUS_COLOR } from '@/shared/scores/score-status';
import { SavedBanner } from '@/shared/ui/saved-banner';

import { useToday, type TodayModel, type TodayState } from '../hooks/use-today';
import { createDrawMemory, type DrawMemory, ScoreMap } from './score-map';
import { TodayActivityBlock } from './today-activity';
import { TodayHeader, TodayIntro } from './today-header';
import { TodayLoading, TodayMessage, TodayOffline } from './today-states';

const FINE_PRINT = '#7A7C84';

const openAge = () => router.push('/age');
const openArea = (id: AreaId) => router.push(`/area/${id}`);
const openActivity = () => router.push('/activity');
let chartRequests = 0;
const openMetric = (metric: 'steps' | 'heart' | 'sleep') =>
  router.push({ pathname: '/activity', params: { metric, at: String(++chartRequests) } });

export function TodayScreen() {
  return <TodayView state={useToday()} />;
}

export function TodayView({ state }: { state: TodayState }) {
  const [memory] = useState(createDrawMemory); // outlives the ready and offline swap (u4 spec)
  switch (state.status) {
    case 'loading':
      return <TodayLoading />;
    case 'empty':
      return <TodayMessage text="No test results yet." retry={state.retry} />;
    case 'error':
      return <TodayMessage text="Could not load your results." retry={state.retry} />;
    case 'offline':
      return <TodayOffline state={state} onOpenActivity={openActivity} />;
    case 'ready':
      return <TodayReady model={state.model} saved={state.saved} memory={memory} />;
  }
}

const latest = (area: Area) => area.scores[area.scores.length - 1];
const previous = (area: Area) => (area.scores.length > 1 ? area.scores[area.scores.length - 2] : null);

type ReadyProps = { model: TodayModel; saved: Extract<TodayState, { status: 'ready' }>['saved']; memory: DrawMemory };

function TodayReady({ model, saved, memory }: ReadyProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { report, activity, gap, date } = model;
  const [picked, setPicked] = useState<AreaId | null>(null);
  const [seen, setSeen] = useState(false);
  const place = useRef<{ offset: number; height?: number; top?: number }>({ offset: 0 });
  // Layout order is not reliable on Android, so every event checks again (u4 spec).
  const look = (change: { offset?: number; height?: number; top?: number }) => {
    const { offset, height, top } = Object.assign(place.current, change);
    if (height !== undefined && top !== undefined && offset + height > top) setSeen(true);
  };
  const lowest = report.areas.reduce((low, area) => (latest(area) < latest(low) ? area : low));
  const selected = report.areas.find((area) => area.id === picked) ?? lowest;
  const test = report.tests[report.tests.length - 1];
  const before = report.tests.length > 1 ? report.tests[report.tests.length - 2] : null;
  const previousMonth = before ? monthName(before.drawnOn) : null;
  const movers = before
    ? report.summary.moved.flatMap(({ area: id, why }) => {
        const area = report.areas.find((a) => a.id === id);
        return area && previous(area) !== null ? [{ area, why }] : [];
      })
    : [];

  return (
    <View testID="today-ready" style={[styles.screen, { backgroundColor: colors.surface, paddingTop: saved ? 0 : insets.top }]}>
      {saved && <SavedBanner text={saved.label} onRetry={saved.retry} />}
      <TodayHeader initials={report.profile.initials} button />
      <ScrollView
        testID="today-scroll"
        showsVerticalScrollIndicator={false}
        onLayout={(event) => look({ height: event.nativeEvent.layout.height })}
        onScroll={seen ? undefined : (event) => look({ offset: event.nativeEvent.contentOffset.y })}
        scrollEventThrottle={16}>
        <View style={styles.intro}>
          <TodayIntro date={date} report={report} />
        </View>
        <ScoreMap
          areas={report.areas}
          selected={selected.id}
          onSelect={setPicked}
          bioAge={{ value: test.bioAge, delta: test.bioAge - test.calendarAge }}
          previousMonth={previousMonth}
          onOpenAge={openAge}
          memory={memory}
        />
        <SelectedPanel area={selected} previousMonth={previousMonth} mean={report.peerGroup.mean} sd={report.peerGroup.sd} />
        <View style={styles.legend}>
          <LegendItem label={formatDayMonth(test.drawnOn).toUpperCase()} color={colors.fg} />
          {before && <LegendItem label={formatDayMonth(before.drawnOn).toUpperCase()} color={colors.muted} dashed />}
          <Text style={[styles.legendLabel, { color: colors.muted }]}>TAP AN AREA TO INSPECT</Text>
        </View>
        {movers.length > 0 && (
          <View style={styles.movers}>
            <Text style={[styles.section, { color: colors.muted, borderBottomColor: colors.line }]}>{`Biggest changes since ${previousMonth}`}</Text>
            {movers.map(({ area, why }) => (
              <Mover key={area.id} area={area} why={why} />
            ))}
          </View>
        )}
        <View testID="today-activity" onLayout={(event) => look({ top: event.nativeEvent.layout.y })}>
          <TodayActivityBlock
            activity={activity}
            gap={gap}
            report={report}
            onOpen={openActivity}
            onOpenMetric={openMetric}
            memory={memory}
            seen={seen}
          />
        </View>
        <Text style={styles.disclaimer}>{DISCLAIMER}</Text>
      </ScrollView>
    </View>
  );
}

function SelectedPanel(props: { area: Area; previousMonth: string | null; mean: number; sd: number }) {
  const { area, previousMonth, mean, sd } = props;
  const colors = useColors();
  const color = STATUS_COLOR[area.status];
  const score = latest(area);
  const last = previous(area);
  const change = previousMonth && last !== null ? scoreChange(score, last) : null;
  const month = previousMonth?.slice(0, 3).toUpperCase();
  const percentile = `${ordinal(percentileForAge(score, mean, sd))} PERCENTILE FOR AGE`;
  return (
    <View testID="selected-panel" style={[styles.panel, { borderLeftColor: color }]}>
      <View style={styles.grow}>
        <View style={styles.panelRow}>
          <Text style={[styles.panelName, { color: colors.fg }]}>{area.name}</Text>
          <Text style={[styles.panelScore, { color }]}>{score}</Text>
          <Text style={[styles.panelStatus, { color }]}>{area.status.toUpperCase()}</Text>
        </View>
        <Text style={[styles.panelDelta, { color: colors.muted }]}>
          {change && (
            <Text style={{ color: change.color }}>
              {change.change === 0 ? `NO CHANGE SINCE ${month}` : `${change.label} SINCE ${month}`}
            </Text>
          )}
          {change ? ` · ${percentile}` : percentile}
        </Text>
      </View>
      <PressFeedback accessibilityRole="link" accessibilityLabel="Open" onPress={() => openArea(area.id)} style={styles.open}>
        <Text style={[styles.openLabel, { color: colors.accent }]}>Open</Text>
        <Svg width={14} height={14} viewBox="0 0 24 24">
          <Path d="m9 18 6-6-6-6" fill="none" stroke={colors.accent} strokeWidth={1.8} strokeLinecap="round" />
        </Svg>
      </PressFeedback>
    </View>
  );
}

function LegendItem({ label, color, dashed = false }: { label: string; color: string; dashed?: boolean }) {
  const colors = useColors();
  return (
    <View style={styles.legendItem}>
      <Svg width={16} height={2}>
        <Path d="M0 1H16" stroke={color} strokeWidth={dashed ? 1 : 1.5} strokeDasharray={dashed ? [3, 1.5] : undefined} />
      </Svg>
      <Text style={[styles.legendLabel, { color: colors.muted }]}>{label}</Text>
    </View>
  );
}

// 56x24: x spreads 54 units over the tests, y scales the area's own range.
function sparkline(values: number[]): string {
  const low = Math.min(...values);
  const range = Math.max(...values) - low || 1;
  const step = 54 / Math.max(values.length - 1, 1);
  return values.map((value, i) => `${i * step + 2},${(20 - ((value - low) / range) * 16).toFixed(1)}`).join(' ');
}

function Mover({ area, why }: { area: Area; why: string }) {
  const colors = useColors();
  const color = STATUS_COLOR[area.status];
  const change = scoreChange(latest(area), previous(area) ?? latest(area));
  return (
    <PressFeedback
      testID={`mover-${area.id}`}
      accessibilityRole="link"
      onPress={() => openArea(area.id)}
      style={[styles.mover, { borderBottomColor: colors.line }]}>
      <View style={styles.grow}>
        <Text style={[styles.moverName, { color: colors.fg }]}>{area.name}</Text>
        <Text style={[styles.moverWhy, { color: colors.muted }]}>{why}</Text>
      </View>
      <Svg width={56} height={24} viewBox="0 0 56 24">
        <Polyline points={sparkline(area.scores)} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" />
      </Svg>
      <View style={styles.moverScores}>
        <Text style={[styles.moverScore, { color }]}>{latest(area)}</Text>
        <Text style={[styles.moverChange, { color }]}>{change.label}</Text>
      </View>
    </PressFeedback>
  );
}

// Sizes from Today.dc.html.
const styles = StyleSheet.create({
  screen: { flex: 1 },
  grow: { flex: 1 },
  intro: { paddingHorizontal: 20, paddingTop: 7.5 },
  panel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 2,
    marginHorizontal: 20,
    paddingVertical: 12,
    paddingLeft: 14,
    borderLeftWidth: 2,
  },
  panelRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  panelName: { fontFamily: Fonts.regular, fontSize: 17, lineHeight: 22 },
  panelScore: { fontFamily: Fonts.light, fontSize: 26, lineHeight: 33, fontVariant: ['tabular-nums'] },
  panelStatus: { fontFamily: Fonts.monoMedium, fontSize: 11, lineHeight: 14.5, letterSpacing: 0.66 },
  panelDelta: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, marginTop: 4 },
  open: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
  openLabel: { fontFamily: Fonts.regular, fontSize: 14 },
  legend: { flexDirection: 'row', justifyContent: 'center', gap: 18, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 18 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendLabel: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5 },
  movers: { paddingHorizontal: 20 },
  section: {
    fontFamily: Fonts.monoMedium,
    fontSize: 11,
    lineHeight: 14.5,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  mover: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: 1 },
  moverName: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 20 },
  moverWhy: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16.5, marginTop: 2 },
  moverScores: { width: 58, alignItems: 'flex-end' },
  moverScore: { fontFamily: Fonts.light, fontSize: 20, lineHeight: 25, fontVariant: ['tabular-nums'] },
  moverChange: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5 },
  disclaimer: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: FINE_PRINT,
    paddingHorizontal: 20,
    marginTop: 18,
    paddingBottom: 28,
  },
});

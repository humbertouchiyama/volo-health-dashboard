import { Redirect, router } from 'expo-router';
import { useCallback, useState } from 'react';
import { type LayoutRectangle, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Fonts, useColors } from '@/constants/theme';
import { monthShort } from '@/shared/health/local-date';
import { labsFocusHref } from '@/shared/labs/marker-view';
import { CountUp } from '@/shared/motion/count-up';
import { haptics } from '@/shared/motion/haptics';
import { PressFeedback } from '@/shared/motion/press-feedback';
import { SlidingUnderline } from '@/shared/motion/sliding-underline';
import { DISCLAIMER } from '@/shared/scores/disclaimer';
import { percentileForAge, scoreChange, STATUS_COLOR, type AreaId } from '@/shared/scores/score-status';
import { SavedBanner } from '@/shared/ui/saved-banner';
import { ScoreStateView } from '@/shared/ui/score-state-view';

import { useScores, type AreaView, type ScoresView } from '../hooks/use-scores';
import { DistributionCurve, DriverBars, HistoryChart } from './area-charts';
import { MarkerPanel } from './marker-panel';

const FINE_PRINT = '#7A7C84';
// Care card border from Area.dc.html.
const CARE_BORDER = '#3A2522';

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/scores'));
const openActivity = () => router.dismissTo('/activity');
const select = (id: AreaId) => router.setParams({ id });

export function AreaScreen({ id }: { id: string }) {
  const state = useScores();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const area = state.status === 'ready' ? state.data.areas.find((a) => a.id === id) : undefined;
  const [open, setOpen] = useState<{ area: string; driver: string } | null>(null);
  const close = useCallback(() => setOpen(null), [setOpen]);
  if (open && open.area !== id) setOpen(null);
  const selected = area?.drivers.find((d) => d.name === open?.driver);
  const saved = state.status === 'ready' ? state.savedLabel : undefined;

  if (state.status === 'ready' && !area) return <Redirect href="/scores" />;

  return (
    <View testID="area-root" style={[styles.screen, { backgroundColor: colors.surface, paddingTop: saved ? 0 : insets.top }]}>
      <View
        testID="area-content"
        accessibilityElementsHidden={!!selected}
        importantForAccessibility={selected ? 'no-hide-descendants' : 'auto'}
        style={styles.screen}>
        {saved !== undefined && state.status === 'ready' && <SavedBanner text={saved} onRetry={state.retry} />}
        <View style={styles.bar}>
          <PressFeedback accessibilityRole="button" accessibilityLabel="Back to scores" onPress={goBack} style={styles.back}>
            <Svg width={20} height={20} viewBox="0 0 24 24">
              <Path d="m15 18-6-6 6-6" fill="none" stroke={colors.fg} strokeWidth={1.5} strokeLinecap="round" />
            </Svg>
          </PressFeedback>
          <Text style={[styles.eyebrow, { color: colors.muted }]}>SCORES /</Text>
        </View>
        {state.status !== 'ready' ? (
          <ScoreStateView state={state} />
        ) : (
          area && (
            <>
              <AreaChips areas={state.data.areas} selected={area.id} />
              <AreaDetail
                area={area}
                peer={state.data.peer}
                bottom={insets.bottom}
                onDriver={(driver) => {
                  haptics.marker();
                  setOpen({ area: area.id, driver });
                }}
              />
            </>
          )
        )}
      </View>
      {area && selected && (
        <MarkerPanel
          driver={selected}
          areaName={area.name}
          onClose={close}
          onSeeInLabs={() => selected.marker && router.push(labsFocusHref(selected.marker.id, area.id))}
        />
      )}
    </View>
  );
}

function AreaChips({ areas, selected }: { areas: AreaView[]; selected: AreaId }) {
  const colors = useColors();
  const [boxes, setBoxes] = useState<Partial<Record<AreaId, LayoutRectangle>>>({});
  const current = areas.find((area) => area.id === selected);
  const box = boxes[selected];
  return (
    <View
      testID="area-chips"
      accessibilityRole="tablist"
      accessibilityLabel="Health area"
      style={[styles.chips, { borderBottomColor: colors.line }]}>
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
              const { layout } = event.nativeEvent;
              setBoxes((known) => ({ ...known, [area.id]: layout }));
            }}
            style={[styles.chip, { borderBottomColor: on && !box ? STATUS_COLOR[area.status] : 'transparent' }]}>
            <Text style={[styles.chipLabel, { color: on ? colors.fg : colors.muted }]}>{area.name}</Text>
          </Pressable>
        );
      })}
      {box && current && (
        <SlidingUnderline x={box.x} y={box.y + box.height - 2} width={box.width} color={STATUS_COLOR[current.status]} />
      )}
    </View>
  );
}

const monthOf = (date: string) => monthShort(date).toUpperCase();

type DetailProps = { area: AreaView; peer: ScoresView['peer']; bottom: number; onDriver(name: string): void };

function AreaDetail({ area, peer, bottom, onDriver }: DetailProps) {
  const colors = useColors();
  const color = STATUS_COLOR[area.status];
  const { name, score, previousScore, potential, history } = area;
  const percentile = percentileForAge(score, peer.mean, peer.sd);
  const people = peer.label.split(' ')[0].toLowerCase();
  const previous = history.length > 1 ? history[history.length - 2] : null;
  const moved = previousScore === null ? null : scoreChange(score, previousScore);
  const tests = history.length;
  const counted = tests === 1 ? 'one test' : `${tests === 4 ? 'four' : tests} tests`;
  // The score counts up only until the area first changes.
  const [firstArea] = useState(area.id);
  const [changed, setChanged] = useState(false);
  if (!changed && area.id !== firstArea) setChanged(true);
  const scoreStyle = [styles.score, { color: colors.fg }];

  return (
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 32 + bottom }]} showsVerticalScrollIndicator={false}>
      <View style={styles.summary}>
        <View>
          <Text style={[styles.status, { color }]}>{`${area.status} · ${name}`.toUpperCase()}</Text>
          {changed || area.id !== firstArea ? (
            <Text style={scoreStyle}>{score}</Text>
          ) : (
            <CountUp value={score} style={scoreStyle} />
          )}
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
      <Text style={[styles.explain, { color: colors.muted }]}>
        Potential is the score this area would reach if every out-of-range biomarker were optimal.
      </Text>
      {(area.status === 'poor' || area.status === 'marginal') && <CareCard status={area.status} />}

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
      <DriverBars drivers={area.drivers} onPress={onDriver} />
      <Text style={[styles.footnote, { color: colors.muted }]}>
        Points above or below the peer average. Add them to 200 to get your score.
      </Text>

      <Heading style={styles.section}>{tests === 1 ? 'LAST TEST' : `LAST ${tests} TESTS`}</Heading>
      <HistoryChart history={history} color={color} label={`${name} score over ${counted}: ${history.map((t) => t.score).join(', ')}`} />

      <Heading style={styles.section}>WHAT MOVES IT</Heading>
      {area.actions.map((action, i) => (
        <PressFeedback
          key={`${i}-${action}`}
          accessibilityRole="link"
          onPress={openActivity}
          style={[styles.action, { borderBottomColor: colors.line }]}>
          <Text style={[styles.number, { color: colors.accent }]}>{String(i + 1).padStart(2, '0')}</Text>
          <Text style={[styles.actionText, { color: colors.textSoft }]}>{action}</Text>
        </PressFeedback>
      ))}
      <Text style={styles.disclaimer}>{DISCLAIMER}</Text>
    </ScrollView>
  );
}

function CareCard({ status }: { status: 'poor' | 'marginal' }) {
  const colors = useColors();
  const message = `A ${status} score is a signal to look closer, not a diagnosis. Most people move it within one or two tests.`;
  const share = () => {
    Share.share({ message }).catch(() => {
      // A failed share leaves the screen as it is.
    });
  };
  return (
    <View style={styles.care}>
      <Text style={[styles.careText, { color: colors.textSoft }]}>{message}</Text>
      <PressFeedback accessibilityRole="button" onPress={share} style={styles.careShare}>
        <Text style={[styles.careShareLabel, { color: colors.accent }]}>Share this with my doctor</Text>
      </PressFeedback>
    </View>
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, paddingHorizontal: 20, borderBottomWidth: 1 },
  chip: { paddingTop: 14, paddingBottom: 12, borderBottomWidth: 2 },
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
  explain: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 19.5, marginTop: 12 },
  care: { marginTop: 16, padding: 14, borderWidth: 1, borderColor: CARE_BORDER, borderRadius: 8 },
  careText: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 21 },
  careShare: { marginTop: 10, minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' },
  careShareLabel: { fontFamily: Fonts.regular, fontSize: 14 },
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
});

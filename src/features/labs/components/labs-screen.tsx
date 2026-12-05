import { router } from 'expo-router';
import { useState, type ReactElement } from 'react';
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type LayoutRectangle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Fonts, StatusColors, useColors } from '@/constants/theme';
import { OPTIMAL_BAND } from '@/shared/labs/marker-view';
import { PressFeedback } from '@/shared/motion/press-feedback';
import { SlidingUnderline } from '@/shared/motion/sliding-underline';
import { MessageBlock, usePulse } from '@/shared/ui/load-states';
import { SavedBanner } from '@/shared/ui/saved-banner';
import { StackTabBar } from '@/shared/ui/tab-bar';

import { useLabs, type Filter, type LabsState, type LabsView } from '../hooks/use-labs';
import { MarkerRow } from './marker-row';

const PAST_DOT = '#3A3B40';
const CARD_LINE = '#24252A';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'out', label: 'Out of range' },
  { id: 'all', label: 'All results' },
];

const openArea = (id: string) => router.push({ pathname: '/area/[id]', params: { id } });
const goBack = () => (router.canGoBack() ? router.back() : router.replace('/labs'));

type Ready = Extract<LabsState, { status: 'ready' }>;

export function LabsScreen() {
  const state = useLabs();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const saved = state.status === 'ready' ? state.savedLabel : undefined;
  return (
    <View style={[styles.screen, { backgroundColor: colors.surface, paddingTop: saved ? 0 : insets.top }]}>
      {saved !== undefined && state.status === 'ready' && <SavedBanner text={saved} onRetry={state.retry} />}
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.fg }]}>
          Labs
        </Text>
        <Body state={state} />
      </ScrollView>
    </View>
  );
}

type OnAnchor = (event: LayoutChangeEvent) => void;

// Pushed over an area, so it draws its own back header and tab bar.
export function LabsFocusScreen({ marker, from }: { marker: string; from?: string }) {
  const state = useLabs({ marker, from });
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [start, setStart] = useState<{ x: number; y: number }>();
  const saved = state.status === 'ready' ? state.savedLabel : undefined;
  const area = state.status === 'ready' ? state.focus?.from : null;
  const onAnchor: OnAnchor = ({ nativeEvent }) => {
    const { y } = nativeEvent.layout;
    setStart((first) => first ?? { x: 0, y });
  };
  return (
    <View style={[styles.screen, { backgroundColor: colors.surface, paddingTop: saved ? 0 : insets.top }]}>
      {saved !== undefined && state.status === 'ready' && <SavedBanner text={saved} onRetry={state.retry} />}
      <View style={[styles.header, { borderBottomColor: colors.line }]}>
        <PressFeedback accessibilityRole="button" accessibilityLabel={area ? `Back to ${area}` : 'Back'} onPress={goBack} style={styles.back}>
          <Svg width={20} height={20} viewBox="0 0 24 24">
            <Path d="m15 18-6-6 6-6" fill="none" stroke={colors.fg} strokeWidth={1.5} strokeLinecap="round" />
          </Svg>
        </PressFeedback>
        <Text style={[styles.eyebrow, { color: colors.muted }]}>{area ? `${area.toUpperCase()} / LABS` : 'LABS'}</Text>
      </View>
      {/* A prop, not scrollTo: Android runs commands before the pending mount, which clamps them to the skeleton. */}
      <ScrollView testID="labs-focus-list" contentOffset={start} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Body state={state} onAnchor={onAnchor} />
      </ScrollView>
      <StackTabBar current="labs" />
    </View>
  );
}

function Body({ state, onAnchor }: { state: LabsState; onAnchor?: OnAnchor }): ReactElement {
  switch (state.status) {
    case 'loading':
      return <Skeleton />;
    case 'empty':
      return (
        <View style={styles.message}>
          <MessageBlock text="No blood results yet" action="Refresh" onPress={state.retry} />
        </View>
      );
    case 'error':
      return (
        <View style={styles.message}>
          <MessageBlock text="Could not load your results" action="Try again" onPress={state.retry} />
        </View>
      );
    case 'ready':
      return <Results state={state} onAnchor={onAnchor} />;
  }
}

function Results({ state, onAnchor }: { state: Ready; onAnchor?: OnAnchor }) {
  const colors = useColors();
  const { data, openName, focus, toggle } = state;
  // The row above the focused one, so the list reads as continuing.
  const at = data.markers.findIndex((marker) => marker.name === focus?.name);
  const anchor = at < 0 ? undefined : data.markers[Math.max(at - 1, 0)].name;
  return (
    <View>
      {!focus && <Overview state={state} />}
      {data.markers.map((marker) => (
        <MarkerRow
          key={marker.name}
          marker={marker}
          open={marker.name === openName}
          onToggle={() => toggle(marker.name)}
          onArea={openArea}
          bleed={focus !== undefined}
          filled={marker.name === focus?.name}
          onLayout={marker.name === anchor ? onAnchor : undefined}
        />
      ))}
      <View style={styles.footer}>
        <Text style={[styles.shown, { color: colors.muted }]}>{data.footer}</Text>
        {/* Drawn as designed, with no action (Q3). */}
        <PressFeedback accessibilityRole="button" accessibilityLabel="Full report" style={styles.report}>
          <Text style={[styles.reportLabel, { color: colors.accent }]}>Full report</Text>
        </PressFeedback>
      </View>
      <NextDraw next={data.next} />
    </View>
  );
}

function Overview({ state }: { state: Ready }) {
  const colors = useColors();
  const { data, selectDraw, setFilter } = state;
  return (
    <>
      <Text style={[styles.panel, { color: colors.muted }]}>{data.panelLine}</Text>
      <DrawSelector draws={data.draws} onSelect={selectDraw} />
      <RangeStrip inRange={data.inRange} outOfRange={data.outOfRange} />
      <FilterTabs selected={data.filter} onSelect={setFilter} />
    </>
  );
}

// The static border stands in until the selected tab is measured, so a tab is never bare.
function FilterTabs({ selected, onSelect }: { selected: Filter; onSelect(id: Filter): void }) {
  const colors = useColors();
  const [boxes, setBoxes] = useState<Partial<Record<Filter, LayoutRectangle>>>({});
  const box = boxes[selected];
  return (
    <View accessibilityRole="tablist" accessibilityLabel="Filter" style={[styles.filters, { borderBottomColor: colors.line }]}>
      {FILTERS.map(({ id, label }) => {
        const on = selected === id;
        return (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: on }}
            onPress={() => onSelect(id)}
            onLayout={({ nativeEvent }) => {
              const { layout } = nativeEvent;
              setBoxes((current) => ({ ...current, [id]: layout }));
            }}
            style={[styles.filter, { borderBottomColor: on && !box ? colors.accent : 'transparent' }]}>
            <Text numberOfLines={1} style={[styles.filterLabel, { color: on ? colors.fg : colors.muted }]}>
              {label}
            </Text>
          </Pressable>
        );
      })}
      {box && <SlidingUnderline x={box.x} y={box.y + box.height - 2} width={box.width} color={colors.accent} />}
    </View>
  );
}

function DrawSelector({ draws, onSelect }: { draws: LabsView['draws']; onSelect(index: number): void }) {
  const colors = useColors();
  // The line runs from the first dot's column centre to the last one's.
  const end = `${50 / draws.length}%` as const;
  return (
    <View accessibilityRole="tablist" accessibilityLabel="Blood draw" style={styles.draws}>
      <View style={[styles.timeline, { left: end, right: end, backgroundColor: colors.lineStrong }]} />
      {draws.map((draw, i) => {
        const color = draw.selected ? colors.fg : draw.disabled ? colors.accent : colors.muted;
        const dot = draw.selected
          ? { backgroundColor: colors.fg, borderColor: colors.fg }
          : draw.disabled
            ? { backgroundColor: colors.surface, borderColor: colors.accent }
            : { backgroundColor: PAST_DOT, borderColor: PAST_DOT };
        return (
          <Pressable
            key={`${draw.top}-${draw.month}-${i}`}
            accessibilityRole="tab"
            accessibilityLabel={`${draw.month} ${draw.top}`}
            accessibilityState={{ selected: draw.selected, disabled: draw.disabled }}
            disabled={draw.disabled}
            onPress={() => onSelect(i)}
            style={styles.draw}>
            <Text style={[styles.drawText, { color }]}>{draw.top}</Text>
            <View style={[styles.dot, dot]} />
            <Text style={[styles.drawText, { color }]}>{draw.month}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function RangeStrip({ inRange, outOfRange }: { inRange: number; outOfRange: number }) {
  const colors = useColors();
  return (
    <View style={styles.range}>
      <View style={styles.strip}>
        {Array.from({ length: inRange + outOfRange }, (_, i) => {
          const out = i >= inRange;
          return (
            <View
              key={i}
              testID={out ? 'labs-strip-out' : 'labs-strip-in'}
              style={[styles.segment, { backgroundColor: out ? colors.crit : OPTIMAL_BAND }]}
            />
          );
        })}
      </View>
      <View style={styles.counts}>
        <Text style={[styles.mono, { color: StatusColors.excellent }]}>{`${inRange} IN RANGE`}</Text>
        <Text style={[styles.mono, { color: colors.crit }]}>{`${outOfRange} OUT OF RANGE`}</Text>
      </View>
    </View>
  );
}

function NextDraw({ next }: { next: LabsView['next'] }) {
  const colors = useColors();
  // Both buttons are drawn as designed, with no action (Q3).
  return (
    <View style={styles.card}>
      <Text style={[styles.nextHeading, { color: colors.accent }]}>{next.heading}</Text>
      <Text style={[styles.preparation, { color: colors.textSoft }]}>{next.preparation}</Text>
      <View style={styles.actions}>
        <PressFeedback
          accessibilityRole="button"
          accessibilityLabel="Reschedule"
          style={[styles.button, { backgroundColor: colors.accentLight, borderColor: colors.accentLight }]}>
          <Text style={[styles.primaryLabel, { color: colors.onAccent }]}>Reschedule</Text>
        </PressFeedback>
        <PressFeedback
          accessibilityRole="button"
          accessibilityLabel="Upload results"
          style={[styles.button, { borderColor: colors.lineStrong }]}>
          <Text style={[styles.secondaryLabel, { color: colors.fg }]}>Upload results</Text>
        </PressFeedback>
      </View>
    </View>
  );
}

function Skeleton() {
  const colors = useColors();
  const opacity = usePulse();
  const bar = [styles.bone, { backgroundColor: colors.surface2 }];
  return (
    <Animated.View testID="labs-loading" accessible accessibilityLabel="Loading your results" aria-busy style={{ opacity }}>
      <View style={[bar, { width: 250, height: 11, marginTop: 8 }]} />
      <View style={[bar, { height: 52, marginTop: 30 }]} />
      <View style={[bar, { height: 18, marginTop: 24 }]} />
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={[bar, { height: 70, marginTop: i === 0 ? 62 : 14 }]} />
      ))}
    </Animated.View>
  );
}

// Sizes from Labs.dc.html.
const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 22, paddingHorizontal: 20, paddingBottom: 28 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: 10, paddingHorizontal: 12, borderBottomWidth: 1 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1 },
  title: { fontFamily: Fonts.light, fontSize: 30, lineHeight: 38, letterSpacing: -0.3 },
  // MessageBlock brings its own side padding.
  message: { marginHorizontal: -20 },
  panel: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1, marginTop: 6 },
  draws: { flexDirection: 'row', marginTop: 24 },
  timeline: { position: 'absolute', top: 21, height: 1 },
  draw: { flex: 1, height: 64, alignItems: 'center', gap: 6 },
  drawText: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 0.66 },
  // The design's 1.5 px border is drawn as 1.
  dot: { width: 11, height: 11, borderRadius: 5.5, borderWidth: 1 },
  range: { marginTop: 18 },
  strip: { flexDirection: 'row', gap: 1.5, height: 18 },
  segment: { flex: 1 },
  counts: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  mono: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5 },
  filters: { flexDirection: 'row', gap: 22, marginTop: 22, borderBottomWidth: 1 },
  filter: { paddingTop: 12, paddingBottom: 10, borderBottomWidth: 2 },
  filterLabel: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 19 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, minHeight: 44 },
  shown: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16.5 },
  report: { height: 44, justifyContent: 'center' },
  reportLabel: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16.5 },
  card: { marginTop: 18, padding: 16, borderWidth: 1, borderColor: CARD_LINE, borderRadius: 8 },
  nextHeading: { fontFamily: Fonts.monoMedium, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1 },
  preparation: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 21, marginTop: 8 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  button: { flex: 1, height: 44, borderRadius: 6, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  primaryLabel: { fontFamily: Fonts.medium, fontSize: 14 },
  secondaryLabel: { fontFamily: Fonts.regular, fontSize: 14 },
  bone: { borderRadius: 3 },
});

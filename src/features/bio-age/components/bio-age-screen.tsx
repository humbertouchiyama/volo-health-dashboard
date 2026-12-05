import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Fonts, useColors } from '@/constants/theme';
import { CountUp } from '@/shared/motion/count-up';
import { PressFeedback } from '@/shared/motion/press-feedback';
import { AGE_COLOR, ageDelta, signedTenth } from '@/shared/scores/age-delta';
import { DISCLAIMER } from '@/shared/scores/disclaimer';
import { SavedBanner } from '@/shared/ui/saved-banner';
import { ScoreStateView } from '@/shared/ui/score-state-view';

import { useBioAge, type BioAgeState, type BioAgeView } from '../hooks/use-bio-age';
import { AgeRuler, AreaTrack, PaceChart } from './age-charts';

// Design-only colors from BioAge.dc.html.
const ROW_LINE = '#16171A';
const LEVER_BORDER = '#3A2F1E';
const FINE_PRINT = '#7A7C84';

// Back to the caller; Today when there is no history (u3 spec).
const goBack = () => (router.canGoBack() ? router.back() : router.dismissTo('/'));
const openArea = (id: string) => router.push({ pathname: '/area/[id]', params: { id } });
const oneDecimal = (value: number) => value.toFixed(1);

export function BioAgeScreen() {
  const state = useBioAge();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const saved = state.status === 'ready' ? state.savedLabel : undefined;

  return (
    <View testID="bio-age-root" style={[styles.screen, { backgroundColor: colors.surface, paddingTop: saved ? 0 : insets.top }]}>
      {saved !== undefined && state.status === 'ready' && <SavedBanner text={saved} onRetry={state.retry} />}
      <View style={styles.bar}>
        <PressFeedback accessibilityRole="button" accessibilityLabel="Back" onPress={goBack} style={styles.back}>
          <Svg width={20} height={20} viewBox="0 0 24 24">
            <Path d="m15 18-6-6 6-6" fill="none" stroke={colors.fg} strokeWidth={1.5} strokeLinecap="round" />
          </Svg>
        </PressFeedback>
        <Text style={[styles.eyebrow, { color: colors.muted }]}>VOLO™ AGE</Text>
      </View>
      <Body state={state} bottom={insets.bottom} />
    </View>
  );
}

function Body({ state, bottom }: { state: BioAgeState; bottom: number }) {
  switch (state.status) {
    case 'loading':
    case 'error':
    case 'empty':
      return <ScoreStateView state={state} />;
    case 'ready':
      return <Ready data={state.data} bottom={bottom} />;
  }
}

function Ready({ data, bottom }: { data: BioAgeView; bottom: number }) {
  const { years, chronologicalYears: age, pace, areas, lever } = data;
  return (
    <ScrollView
      testID="bio-age-ready"
      contentContainerStyle={[styles.content, { paddingBottom: 32 + bottom }]}
      showsVerticalScrollIndicator={false}>
      <Hero years={years} age={age} />
      <AgeRuler bio={years} age={age} />
      {pace && <Pace pace={pace} />}
      <Heading>BY AREA · VS YOUR AGE</Heading>
      {areas.map((area) => (
        <AreaRow key={area.id} area={area} age={age} />
      ))}
      <Lever lever={lever} />
      <Text style={styles.disclaimer}>{DISCLAIMER}</Text>
    </ScrollView>
  );
}

function Hero({ years, age }: { years: number; age: number }) {
  const colors = useColors();
  const diff = ageDelta(years, age);
  const compared = diff === 0 ? 'SAME AS YOUR AGE' : `${Math.abs(diff).toFixed(1)} YEARS ${diff > 0 ? 'OLDER' : 'YOUNGER'} THAN YOUR AGE`;
  const color = diff === 0 ? colors.muted : diff > 0 ? AGE_COLOR.older : AGE_COLOR.younger;
  return (
    <View style={styles.hero}>
      <View style={styles.yearsBox}>
        {/* Sizes the box, so the counting number never shifts its neighbour. */}
        <Text aria-hidden style={[styles.years, styles.sizer]}>
          {oneDecimal(years)}
        </Text>
        <CountUp
          testID="bio-age-years"
          value={years}
          format={oneDecimal}
          numberOfLines={1}
          style={[styles.years, styles.counter, { color: colors.fg }]}
        />
      </View>
      <View style={styles.heroSide}>
        <Text style={[styles.unit, { color: colors.textBody }]}>biological years</Text>
        <Text style={[styles.compared, { color }]}>{compared}</Text>
      </View>
    </View>
  );
}

function Pace({ pace }: { pace: NonNullable<BioAgeView['pace']> }) {
  const colors = useColors();
  const biology = ageDelta(pace.biologicalYears, 0);
  const color = biology === 0 ? colors.fg : biology > 0 ? AGE_COLOR.older : AGE_COLOR.younger;
  return (
    <>
      <Heading>{`PACE OF AGING · SINCE ${pace.sinceMonth}`}</Heading>
      <View style={styles.columns}>
        <View style={styles.column}>
          <Change label="CALENDAR" years={pace.calendarYears} color={colors.fg} />
        </View>
        <View style={[styles.column, styles.divided, { borderLeftColor: colors.line }]}>
          <Change label="YOUR BIOLOGY" years={pace.biologicalYears} color={color} />
        </View>
      </View>
      <PaceChart points={pace.points} />
    </>
  );
}

function Change({ label, years, color }: { label: string; years: number; color: string }) {
  const colors = useColors();
  return (
    <>
      <Text style={[styles.small, { color: colors.muted }]}>{label}</Text>
      <Text style={[styles.changeValue, { color }]}>
        {`${signedTenth(years)} `}
        <Text style={[styles.yrs, { color: colors.muted }]}>yrs</Text>
      </Text>
    </>
  );
}

function Heading({ children }: { children: string }) {
  const colors = useColors();
  return (
    <Text accessibilityRole="header" style={[styles.heading, { color: colors.muted, borderBottomColor: colors.line }]}>
      {children}
    </Text>
  );
}

function AreaRow({ area, age }: { area: BioAgeView['areas'][number]; age: number }) {
  const colors = useColors();
  const diff = ageDelta(area.bioAge, age);
  const value = area.bioAge.toFixed(1);
  const compared = diff === 0 ? 'same as your age' : `${Math.abs(diff).toFixed(1)} years ${diff > 0 ? 'older' : 'younger'}`;
  return (
    <PressFeedback
      accessibilityRole="button"
      accessibilityLabel={`${area.name}, VOLO Age ${value}, ${compared}`}
      onPress={() => openArea(area.id)}
      style={styles.row}>
      <Text style={[styles.name, { color: colors.fg }]}>{area.name}</Text>
      <AreaTrack bioAge={area.bioAge} age={age} />
      <View style={styles.values}>
        <Text style={[styles.value, { color: colors.fg }]}>{value}</Text>
        <Text style={[styles.small, { color: diff === 0 ? colors.muted : diff > 0 ? AGE_COLOR.older : AGE_COLOR.younger }]}>{signedTenth(diff)}</Text>
      </View>
    </PressFeedback>
  );
}

function Lever({ lever }: { lever: BioAgeView['lever'] }) {
  const colors = useColors();
  return (
    <PressFeedback
      accessibilityRole="button"
      onPress={() => openArea(lever.areaId)}
      style={styles.lever}>
      <Text style={styles.leverTitle}>BIGGEST OPPORTUNITY</Text>
      <Text style={[styles.leverText, { color: colors.textSoft }]}>{lever.text}</Text>
    </PressFeedback>
  );
}

// Sizes from BioAge.dc.html.
const styles = StyleSheet.create({
  screen: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: 10, paddingHorizontal: 12 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1 },
  content: { paddingTop: 12, paddingHorizontal: 20 },
  hero: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  yearsBox: { marginLeft: 1.5, marginRight: -1.5 },
  years: { fontFamily: Fonts.extraLight, fontSize: 92, lineHeight: 83, letterSpacing: -3.68 },
  sizer: { opacity: 0 },
  // Extra room on the right for wider digits mid-count.
  counter: { position: 'absolute', top: 0, left: 0, right: -24 },
  heroSide: { flex: 1, paddingBottom: 8 },
  unit: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 19 },
  compared: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, marginTop: 4 },
  heading: {
    fontFamily: Fonts.monoMedium,
    fontSize: 11,
    lineHeight: 14.5,
    letterSpacing: 1.1,
    marginTop: 26,
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  columns: { flexDirection: 'row', paddingTop: 14, paddingBottom: 4 },
  column: { width: '50%' },
  divided: { paddingLeft: 14, borderLeftWidth: 1 },
  small: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5 },
  changeValue: { fontFamily: Fonts.light, fontSize: 26, lineHeight: 32.5, marginTop: 1 },
  yrs: { fontFamily: Fonts.light, fontSize: 13 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    borderBottomWidth: 1,
    borderBottomColor: ROW_LINE,
    boxSizing: 'content-box',
  },
  name: { width: 92, fontFamily: Fonts.regular, fontSize: 14, lineHeight: 17.5 },
  values: { width: 70, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'baseline', gap: 7 },
  value: { fontFamily: Fonts.light, fontSize: 16, lineHeight: 20, fontVariant: ['tabular-nums'] },
  lever: { marginTop: 22, padding: 16, borderWidth: 1, borderColor: LEVER_BORDER, borderRadius: 8 },
  leverTitle: { fontFamily: Fonts.monoMedium, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1, color: AGE_COLOR.older },
  leverText: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 22.5, marginTop: 8 },
  disclaimer: { fontFamily: Fonts.regular, fontSize: 12, lineHeight: 18, color: FINE_PRINT, marginTop: 18 },
});

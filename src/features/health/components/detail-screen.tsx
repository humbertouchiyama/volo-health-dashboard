import { router } from 'expo-router';
import type { ReactElement, ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Spacing, useColors } from '@/constants/theme';

import { useDetail, useRefreshDetail, type DetailData, type DetailMetric, type DetailState } from '../hooks/use-detail';
import { weekday } from '../data/local-date';
import type { HeartRateSample, SleepSession, SleepStage, StepsDay } from '../types';
import { HeartRateChart, StepsChart } from './charts';
import { NotReadyView } from './state-view';
import { elapsed, formatCount, formatDuration, formatTime, StageBar, STEP_GOAL } from './summary-cards';

const TITLES: Record<DetailMetric, string> = { steps: 'Steps', 'heart-rate': 'Heart rate', sleep: 'Sleep' };

type Figure = { value: string; label: string };

export function DetailScreen({ metric }: { metric: DetailMetric }) {
  const colors = useColors();
  const state = useDetail(metric);
  const refresh = useRefreshDetail(metric);

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.surface }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={goBack}
          style={[styles.back, { backgroundColor: colors.surface2 }]}>
          <Text style={[styles.backText, { color: colors.fg }]}>← Back</Text>
        </Pressable>
        <View>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.fg }]}>
            {TITLES[metric]}
          </Text>
          {state.status === 'ready' && (
            <Text style={[styles.subtitle, { color: colors.muted }]}>{subtitle(state.data)}</Text>
          )}
        </View>
        <DetailBody state={state} refresh={refresh} />
      </ScrollView>
    </SafeAreaView>
  );
}

// A deep link has no screen to go back to.
function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

function DetailBody({ state, refresh }: { state: DetailState; refresh: () => void }): ReactElement {
  if (state.status !== 'ready') return <NotReadyView state={state} refresh={refresh} />;
  const { data } = state;
  switch (data.metric) {
    case 'steps':
      return <StepsDetail days={data.days} today={data.today} />;
    case 'heart-rate':
      return <HeartRateDetail samples={data.samples} />;
    case 'sleep':
      return <SleepDetail session={data.session} />;
  }
}

function subtitle(data: DetailData): string {
  switch (data.metric) {
    case 'steps':
      return 'Last 7 days';
    case 'heart-rate':
      return `Today, ${data.samples.length} ${data.samples.length === 1 ? 'sample' : 'samples'}`;
    case 'sleep':
      return `Last night, ${formatDuration(data.session)}`;
  }
}

function StepsDetail({ days, today }: { days: StepsDay[]; today: string }) {
  const average = Math.round(days.reduce((total, day) => total + day.count, 0) / days.length);
  // Days are oldest first, so >= gives a tie to the most recent.
  const best = days.reduce((top, day) => (day.count >= top.count ? day : top));
  const overGoal = days.filter((day) => day.count > STEP_GOAL).length;

  return (
    <>
      <Panel>
        <StepsChart days={days} today={today} />
      </Panel>
      <Figures
        figures={[
          { value: formatCount(average), label: 'Daily average' },
          { value: formatCount(best.count), label: `Best day, ${weekday(best.date)}` },
          { value: `${overGoal} of ${days.length}`, label: 'Days over goal' },
        ]}
      />
    </>
  );
}

function HeartRateDetail({ samples }: { samples: HeartRateSample[] }) {
  const values = samples.map((sample) => sample.bpm);
  const average = Math.round(values.reduce((a, b) => a + b) / values.length);

  return (
    <>
      <Panel>
        <HeartRateChart samples={samples} />
      </Panel>
      <Figures
        figures={[
          { value: String(values.reduce((a, b) => Math.min(a, b))), label: 'Lowest bpm' },
          { value: String(average), label: 'Average bpm' },
          { value: String(values.reduce((a, b) => Math.max(a, b))), label: 'Highest bpm' },
        ]}
      />
    </>
  );
}

function SleepDetail({ session }: { session: SleepSession }) {
  const colors = useColors();
  const total = session.stages.reduce((sum, stage) => sum + elapsed(stage), 0);
  const percent = (kind: SleepStage['kind']) => {
    if (total === 0) return '–';
    const own = session.stages.filter((stage) => stage.kind === kind).reduce((sum, stage) => sum + elapsed(stage), 0);
    return `${Math.round((own / total) * 100)}%`;
  };

  return (
    <>
      <Panel>
        <StageBar stages={session.stages} height={14} />
        <Text style={[styles.times, { color: colors.muted }]}>
          {`${formatTime(session.start)} to ${formatTime(session.end)}`}
        </Text>
      </Panel>
      <Figures
        figures={[
          { value: percent('deep'), label: 'Deep' },
          { value: percent('light'), label: 'Light' },
          { value: percent('rem'), label: 'REM' },
        ]}
      />
    </>
  );
}

function Panel({ children }: { children: ReactNode }) {
  const colors = useColors();
  return <View style={[styles.panel, { backgroundColor: colors.surface2, borderColor: colors.line }]}>{children}</View>;
}

function Figures({ figures }: { figures: Figure[] }) {
  const colors = useColors();
  return (
    <View style={styles.figures}>
      {figures.map(({ value, label }) => (
        <View
          key={label}
          testID={`figure-${label}`}
          style={[styles.figure, { backgroundColor: colors.surface2, borderColor: colors.line }]}>
          <Text style={[styles.value, { color: colors.fg }]}>{value}</Text>
          <Text style={[styles.label, { color: colors.muted }]}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { flexGrow: 1, gap: 14, paddingHorizontal: Spacing.three, paddingTop: 20, paddingBottom: 12 },
  back: { alignSelf: 'flex-start', borderRadius: Spacing.two, paddingVertical: 6, paddingHorizontal: 10 },
  backText: { fontSize: 13, fontWeight: '500' },
  title: { fontSize: 24, fontWeight: '700' },
  subtitle: { fontSize: 13, marginTop: Spacing.half },
  panel: { borderWidth: 1, borderRadius: 12, padding: 14 },
  times: { fontSize: 12, marginTop: 6 },
  figures: { flexDirection: 'row', gap: Spacing.two },
  figure: { flex: 1, borderWidth: 1, borderRadius: 10, padding: 10 },
  value: { fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  label: { fontSize: 11 },
});

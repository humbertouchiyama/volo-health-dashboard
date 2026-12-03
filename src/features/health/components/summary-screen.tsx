import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Spacing, useColors } from '@/constants/theme';

import type { DetailMetric } from '../hooks/use-detail';
import { useRefreshSummary, useSummary, type SummaryState } from '../hooks/use-summary';
import { NotReadyView } from './state-view';
import { formatDate, SummaryCards } from './summary-cards';

export function SummaryScreen() {
  const colors = useColors();
  const state = useSummary();
  const refresh = useRefreshSummary();

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.surface }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.fg }]}>
            Today
          </Text>
          {state.status === 'ready' && (
            <Text style={[styles.date, { color: colors.muted }]}>{formatDate(state.data.date)}</Text>
          )}
        </View>
        <SummaryBody state={state} refresh={refresh} />
      </ScrollView>
    </SafeAreaView>
  );
}

function openDetail(metric: DetailMetric) {
  router.push({ pathname: '/detail/[metric]', params: { metric } });
}

function SummaryBody({ state, refresh }: { state: SummaryState; refresh: () => void }) {
  if (state.status !== 'ready') return <NotReadyView state={state} refresh={refresh} />;
  return <SummaryCards data={state.data} onOpen={openDetail} />;
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { flexGrow: 1, gap: 14, paddingHorizontal: Spacing.three, paddingTop: 20, paddingBottom: 12 },
  title: { fontSize: 24, fontWeight: '700' },
  date: { fontSize: 13, marginTop: Spacing.half },
});

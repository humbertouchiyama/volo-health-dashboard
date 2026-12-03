import type { ReactElement } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Spacing, useColors } from '@/constants/theme';

import { useRefreshSummary, useSummary, type SummaryState } from '../hooks/use-summary';
import { LoadingSkeleton, StateView } from './state-view';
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

// The explicit return type makes tsc fail on an unhandled status.
function SummaryBody({ state, refresh }: { state: SummaryState; refresh: () => void }): ReactElement {
  switch (state.status) {
    case 'loading':
      return <LoadingSkeleton />;
    case 'empty':
      return (
        <StateView
          icon="0"
          title="No health records yet"
          body="Health Connect has no steps, heart rate or sleep to show. Add data there, then refresh."
          buttonLabel="Refresh"
          onPress={refresh}
        />
      );
    case 'error':
      return (
        <StateView
          icon="!"
          tone="crit"
          title="Could not read Health Connect"
          body={state.message}
          buttonLabel="Try again"
          onPress={state.retry}
        />
      );
    case 'permissionDenied':
      return (
        <StateView
          icon="●"
          title="Allow access to see your data"
          body="This app reads steps, heart rate and sleep. It never changes them."
          buttonLabel="Allow access"
          onPress={state.request}
          secondary={state.openSettings && { label: 'Open Health Connect settings', onPress: state.openSettings }}
        />
      );
    case 'ready':
      return <SummaryCards data={state.data} />;
  }
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { flexGrow: 1, gap: 14, paddingHorizontal: Spacing.three, paddingTop: 20, paddingBottom: 12 },
  title: { fontSize: 24, fontWeight: '700' },
  date: { fontSize: 13, marginTop: Spacing.half },
});

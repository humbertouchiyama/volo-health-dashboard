import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Spacing, useColors } from '@/constants/theme';

import { useHistory, type HistoryRow, type HistoryState } from '../hooks/use-history';
import { NotReadyView } from './state-view';
import { formatCount } from './summary-cards';

export function HistoryScreen() {
  const colors = useColors();
  const state = useHistory();

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.surface }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.fg }]}>
            History
          </Text>
          {state.status === 'ready' && (
            <Text style={[styles.subtitle, { color: colors.muted }]}>Steps, last 7 days</Text>
          )}
        </View>
        <HistoryBody state={state} />
      </ScrollView>
    </SafeAreaView>
  );
}

function openSteps() {
  router.push({ pathname: '/detail/[metric]', params: { metric: 'steps' } });
}

// The explicit return type makes tsc fail on an unhandled status.
function HistoryBody({ state }: { state: HistoryState }): ReactElement {
  switch (state.status) {
    case 'ready':
      return (
        <View style={styles.list}>
          {state.data.map((row) => (
            <Row key={row.date} row={row} />
          ))}
        </View>
      );
    case 'loading':
    case 'empty':
    case 'error':
    case 'permissionDenied':
      // Only the empty view calls refresh.
      return (
        <NotReadyView
          state={state}
          refresh={() => state.status === 'empty' && state.refresh()}
          emptyBody="Health Connect has no steps for the last 7 days. Add data there, then refresh."
        />
      );
  }
}

function Row({ row }: { row: HistoryRow }) {
  const colors = useColors();
  const count = formatCount(row.count);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${row.dayLabel}, ${row.dateLabel}, ${count} steps`}
      onPress={openSteps}
      style={[styles.row, { backgroundColor: colors.surface2, borderColor: colors.line }]}>
      <View style={styles.day}>
        <Text style={[styles.dayName, { color: colors.fg }]}>{row.dayLabel}</Text>
        <Text style={[styles.date, { color: colors.muted }]}>{row.dateLabel}</Text>
      </View>
      <View style={[styles.track, { backgroundColor: colors.line }]}>
        <View
          testID={`history-bar-${row.date}`}
          style={[styles.fill, { width: `${row.percent}%`, backgroundColor: colors.accent }]}
        />
      </View>
      <Text style={[styles.count, { color: colors.fg }]}>{count}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { flexGrow: 1, gap: 14, paddingHorizontal: Spacing.three, paddingTop: 20, paddingBottom: 12 },
  title: { fontSize: 24, fontWeight: '700' },
  subtitle: { fontSize: 13, marginTop: Spacing.half },
  list: { gap: Spacing.two },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 12,
  },
  day: { width: 64 },
  dayName: { fontSize: 14, fontWeight: '600' },
  date: { fontSize: 12 },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: '100%' },
  count: { width: 54, textAlign: 'right', fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
});

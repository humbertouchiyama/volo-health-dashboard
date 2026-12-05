import { Pressable, ScrollView, StyleSheet, Text, View, type DimensionValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts, StatusColors, useColors } from '@/constants/theme';
import type { HistoryType } from '@/shared/health/types';

import { useImport, type ImportRow } from '../hooks/use-connect';
import { StepHeader } from './step-header';

// A read reports no progress, so these widths are indicative (design values).
const READING_WIDTH: Partial<Record<HistoryType, DimensionValue>> = { heartRate: '64%', sleep: '30%' };

export function ImportingScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { os, rows, leave } = useImport();
  const ios = os === 'ios';
  const label = ios ? 'Explore while it finishes' : 'Continue in background';

  return (
    <View style={[styles.screen, { backgroundColor: colors.surface }]}>
      <StepHeader step={3} onSkip={() => leave('/activity')} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}>
        <Text style={[styles.step, { color: colors.muted }]}>STEP 3 OF 4 · IMPORTING</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.fg }]}>
          Reading your history
        </Text>
        <Text style={[styles.body, { color: colors.textBody }]}>
          {ios
            ? 'This runs on your iPhone. Keep Volo open to finish faster; anything left continues next time you open the app.'
            : "This runs on your phone. You can leave this screen; we'll finish in the background."}
        </Text>
        <View style={[styles.list, { borderTopColor: colors.line }]}>
          {rows.map((row) => (
            <Row key={row.id} row={row} />
          ))}
        </View>
        <View style={styles.spacer} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={() => leave('/')}
          style={({ pressed }) => [styles.button, { borderColor: colors.lineStrong }, pressed && styles.dim]}>
          <Text style={[styles.buttonLabel, { color: colors.fg }]}>{label}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function Row({ row }: { row: ImportRow }) {
  const colors = useColors();
  const found = row.status === 'found';
  const status = row.status === 'queued' ? 'QUEUED' : row.status === 'reading' ? 'READING…' : row.summary;
  const width: DimensionValue = found ? '100%' : row.status === 'reading' ? (READING_WIDTH[row.id] ?? '50%') : '0%';
  return (
    <View testID={`import-${row.id}`} style={[styles.row, { borderBottomColor: colors.line }]}>
      <View style={styles.rowText}>
        <Text style={[styles.label, { color: colors.fg }]}>{row.label}</Text>
        <Text style={[styles.status, { color: found ? StatusColors.excellent : colors.muted }]}>{status}</Text>
      </View>
      <View style={[styles.track, { backgroundColor: colors.line }]}>
        <View testID={`bar-${row.id}`} style={[styles.fill, { width, backgroundColor: found ? StatusColors.excellent : colors.accent }]} />
      </View>
    </View>
  );
}

// Sizes from the isImport block of Connect.dc.html.
const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, paddingTop: 24, paddingHorizontal: 20 },
  step: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1 },
  title: { fontFamily: Fonts.light, fontSize: 28, lineHeight: 33.5, marginTop: 10 },
  body: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 21, marginTop: 10 },
  list: { marginTop: 22, borderTopWidth: 1 },
  row: { paddingVertical: 14, borderBottomWidth: 1 },
  rowText: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  label: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 18 },
  status: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5 },
  track: { height: 2, marginTop: 10 },
  fill: { height: 2 },
  spacer: { flex: 1, minHeight: 24 },
  button: { height: 52, borderRadius: 6, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontFamily: Fonts.regular, fontSize: 15 },
  dim: { opacity: 0.6 },
});

import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts, StatusColors, useColors } from '@/constants/theme';
import { sourceName } from '@/shared/health-blocked/blocked-view';

import { useDone, type DoneTile, type PastCard } from '../hooks/use-connect';
import { StepHeader } from './step-header';

export function DoneScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const done = useDone();

  if (done.status === 'checking') return <View style={[styles.screen, { backgroundColor: colors.surface }]} />;

  return (
    <View style={[styles.screen, { backgroundColor: colors.surface }]}>
      <StepHeader step={4} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}>
        <Text style={[styles.step, { color: StatusColors.excellent }]}>STEP 4 OF 4 · CONNECTED</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.fg }]}>
          {`${sourceName(done.os)} is connected`}
        </Text>
        <View style={[styles.grid, { borderTopColor: colors.line }]}>
          {done.tiles.map((tile) => (
            <Tile key={tile.id} tile={tile} />
          ))}
        </View>
        {done.past !== 'hidden' && <PastDataCard past={done.past} month={done.pastMonth} onAllow={done.allowPastData} />}
        <Text style={[styles.insight, { color: colors.textSoft }]}>{done.insight}</Text>
        <View style={styles.spacer} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="See my plan"
          onPress={done.finish}
          style={({ pressed }) => [styles.button, { backgroundColor: colors.accentLight }, pressed && styles.dim]}>
          <Text style={[styles.buttonLabel, { color: colors.onAccent }]}>See my plan</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function Tile({ tile }: { tile: DoneTile }) {
  const colors = useColors();
  return (
    <View testID={`done-${tile.id}`} style={[styles.cell, { borderBottomColor: colors.line }]}>
      <Text style={[styles.cellLabel, { color: colors.muted }]}>{tile.label}</Text>
      <View style={styles.valueRow}>
        {tile.status === 'missing' ? (
          <Text style={[styles.unit, { color: colors.muted }]}>{tile.text}</Text>
        ) : (
          <>
            <Text style={[styles.value, { color: colors.fg }]}>{tile.status === 'found' ? String(tile.value) : '…'}</Text>
            {tile.status === 'found' && tile.unit && <Text style={[styles.unit, { color: colors.muted }]}>{tile.unit}</Text>}
          </>
        )}
      </View>
    </View>
  );
}

function PastDataCard({ past, month, onAllow }: { past: Exclude<PastCard, 'hidden'>; month: string | null; onAllow(): void }) {
  const colors = useColors();
  const requesting = past === 'requesting';
  return (
    <View style={[styles.card, { borderColor: colors.lineStrong }]}>
      <Text style={[styles.cardTitle, { color: colors.fg }]}>Bring in older history</Text>
      <Text style={[styles.cardBody, { color: colors.textBody }]}>
        {`Health Connect shares the last 30 days unless you allow past data.${month ? ` Your earlier tests go back to ${month}.` : ''}`}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Allow past data"
        accessibilityState={{ disabled: requesting }}
        disabled={requesting}
        onPress={onAllow}
        style={({ pressed }) => [styles.allow, { borderColor: colors.accent }, (pressed || requesting) && styles.dim]}>
        <Text style={[styles.allowLabel, { color: colors.accent }]}>Allow past data</Text>
      </Pressable>
      {past === 'failed' && (
        <Text style={[styles.failure, { color: colors.warn }]}>{"Couldn't open Health Connect. Try again."}</Text>
      )}
    </View>
  );
}

// Sizes from the isDone block of Connect.dc.html.
const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, paddingTop: 24, paddingHorizontal: 20 },
  step: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1 },
  title: { fontFamily: Fonts.light, fontSize: 28, lineHeight: 33.5, marginTop: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 22, borderTopWidth: 1 },
  cell: { width: '50%', paddingVertical: 16, borderBottomWidth: 1 },
  cellLabel: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 0.88 },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4, height: 33, marginTop: 4 },
  value: { fontFamily: Fonts.light, fontSize: 26, lineHeight: 33 },
  unit: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16.5 },
  card: { marginTop: 18, padding: 14, borderWidth: 1, borderRadius: 8 },
  cardTitle: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 17.5 },
  cardBody: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 19.5, marginTop: 4 },
  allow: { alignSelf: 'flex-start', height: 40, marginTop: 10, paddingHorizontal: 14, borderRadius: 6, borderWidth: 1, justifyContent: 'center' },
  allowLabel: { fontFamily: Fonts.medium, fontSize: 13 },
  failure: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 19.5, marginTop: 8 },
  insight: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 21, marginTop: 18 },
  spacer: { flex: 1, minHeight: 24 },
  button: { height: 52, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontFamily: Fonts.medium, fontSize: 16 },
  dim: { opacity: 0.6 },
});

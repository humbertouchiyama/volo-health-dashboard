import { StyleSheet, Text, View } from 'react-native';

import { Fonts, useColors } from '@/constants/theme';
import { STATUS_COLOR } from '@/shared/scores/score-status';

import type { ActivityView } from '../hooks/use-activity';

type Row = NonNullable<ActivityView['plan']>[number];

// Row line and filled day from Move.dc.html.
const ROW_LINE = '#16171A';

export function WeekPlan({ letters, rows }: { letters: string[]; rows: ActivityView['plan'] }) {
  const colors = useColors();
  return (
    <View style={styles.block}>
      <View style={[styles.header, { borderBottomColor: colors.line }]}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.muted }]}>
          {"THIS WEEK'S PLAN"}
        </Text>
        {rows && (
          <View style={styles.letters} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {letters.map((letter, i) => (
              <Text key={i} style={[styles.letter, { color: colors.muted }]}>
                {letter}
              </Text>
            ))}
          </View>
        )}
      </View>
      {rows ? (
        <>
          {rows.map((row) => (
            <PlanRow key={row.id} row={row} />
          ))}
          <Text style={[styles.note, { color: colors.muted }]}>Filled squares are days with a session.</Text>
        </>
      ) : (
        <Text style={[styles.unavailable, { color: colors.muted }]}>Plan unavailable right now</Text>
      )}
    </View>
  );
}

function PlanRow({ row }: { row: Row }) {
  const colors = useColors();
  const tone = row.tone === 'muted' ? colors.muted : STATUS_COLOR[row.tone];
  const days = row.filled.filter(Boolean).length;
  return (
    <View
      accessible
      accessibilityLabel={`${row.name}, ${row.hint}, ${row.done === '—' ? 'no data' : `${row.done} of ${row.goal}, ${days} active ${days === 1 ? 'day' : 'days'}`}, ${row.forLabel.toLowerCase()}`}
      style={styles.row}>
      <View style={styles.names}>
        <Text style={[styles.name, { color: colors.fg }]}>{row.name}</Text>
        <Text style={[styles.hint, { color: colors.muted }]}>{row.hint}</Text>
        <Text style={[styles.for, { color: tone }]}>{row.forLabel}</Text>
      </View>
      <View style={styles.days}>
        {row.filled.map((filled, i) => (
          <View
            key={i}
            testID={filled ? 'plan-day-filled' : 'plan-day'}
            style={[
              styles.day,
              { backgroundColor: filled ? colors.fg : colors.line },
              // The last square is today.
              i === row.filled.length - 1 && { boxShadow: `0 0 0 1px ${colors.muted}` },
            ]}
          />
        ))}
      </View>
      <View style={styles.total}>
        <Text style={[styles.done, { color: colors.fg }]}>{row.done}</Text>
        <Text style={[styles.goal, { color: colors.muted }]}>{`/ ${row.goal}`}</Text>
      </View>
    </View>
  );
}

// Sizes from Move.dc.html.
const styles = StyleSheet.create({
  block: { marginTop: 26 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingBottom: 8.5, borderBottomWidth: 1 },
  heading: { fontFamily: Fonts.monoMedium, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1 },
  letters: { flexDirection: 'row', gap: 4, marginRight: 96 },
  letter: { width: 12, textAlign: 'center', fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5 },
  unavailable: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 19, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: ROW_LINE },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: ROW_LINE },
  names: { flex: 1, minWidth: 0 },
  name: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 18.5 },
  hint: { fontFamily: Fonts.regular, fontSize: 12, lineHeight: 15, marginTop: 2 },
  for: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 0.66, marginTop: 4 },
  days: { flexDirection: 'row', gap: 4 },
  day: { width: 12, height: 12, borderRadius: 2 },
  total: { width: 84, alignItems: 'flex-end' },
  done: { fontFamily: Fonts.light, fontSize: 17, lineHeight: 21.5, fontVariant: ['tabular-nums'] },
  goal: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, fontVariant: ['tabular-nums'] },
  note: { fontFamily: Fonts.regular, fontSize: 12, lineHeight: 15, marginTop: 10 },
});

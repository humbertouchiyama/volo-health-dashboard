import { StyleSheet, Text, View } from 'react-native';

import { Fonts, useColors } from '@/constants/theme';
import { PressFeedback } from '@/shared/motion/press-feedback';
import { STATUS_COLOR } from '@/shared/scores/score-status';

import type { ActivityView } from '../hooks/use-activity';

// Row line from Move.dc.html.
const ROW_LINE = '#16171A';

export function SessionList({ rows }: { rows: ActivityView['sessions'] }) {
  const colors = useColors();
  return (
    <View style={styles.block}>
      <View style={[styles.header, { borderBottomColor: colors.line }]}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.muted }]}>
          SESSIONS
        </Text>
        {/* Drawn as designed, with no action (Q3). */}
        <PressFeedback accessibilityRole="button" accessibilityLabel="Log a session" style={styles.log}>
          <Text style={[styles.logLabel, { color: colors.accent }]}>Log a session</Text>
        </PressFeedback>
      </View>
      {rows.length === 0 && <Text style={[styles.empty, { color: colors.muted }]}>No sessions in the last 7 days</Text>}
      {rows.map((row) => {
        const tone = row.tone === 'muted' ? colors.textBody : STATUS_COLOR[row.tone];
        return (
          <View key={row.id} style={styles.row}>
            <Text style={[styles.day, { color: colors.muted }]}>{row.day}</Text>
            <View style={styles.details}>
              <Text style={[styles.name, { color: colors.fg }]}>{row.name}</Text>
              <Text style={[styles.meta, { color: colors.muted }]}>{row.meta}</Text>
            </View>
            {row.tag !== null && <Text style={[styles.tag, { color: tone, borderColor: tone }]}>{row.tag}</Text>}
          </View>
        );
      })}
    </View>
  );
}

// Sizes from Move.dc.html.
const styles = StyleSheet.create({
  block: { marginTop: 26 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingBottom: 8, borderBottomWidth: 1 },
  heading: { fontFamily: Fonts.monoMedium, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1 },
  log: { minHeight: 44, marginVertical: -12, justifyContent: 'center' },
  logLabel: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16.5 },
  empty: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 19, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: ROW_LINE },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: ROW_LINE },
  day: { width: 36, fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5 },
  details: { flex: 1, minWidth: 0 },
  name: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 19 },
  meta: { fontFamily: Fonts.regular, fontSize: 12, lineHeight: 15, marginTop: 2 },
  tag: { fontFamily: Fonts.monoMedium, fontSize: 11, lineHeight: 14.5, borderWidth: 1, borderRadius: 3, paddingVertical: 2, paddingHorizontal: 5 },
});

import { StyleSheet, Text, View } from 'react-native';

import { Fonts, useColors } from '@/constants/theme';
import type { LabsReport } from '@/shared/labs/types';
import { PressFeedback } from '@/shared/motion/press-feedback';

import { introDate } from './format';

// 'button' is the ready header, 44 dp tall; the state screens draw the bare 34 dp ring.
export function TodayHeader({ initials, button = false }: { initials?: string; button?: boolean }) {
  const colors = useColors();
  const ring = (
    <View style={[styles.ring, { borderColor: colors.lineStrong }]}>
      <Text style={[styles.initials, { color: colors.fg, fontFamily: button ? Fonts.medium : Fonts.regular }]}>{initials}</Text>
    </View>
  );
  return (
    <View style={styles.header}>
      <View accessible accessibilityRole="header" accessibilityLabel="VOLO" style={styles.wordmark}>
        <Text style={[styles.volo, { color: colors.fg }]}>VOLO</Text>
        <Text style={[styles.mark, { color: colors.fg }]}>™</Text>
      </View>
      {button ? (
        // Drawn as designed, with no action (Q3).
        <PressFeedback accessibilityRole="button" accessibilityLabel="Profile and settings" style={styles.target}>
          {ring}
        </PressFeedback>
      ) : (
        ring
      )}
    </View>
  );
}

export function TodayIntro({ date, report }: { date: string; report: LabsReport }) {
  const colors = useColors();
  return (
    <View>
      <Text style={[styles.date, { color: colors.muted }]}>{introDate(date, report.tests[report.tests.length - 1].drawnOn)}</Text>
      <Text style={[styles.headline, styles.greeting, { color: colors.fg }]}>{`Welcome back, ${report.profile.firstName}.`}</Text>
      <Text style={[styles.headline, { color: colors.muted }]}>{report.summary.headline}</Text>
    </View>
  );
}

// Sizes from Today.dc.html.
const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 10,
  },
  wordmark: { flexDirection: 'row', alignItems: 'flex-start' },
  volo: { fontFamily: Fonts.semiBold, fontSize: 19, lineHeight: 24, letterSpacing: 0.76 },
  mark: { fontFamily: Fonts.semiBold, fontSize: 9, lineHeight: 12, marginLeft: 1 },
  target: { width: 44, height: 44, marginRight: -8, alignItems: 'center', justifyContent: 'center' },
  ring: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 12, lineHeight: 15 },
  date: { fontFamily: Fonts.monoMedium, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1, textTransform: 'uppercase' },
  headline: { fontFamily: Fonts.light, fontSize: 26, lineHeight: 31, letterSpacing: -0.26 },
  greeting: { marginTop: 6 },
});

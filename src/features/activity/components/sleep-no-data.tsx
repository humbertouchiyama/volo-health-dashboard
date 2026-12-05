import { useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Rect, Text as SvgText } from 'react-native-svg';

import { Fonts, useColors } from '@/constants/theme';
import { PressFeedback } from '@/shared/motion/press-feedback';

// Geometry and drawing colour from StateHealth.dc.html; the viewBox is 350 wide.
const WIDTH = 350;
const HEIGHT = 140;
const BAR = 22;
const GAP = (WIDTH - 7 * BAR) / 6;
const barX = (i: number) => i * (BAR + GAP);
const GHOST = '#24252A';

const COPY = {
  android: {
    hint: 'Your phone counts steps on its own. Sleep needs a watch or ring that shares data with Health Connect.',
    devices: 'Any watch or ring whose app writes sleep to Health Connect works. Look for a Health Connect sharing setting in that app.',
  },
  ios: {
    hint: 'Your iPhone counts steps on its own. Sleep needs an Apple Watch or another tracker that writes to Apple Health.',
    devices: 'An Apple Watch, or any tracker whose app writes sleep to Apple Health, works. Look for an Apple Health sharing setting in that app.',
  },
};

export function SleepNoData({ letters, os, detail }: { letters: string[]; os: string; detail: string }) {
  const colors = useColors();
  const width = useWindowDimensions().width - 40;
  const [open, setOpen] = useState(false);
  const copy = os === 'ios' ? COPY.ios : COPY.android;
  const text = { fill: colors.muted, fontFamily: Fonts.mono, fontSize: 11, textAnchor: 'middle' as const };
  return (
    <View>
      <Text style={[styles.kicker, { color: colors.muted }]}>SLEEP · LAST 7 NIGHTS</Text>
      <Text style={[styles.big, { color: colors.muted }]}>No data</Text>
      <Svg
        width={width}
        height={(width * HEIGHT) / WIDTH}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        accessible
        accessibilityRole="image"
        accessibilityLabel="No sleep data recorded in the last 7 nights"
        style={styles.chart}>
        {letters.map((_, i) => (
          <Rect key={i} testID="ghost-bar" x={barX(i)} y={30} width={BAR} height={90} rx={1.5} fill="none" stroke={GHOST} strokeDasharray="3 3" />
        ))}
        <SvgText x={WIDTH / 2} y={78} letterSpacing={0.8} {...text}>
          NO SLEEP RECORDED
        </SvgText>
        {letters.map((letter, i) => (
          <SvgText key={i} x={barX(i) + BAR / 2} y={134} {...text}>
            {letter}
          </SvgText>
        ))}
      </Svg>
      <Text style={[styles.hint, { color: colors.textSoft }]}>{copy.hint}</Text>
      <Text style={[styles.detail, { color: colors.muted }]}>{detail}</Text>
      <PressFeedback
        accessibilityRole="button"
        accessibilityLabel="Which devices work?"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((shown) => !shown)}
        style={[styles.button, { borderColor: colors.lineStrong }]}>
        <Text style={[styles.buttonLabel, { color: colors.fg }]}>Which devices work?</Text>
      </PressFeedback>
      {open && <Text style={[styles.detail, { color: colors.muted }]}>{copy.devices}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  kicker: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 0.88, marginTop: 16 },
  big: { fontFamily: Fonts.extraLight, fontSize: 32, lineHeight: 35, marginTop: 4 },
  chart: { marginTop: 14 },
  hint: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 23.25, marginTop: 18 },
  detail: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 19.5, marginTop: 10 },
  button: { height: 48, borderRadius: 6, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  buttonLabel: { fontFamily: Fonts.regular, fontSize: 15 },
});

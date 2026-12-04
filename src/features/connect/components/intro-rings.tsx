import { StyleSheet } from 'react-native';
import Svg, { Circle, Text } from 'react-native-svg';

import { Fonts, useColors } from '@/constants/theme';

const RADII = [70, 52, 34];
const BLOOD_OPACITY = [0.6, 0.3, 0.15];

// Geometry from Connect.dc.html: the health source on the left, blood on the right.
export function IntroRings({ source }: { source: 'HC' | 'HEALTH' }) {
  const colors = useColors();
  return (
    <Svg width={350} height={250} viewBox="0 0 350 250" style={styles.rings}>
      {RADII.map((r, i) => (
        <Circle key={r} cx={120} cy={125} r={r} fill="none" stroke={i === 0 ? colors.lineStrong : colors.line} />
      ))}
      {RADII.map((r, i) => (
        <Circle key={r + 1} cx={230} cy={125} r={r} fill="none" stroke={colors.accent} strokeOpacity={BLOOD_OPACITY[i]} />
      ))}
      <Text x={95} y={129} textAnchor="middle" fill={colors.muted} fontFamily={Fonts.mono} fontSize={11} letterSpacing={1}>
        {source}
      </Text>
      <Text x={255} y={129} textAnchor="middle" fill={colors.accent} fontFamily={Fonts.mono} fontSize={11} letterSpacing={1}>
        BLOOD
      </Text>
      <Text x={175} y={129} textAnchor="middle" fill={colors.fg} fontFamily={Fonts.regular} fontSize={14}>
        VOLO
      </Text>
    </Svg>
  );
}

const styles = StyleSheet.create({ rings: { alignSelf: 'center' } });

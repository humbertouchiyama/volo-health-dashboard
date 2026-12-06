import { StyleSheet, Text, View, type ViewProps } from 'react-native';
import Svg, { Circle, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import { Fonts, StatusColors, useColors } from '@/constants/theme';
import { OPTIMAL_BAND } from '@/shared/labs/marker-view';
import { haptics } from '@/shared/motion/haptics';
import { PressFeedback } from '@/shared/motion/press-feedback';

import type { MarkerView } from '../hooks/use-labs';

const HISTORY_BAND = '#2F5A41';
const FOCUS_FILL = '#15151B';

type Props = {
  marker: MarkerView;
  open: boolean;
  onToggle(): void;
  onArea(id: string): void;
  bleed?: boolean;
  filled?: boolean;
  onLayout?: ViewProps['onLayout'];
};

export function MarkerRow({ marker, open, onToggle, onArea, bleed, filled, onLayout }: Props) {
  const colors = useColors();
  const { name, value, unit, flag, rangeText, change, bar } = marker;
  const color = flag === 'IN RANGE' ? StatusColors.excellent : colors.crit;
  return (
    <View
      testID={`labs-row-${name}`}
      onLayout={onLayout}
      style={[styles.row, { borderBottomColor: colors.line }, bleed && styles.bleed, filled && styles.filled]}>
      <PressFeedback
        testID={`marker-${name}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          haptics.marker();
          onToggle();
        }}
        style={styles.head}>
        <View style={styles.titleLine}>
          <Text style={[styles.name, { color: colors.fg }]}>{name}</Text>
          <View style={styles.reading}>
            <Text style={[styles.value, { color }]}>{value}</Text>
            <Text style={[styles.mono, { color: colors.muted }]}>{unit}</Text>
          </View>
        </View>
        <View style={styles.bar}>
          <View style={[styles.track, { backgroundColor: colors.lineStrong }]} />
          <View testID="labs-band" style={[styles.band, { left: `${bar.bandLeft}%`, width: `${bar.bandWidth}%` }]} />
          <View testID="labs-mark" style={[styles.mark, { left: `${bar.mark}%`, backgroundColor: color }]} />
        </View>
        <View style={styles.legend}>
          <Text style={[styles.mono, { color: colors.muted }]}>
            {`OPTIMAL ${rangeText} · `}
            <Text style={{ color }}>{flag}</Text>
          </Text>
          <Text style={[styles.mono, { color: colors.muted }]}>{change}</Text>
        </View>
      </PressFeedback>
      {open && (
        <View testID="labs-detail" style={[styles.detail, { backgroundColor: colors.panel, borderColor: colors.lineStrong }]}>
          <Text style={[styles.description, { color: colors.textBody }]}>{marker.description}</Text>
          <History chart={marker.chart} color={color} />
          <View style={styles.chips}>
            {marker.areas.map((area) => (
              <PressFeedback
                key={area.id}
                accessibilityRole="link"
                hitSlop={{ top: 3, bottom: 3 }}
                onPress={() => onArea(area.id)}
                style={[styles.chip, { borderColor: colors.lineStrong }]}>
                <Text style={[styles.chipLabel, { color: colors.textSoft }]}>
                  {`${area.name.toUpperCase()} · STRENGTH ${area.strength}/10`}
                </Text>
              </PressFeedback>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

function History({ chart, color }: { chart: MarkerView['chart']; color: string }) {
  const colors = useColors();
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={chart.label} style={styles.history}>
      <Svg width="100%" height={68} viewBox="0 0 350 68">
        <Rect testID="labs-history-band" x={0} y={chart.bandY} width={350} height={chart.bandHeight} fill={HISTORY_BAND} fillOpacity={0.25} />
        <Polyline
          points={chart.points.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          stroke={color}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
        {chart.points.map((p) => (
          <Circle
            key={p.x}
            testID="labs-dot"
            cx={p.x}
            cy={p.y}
            r={p.selected ? 4 : 2.5}
            fill={p.selected ? colors.panel : color}
            stroke={color}
            strokeWidth={1.5}
          />
        ))}
        {chart.points.map((p) => (
          <SvgText key={p.label + p.x} x={p.x} y={65} textAnchor="middle" fill={colors.muted} fontFamily={Fonts.mono} fontSize={11}>
            {p.label}
          </SvgText>
        ))}
      </Svg>
    </View>
  );
}

// Sizes from Labs.dc.html.
const styles = StyleSheet.create({
  row: { borderBottomWidth: 1 },
  bleed: { marginHorizontal: -20, paddingHorizontal: 20 },
  filled: { backgroundColor: FOCUS_FILL },
  head: { paddingVertical: 14 },
  titleLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 },
  name: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 15, lineHeight: 19 },
  reading: { flexDirection: 'row', alignItems: 'baseline', gap: 3.5 },
  value: { fontFamily: Fonts.light, fontSize: 18, lineHeight: 22.5, fontVariant: ['tabular-nums'] },
  mono: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5 },
  bar: { height: 10, marginTop: 10 },
  track: { position: 'absolute', left: 0, right: 0, top: 4, height: 1 },
  band: { position: 'absolute', top: 3, height: 3, backgroundColor: OPTIMAL_BAND },
  mark: { position: 'absolute', top: 0, width: 2, height: 10, marginLeft: -1 },
  legend: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, marginTop: 8 },
  detail: { marginBottom: 16, padding: 14, borderWidth: 1, borderRadius: 12 },
  description: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 19.5, marginBottom: 10 },
  history: { marginBottom: -4 }, // room for the lower labels (spec u5)
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  chip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderRadius: 3 },
  chipLabel: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 0.44 },
});

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Spacing, useColors } from '@/constants/theme';

type StateViewProps = {
  icon: string;
  tone?: 'accent' | 'crit';
  title: string;
  body: string;
  buttonLabel: string;
  onPress: () => void;
  secondary?: { label: string; onPress: () => void };
};

export function StateView({ icon, tone = 'accent', title, body, buttonLabel, onPress, secondary }: StateViewProps) {
  const colors = useColors();
  const iconColor = tone === 'crit' ? colors.crit : colors.accent;
  const iconBackground = tone === 'crit' ? colors.critSoft : colors.accentSoft;

  return (
    <View style={styles.note}>
      <View style={[styles.icon, { backgroundColor: iconBackground }]}>
        <Text style={[styles.iconText, { color: iconColor }]}>{icon}</Text>
      </View>
      <Text style={[styles.title, { color: colors.fg }]}>{title}</Text>
      <Text style={[styles.body, { color: colors.muted }]}>{body}</Text>
      <Pressable accessibilityRole="button" onPress={onPress} style={[styles.button, { backgroundColor: colors.accent }]}>
        <Text style={[styles.buttonText, { color: colors.accentInk }]}>{buttonLabel}</Text>
      </Pressable>
      {secondary && (
        <Pressable
          accessibilityRole="button"
          onPress={secondary.onPress}
          style={[styles.button, styles.ghost, { borderColor: colors.line }]}>
          <Text style={[styles.buttonText, { color: colors.accent }]}>{secondary.label}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function LoadingSkeleton() {
  const colors = useColors();

  return (
    <View testID="summary-loading" style={styles.skeleton}>
      {[0, 1, 2].map((block) => (
        <View key={block} style={[styles.block, { backgroundColor: colors.surface2 }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  note: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 28, paddingHorizontal: 18 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 20, fontWeight: '700' },
  title: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
  body: { fontSize: 13, lineHeight: 20, textAlign: 'center', maxWidth: 240 },
  button: { borderRadius: Spacing.two, paddingVertical: 10, paddingHorizontal: Spacing.three },
  ghost: { backgroundColor: 'transparent', borderWidth: 1 },
  buttonText: { fontSize: 14, fontWeight: '600' },
  skeleton: { gap: 14 },
  block: { height: 96, borderRadius: 12 },
});

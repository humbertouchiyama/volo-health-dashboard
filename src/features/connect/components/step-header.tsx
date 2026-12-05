import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts, useColors } from '@/constants/theme';
import { PressFeedback } from '@/shared/motion/press-feedback';

export function StepHeader({ step, onSkip }: { step: 1 | 2 | 3 | 4; onSkip?: () => void }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { marginTop: insets.top }]}>
      <View accessible accessibilityRole="image" accessibilityLabel={`Step ${step} of 4`} style={styles.dashes}>
        {[1, 2, 3, 4].map((dash) => (
          <View key={dash} style={[styles.dash, { backgroundColor: dash <= step ? colors.accent : colors.lineStrong }]} />
        ))}
      </View>
      {onSkip && (
        <PressFeedback accessibilityRole="button" accessibilityLabel="Not now" onPress={onSkip} style={styles.skip}>
          <Text style={[styles.skipLabel, { color: colors.muted }]}>Not now</Text>
        </PressFeedback>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    paddingLeft: 20,
    paddingRight: 12,
  },
  dashes: { flexDirection: 'row', gap: 4 },
  dash: { width: 28, height: 2 },
  skip: { height: 44, paddingHorizontal: 8, justifyContent: 'center' },
  skipLabel: { fontFamily: Fonts.regular, fontSize: 14 },
});

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Fonts, useColors } from '@/constants/theme';

// Sizes and colors from StateScores.dc.html.
const BANNER = { fill: '#1E1A12', line: '#3A2F1E', text: '#F5D9A8', button: '#5A4628' };
const WIFI_OFF =
  'M2 8.8a15 15 0 0 1 4.2-2.6M10.7 5.1A15 15 0 0 1 22 8.8M5 12.6a10 10 0 0 1 5.2-2.6M16.8 11.4a10 10 0 0 1 2.2 1.2M8.5 16.4a5 5 0 0 1 7 0M12 20h.01M2 2l20 20';

// Top-of-screen notice that a saved copy is showing; it covers the top inset itself.
export function SavedBanner({ text, onRetry }: { text: string; onRetry(): void }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.banner, { paddingTop: insets.top + 10 }]}>
      <Svg width={16} height={16} viewBox="0 0 24 24">
        <Path d={WIFI_OFF} fill="none" stroke={colors.warn} strokeWidth={1.8} strokeLinecap="round" />
      </Svg>
      <Text accessibilityLiveRegion="polite" style={styles.text}>
        {text}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Retry"
        onPress={onRetry}
        hitSlop={6}
        style={({ pressed }) => [styles.retry, pressed && styles.pressed]}>
        <Text style={[styles.retryLabel, { color: colors.warn }]}>Retry</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
    paddingBottom: 10,
    backgroundColor: BANNER.fill,
    borderBottomWidth: 1,
    borderBottomColor: BANNER.line,
  },
  text: { flex: 1, fontFamily: Fonts.regular, fontSize: 13, lineHeight: 16.5, color: BANNER.text },
  retry: { height: 32, paddingHorizontal: 10, borderRadius: 4, borderWidth: 1, borderColor: BANNER.button, justifyContent: 'center' },
  retryLabel: { fontFamily: Fonts.medium, fontSize: 12 },
  pressed: { opacity: 0.8 },
});

import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { Fonts, useColors } from '@/constants/theme';

// Skeleton pulse: opacity 1 to 0.45 and back over 1.6 s; still under reduce motion.
export function usePulse(): Animated.Value {
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let live = true;
    const half = (toValue: number) =>
      Animated.timing(opacity, { toValue, duration: 800, easing: Easing.inOut(Easing.ease), useNativeDriver: true });
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!live || reduce) return;
      loop = Animated.loop(Animated.sequence([half(0.45), half(1)]));
      loop.start();
    });
    return () => {
      live = false;
      loop?.stop();
    };
  }, [opacity]);
  return opacity;
}

// The body of an error or empty screen: one line and one primary button.
export function MessageBlock({ text, action, onPress }: { text: string; action: string; onPress(): void }) {
  const colors = useColors();
  return (
    <View style={styles.message}>
      <Text style={[styles.text, { color: colors.textBody }]}>{text}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={action}
        onPress={onPress}
        style={({ pressed }) => [styles.primary, { backgroundColor: colors.accentLight }, pressed && styles.pressed]}>
        <Text style={[styles.label, { color: colors.onAccent }]}>{action}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  message: { paddingHorizontal: 20, paddingTop: 34, gap: 24 },
  text: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 23.25 },
  primary: { height: 52, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: Fonts.medium, fontSize: 16 },
  pressed: { opacity: 0.8 },
});

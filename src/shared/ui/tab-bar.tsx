import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Fonts, useColors } from '@/constants/theme';

import { TabIcons } from './tab-icons';

export function TabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const colors = useColors();
  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.bar,
        { backgroundColor: colors.surface, borderTopColor: colors.line, paddingBottom: Math.max(22, insets.bottom) },
      ]}>
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const title = descriptors[route.key].options.title ?? route.name;
        const color = focused ? colors.fg : colors.muted;
        const onPress = () => {
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        };
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityLabel={title}
            accessibilityState={{ selected: focused }}
            onPress={onPress}
            style={styles.item}>
            {focused && <View style={[styles.marker, { backgroundColor: colors.accent }]} />}
            {TabIcons[route.name]?.(color)}
            <Text style={[styles.label, { color }]}>{title}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// Sizes from the design nav: 80 dp tall with the 22 dp bottom padding (u2 spec).
const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: 1, paddingHorizontal: 8 },
  item: { flex: 1, alignItems: 'center', gap: 5, paddingTop: 10, paddingBottom: 6 },
  marker: { position: 'absolute', top: 0, left: 0, right: 0, height: 2 },
  label: { fontFamily: Fonts.regular, fontSize: 11, lineHeight: 14 },
});

import { router, type Href } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent, type LayoutRectangle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts, useColors } from '@/constants/theme';
import { haptics } from '@/shared/motion/haptics';
import { SlidingUnderline } from '@/shared/motion/sliding-underline';

import { TabIcons } from './tab-icons';

type Item = { key: string; name: string; title: string; focused: boolean; onPress(): void };

export function TabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const items = state.routes.map((route, index) => {
    const focused = state.index === index;
    const onPress = () => {
      const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (!focused && !event.defaultPrevented) navigateToTab(route.key);
    };
    return { key: route.key, name: route.name, title: descriptors[route.key].options.title ?? route.name, focused, onPress };
  });
  return <Bar items={items} bottom={insets.bottom} />;
}

const STACK_TABS = [
  { name: 'index', title: 'Today', href: '/' },
  { name: 'scores', title: 'Scores', href: '/scores' },
  { name: 'activity', title: 'Activity', href: '/activity' },
  { name: 'labs', title: 'Labs', href: '/labs' },
] as const satisfies readonly { name: string; title: string; href: Href }[];

// The bar for a pushed route, which has no navigator bar.
export function StackTabBar({ current }: { current: 'labs' }) {
  const insets = useSafeAreaInsets();
  const items = STACK_TABS.map(({ name, title, href }) => ({
    key: name,
    name,
    title,
    focused: name === current,
    onPress: () => router.dismissTo(href),
  }));
  return <Bar items={items} bottom={insets.bottom} />;
}

function Bar({ items, bottom }: { items: Item[]; bottom: number }) {
  const colors = useColors();
  const [boxes, setBoxes] = useState<Record<string, LayoutRectangle>>({});
  const measure = (key: string) => (e: LayoutChangeEvent) => {
    const box = e.nativeEvent.layout;
    setBoxes((all) => (all[key]?.x === box.x && all[key]?.width === box.width ? all : { ...all, [key]: box }));
  };
  const selected = items.find((item) => item.focused);
  const box = selected && boxes[selected.key];
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.bar, { backgroundColor: colors.surface, borderTopColor: colors.line, paddingBottom: Math.max(22, bottom) }]}>
      {items.map(({ key, name, title, focused, onPress }) => {
        const color = focused ? colors.fg : colors.muted;
        return (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityLabel={title}
            accessibilityState={{ selected: focused }}
            onLayout={measure(key)}
            onPress={() => {
              haptics.tab();
              onPress();
            }}
            style={styles.item}>
            {TabIcons[name]?.(color)}
            <Text style={[styles.label, { color }]}>{title}</Text>
          </Pressable>
        );
      })}
      {box && <SlidingUnderline x={box.x} y={0} width={box.width} color={colors.accent} />}
    </View>
  );
}

// Sizes from the design nav: 80 dp tall with the 22 dp bottom padding (u2 spec).
const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: 1, paddingHorizontal: 8 },
  item: { flex: 1, alignItems: 'center', gap: 5, paddingTop: 10, paddingBottom: 6 },
  label: { fontFamily: Fonts.regular, fontSize: 11, lineHeight: 14 },
});

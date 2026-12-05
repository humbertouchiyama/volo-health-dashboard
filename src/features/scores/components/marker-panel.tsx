import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { Fonts, StatusColors, useColors } from '@/constants/theme';
import { OPTIMAL_BAND, type MarkerSummary } from '@/shared/labs/marker-view';
import { PressFeedback } from '@/shared/motion/press-feedback';
import { useMotionReduced } from '@/shared/motion/reduced-motion';

import type { AreaView } from '../hooks/use-scores';

// Colors from Area.dc.html.
const SCRIM = 'rgba(0,0,0,0.6)';
const PANEL = '#141418';
const GRABBER = '#3A3B40';

const timing = (duration: number) => ({ duration, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never });
const ENTER = timing(250);
const MOVE = timing(200);

export function shouldDismiss(translationY: number, velocityY: number, height: number) {
  'worklet';
  return translationY > 0 && (velocityY > 800 || (translationY > height / 3 && velocityY > -800));
}

type Props = { driver: AreaView['drivers'][number]; areaName: string; onClose(): void; onSeeInLabs(): void };

export function MarkerPanel({ driver, areaName, onClose, onSeeInLabs }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { name, points, marker } = driver;
  const valueColor = !marker ? colors.fg : marker.flag === 'IN RANGE' ? StatusColors.excellent : colors.crit;
  const size = `${Math.abs(points)} ${Math.abs(points) === 1 ? 'point' : 'points'}`;

  const reduced = useMotionReduced();
  const { height: windowHeight } = useWindowDimensions();
  const translateY = useSharedValue(reduced ? 0 : windowHeight);
  const height = useSharedValue(windowHeight);
  const closing = useSharedValue(false);

  useEffect(() => {
    if (closing.get()) return;
    translateY.set(reduced ? 0 : withTiming(0, ENTER));
  }, [reduced, closing, translateY]);

  // The one close path; the exit starts where the sheet is.
  const requestClose = useCallback(() => {
    if (closing.get()) return;
    closing.set(true);
    if (reduced) {
      onClose();
      return;
    }
    translateY.set(
      withTiming(height.get(), MOVE, () => {
        'worklet';
        // Finished or cancelled: the panel must not stay stuck.
        scheduleOnRN(onClose);
      }),
    );
  }, [reduced, onClose, closing, translateY, height]);

  const drag = usePanGesture({
    testID: 'marker-panel-drag',
    activeOffsetY: 8,
    onUpdate: (event) => {
      'worklet';
      if (!closing.get()) translateY.set(Math.max(0, event.translationY));
    },
    onDeactivate: (event) => {
      'worklet';
      if (closing.get()) return;
      if (!event.canceled && shouldDismiss(event.translationY, event.velocityY, height.get())) scheduleOnRN(requestClose);
      else translateY.set(reduced ? 0 : withTiming(0, MOVE));
    },
  });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.get() }] }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: 1 - Math.min(Math.max(translateY.get() / height.get(), 0), 1) }));

  // Focus-scoped: the pushed Labs view keeps its own back (spec volo-c1/05).
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        requestClose();
        return true;
      });
      return () => sub.remove();
    }, [requestClose]),
  );

  return (
    <View testID="marker-panel" accessibilityViewIsModal style={styles.overlay}>
      <Animated.View testID="marker-panel-scrim" style={[styles.fill, scrimStyle]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close marker details" onPress={requestClose} style={styles.scrim} />
      </Animated.View>
      <Animated.View
        testID="marker-panel-sheet"
        onLayout={(event) => height.set(event.nativeEvent.layout.height)}
        style={[styles.panel, { borderTopColor: colors.lineStrong }, sheetStyle]}>
        <GestureDetector gesture={drag}>
          <View style={styles.header}>
            <View style={styles.grabber} />
            <View style={styles.head}>
              <Text accessibilityRole="header" style={[styles.name, { color: colors.fg }]}>
                {name}
              </Text>
              <PressFeedback accessibilityRole="button" accessibilityLabel="Close" onPress={requestClose} style={styles.close}>
                <Svg width={18} height={18} viewBox="0 0 24 24">
                  <Path d="M6 6l12 12M18 6 6 18" fill="none" stroke={colors.muted} strokeWidth={1.5} strokeLinecap="round" />
                </Svg>
              </PressFeedback>
            </View>
          </View>
        </GestureDetector>
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          style={styles.scroll}
          contentContainerStyle={[styles.content, { paddingBottom: Math.max(28, insets.bottom) }]}>
          <View style={styles.reading}>
            <Text style={[styles.value, { color: valueColor }]}>{marker ? marker.value : driver.reading}</Text>
            <Text style={[styles.unit, { color: colors.muted }]}>{marker ? marker.unit : driver.unit}</Text>
          </View>
          {marker && <Range marker={marker} color={valueColor} />}
          {marker && <Text style={[styles.description, { color: colors.textSoft }]}>{marker.description}</Text>}
          <Text style={[styles.effect, { color: colors.muted }]}>
            {`${points < 0 ? 'Lowers' : 'Raises'} your ${areaName} score by ${size}.`}
          </Text>
          {marker && (
            <PressFeedback accessibilityRole="button" onPress={onSeeInLabs} style={[styles.labs, { borderColor: colors.lineStrong }]}>
              <Text style={[styles.labsLabel, { color: colors.fg }]}>See in Labs</Text>
            </PressFeedback>
          )}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

function Range({ marker, color }: { marker: MarkerSummary; color: string }) {
  const colors = useColors();
  const { bandLeft, bandWidth, mark } = marker.bar;
  return (
    <>
      <View style={styles.bar}>
        <View style={[styles.track, { backgroundColor: colors.lineStrong }]} />
        <View style={[styles.band, { left: `${bandLeft}%`, width: `${bandWidth}%` }]} />
        <View style={[styles.mark, { left: `${mark}%`, backgroundColor: color }]} />
      </View>
      <View style={styles.legend}>
        <Text style={[styles.legendText, { color: colors.muted }]}>
          {`OPTIMAL ${marker.rangeText} · `}
          <Text style={{ color }}>{marker.flag}</Text>
        </Text>
        <Text style={[styles.legendText, { color: colors.muted }]}>{marker.change}</Text>
      </View>
    </>
  );
}

// Sizes from Area.dc.html.
const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, justifyContent: 'flex-end' },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  scrim: { flex: 1, backgroundColor: SCRIM },
  panel: { maxHeight: '85%', backgroundColor: PANEL, borderTopWidth: 1, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  header: { paddingTop: 8, paddingHorizontal: 20 },
  scroll: { flexShrink: 1 },
  content: { paddingHorizontal: 20 },
  grabber: { width: 36, height: 4, borderRadius: 2, backgroundColor: GRABBER, alignSelf: 'center', marginBottom: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  name: { flexShrink: 1, fontFamily: Fonts.regular, fontSize: 20, lineHeight: 25 },
  close: { width: 44, height: 44, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  reading: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  value: { fontFamily: Fonts.extraLight, fontSize: 44, lineHeight: 55, fontVariant: ['tabular-nums'] },
  unit: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5 },
  bar: { height: 10, marginTop: 10 },
  track: { position: 'absolute', left: 0, right: 0, top: 4, height: 1 },
  band: { position: 'absolute', top: 3, height: 3, backgroundColor: OPTIMAL_BAND },
  mark: { position: 'absolute', top: 0, width: 2, height: 10, marginLeft: -1 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12, marginTop: 8 },
  legendText: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, fontVariant: ['tabular-nums'] },
  description: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 21, marginTop: 14 },
  effect: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 19.5, marginTop: 6 },
  labs: { height: 44, marginTop: 16, borderWidth: 1, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  labsLabel: { fontFamily: Fonts.regular, fontSize: 14 },
});

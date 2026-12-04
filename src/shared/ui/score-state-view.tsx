import { Animated, StyleSheet, View } from 'react-native';

import { useColors } from '@/constants/theme';
import { MessageBlock, usePulse } from '@/shared/ui/load-states';

type Props = { state: { status: 'loading' } | { status: 'error' | 'empty'; retry: () => void } };

// Loading, error and empty bodies of the lab score screens; no error text from below is shown.
export function ScoreStateView({ state }: Props) {
  switch (state.status) {
    case 'loading':
      return <Skeleton />;
    case 'error':
      return <MessageBlock text="Could not load your results" action="Try again" onPress={state.retry} />;
    case 'empty':
      return <MessageBlock text="No results yet" action="Refresh" onPress={state.retry} />;
  }
}

function Skeleton() {
  const colors = useColors();
  const opacity = usePulse();
  const bar = [styles.bar, { backgroundColor: colors.surface2 }];
  return (
    <Animated.View testID="scores-loading" accessible accessibilityLabel="Loading your results" aria-busy style={[styles.skeleton, { opacity }]}>
      <View style={[bar, { width: 190, height: 11 }]} />
      <View style={[bar, { width: 240, height: 26, marginTop: 14, marginBottom: 12 }]} />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <View key={i} style={[bar, styles.barRow]} />
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  skeleton: { paddingHorizontal: 20, paddingTop: 20 },
  bar: { borderRadius: 3 },
  barRow: { height: 52, marginTop: 8 },
});

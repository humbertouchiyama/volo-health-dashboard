import type { ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Spacing, useColors } from '@/constants/theme';

import type { NotReadyState } from '../hooks/use-summary';

type StateViewProps = {
  icon: string;
  tone?: 'accent' | 'crit';
  title: string;
  body: string;
  buttonLabel: string;
  onPress: () => void;
  secondary?: { label: string; onPress: () => void };
};

// The explicit return type makes tsc fail on an unhandled status.
export function NotReadyView({
  state,
  refresh,
  emptyBody = 'Health Connect has no steps, heart rate or sleep to show. Add data there, then refresh.',
}: {
  state: NotReadyState;
  refresh: () => void;
  emptyBody?: string;
}): ReactElement {
  switch (state.status) {
    case 'loading':
      return <LoadingSkeleton />;
    case 'empty':
      return (
        <StateView
          icon="0"
          title="No health records yet"
          body={emptyBody}
          buttonLabel="Refresh"
          onPress={refresh}
        />
      );
    case 'error':
      return (
        <StateView
          icon="!"
          tone="crit"
          title="Could not read Health Connect"
          body={state.message}
          buttonLabel="Try again"
          onPress={state.retry}
        />
      );
    case 'permissionDenied':
      return (
        <StateView
          icon="●"
          title="Allow access to see your data"
          body="This app reads steps, heart rate and sleep. It never changes them."
          buttonLabel="Allow access"
          onPress={state.request}
          secondary={state.openSettings && { label: 'Open Health Connect settings', onPress: state.openSettings }}
        />
      );
  }
}

function StateView({ icon, tone = 'accent', title, body, buttonLabel, onPress, secondary }: StateViewProps) {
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

function LoadingSkeleton() {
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

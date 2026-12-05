import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts, useColors } from '@/constants/theme';
import { sourceName } from '@/shared/health-blocked/blocked-view';
import { PressFeedback } from '@/shared/motion/press-feedback';

import { CONNECT_TYPES, type ConnectPhase, type ConnectType, type ConnectTypeId } from '../hooks/use-connect';

type Props = {
  os: string;
  selected: ReadonlySet<ConnectTypeId>;
  phase: ConnectPhase;
  onToggle(id: ConnectTypeId): void;
  onContinue(): void;
};

export function ChooseDataScreen({ os, selected, phase, onToggle, onContinue }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const ios = os === 'ios';
  const label = `Continue to ${sourceName(os)}`;
  const disabled = phase === 'requesting' || (!ios && selected.size === 0);
  const count = ios
    ? `${CONNECT_TYPES.length} TYPES · READ ONLY · YOU CHOOSE ON THE NEXT SCREEN`
    : `${selected.size} OF ${CONNECT_TYPES.length} TYPES · READ ONLY`;

  return (
    <View style={styles.screen}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={[styles.step, { color: colors.muted }]}>STEP 2 OF 4 · CHOOSE DATA</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.fg }]}>
          {ios ? 'What Volo will ask for' : 'What Volo will read'}
        </Text>
        <Text style={[styles.body, { color: colors.textBody }]}>
          {ios
            ? 'Each type shows which part of Volo uses it. On the next screen your iPhone lets you switch off any of them.'
            : "Each type shows which part of Volo uses it. Switching one off here means Volo won't ask for it. You confirm on the next screen."}
        </Text>
        <View style={[styles.list, { borderTopColor: colors.line }]}>
          {CONNECT_TYPES.map((type) =>
            ios ? (
              <View key={type.id} style={[styles.row, styles.iosRow, { borderBottomColor: colors.line }]}>
                <RowText type={type} />
              </View>
            ) : (
              <SwitchRow key={type.id} type={type} on={selected.has(type.id)} onToggle={() => onToggle(type.id)} />
            ),
          )}
        </View>
      </ScrollView>
      <View style={[styles.footer, { borderTopColor: colors.line, paddingBottom: insets.bottom + 24 }]}>
        <Text style={[styles.count, { color: colors.muted }]}>{count}</Text>
        <PressFeedback
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={onContinue}
          style={[styles.button, { backgroundColor: colors.accentLight }, disabled && styles.dim]}>
          <Text style={[styles.buttonLabel, { color: colors.onAccent }]}>{label}</Text>
        </PressFeedback>
      </View>
    </View>
  );
}

function RowText({ type }: { type: ConnectType }) {
  const colors = useColors();
  return (
    <View style={styles.rowText}>
      <Text style={[styles.label, { color: colors.fg }]}>{type.label}</Text>
      <Text style={[styles.use, { color: colors.muted }]}>{type.use}</Text>
    </View>
  );
}

// Drawn switch, sized per the artboard (u8 spec Design).
function SwitchRow({ type, on, onToggle }: { type: ConnectType; on: boolean; onToggle(): void }) {
  const colors = useColors();
  return (
    <PressFeedback
      accessibilityRole="switch"
      accessibilityLabel={type.label}
      accessibilityState={{ checked: on }}
      onPress={onToggle}
      style={[styles.row, styles.switchRow, { borderBottomColor: colors.line }]}>
      <RowText type={type} />
      <View style={[styles.track, { backgroundColor: on ? colors.accentLight : colors.lineStrong }]}>
        <View style={[styles.knob, { left: on ? 19 : 3, backgroundColor: colors.onAccent }]} />
      </View>
    </PressFeedback>
  );
}

// Sizes from the isChoose block of Connect.dc.html.
const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingTop: 24, paddingHorizontal: 20, paddingBottom: 12 },
  step: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1 },
  title: { fontFamily: Fonts.light, fontSize: 28, lineHeight: 33.6, marginTop: 10 },
  body: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 21, marginTop: 10 },
  list: { marginTop: 18, borderTopWidth: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, borderBottomWidth: 1 },
  switchRow: { minHeight: 64 },
  iosRow: { minHeight: 81 },
  rowText: { flex: 1 },
  label: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 19 },
  use: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 0.55, marginTop: 4 },
  track: { width: 40, height: 24, borderRadius: 12 },
  knob: { position: 'absolute', top: 3, width: 18, height: 18, borderRadius: 9 },
  footer: { paddingTop: 12, paddingHorizontal: 20, borderTopWidth: 1 },
  count: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, textAlign: 'center', marginBottom: 10 },
  button: { height: 52, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontFamily: Fonts.medium, fontSize: 16 },
  dim: { opacity: 0.6 },
});

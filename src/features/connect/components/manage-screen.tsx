import { router } from 'expo-router';
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts, StatusColors, useColors } from '@/constants/theme';
import { DISCONNECT_FAILED } from '@/shared/health/types';
import { PressFeedback } from '@/shared/motion/press-feedback';
import { useMotionReduced } from '@/shared/motion/reduced-motion';
import { MessageBlock } from '@/shared/ui/load-states';

import { useManage, type ManageOs, type ManageState } from '../hooks/use-manage';

// ConnectManage.dc.html colours with no theme token.
const CARD_BORDER = '#3A2522';
const SHEET = '#111214';
const SCRIM = 'rgba(0, 0, 0, 0.6)';
const READ_FAILED_COPY = 'Something went wrong while reading your data. Nothing was changed. Try again.';

const goBack = () => (router.canGoBack() ? router.back() : router.dismissTo('/activity'));

type Connected = Extract<ManageState, { status: 'connected' }>;
type Stopped = Extract<ManageState, { status: 'stopped' }>;

const COPY = {
  android: {
    note: 'Turning single types on or off happens in Health Connect. Anything you turn off only hides the parts of Volo that use it.',
    change: 'Change data types in Health Connect',
    discTitle: 'Disconnect Health Connect',
    discButton: 'Disconnect',
    confirmTitle: 'Disconnect Health Connect?',
    stays: 'Data in Health Connect stays on your phone.',
    offBody: 'Volo gave up its access in Health Connect. Nothing new is read until you reconnect and allow it again.',
    resume: 'Reconnect Health Connect',
  },
  ios: {
    note: "iPhone doesn't tell apps which types you allowed, so Volo shows what data has arrived. Change access in the Settings app.",
    change: 'Open Health settings',
    discTitle: 'Stop reading Apple Health',
    discButton: 'Stop reading',
    confirmTitle: 'Stop reading Apple Health?',
    stays: 'Data in Apple Health stays on your iPhone.',
    offBody: 'Nothing new is read until you turn it back on. Your iPhone permissions stay as they are, so turning it back on needs no setup.',
    resume: 'Start reading again',
  },
} as const;
const DISC_BODY = 'Volo stops reading new activity. Your VOLO Scores, VOLO Age and lab results are not affected.';
const SETTINGS_PATH = "To remove Volo's access completely, go to Settings › Health › Data Access & Devices › Volo.";

export function ManageScreen(): ReactElement {
  const state = useManage();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <ManageView state={state} onDisconnect={() => setAsking(true)} />
      {/* Outside the views: a failed revoke keeps the sheet while the view behind follows the next read (AC 9). */}
      <DisconnectSheet os={state.os} visible={asking} onConfirm={state.disconnect} onClose={() => setAsking(false)} />
    </>
  );
}

function ManageView({ state, onDisconnect }: { state: ManageState; onDisconnect(): void }): ReactElement {
  const colors = useColors();
  switch (state.status) {
    case 'loading':
      return <Frame />;
    case 'error':
      return (
        <Frame>
          <View style={styles.message}>
            <MessageBlock text={READ_FAILED_COPY} action="Try again" onPress={state.retry} />
          </View>
        </Frame>
      );
    case 'connected':
      return (
        <Frame>
          <Status source={state.source} line={state.statusLine} color={StatusColors.excellent} />
          <ConnectedBody state={state} onDisconnect={onDisconnect} />
        </Frame>
      );
    case 'stopped':
      return (
        <Frame>
          <Status source={state.source} line={state.statusLine} color={colors.warn} />
          <StoppedBody state={state} />
        </Frame>
      );
  }
}

function Frame({ children }: { children?: ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { backgroundColor: colors.surface, paddingTop: insets.top }]}>
      <View style={styles.header}>
        <PressFeedback accessibilityRole="button" accessibilityLabel="Back to Activity" onPress={goBack} style={styles.back}>
          <Svg width={20} height={20} viewBox="0 0 24 24">
            <Path d="m15 18-6-6 6-6" fill="none" stroke={colors.fg} strokeWidth={1.5} strokeLinecap="round" />
          </Svg>
        </PressFeedback>
        <Text style={[styles.headerLabel, { color: colors.muted }]}>CONNECTED DATA</Text>
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 32 + insets.bottom }]} showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
    </View>
  );
}

function Status({ source, line, color }: { source: string; line: string; color: string }) {
  const colors = useColors();
  return (
    <>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.fg }]}>
        {source}
      </Text>
      <View style={styles.statusRow}>
        <View style={[styles.dot, { backgroundColor: color }]} />
        <Text style={[styles.mono, { color }]}>{line}</Text>
      </View>
    </>
  );
}

function ConnectedBody({ state, onDisconnect }: { state: Connected; onDisconnect(): void }) {
  const colors = useColors();
  const copy = COPY[state.os];
  const { history, settings } = state;
  return (
    <>
      <Text style={[styles.section, styles.typesHead, { color: colors.muted, borderBottomColor: colors.line }]}>{state.head}</Text>
      {state.rows.map((row) => {
        const on = row.status === 'ALLOWED' || row.status === 'DATA SEEN';
        return (
          <View key={row.id} style={[styles.row, { borderBottomColor: colors.surface2 }]}>
            <View style={styles.rowText}>
              <Text style={[styles.rowLabel, { color: colors.fg }]}>{row.label}</Text>
              <Text style={[styles.rowUse, { color: colors.muted }]}>{row.use}</Text>
            </View>
            <Text style={[styles.rowStatus, { color: on ? StatusColors.excellent : colors.muted }]}>{row.status}</Text>
          </View>
        );
      })}
      <Text style={[styles.note, { color: colors.muted }]}>{copy.note}</Text>
      <PressFeedback
        accessibilityRole="button"
        accessibilityLabel={copy.change}
        onPress={settings.open}
        style={[styles.outline, { borderColor: colors.lineStrong }]}>
        <Text style={[styles.outlineLabel, { color: colors.fg }]}>{copy.change}</Text>
      </PressFeedback>
      {settings.error !== null && <Text style={[styles.error, { color: colors.textBody }]}>{settings.error}</Text>}

      {history.offered && (
        <>
          <Text style={[styles.section, styles.historyHead, { color: colors.muted, borderBottomColor: colors.line }]}>HISTORY</Text>
          <PressFeedback
            accessibilityRole="button"
            accessibilityLabel="Allow past data"
            accessibilityState={{ disabled: history.pending }}
            disabled={history.pending}
            onPress={history.allow}
            style={[styles.history, { borderBottomColor: colors.surface2 }, history.pending && styles.pressed]}>
            <View style={styles.rowText}>
              <Text style={[styles.rowLabel, { color: colors.fg }]}>Past data</Text>
              <Text style={[styles.historySub, { color: colors.muted }]}>Only the last 30 days are shared</Text>
            </View>
            <Text style={[styles.allow, { color: colors.accent }]}>Allow</Text>
          </PressFeedback>
          {history.error !== null && <Text style={[styles.error, { color: colors.textBody }]}>{history.error}</Text>}
        </>
      )}

      <View style={[styles.card, { borderColor: CARD_BORDER }]}>
        <Text style={[styles.cardTitle, { color: colors.fg }]}>{copy.discTitle}</Text>
        <Text style={[styles.cardBody, { color: colors.textBody }]}>{DISC_BODY}</Text>
        <PressFeedback
          accessibilityRole="button"
          accessibilityLabel={copy.discButton}
          onPress={onDisconnect}
          style={[styles.cardButton, { borderColor: colors.crit }]}>
          <Text style={[styles.cardButtonLabel, { color: colors.crit }]}>{copy.discButton}</Text>
        </PressFeedback>
      </View>
    </>
  );
}

export function DisconnectSheet({ os, visible, onConfirm, onClose }: { os: ManageOs; visible: boolean; onConfirm(): Promise<void>; onClose(): void }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const mounted = useRef(true);
  const copy = COPY[os];
  const reduced = useMotionReduced(); // u6 spec AC 4
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const close = () => {
    if (busy.current) return;
    setFailed(false);
    onClose();
  };
  const confirm = async () => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setFailed(false);
    try {
      await onConfirm();
      busy.current = false;
      if (mounted.current) onClose(); // the screen switches to the stopped view on the next read
    } catch {
      busy.current = false;
      if (mounted.current) setFailed(true);
    }
    if (mounted.current) setPending(false);
  };
  const lines = ['Your weekly plan and activity charts pause.', 'Scores, VOLO Age and lab results stay as they are.', copy.stays];

  return (
    <Modal testID="disconnect-modal" transparent animationType={reduced ? 'none' : 'fade'} visible={visible} onRequestClose={close}>
      <View style={[styles.scrim, { backgroundColor: SCRIM }]}>
        <View
          testID="disconnect-sheet"
          accessibilityViewIsModal
          style={[styles.sheet, { backgroundColor: SHEET, borderTopColor: colors.lineStrong, paddingBottom: 28 + insets.bottom }]}>
          <Text accessibilityRole="header" style={[styles.sheetTitle, { color: colors.fg }]}>
            {copy.confirmTitle}
          </Text>
          <View style={styles.lines}>
            {lines.map((line, i) => (
              <View key={line} style={styles.line}>
                <Text style={[styles.lineNumber, { color: colors.accent }]}>{`0${i + 1}`}</Text>
                <Text style={[styles.lineText, { color: colors.textSoft }]}>{line}</Text>
              </View>
            ))}
          </View>
          {failed && <Text style={[styles.error, { color: colors.textBody }]}>{DISCONNECT_FAILED}</Text>}
          <PressFeedback
            accessibilityRole="button"
            accessibilityLabel={copy.discButton}
            accessibilityState={{ disabled: pending }}
            disabled={pending}
            onPress={() => void confirm()}
            style={[styles.confirm, { backgroundColor: colors.crit }, pending && styles.pressed]}>
            <Text style={[styles.confirmLabel, { color: colors.accentInk }]}>{copy.discButton}</Text>
          </PressFeedback>
          <PressFeedback accessibilityRole="button" accessibilityLabel="Cancel" onPress={close} style={styles.cancel}>
            <Text style={[styles.cancelLabel, { color: colors.fg }]}>Cancel</Text>
          </PressFeedback>
        </View>
      </View>
    </Modal>
  );
}

function StoppedBody({ state }: { state: Stopped }) {
  const colors = useColors();
  const copy = COPY[state.os];
  const { resume } = state;
  return (
    <>
      <Text style={[styles.offTitle, { color: colors.fg }]}>Volo no longer reads your activity</Text>
      <Text style={[styles.offBody, { color: colors.textBody }]}>{copy.offBody}</Text>
      {state.os === 'ios' && <Text style={[styles.offPath, { color: colors.muted }]}>{SETTINGS_PATH}</Text>}
      <Text style={[styles.section, styles.worksHead, { color: colors.muted, borderBottomColor: colors.line }]}>WHAT STILL WORKS</Text>
      <Text style={[styles.works, styles.worksFirst, { color: colors.textSoft }]}>VOLO Scores, VOLO Age and lab results</Text>
      <Text style={[styles.works, { color: colors.muted }]}>Weekly plan paused · you can log sessions by hand</Text>
      <PressFeedback
        accessibilityRole="button"
        accessibilityLabel={copy.resume}
        accessibilityState={{ disabled: resume.pending }}
        disabled={resume.pending}
        onPress={resume.run}
        style={[styles.primary, { backgroundColor: colors.accentLight }, resume.pending && styles.pressed]}>
        <Text style={[styles.primaryLabel, { color: colors.onAccent }]}>{copy.resume}</Text>
      </PressFeedback>
      {resume.error !== null && <Text style={[styles.error, { color: colors.textBody }]}>{resume.error}</Text>}
      <PressFeedback accessibilityRole="link" accessibilityLabel="Back to Activity" onPress={goBack} style={styles.backLink}>
        <Text style={[styles.backLinkLabel, { color: colors.accent }]}>Back to Activity</Text>
      </PressFeedback>
    </>
  );
}

// Sizes from ConnectManage.dc.html.
const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: 10, paddingHorizontal: 12 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerLabel: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1 },
  content: { paddingTop: 12, paddingHorizontal: 20 },
  message: { marginHorizontal: -20 },
  title: { fontFamily: Fonts.light, fontSize: 30, lineHeight: 38, letterSpacing: -0.3 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  mono: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1 },
  section: { fontFamily: Fonts.monoMedium, fontSize: 11, lineHeight: 14.5, letterSpacing: 1.1, paddingBottom: 8, borderBottomWidth: 1 },
  typesHead: { marginTop: 28 },
  historyHead: { marginTop: 30 },
  worksHead: { marginTop: 26 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 73, paddingVertical: 8, borderBottomWidth: 1 }, // CSS min-height 56 is content-box
  rowText: { flex: 1 },
  rowLabel: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 19 },
  rowUse: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5, letterSpacing: 0.55, marginTop: 3 },
  rowStatus: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 14.5 },
  note: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 19.5, marginTop: 12 },
  outline: { marginTop: 12, height: 48, borderRadius: 6, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  outlineLabel: { fontFamily: Fonts.regular, fontSize: 15 },
  error: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 19.5, marginTop: 10 },
  history: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 77, paddingVertical: 8, borderBottomWidth: 1 },
  historySub: { fontFamily: Fonts.regular, fontSize: 12, lineHeight: 16, marginTop: 2 },
  allow: { fontFamily: Fonts.regular, fontSize: 14 },
  card: { marginTop: 30, padding: 16, borderWidth: 1, borderRadius: 8 },
  cardTitle: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 19 },
  cardBody: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 19.5, marginTop: 6 },
  cardButton: { alignSelf: 'flex-start', marginTop: 12, height: 44, paddingHorizontal: 14, borderRadius: 6, borderWidth: 1, justifyContent: 'center' },
  cardButtonLabel: { fontFamily: Fonts.medium, fontSize: 14 },
  scrim: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopWidth: 1, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingTop: 22, paddingHorizontal: 20 },
  sheetTitle: { fontFamily: Fonts.regular, fontSize: 22, lineHeight: 28 },
  lines: { marginTop: 14, gap: 10 },
  line: { flexDirection: 'row', gap: 10 },
  lineNumber: { fontFamily: Fonts.monoMedium, fontSize: 11, lineHeight: 14.5, width: 22, paddingTop: 2 },
  lineText: { flex: 1, fontFamily: Fonts.regular, fontSize: 14, lineHeight: 20.3 },
  confirm: { marginTop: 18, height: 52, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  confirmLabel: { fontFamily: Fonts.medium, fontSize: 16 },
  cancel: { marginTop: 6, height: 48, alignItems: 'center', justifyContent: 'center' },
  cancelLabel: { fontFamily: Fonts.regular, fontSize: 15 },
  offTitle: { fontFamily: Fonts.light, fontSize: 26, lineHeight: 31, marginTop: 30 },
  offBody: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 23.25, marginTop: 12 },
  offPath: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 21.7, marginTop: 10 },
  works: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 26.5 },
  worksFirst: { marginTop: 8 },
  primary: { marginTop: 28, height: 52, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  primaryLabel: { fontFamily: Fonts.medium, fontSize: 16 },
  backLink: { marginTop: 8, height: 48, alignItems: 'center', justifyContent: 'center' },
  backLinkLabel: { fontFamily: Fonts.regular, fontSize: 14 },
  pressed: { opacity: 0.8 },
});

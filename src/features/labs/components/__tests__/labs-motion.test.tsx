import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { StyleSheet } from 'react-native';

import { Colors } from '@/constants/theme';
import { LabsApiClient } from '@/shared/labs/api-client';
import { createFakeTransport, FAKE_BASE_URL } from '@/shared/labs/fake-transport';
import { createMemoryLabsCache } from '@/shared/labs/labs-cache';
import { LabsRepositoryProvider } from '@/shared/labs/labs-context';
import { createRepository } from '@/shared/labs/labs-repository';
import { haptics } from '@/shared/motion/haptics';

import { LabsFocusScreen, LabsScreen } from '../labs-screen';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), setParams: jest.fn(), canGoBack: jest.fn(() => true) },
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/shared/motion/haptics');
jest.mock('@/shared/motion/sliding-underline', () => {
  const { createElement } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return { SlidingUnderline: (props: object) => createElement(View, { ...props, testID: 'underline' }) };
});
jest.mock('@/shared/motion/press-feedback', () => {
  const { createElement } = jest.requireActual('react');
  const { PressFeedback } = jest.requireActual('@/shared/motion/press-feedback');
  return { PressFeedback: (props: object) => createElement(PressFeedback, { ...props, nativeID: 'press-feedback' }) };
});

const clients: QueryClient[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: new Date(2026, 11, 3, 12), advanceTimers: true });
});
afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
  jest.useRealTimers();
});

async function show(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  const repository = createRepository({
    client: new LabsApiClient(FAKE_BASE_URL, createFakeTransport({ isOnline: async () => true, latencyMs: 0 })),
    cache: createMemoryLabsCache(),
    now: () => new Date(),
  });
  await render(
    <QueryClientProvider client={client}>
      <LabsRepositoryProvider repository={repository}>{ui}</LabsRepositoryProvider>
    </QueryClientProvider>,
  );
  await screen.findAllByTestId(/^marker-/);
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const tab = (name: string) => screen.getByRole('tab', { name });
const row = (name: string) => screen.getByTestId(`marker-${name}`);
const chips = () => screen.getAllByRole('link');
const converted = (node: { props: { nativeID?: string } }) => node.props.nativeID === 'press-feedback';

const layout = (name: string, x: number, y: number, width: number, height: number) =>
  fireEvent(tab(name), 'layout', { nativeEvent: { layout: { x, y, width, height } } });
const underlines = () => screen.queryAllByTestId('underline', { includeHiddenElements: true });
const underline = () => {
  expect(underlines()).toHaveLength(1);
  return underlines()[0].props;
};
const border = (name: string) => StyleSheet.flatten(tab(name).props.style).borderBottomColor;
const ACCENT = Colors.dark.accent;

const noHaptic = () => {
  expect(haptics.marker).not.toHaveBeenCalled();
  expect(haptics.tab).not.toHaveBeenCalled();
};

test('AC 1 the Labs pressables are PressFeedback, the tabs are not', async () => {
  await show(<LabsScreen />);

  for (const name of ['Full report', 'Reschedule', 'Upload results']) expect(converted(button(name))).toBe(true);
  const heads = screen.getAllByTestId(/^marker-/);
  expect(heads.length).toBeGreaterThan(1);
  for (const head of heads) expect(converted(head)).toBe(true);
  expect(chips().length).toBeGreaterThan(1);
  for (const chip of chips()) expect(converted(chip)).toBe(true);
  const tabs = screen.getAllByRole('tab');
  expect(tabs).toHaveLength(7);
  for (const item of tabs) expect(converted(item)).toBe(false);
});

test('AC 1 the focused view back button is PressFeedback', async () => {
  await show(<LabsFocusScreen marker="hemoglobin" from="lung" />);

  expect(converted(button(/^Back/))).toBe(true);
});

test('AC 4 before layout only the selected filter has the static border', async () => {
  await show(<LabsScreen />);

  expect(underlines()).toHaveLength(0);
  expect(border('Out of range')).toBe(ACCENT);
  expect(border('All results')).toBe('transparent');
});

test('AC 5 one underline sits under the selected filter and follows it', async () => {
  await show(<LabsScreen />);

  await layout('Out of range', 0, 1, 90, 41);
  await layout('All results', 112, 1, 70, 41);

  expect(underline()).toMatchObject({ x: 0, y: 40, width: 90, color: ACCENT });
  expect(border('Out of range')).toBe('transparent');
  expect(border('All results')).toBe('transparent');

  await fireEvent.press(tab('All results'));

  expect(underline()).toMatchObject({ x: 112, y: 40, width: 70 });
  expect(border('All results')).toBe('transparent');
});

test('AC 6 a repeated layout moves the underline', async () => {
  await show(<LabsScreen />);

  await layout('Out of range', 0, 0, 90, 41);
  await layout('Out of range', 4, 2, 120, 55);

  expect(underline()).toMatchObject({ x: 4, y: 55, width: 120 });
});

test('AC 6 with only the other filter measured the static border stays', async () => {
  await show(<LabsScreen />);

  await layout('All results', 112, 0, 70, 41);

  expect(underlines()).toHaveLength(0);
  expect(border('Out of range')).toBe(ACCENT);
  expect(border('All results')).toBe('transparent');
});

test('AC 7 each marker row press gives one marker haptic and toggles', async () => {
  await show(<LabsScreen />);
  expect(row('ALT')).toBeExpanded();

  await fireEvent.press(row('ALT'));

  expect(haptics.marker).toHaveBeenCalledTimes(1);
  expect(row('ALT')).toBeCollapsed();

  await fireEvent.press(row('GGT'));

  expect(haptics.marker).toHaveBeenCalledTimes(2);
  expect(row('GGT')).toBeExpanded();
  expect(haptics.tab).not.toHaveBeenCalled();
});

test('AC 7 the focused view is silent on mount and vibrates on a row press', async () => {
  await show(<LabsFocusScreen marker="hemoglobin" from="lung" />);
  expect(row('Hemoglobin')).toBeExpanded();
  expect(haptics.marker).not.toHaveBeenCalled();

  await fireEvent.press(row('Hemoglobin'));

  expect(haptics.marker).toHaveBeenCalledTimes(1);
  expect(row('Hemoglobin')).toBeCollapsed();

  await fireEvent.press(row('Hemoglobin'));

  expect(haptics.marker).toHaveBeenCalledTimes(2);
  expect(row('Hemoglobin')).toBeExpanded();
});

test('AC 8 filters, draws, chips and buttons are silent', async () => {
  await show(<LabsScreen />);

  await fireEvent.press(chips()[0]);
  for (const name of ['Full report', 'Reschedule', 'Upload results']) await fireEvent.press(button(name));
  await fireEvent.press(tab('All results'));
  await fireEvent.press(tab('AUG 2026'));

  expect(tab('AUG 2026')).toBeSelected();
  noHaptic();
});

test('AC 8 the focused view back button is silent', async () => {
  await show(<LabsFocusScreen marker="hemoglobin" from="lung" />);

  await fireEvent.press(button(/^Back/));

  noHaptic();
});

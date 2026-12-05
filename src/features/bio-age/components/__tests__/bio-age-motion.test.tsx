import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { FIXTURE } from '@/shared/labs/fixtures';
import { LabsRepositoryProvider } from '@/shared/labs/labs-context';
import type { LabsRepository } from '@/shared/labs/labs-repository';
import type { LabsReport, LabsSnapshot } from '@/shared/labs/types';
import { haptics } from '@/shared/motion/haptics';

import { BioAgeScreen } from '../bio-age-screen';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), dismissTo: jest.fn(), back: jest.fn(), canGoBack: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/shared/motion/haptics');
jest.mock('@/shared/motion/press-feedback', () => {
  const { createElement } = jest.requireActual('react');
  const { Pressable } = jest.requireActual('react-native');
  return { PressFeedback: (props: object) => createElement(Pressable, { ...props, accessibilityHint: 'press-feedback' }) };
});

const clients: QueryClient[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
});
afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
  jest.useRealTimers();
});

const advance = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

// Answers at once on request, so the first frame with data can be read before any animation.
let answer: (snapshot: LabsSnapshot) => void = () => {};

async function loaded(report: LabsReport = FIXTURE, snapshot: Partial<LabsSnapshot> = { source: 'network' }) {
  const repository: LabsRepository = { getReport: () => new Promise<LabsSnapshot>((resolve) => (answer = resolve)) };
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  await render(
    <QueryClientProvider client={client}>
      <LabsRepositoryProvider repository={repository}>
        <BioAgeScreen />
      </LabsRepositoryProvider>
    </QueryClientProvider>,
  );
  await advance(1000);
  await act(async () => answer({ source: 'network', report, savedAt: '2026-12-03T07:40:00.000Z', ...snapshot } as LabsSnapshot));
  await advance(0);
}

const all = (id: string) => screen.getAllByTestId(id, { includeHiddenElements: true });
const one = (id: string) => screen.getByTestId(id, { includeHiddenElements: true });
const years = () => screen.getByTestId('bio-age-years');

test('AC 4 Back, the area rows and the lever have press feedback', async () => {
  await loaded();

  const buttons = screen.getAllByRole('button');
  expect(buttons).toHaveLength(10);
  for (const button of buttons) expect(button.props.accessibilityHint).toBe('press-feedback');
  expect(haptics.tab).not.toHaveBeenCalled();
  expect(haptics.marker).not.toHaveBeenCalled();
});

test('AC 8 the VOLO Age counts up over a hidden final-value copy', async () => {
  setMotionReduced(false);
  await loaded();

  expect(years().props.children).toBe('0.0');
  expect(years().props.accessibilityLabel).toBe('34.6');
  const sizers = screen
    .getAllByText('34.6', { includeHiddenElements: true })
    .filter((node) => node.props['aria-hidden'] === true);
  expect(sizers).toHaveLength(1);
  expect(StyleSheet.flatten(sizers[0].props.style)).toMatchObject({ opacity: 0, fontSize: 92 });
  expect(StyleSheet.flatten(years().props.style)).toMatchObject({ position: 'absolute', fontSize: 92 });

  await advance(800);
  expect(years().props.children).toBe('34.6');
  expect(years().props.accessibilityLabel).toBe('34.6');
});

test('AC 9 the chart covers wipe away', async () => {
  setMotionReduced(false);
  await loaded();

  for (const id of ['ruler-wipe', 'pace-wipe']) {
    expect(one(id)).toHaveAnimatedStyle({ transform: [{ scaleX: 1 }] });
    expect(StyleSheet.flatten(one(id).props.style)).toMatchObject({ transformOrigin: 'right', pointerEvents: 'none' });
  }
  await advance(800);
  for (const id of ['ruler-wipe', 'pace-wipe']) expect(one(id)).toHaveAnimatedStyle({ transform: [{ scaleX: 0 }] });
});

test('AC 9 area tracks grow from your age', async () => {
  setMotionReduced(false);
  await loaded();

  const spans = all('area-track-span');
  expect(spans).toHaveLength(8);
  const origins = spans.map((span) => StyleSheet.flatten(span.props.style).transformOrigin);
  // Youngest first: Brain is first, Liver last.
  expect(origins[0]).toBe('right');
  expect(origins[7]).toBe('left');
  const ages = FIXTURE.areas.map((area) => area.bioAge).sort((a, b) => a - b);
  expect(origins).toEqual(ages.map((bioAge) => (bioAge > 37 ? 'left' : 'right')));
  for (const span of spans) expect(span).toHaveAnimatedStyle({ transform: [{ scaleX: 0 }] });
  for (const dot of all('area-track-dot')) expect(dot).toHaveAnimatedStyle({ opacity: 0 });

  await advance(800);
  for (const span of all('area-track-span')) expect(span).toHaveAnimatedStyle({ transform: [{ scaleX: 1 }] });
  for (const dot of all('area-track-dot')) expect(dot).toHaveAnimatedStyle({ opacity: 1 });
});

test('AC 9 without pace there is no pace wipe', async () => {
  await loaded({ ...FIXTURE, pace: { ...FIXTURE.pace, sinceTestId: 'nope' } });

  expect(one('ruler-wipe')).toBeTruthy();
  expect(screen.queryByTestId('pace-wipe', { includeHiddenElements: true })).toBeNull();
});

// Merge of volo-v3-fixes (#49): a saved copy, its Retry and the network answer keep what was drawn.
test('merge Retry from a saved copy to a network answer replays no draw and no count', async () => {
  setMotionReduced(false);
  await loaded(FIXTURE, { source: 'cache', reason: 'offline' });
  expect(screen.getByText(/^Offline · showing what was saved /)).toBeOnTheScreen();
  await advance(800);
  expect(years().props.children).toBe('34.6');
  for (const span of all('area-track-span')) expect(span).toHaveAnimatedStyle({ transform: [{ scaleX: 1 }] });

  await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
  await act(async () => answer({ source: 'network', report: FIXTURE, savedAt: '2026-12-03T07:40:00.000Z' }));
  await advance(0);

  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  expect(years().props.children).toBe('34.6');
  for (const span of all('area-track-span')) expect(span).toHaveAnimatedStyle({ transform: [{ scaleX: 1 }] });
  for (const dot of all('area-track-dot')) expect(dot).toHaveAnimatedStyle({ opacity: 1 });
  for (const id of ['ruler-wipe', 'pace-wipe']) expect(one(id)).toHaveAnimatedStyle({ transform: [{ scaleX: 0 }] });
});

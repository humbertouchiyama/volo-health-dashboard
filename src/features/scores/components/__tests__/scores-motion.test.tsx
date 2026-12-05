import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { FakeSource } from '@/shared/health/fake-source';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import { FIXTURE } from '@/shared/labs/fixtures';
import { LabsRepositoryProvider } from '@/shared/labs/labs-context';
import type { LabsRepository } from '@/shared/labs/labs-repository';
import type { LabsSnapshot } from '@/shared/labs/types';
import { haptics } from '@/shared/motion/haptics';

import { ScoresScreen } from '../scores-screen';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/shared/motion/haptics');
jest.mock('@/shared/motion/sliding-underline', () => {
  const { createElement } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return { SlidingUnderline: (props: object) => createElement(View, { ...props, testID: 'underline' }) };
});
jest.mock('@/shared/motion/press-feedback', () => {
  const { createElement } = jest.requireActual('react');
  const { Pressable } = jest.requireActual('react-native');
  return { PressFeedback: (props: object) => createElement(Pressable, { ...props, accessibilityHint: 'press-feedback' }) };
});

const IDS = ['liver', 'kidney', 'metabolic', 'heart', 'longevity', 'lung', 'brain', 'inflammation'];
const SCORES = ['181', '190', '204', '205', '205', '217', '245', '245'];
const LABELS = [
  'Liver, 181, Poor, down 11 since August',
  'Kidney, 190, Marginal, up 4 since August',
  'Metabolic, 204, Average, unchanged since August',
  'Heart, 205, Average, down 3 since August',
  'Longevity, 205, Average, unchanged since August',
  'Lung, 217, Good, up 3 since August',
  'Brain, 245, Excellent, up 3 since August',
  'Inflammation, 245, Excellent, up 4 since August',
];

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

// Answers only when told, so the first frame with data can be read before any animation.
async function show() {
  let answer: (snapshot: LabsSnapshot) => void = () => {};
  const repository: LabsRepository = { getReport: () => new Promise<LabsSnapshot>((resolve) => (answer = resolve)) };
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  await render(
    <QueryClientProvider client={client}>
      <HealthRepositoryProvider repository={new FakeSource()}>
        <LabsRepositoryProvider repository={repository}>
          <ScoresScreen />
        </LabsRepositoryProvider>
      </HealthRepositoryProvider>
    </QueryClientProvider>,
  );
  return async (snapshot: LabsSnapshot = { source: 'network', report: FIXTURE, savedAt: '2026-12-03T07:40:00.000Z' }) => {
    await act(async () => answer(snapshot));
    await advance(0);
  };
}

async function loaded() {
  const arrive = await show();
  await arrive();
}

const hidden = (id: string) => screen.getByTestId(id, { includeHiddenElements: true });
const origin = (id: string) => StyleSheet.flatten(hidden(id).props.style).transformOrigin;
const expectDrawn = (progress: number) => {
  for (const id of IDS) {
    expect(hidden(`span-${id}`)).toHaveAnimatedStyle({ transform: [{ scaleX: progress }] });
    expect(hidden(`dot-${id}`)).toHaveAnimatedStyle({ opacity: progress });
    const ring = screen.queryByTestId(`potential-${id}`, { includeHiddenElements: true });
    if (ring) expect(ring).toHaveAnimatedStyle({ opacity: progress });
  }
};
const expectValues = (values: string[]) =>
  IDS.forEach((id, i) => expect(within(screen.getByTestId(`row-${id}`)).getByText(values[i])).toBeOnTheScreen());
const tab = (name: string) => screen.getByRole('tab', { name });
const press = (name: string) => fireEvent.press(tab(name));

test('AC 5 spans, dots and rings draw in when data arrives, however late', async () => {
  setMotionReduced(false);
  const arrive = await show();
  await advance(1000);
  await arrive();

  expect(screen.getAllByTestId(/^potential-/)).toHaveLength(8);
  expectDrawn(0);
  await advance(800);
  expectDrawn(1);
});

test('AC 5 spans grow from their start in both modes and a switch does not redraw', async () => {
  setMotionReduced(false);
  await loaded();
  for (const id of IDS) expect(origin(`span-${id}`)).toBe('left');
  await advance(800);

  await press('VOLO™ Age');

  expect(origin('span-liver')).toBe('left');
  expect(origin('span-brain')).toBe('right');
  for (const area of FIXTURE.areas) {
    expect(origin(`span-${area.id}`)).toBe(area.bioAge >= 37 ? 'left' : 'right');
  }
  expectDrawn(1);
  await press('VOLO™ Score');
  expect(origin('span-brain')).toBe('left');
  expectDrawn(1);
  await advance(16);
  expectDrawn(1);
});

test('AC 6 AC 7 scores count up once, and labels are final from the first frame', async () => {
  setMotionReduced(false);
  await loaded();

  expectValues(IDS.map(() => '0'));
  expect(screen.getAllByTestId(/^row-/).map((row) => row.props.accessibilityLabel)).toEqual(LABELS);
  await advance(800);
  expectValues(SCORES);

  await press('VOLO™ Age');
  expect(within(screen.getByTestId('row-liver')).getByText('41.8')).toBeOnTheScreen();
  await press('VOLO™ Score');
  expectValues(SCORES);
  await advance(200);
  expectValues(SCORES);
});

test('AC 6 a switch mid-count shows final values and nothing replays', async () => {
  setMotionReduced(false);
  await loaded();
  await advance(200);

  await press('VOLO™ Age');
  expect(within(screen.getByTestId('row-liver')).getByText('41.8')).toBeOnTheScreen();
  await press('VOLO™ Score');

  expectValues(SCORES);
});

test('AC 6 pressing the selected mode does not cut the count', async () => {
  setMotionReduced(false);
  await loaded();

  await press('VOLO™ Score');

  expectValues(IDS.map(() => '0'));
});

test('AC 3 one underline sits under the selected mode tab, silently', async () => {
  await loaded();
  const underlines = () => screen.queryAllByTestId('underline', { includeHiddenElements: true });
  const layout = (name: string, box: { x: number; y: number; width: number; height: number }) =>
    fireEvent(tab(name), 'layout', { nativeEvent: { layout: box } });
  const underline = () => {
    expect(underlines()).toHaveLength(1);
    return underlines()[0].props;
  };
  expect(underlines()).toHaveLength(0);

  await layout('VOLO™ Age', { x: 110, y: 0, width: 80, height: 43 });
  expect(underlines()).toHaveLength(0);
  await layout('VOLO™ Score', { x: 0, y: 0, width: 88, height: 43 });
  expect(underline()).toMatchObject({ x: 0, y: 41, width: 88 });
  expect(underline().color).toEqual(expect.any(String));

  await press('VOLO™ Age');
  expect(underline()).toMatchObject({ x: 110, y: 41, width: 80 });

  await layout('VOLO™ Age', { x: 110, y: 4, width: 80, height: 43 });
  expect(underline()).toMatchObject({ y: 45 });
  await layout('VOLO™ Age', { x: 110, y: 4, width: 80, height: 50 });
  expect(underline()).toMatchObject({ y: 52 });

  expect(haptics.tab).not.toHaveBeenCalled();
  expect(haptics.marker).not.toHaveBeenCalled();
  for (const name of ['VOLO™ Score', 'VOLO™ Age']) {
    expect(StyleSheet.flatten(tab(name).props.style)).toMatchObject({ borderBottomWidth: 2, borderBottomColor: 'transparent' });
  }
});

test('AC 4 share and rows have press feedback, mode tabs do not', async () => {
  await loaded();

  expect(screen.getByRole('button', { name: 'Share scores' }).props.accessibilityHint).toBe('press-feedback');
  const rows = screen.getAllByTestId(/^row-/);
  expect(rows).toHaveLength(8);
  for (const row of rows) expect(row.props.accessibilityHint).toBe('press-feedback');
  for (const item of screen.getAllByRole('tab')) expect(item.props.accessibilityHint).toBeUndefined();
});

// Merge of volo-v3-fixes (#49): a saved copy, its Retry and the network answer keep what was drawn.
test('merge Retry from a saved copy to a network answer replays no draw and no count', async () => {
  setMotionReduced(false);
  const arrive = await show();
  await arrive({ source: 'cache', reason: 'server', report: FIXTURE, savedAt: '2026-12-03T07:40:00.000Z' });
  expect(screen.getByText(/^Couldn't update · showing what was saved /)).toBeOnTheScreen();
  await advance(800);
  expectDrawn(1);
  expectValues(SCORES);

  await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
  await arrive();

  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  expectDrawn(1);
  expectValues(SCORES);
});

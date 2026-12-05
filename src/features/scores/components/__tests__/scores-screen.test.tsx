import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AppState, StyleSheet, type AppStateStatus } from 'react-native';

import { FakeSource } from '@/shared/health/fake-source';
import type { HealthRepository } from '@/shared/health/health-repository';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import { LabsApiClient } from '@/shared/labs/api-client';
import { createFakeTransport, FAKE_BASE_URL } from '@/shared/labs/fake-transport';
import { FIXTURE } from '@/shared/labs/fixtures';
import { createMemoryLabsCache } from '@/shared/labs/labs-cache';
import { LABS_QUERY_KEY, LabsRepositoryProvider } from '@/shared/labs/labs-context';
import { createRepository, type LabsRepository } from '@/shared/labs/labs-repository';
import { LabsError, type LabsReport, type LabsSnapshot } from '@/shared/labs/types';

import { ageDiffLabel, sortAreas, type AreaView } from '../../hooks/use-scores';
import { ScoresScreen } from '../scores-screen';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const ORDER = ['Liver', 'Kidney', 'Metabolic', 'Heart', 'Longevity', 'Lung', 'Brain', 'Inflammation'];

const clients: QueryClient[] = [];

beforeEach(() => jest.clearAllMocks());
afterEach(() => clients.splice(0).forEach((client) => client.clear()));

const fakeRepository = (): LabsRepository =>
  createRepository({
    client: new LabsApiClient(FAKE_BASE_URL, createFakeTransport({ isOnline: async () => true, latencyMs: 0 })),
    cache: createMemoryLabsCache(),
    now: () => new Date(2026, 11, 3, 7, 40),
  });
const answering = (report: LabsReport): LabsRepository => ({
  getReport: async () => ({ source: 'network', report, savedAt: '2026-12-03T07:40:00.000Z' }),
});

const real = {} as HealthRepository; // only its class matters here

async function show(repository: LabsRepository = fakeRepository(), health: HealthRepository = new FakeSource()) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  await render(
    <QueryClientProvider client={client}>
      <HealthRepositoryProvider repository={health}>
        <LabsRepositoryProvider repository={repository}>
          <ScoresScreen />
        </LabsRepositoryProvider>
      </HealthRepositoryProvider>
    </QueryClientProvider>,
  );
  return client;
}
const loaded = () => screen.findByText('LOWEST FIRST');
const rows = () => screen.getAllByTestId(/^row-/);
const rowNames = () => rows().map((row) => row.props.accessibilityLabel.split(',')[0]);
const expectTexts = (...texts: string[]) => {
  for (const text of texts) expect(screen.getByText(text)).toBeOnTheScreen();
};
const header = () => screen.getByRole('header', { name: 'Scores' });
const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);
const left = (id: string) => style(id).left;
const textLeft = (text: string) => parseFloat(StyleSheet.flatten(screen.getByText(text).props.style).left);

test('AC 1 score mode shows the subtitle and eight rows, lowest first', async () => {
  await show();
  await loaded();

  expectTexts('8 AREAS · VS MEN 35–39 · NOV 18', '150', 'AVG 200', '250', 'YOUR SCORE', 'POTENTIAL', 'ROOM TO GAIN');
  expect(screen.getByRole('button', { name: 'Share scores' })).toBeOnTheScreen();
  expect(screen.getByRole('tab', { name: 'VOLO™ Score' })).toBeSelected();
  expect(rowNames()).toEqual(ORDER);
  expect(rows().map((row) => row.props.accessibilityLabel)).toEqual([
    'Liver, 181, Poor, down 11 since August',
    'Kidney, 190, Marginal, up 4 since August',
    'Metabolic, 204, Average, unchanged since August',
    'Heart, 205, Average, down 3 since August',
    'Longevity, 205, Average, unchanged since August',
    'Lung, 217, Good, up 3 since August',
    'Brain, 245, Excellent, up 3 since August',
    'Inflammation, 245, Excellent, up 4 since August',
  ]);
  expectTexts('181', 'POOR', '−11');
  expect(screen.getAllByText('+3')).toHaveLength(2);
  expect(screen.getAllByText('±0')).toHaveLength(2);
  expect(parseFloat(left('dot-liver'))).toBeCloseTo((51 / 150) * 100);
  expect(parseFloat(left('potential-liver'))).toBeCloseTo((126 / 150) * 100);
  expect(textLeft('150')).toBeCloseTo((20 / 150) * 100);
  expect(textLeft('AVG 200')).toBeCloseTo((70 / 150) * 100);
  expect(textLeft('250')).toBeCloseTo((120 / 150) * 100);
  expect(style('span-liver')).toMatchObject({ backgroundColor: '#62656E' });
  expect(style('legend-ROOM TO GAIN')).toMatchObject({ backgroundColor: '#62656E' });
});

test('AC 2 age mode shows years, bio ages and the age note', async () => {
  await show();
  await loaded();
  expect(screen.getByText(FIXTURE.summary.scoresNote)).toBeOnTheScreen();
  expect(FIXTURE.summary.scoresNote.endsWith('Liver has the most.')).toBe(true);
  expect(screen.getByText('MODEL JUPITER 1.2 · REFERENCE UK BIOBANK')).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('tab', { name: 'VOLO™ Age' }));

  expect(screen.getByRole('tab', { name: 'VOLO™ Age' })).toBeSelected();
  expectTexts('YEARS', '30', 'YOU 37', '45', '41.8', '+4.8 Y', '29.5', '−7.5 Y');
  // Two older areas and six younger ones, plus one legend entry each.
  expect(screen.getAllByText('OLDER')).toHaveLength(3);
  expect(screen.getAllByText('YOUNGER')).toHaveLength(7);
  expect(screen.getByText(FIXTURE.summary.ageNote)).toBeOnTheScreen();
  expect(screen.queryByText(FIXTURE.summary.scoresNote)).toBeNull();
  expect(screen.queryByText('ROOM TO GAIN')).toBeNull();
  expect(screen.queryByTestId('potential-liver')).toBeNull();
  expect(rowNames()).toEqual(ORDER);
  expect(screen.getByRole('button', { name: 'Liver, VOLO Age 41.8, 4.8 years older' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Brain, VOLO Age 29.5, 7.5 years younger' })).toBeOnTheScreen();
  expect(parseFloat(left('dot-liver'))).toBeCloseTo(67.2);
  expect(screen.getByText('MODEL JUPITER 1.2 · REFERENCE UK BIOBANK')).toBeOnTheScreen();
});

test('u2 AC 3 a real health source hides the demo model in both modes', async () => {
  await show(undefined, real);
  await loaded();
  expect(screen.queryByText(/MODEL|REFERENCE/)).toBeNull();
  expect(rows()).toHaveLength(8);
  expect(screen.getByText(FIXTURE.summary.scoresNote)).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('tab', { name: 'VOLO™ Age' }));

  expect(screen.queryByText(/MODEL|REFERENCE/)).toBeNull();
  expect(rows()).toHaveLength(8);
  expect(screen.getByText(FIXTURE.summary.ageNote)).toBeOnTheScreen();
});

test('u2 AC 5 a real health source shows another model as sent', async () => {
  await show(answering({ ...FIXTURE, model: { name: 'Orion', version: '2.0', reference: 'Example cohort' } }), real);
  await loaded();

  expect(screen.getByText('MODEL ORION 2.0 · REFERENCE EXAMPLE COHORT')).toBeOnTheScreen();
});

test('AC 2 the age difference label signs and rounds', () => {
  expect(ageDiffLabel(41.8 - 37)).toBe('+4.8 Y');
  expect(ageDiffLabel(29.5 - 37)).toBe('−7.5 Y');
  expect(ageDiffLabel(0)).toBe('0.0 Y');
  expect(ageDiffLabel(-0.04)).toBe('0.0 Y');
});

test('AC 3 a row press pushes the area in score mode and VOLO Age in age mode', async () => {
  await show();
  await loaded();

  await fireEvent.press(screen.getByTestId('row-kidney'));
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/area/[id]', params: { id: 'kidney' } });

  await fireEvent.press(screen.getByRole('tab', { name: 'VOLO™ Age' }));
  await fireEvent.press(screen.getByTestId('row-kidney'));
  expect(router.push).toHaveBeenLastCalledWith('/age');
});

test('AC 5 equal scores put the smaller change first, whatever the name or input order', () => {
  const area = (name: string, score: number, previousScore: number | null) => ({ name, score, previousScore }) as AreaView;
  const input = [area('Alpha', 205, 200), area('Beta', 205, null), area('Gamma', 205, 209), area('Delta', 190, 100)];

  expect(sortAreas(input).map((a) => a.name)).toEqual(['Delta', 'Gamma', 'Beta', 'Alpha']);
  expect(input[0].name).toBe('Alpha');
});

test('AC 7 AC 13 loading keeps the header over skeleton blocks', async () => {
  await show({ getReport: () => new Promise<LabsSnapshot>(() => {}) });

  expect(header()).toBeOnTheScreen();
  expect(screen.getByTestId('scores-loading')).toBeOnTheScreen();
});

test('AC 7 AC 13 an error hides the raw message and retries', async () => {
  const good = fakeRepository();
  const getReport = jest
    .fn<Promise<LabsSnapshot>, []>()
    .mockRejectedValueOnce(new LabsError('server'))
    .mockRejectedValueOnce(new Error('secret boom 181'))
    .mockImplementation(() => good.getReport());
  await show({ getReport });
  await screen.findByText('Could not load your results');
  expect(header()).toBeOnTheScreen();
  expect(getReport).toHaveBeenCalledTimes(1);

  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(getReport).toHaveBeenCalledTimes(2));
  await screen.findByText('Could not load your results');
  expect(JSON.stringify(screen.toJSON())).not.toMatch(/boom|Labs request/);

  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  await loaded();
  expect(header()).toBeOnTheScreen();
});

test.each([
  ['no areas', { ...FIXTURE, areas: [] }],
  ['no test', { ...FIXTURE, tests: [] }],
] as [string, LabsReport][])('AC 7 AC 13 %s is empty and refreshes', async (_name, report) => {
  const getReport = jest.fn(answering(report).getReport);
  await show({ getReport });
  await screen.findByText('No results yet');
  expect(header()).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(getReport).toHaveBeenCalledTimes(2));
});

test('AC 9 the test date renders without shifting a day', async () => {
  const report: LabsReport = { ...FIXTURE, tests: [...FIXTURE.tests.slice(0, 3), { ...FIXTURE.tests[3], drawnOn: '2026-11-01' }] };
  await show(answering(report));

  expect(await screen.findByText('8 AREAS · VS MEN 35–39 · NOV 1')).toBeOnTheScreen();
});

test('AC 7 with a single test there is no delta', async () => {
  const report: LabsReport = {
    ...FIXTURE,
    tests: FIXTURE.tests.slice(-1),
    areas: FIXTURE.areas.map((area) => ({ ...area, scores: area.scores.slice(-1) })),
  };
  await show(answering(report));
  await loaded();

  expect(screen.queryByText(/^[+−±]\d+$/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Liver, 181, Poor' })).toBeOnTheScreen();
});

test.each(['offline', 'server'] as const)('AC 12 a cached snapshot (%s) is ready', async (reason) => {
  await show({ getReport: async () => ({ source: 'cache', report: FIXTURE, savedAt: '2026-12-03T07:40:00.000Z', reason }) });

  await loaded();
  expect(rows()).toHaveLength(8);
  expect(header()).toBeOnTheScreen();
});

const refetchRejected = async (client: QueryClient) => {
  await act(() => client.refetchQueries({ queryKey: LABS_QUERY_KEY }));
  await waitFor(() => expect(client.getQueryState(LABS_QUERY_KEY)?.status).toBe('error'));
  // Lets the batched observer notify reach the screen.
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
};

test('u3 AC 7 a rejected refetch keeps the scores', async () => {
  const getReport = jest
    .fn<Promise<LabsSnapshot>, []>()
    .mockResolvedValueOnce({ source: 'network', report: FIXTURE, savedAt: '2026-12-03T07:40:00.000Z' })
    .mockRejectedValue(new Error('down'));
  const client = await show({ getReport });
  await loaded();

  await refetchRejected(client);

  expect(getReport).toHaveBeenCalledTimes(2);
  expect(screen.getByText('LOWEST FIRST')).toBeOnTheScreen();
  expect(rows()).toHaveLength(8);
  expect(screen.queryByText('Could not load your results')).toBeNull();
});

const OLD_COPY = new Date(2026, 0, 2, 12).toISOString();
const copy = (reason: 'offline' | 'server', savedAt = OLD_COPY): LabsSnapshot => ({ source: 'cache', report: FIXTURE, savedAt, reason });
const saved = (reason: 'offline' | 'server', savedAt?: string): LabsRepository => ({ getReport: async () => copy(reason, savedAt) });
const retryButton = () => screen.queryByRole('button', { name: 'Retry' });

test.each([
  ['offline', /^Offline · showing what was saved on /],
  ['server', /^Couldn't update · showing what was saved on /],
] as const)('u3 AC 1 a saved copy (%s) says so over the report', async (reason, line) => {
  await show(saved(reason));
  await loaded();

  expect(screen.getByText(line)).toBeOnTheScreen();
  expect(retryButton()).toBeOnTheScreen();
});

test('u3 AC 2 Retry reads again and a network answer removes the banner', async () => {
  const getReport = jest
    .fn<Promise<LabsSnapshot>, []>()
    .mockResolvedValueOnce(copy('offline'))
    .mockResolvedValue({ source: 'network', report: FIXTURE, savedAt: '2026-12-03T07:40:00.000Z' });
  await show({ getReport });
  await loaded();

  await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));

  await waitFor(() => expect(retryButton()).toBeNull());
  expect(getReport).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(/showing what was saved/)).toBeNull();
});

test('u3 AC 3 a network report has no banner and no Retry', async () => {
  await show(answering(FIXTURE));
  await loaded();

  expect(screen.queryByText(/showing what was saved/)).toBeNull();
  expect(retryButton()).toBeNull();
});

test.each([
  ['a saved copy', 0, saved('offline')],
  ['a network report', 47, answering(FIXTURE)],
] as const)('u3 AC 4 with %s the root pads %i at the top', async (_name, paddingTop, repository) => {
  // Already a jest.fn in the library mock: mockRestore would leave it returning nothing.
  const insets: jest.Mock = jest.requireMock('react-native-safe-area-context').useSafeAreaInsets;
  const original = insets.getMockImplementation()!;
  insets.mockImplementation(() => ({ top: 47, bottom: 0, left: 0, right: 0 }));
  try {
    await show(repository);
    await loaded();

    expect(StyleSheet.flatten(screen.getByTestId('scores-root').props.style).paddingTop).toBe(paddingTop);
  } finally {
    insets.mockImplementation(original);
  }
});

test.each([
  ['at', new Date(2026, 11, 3, 0, 10)],
  ['on', new Date(2026, 11, 2, 23, 50)],
] as const)('u3 AC 12 at 00:30 a copy reads "saved %s"', async (word, savedAt) => {
  jest.useFakeTimers({ now: new Date(2026, 11, 3, 0, 30), advanceTimers: true });
  try {
    await show(saved('offline', savedAt.toISOString()));
    await loaded();

    expect(screen.getByText(new RegExp(`saved ${word} `))).toBeOnTheScreen();
  } finally {
    jest.useRealTimers();
  }
});

const MUTED = '#8B8D94';
const liverAt = (bioAge: number): LabsReport => ({ ...FIXTURE, areas: FIXTURE.areas.map((a) => (a.id === 'liver' ? { ...a, bioAge } : a)) });
const ageMode = () => fireEvent.press(screen.getByRole('tab', { name: 'VOLO™ Age' }));
const inRow = (id: string) => within(screen.getByTestId(`row-${id}`));
const textColor = (id: string, text: string) => StyleSheet.flatten(inRow(id).getByText(text).props.style).color;

test('u3 AC 5 an area whose difference rounds to zero reads SAME and muted', async () => {
  await show(answering(liverAt(36.96)));
  await loaded();

  await ageMode();

  expect(textColor('liver', 'SAME')).toBe(MUTED);
  expect(textColor('liver', '0.0 Y')).toBe(MUTED);
  expect(style('dot-liver').backgroundColor).toBe(MUTED);
  expect(style('span-liver').backgroundColor).toBe(MUTED);
});

const track = (id: string) => ({ left: parseFloat(String(style(id).left)), width: parseFloat(String(style(id).width)) });

test('u3 AC 8 age rows are coloured and spanned by their difference', async () => {
  await show();
  await loaded();

  await ageMode();

  for (const [id, status, delta, color] of [
    ['liver', 'OLDER', '+4.8 Y', '#F5B661'],
    ['brain', 'YOUNGER', '−7.5 Y', '#7FB8FF'],
  ]) {
    expect(textColor(id, status)).toBe(color);
    expect(textColor(id, delta)).toBe(color);
    expect(style(`dot-${id}`).backgroundColor).toBe(color);
    expect(style(`span-${id}`).backgroundColor).toBe(color);
  }
  // From your age (48 %) to the area's age.
  expect(track('span-liver').left).toBeCloseTo(48);
  expect(track('span-liver').width).toBeCloseTo(19.2);
  expect(track('span-brain').left).toBeCloseTo(18);
  expect(track('span-brain').width).toBeCloseTo(30);
});

test('u3 AC 8 the room to gain span runs from score to potential', async () => {
  await show();
  await loaded();

  expect(track('span-liver').left).toBeCloseTo(34);
  expect(track('span-liver').width).toBeCloseTo(50);
});

test.each(['a return to the app', 'a Retry'] as const)('after midnight %s dates yesterday’s saved copy', async (trigger) => {
  const handlers = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    handlers.add(handler as (state: AppStateStatus) => void);
    return { remove: () => void handlers.delete(handler as (state: AppStateStatus) => void) } as ReturnType<typeof AppState.addEventListener>;
  });
  jest.useFakeTimers({ now: new Date(2026, 11, 3, 23, 50), advanceTimers: true });
  try {
    await show(saved('offline', new Date(2026, 11, 3, 23, 40).toISOString()));
    await loaded();
    expect(screen.getByText(/saved at 11:40 PM/)).toBeOnTheScreen();
    jest.setSystemTime(new Date(2026, 11, 4, 7));

    if (trigger === 'a Retry') await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    else await act(async () => handlers.forEach((handler) => handler('active')));

    expect(await screen.findByText(/saved on Dec 3/)).toBeOnTheScreen();
  } finally {
    jest.useRealTimers();
  }
});

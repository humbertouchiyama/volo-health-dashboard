import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AppState, processColor, StyleSheet, type AppStateStatus } from 'react-native';

import { LabsApiClient } from '@/shared/labs/api-client';
import { createFakeTransport, FAKE_BASE_URL } from '@/shared/labs/fake-transport';
import { FIXTURE } from '@/shared/labs/fixtures';
import { createMemoryLabsCache } from '@/shared/labs/labs-cache';
import { LABS_QUERY_KEY, LabsRepositoryProvider } from '@/shared/labs/labs-context';
import { createRepository, type LabsRepository } from '@/shared/labs/labs-repository';
import { LabsError, type LabsReport, type LabsSnapshot } from '@/shared/labs/types';
import { AGE_COLOR } from '@/shared/scores/age-delta';
import { DISCLAIMER } from '@/shared/scores/disclaimer';

import { toBioAgeView } from '../../hooks/use-bio-age';
import { paceGeometry, rulerX, trackPercent } from '../age-charts';
import { BioAgeScreen } from '../bio-age-screen';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), dismissTo: jest.fn(), back: jest.fn(), canGoBack: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const ORDER = ['Brain', 'Inflammation', 'Lung', 'Longevity', 'Heart', 'Metabolic', 'Kidney', 'Liver'];
const RULER = 'Age ruler from 25 to 50. VOLO Age 34.6, your age 37';
const PACE = 'Calendar age 36.3 to 37.0 and VOLO Age 35.9 to 34.6 across 4 tests';

const clients: QueryClient[] = [];

beforeEach(() => jest.clearAllMocks());
afterEach(() => clients.splice(0).forEach((client) => client.clear()));

const fakeRepository = (): LabsRepository =>
  createRepository({
    client: new LabsApiClient(FAKE_BASE_URL, createFakeTransport({ isOnline: async () => true, latencyMs: 0 })),
    cache: createMemoryLabsCache(),
    now: () => new Date(2026, 11, 3, 12),
  });
const answering = (report: LabsReport): LabsRepository => ({
  getReport: async () => ({ source: 'network', report, savedAt: '2026-12-03T07:40:00.000Z' }),
});
// The latest test at the given VOLO Age.
const aged = (bioAge: number): LabsReport => ({
  ...FIXTURE,
  tests: [...FIXTURE.tests.slice(0, -1), { ...FIXTURE.tests[FIXTURE.tests.length - 1], bioAge }],
});

async function show(repository: LabsRepository = fakeRepository()) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  await render(
    <QueryClientProvider client={client}>
      <LabsRepositoryProvider repository={repository}>
        <BioAgeScreen />
      </LabsRepositoryProvider>
    </QueryClientProvider>,
  );
  return client;
}
const loaded = () => screen.findByTestId('bio-age-years');
const back = () => screen.getByRole('button', { name: 'Back' });
const areaRows = () => screen.getAllByRole('button', { name: /, VOLO Age / });
const colorOf = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style).color;

test('AC 1 ready shows the VOLO Age, the difference and the disclaimer', async () => {
  await show();

  expect(await loaded()).toHaveTextContent('34.6');
  for (const text of ['VOLO™ AGE', 'biological years', '2.4 YEARS YOUNGER THAN YOUR AGE', DISCLAIMER]) {
    expect(screen.getByText(text)).toBeOnTheScreen();
  }
  expect(DISCLAIMER).toBe('Estimates from models in development. Not a diagnosis; review results with your doctor.');
  expect(colorOf('2.4 YEARS YOUNGER THAN YOUR AGE')).toBe(AGE_COLOR.younger);
  expect(screen.getByTestId('bio-age-ready')).toBeOnTheScreen();
});

test('AC 2 pace shows both changes and the charts read their numbers out', async () => {
  await show();
  await loaded();

  expect(screen.getByText('PACE OF AGING · SINCE FEB')).toBeOnTheScreen();
  expect(screen.getByText('+0.8 yrs')).toBeOnTheScreen();
  expect(screen.getByText('−1.3 yrs')).toBeOnTheScreen();
  expect(colorOf('−1.3 yrs')).toBe(AGE_COLOR.younger);
  expect(screen.getByRole('image', { name: PACE })).toBeOnTheScreen();
  expect(screen.getByRole('image', { name: RULER })).toBeOnTheScreen();
});

test.each([
  [0.4, '+0.4 yrs', AGE_COLOR.older],
  [0, '0.0 yrs', '#EDEDEF'],
])('AC 2 a biology change of %s is coloured by its sign', async (biologicalYears, text, color) => {
  await show(answering({ ...FIXTURE, pace: { ...FIXTURE.pace, biologicalYears } }));
  await loaded();

  expect(colorOf(text)).toBe(color);
});

test('AC 3 eight areas, youngest first, with age and signed difference', async () => {
  await show();
  await loaded();

  expect(screen.getByText('BY AREA · VS YOUR AGE')).toBeOnTheScreen();
  expect(areaRows().map((row) => row.props.accessibilityLabel.split(',')[0])).toEqual(ORDER);
  expect(screen.getByRole('button', { name: 'Brain, VOLO Age 29.5, 7.5 years younger' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Liver, VOLO Age 41.8, 4.8 years older' })).toBeOnTheScreen();
  for (const text of ['29.5', '−7.5', '41.8', '+4.8']) expect(screen.getByText(text)).toBeOnTheScreen();
  expect(colorOf('−7.5')).toBe(AGE_COLOR.younger);
  expect(colorOf('+4.8')).toBe(AGE_COLOR.older);
});

test('AC 3 equal ages order by name and an area at your age says so', async () => {
  const areas = FIXTURE.areas.map((area) => ({ ...area, bioAge: 37 }));
  await show(answering({ ...FIXTURE, areas }));
  await loaded();

  expect(areaRows().map((row) => row.props.accessibilityLabel.split(',')[0])).toEqual([...ORDER].sort());
  expect(screen.getByRole('button', { name: 'Liver, VOLO Age 37.0, same as your age' })).toBeOnTheScreen();
  expect(screen.getAllByText('0.0')).toHaveLength(8);
});

test('AC 4 a row and the lever open the area', async () => {
  await show();
  await loaded();

  await fireEvent.press(screen.getByRole('button', { name: /^Kidney, VOLO Age / }));
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/area/[id]', params: { id: 'kidney' } });

  expect(screen.getByText('BIGGEST OPPORTUNITY')).toBeOnTheScreen();
  await fireEvent.press(screen.getByText(FIXTURE.summary.biggestLever));
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/area/[id]', params: { id: 'liver' } });
  expect(router.push).toHaveBeenCalledTimes(2);
});

test('u3 AC 1 Back returns to the caller when there is history', async () => {
  jest.mocked(router.canGoBack).mockReturnValue(true);
  await show();
  await loaded();

  await fireEvent.press(back());

  expect(router.back).toHaveBeenCalledTimes(1);
  expect(router.dismissTo).not.toHaveBeenCalled();
});

test('u3 AC 2 Back without history dismisses to Today', async () => {
  jest.mocked(router.canGoBack).mockReturnValue(false);
  await show();
  await loaded();

  await fireEvent.press(back());

  expect(router.dismissTo).toHaveBeenCalledTimes(1);
  expect(router.dismissTo).toHaveBeenCalledWith('/');
  expect(router.back).not.toHaveBeenCalled();
});

test.each([
  [39, '2.0 YEARS OLDER THAN YOUR AGE', AGE_COLOR.older, 'Age ruler from 25 to 50. VOLO Age 39.0, your age 37'],
  [37, 'SAME AS YOUR AGE', '#8B8D94', 'Age ruler from 25 to 50. VOLO Age 37.0, your age 37'],
])('AC 5 a VOLO Age of %s reads %s', async (bioAge, text, color, ruler) => {
  await show(answering(aged(bioAge)));
  await loaded();

  expect(colorOf(text)).toBe(color);
  expect(screen.getByRole('image', { name: ruler })).toBeOnTheScreen();
});

test.each([
  ['an unknown first test', 'nope'],
  ['a single point', '2026-11'],
])('AC 5 pace is hidden for %s', async (_name, sinceTestId) => {
  await show(answering({ ...FIXTURE, pace: { ...FIXTURE.pace, sinceTestId } }));
  await loaded();

  expect(screen.queryByText(/PACE OF AGING/)).toBeNull();
  expect(screen.queryByRole('image', { name: /^Calendar age/ })).toBeNull();
  expect(areaRows()).toHaveLength(8);
});

test('AC 5 pace starts at the named test', () => {
  const view = toBioAgeView({ ...FIXTURE, pace: { ...FIXTURE.pace, sinceTestId: '2026-08' } });

  expect(view?.pace?.sinceMonth).toBe('AUG');
  expect(view?.pace?.points).toEqual([
    { month: 'AUG', bio: 35.2, calendar: 36.8 },
    { month: 'NOV', bio: 34.6, calendar: 37 },
  ]);
});

test('AC 6 loading keeps the header', async () => {
  await show({ getReport: () => new Promise<LabsSnapshot>(() => {}) });

  expect(screen.getByLabelText('Loading your results')).toBeOnTheScreen();
  expect(back()).toBeOnTheScreen();
  expect(screen.getByText('VOLO™ AGE')).toBeOnTheScreen();
});

test('AC 6 an error hides the raw message and retry reaches ready', async () => {
  const good = fakeRepository();
  const getReport = jest
    .fn<Promise<LabsSnapshot>, []>()
    .mockRejectedValueOnce(new Error('secret boom 34.6'))
    .mockImplementation(() => good.getReport());
  await show({ getReport });
  await screen.findByText('Could not load your results');
  expect(back()).toBeOnTheScreen();
  expect(getReport).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(screen.toJSON())).not.toMatch(/boom/);

  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

  expect(await loaded()).toHaveTextContent('34.6');
});

test.each([
  ['no areas', { ...FIXTURE, areas: [] }],
  ['no test', { ...FIXTURE, tests: [] }],
] as [string, LabsReport][])('AC 6 %s is empty and refreshes', async (_name, report) => {
  const repository = fakeRepository();
  const getReport = jest.spyOn(repository, 'getReport').mockImplementation(answering(report).getReport);
  await show(repository);
  await screen.findByText('No results yet');
  expect(back()).toBeOnTheScreen();
  getReport.mockRestore();

  await fireEvent.press(screen.getByRole('button', { name: 'Refresh' }));

  expect(await loaded()).toHaveTextContent('34.6');
});

test('AC 6 a cached snapshot is ready', async () => {
  await show({
    getReport: async () => ({ source: 'cache', report: FIXTURE, savedAt: '2026-12-03T07:40:00.000Z', reason: 'offline' }),
  });

  expect(await loaded()).toHaveTextContent('34.6');
});

test.each(['a return to the app', 'a Retry'] as const)('after midnight %s dates yesterday’s saved copy', async (trigger) => {
  const handlers = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    handlers.add(handler as (state: AppStateStatus) => void);
    return { remove: () => void handlers.delete(handler as (state: AppStateStatus) => void) } as ReturnType<typeof AppState.addEventListener>;
  });
  jest.useFakeTimers({ now: new Date(2026, 11, 3, 23, 50), advanceTimers: true });
  try {
    const savedAt = new Date(2026, 11, 3, 23, 40).toISOString();
    await show({ getReport: async () => ({ source: 'cache', report: FIXTURE, savedAt, reason: 'offline' }) });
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

test('AC 6 a server error from the labs client is an error', async () => {
  await show({ getReport: () => Promise.reject(new LabsError('server')) });

  expect(await screen.findByText('Could not load your results')).toBeOnTheScreen();
});

test('AC 3 (u5) the ruler centres every number on its tick, 25 and 50 included', async () => {
  await show();
  await loaded();

  expect(screen.getByTestId('bio-age-ruler').props).toMatchObject({ minX: -4, minY: 0, vbWidth: 358, vbHeight: 70 });
  const xs = screen.getAllByTestId('bio-age-ruler-number').map((node) => Number(node.props.x[0]));
  expect(xs).toHaveLength(6);
  [4, 72.4, 140.8, 209.2, 277.6, 346].forEach((x, i) => expect(xs[i]).toBeCloseTo(x));
});

test('AC 7 the ruler places ages and clamps them', () => {
  expect(rulerX(37)).toBeCloseTo(168.2, 1);
  expect(rulerX(34.6)).toBeCloseTo(135.3, 1);
  expect(rulerX(10)).toBe(4);
  expect(rulerX(90)).toBe(346);
});

test('AC 7 the area track clamps to 28 to 44', () => {
  expect(trackPercent(37)).toBeCloseTo(56.25);
  expect(trackPercent(12)).toBe(0);
  expect(trackPercent(80)).toBe(100);
});

test('AC 7 pace geometry matches the design', () => {
  const view = toBioAgeView(FIXTURE);
  const points = paceGeometry(view?.pace?.points ?? []);

  expect(points.map((p) => p.x)).toEqual([16, 122, 228, 334]);
  expect(points.map((p) => Math.round(p.bioY))).toEqual([46, 59, 64, 80]);
  expect(points.map((p) => Math.round(p.calendarY))).toEqual([36, 31, 23, 18]);
});

test.each([
  ['a flat series', [{ bio: 37, calendar: 37 }, { bio: 37, calendar: 37 }]],
  ['a single point', [{ bio: 35, calendar: 36 }]],
  ['ages far outside the ruler', [{ bio: 3, calendar: 120 }, { bio: 140, calendar: 1 }]],
])('AC 7 %s stays inside the viewBox', (_name, series) => {
  for (const { x, bioY, calendarY } of paceGeometry(series)) {
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThanOrEqual(350);
    for (const y of [bioY, calendarY]) {
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(130);
    }
  }
});

test('AC 7 a single point sits in the middle', () => {
  expect(paceGeometry([{ bio: 35, calendar: 36 }])[0].x).toBe(175);
});

// Mid-month dates would hide a UTC parse (spec u10).
test('AC 8 pace months come from the date alone', () => {
  const firsts = { ...FIXTURE, tests: FIXTURE.tests.map((t) => ({ ...t, drawnOn: `${t.drawnOn.slice(0, 8)}01` })) };
  for (const report of [FIXTURE, firsts]) {
    expect(toBioAgeView(report)?.pace?.points.map((p) => p.month)).toEqual(['FEB', 'MAY', 'AUG', 'NOV']);
  }
});

test('u3 AC 7 a rejected refetch keeps the VOLO Age', async () => {
  const getReport = jest
    .fn<Promise<LabsSnapshot>, []>()
    .mockResolvedValueOnce({ source: 'network', report: FIXTURE, savedAt: '2026-12-03T07:40:00.000Z' })
    .mockRejectedValue(new Error('down'));
  const client = await show({ getReport });
  await loaded();

  await act(() => client.refetchQueries({ queryKey: LABS_QUERY_KEY }));
  await waitFor(() => expect(client.getQueryState(LABS_QUERY_KEY)?.status).toBe('error'));
  // Lets the batched observer notify reach the screen.
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

  expect(getReport).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId('bio-age-years')).toHaveTextContent('34.6');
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

    expect(StyleSheet.flatten(screen.getByTestId('bio-age-root').props.style).paddingTop).toBe(paddingTop);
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
const areaRow = (name: string) => within(screen.getByRole('button', { name: new RegExp(`^${name}, VOLO Age `) }));
const background = (name: string, id: string) => StyleSheet.flatten(areaRow(name).getByTestId(id).props.style).backgroundColor;
const paint = (id: string, prop: 'fill' | 'stroke') => screen.getByTestId(id).props[prop].payload;

test('u3 AC 6 an area at your age has a muted difference, track bar and dot', async () => {
  const areas = FIXTURE.areas.map((a) => (a.id === 'liver' ? { ...a, bioAge: 36.96 } : a));
  await show(answering({ ...FIXTURE, areas }));
  await loaded();

  expect(StyleSheet.flatten(areaRow('Liver').getByText('0.0').props.style).color).toBe(MUTED);
  expect(background('Liver', 'area-track-dot')).toBe(MUTED);
  expect(background('Liver', 'area-track-span')).toBe(MUTED);
});

test('u3 AC 6 a VOLO Age that rounds to your age mutes the ruler', async () => {
  await show(answering(aged(36.96)));
  await loaded();

  expect(paint('bio-age-ruler-volo', 'stroke')).toBe(processColor(MUTED));
  expect(paint('bio-age-ruler-label', 'fill')).toBe(processColor(MUTED));
  expect(paint('bio-age-ruler-band', 'fill')).toBe(processColor(MUTED));
});

const prop = (id: string, name: string) => screen.getByTestId(id).props[name];
const trackLeft = (name: string, id: string) => StyleSheet.flatten(areaRow(name).getByTestId(id).props.style).left;

test('u3 AC 9 the ruler markers sit at your age and VOLO Age', async () => {
  await show();
  await loaded();

  expect(Number(prop('bio-age-ruler-you', 'x1'))).toBeCloseTo(rulerX(37));
  expect(Number(prop('bio-age-ruler-volo', 'x1'))).toBeCloseTo(rulerX(34.6));
});

test('u3 AC 9 the pace lines follow their own series', async () => {
  await show();
  await loaded();

  expect(prop('bio-age-pace-calendar', 'd')).toBe('M16 36.1 122 30.9 228 23.2 334 18.0');
  expect(prop('bio-age-pace-volo', 'd')).toBe('M16 46.4 122 59.3 228 64.5 334 80.0');
});

test('u3 AC 9 the area track places your age and the area', async () => {
  await show();
  await loaded();

  expect(trackLeft('Liver', 'area-track-you')).toBe('56.25%');
  expect(parseFloat(String(trackLeft('Liver', 'area-track-dot')))).toBeCloseTo(86.25);
});

test('u3 AC 9 the ruler and track colours follow older and younger', async () => {
  await show();
  await loaded();

  expect(paint('bio-age-ruler-volo', 'stroke')).toBe(processColor(AGE_COLOR.younger));
  for (const id of ['area-track-span', 'area-track-dot']) {
    expect(background('Liver', id)).toBe('#F5B661');
    expect(background('Brain', id)).toBe('#7FB8FF');
  }

  await screen.unmount();
  await show(answering(aged(39)));
  await loaded();

  expect(paint('bio-age-ruler-volo', 'stroke')).toBe(processColor('#F5B661'));
});

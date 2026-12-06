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
import { barGeometry, flagFor, OPTIMAL_BAND } from '@/shared/labs/marker-view';
import { LabsError, type LabsReport, type LabsSnapshot } from '@/shared/labs/types';

import { chartGeometry } from '../../hooks/use-labs';
import { LabsScreen } from '../labs-screen';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), setParams: jest.fn() },
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const clients: QueryClient[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  // Date only: the saved-copy labels depend on today.
  jest.useFakeTimers({ now: new Date(2026, 11, 3, 12), advanceTimers: true });
});
afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
  jest.useRealTimers();
});

const fakeRepository = (): LabsRepository =>
  createRepository({
    client: new LabsApiClient(FAKE_BASE_URL, createFakeTransport({ isOnline: async () => true, latencyMs: 0 })),
    cache: createMemoryLabsCache(),
    now: () => new Date(),
  });
const network = (report: LabsReport = FIXTURE): LabsSnapshot => ({ source: 'network', report, savedAt: new Date().toISOString() });
const cached = (reason: 'offline' | 'server', savedAt: Date): LabsSnapshot => ({
  source: 'cache',
  report: FIXTURE,
  savedAt: savedAt.toISOString(),
  reason,
});
const answering = (...answers: (LabsSnapshot | Error)[]) => {
  let call = 0;
  return {
    getReport: jest.fn(async () => {
      const answer = answers[Math.min(call++, answers.length - 1)];
      if (answer instanceof Error) throw answer;
      return answer;
    }),
  };
};

async function show(repository: LabsRepository = fakeRepository()) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  await render(
    <QueryClientProvider client={client}>
      <LabsRepositoryProvider repository={repository}>
        <LabsScreen />
      </LabsRepositoryProvider>
    </QueryClientProvider>,
  );
}
const ready = async (repository?: LabsRepository) => {
  await show(repository);
  await screen.findByText('COMPREHENSIVE PANEL · 42 BIOMARKERS');
};
const header = () => screen.getByRole('header', { name: 'Labs' });
const draw = (name: string) => screen.getByRole('tab', { name });
const pick = (name: string) => fireEvent.press(draw(name));
const row = (name: string) => screen.getByTestId(`marker-${name}`);
const rowNames = () => screen.queryAllByTestId(/^marker-/).map((node) => String(node.props.testID).slice('marker-'.length));
const inRow = (name: string, ...texts: (string | RegExp)[]) => {
  for (const text of texts) expect(within(row(name)).getByText(text)).toBeOnTheScreen();
};
const expectTexts = (...texts: string[]) => {
  for (const text of texts) expect(screen.getByText(text)).toBeOnTheScreen();
};
const strip = () => ({
  in: screen.queryAllByTestId('labs-strip-in'),
  out: screen.queryAllByTestId('labs-strip-out'),
});
const counts = (inRange: number, out: number) => {
  expect(strip().in).toHaveLength(inRange);
  expect(strip().out).toHaveLength(out);
  expectTexts(`${inRange} IN RANGE`, `${out} OUT OF RANGE`);
};
const OUT = ['ALT', 'GGT', 'Triglycerides', 'ApoB', 'LDL-C', 'eGFR', 'Creatinine', 'Omega-3 index'];
const ALT_LABEL = 'ALT across tests: 31, 36, 44, 52. Optimal 7 to 35';

test('AC 1 the header shows while loading and the panel line once ready', async () => {
  await show(answering(network()));
  expect(header()).toBeOnTheScreen();
  expect(await screen.findByText('COMPREHENSIVE PANEL · 42 BIOMARKERS')).toBeOnTheScreen();
  expect(header()).toBeOnTheScreen();
});

test('AC 2 the selector has four draws, NOV selected, and a disabled next draw', async () => {
  await ready();
  for (const name of ['FEB 2026', 'MAY 2026', 'AUG 2026', 'NOV 2026', 'JAN NEXT']) expect(draw(name)).toBeOnTheScreen();
  expect(screen.getAllByText('2026')).toHaveLength(4);
  expectTexts('FEB', 'MAY', 'AUG', 'NOV', 'NEXT', 'JAN');
  expect(draw('NOV 2026')).toBeSelected();
  expect(draw('JAN NEXT')).toBeDisabled();

  await pick('JAN NEXT');

  expect(draw('NOV 2026')).toBeSelected();
  expect(draw('JAN NEXT')).not.toBeSelected();
  counts(34, 8);
});

test('AC 3 the strip has one segment per panel biomarker with the out ones last', async () => {
  await ready();
  counts(34, 8);
  const segments = screen.getAllByTestId(/^labs-strip-(in|out)$/);
  expect(segments).toHaveLength(42);
  expect(segments.slice(34).map((node) => node.props.testID)).toEqual(Array(8).fill('labs-strip-out'));
  for (const segment of strip().out) expect(StyleSheet.flatten(segment.props.style).backgroundColor).toBe('#FF8A73');
});

test('AC 4 each draw recounts, and the history stops at it', async () => {
  await ready();

  await pick('AUG 2026');
  expect(draw('AUG 2026')).toBeSelected();
  counts(35, 7);
  inRow('ALT', '44', '+8 VS MAY');
  expect(screen.getByLabelText('ALT across tests: 31, 36, 44. Optimal 7 to 35')).toBeOnTheScreen();
  expect(screen.getAllByTestId('labs-dot')).toHaveLength(3);

  await pick('MAY 2026');
  counts(34, 8);

  await pick('FEB 2026');
  counts(35, 7);
  await fireEvent.press(screen.getByRole('tab', { name: 'All results' }));
  expect(rowNames()).toHaveLength(21);
  expect(screen.getAllByText('FIRST TEST')).toHaveLength(21);
  expect(screen.getAllByTestId('labs-dot')).toHaveLength(1);
});

test('AC 5 the filter lists out of range markers or all of them', async () => {
  await ready();
  expect(screen.getByRole('tab', { name: 'Out of range' })).toBeSelected();
  expect(rowNames()).toEqual(OUT);
  expectTexts('8 of 42 out of optimal range');

  await fireEvent.press(screen.getByRole('tab', { name: 'All results' }));

  expect(screen.getByRole('tab', { name: 'All results' })).toBeSelected();
  expect(rowNames()).toEqual([
    ...OUT,
    ...['hs-CRP', 'HbA1c', 'Fasting glucose', 'Homocysteine'],
    ...['Hemoglobin', 'RDW', 'Albumin', 'Cystatin C', 'BUN', 'HDL-C', 'Vitamin B12', 'White cells', 'Ferritin'],
  ]);
  expectTexts('21 key biomarkers shown of 42');
});

test('AC 5 a draw with nothing out of range lists no row', async () => {
  const markers = FIXTURE.markers.map((marker) => ({ ...marker, values: marker.values.map(() => marker.optimalHigh) }));
  await ready(answering(network({ ...FIXTURE, markers })));

  expect(rowNames()).toEqual([]);
  expectTexts('0 of 42 out of optimal range');
  counts(42, 0);
});

test('AC 6 rows show value, unit, optimal range, flag and change', async () => {
  await ready();
  inRow('ALT', '52', 'U/L', /OPTIMAL 7–35/, /HIGH/, '+8 VS AUG');
  inRow('eGFR', /LOW/);
  inRow('Triglycerides', /OPTIMAL <100/);
  inRow('Creatinine', '−0.02 VS AUG');

  await fireEvent.press(screen.getByRole('tab', { name: 'All results' }));

  inRow('HbA1c', /IN RANGE/, 'NO CHANGE');
});

test('AC 7 one row is open at a time, ALT first', async () => {
  await ready();
  expect(row('ALT')).toBeExpanded();
  expect(row('GGT')).toBeCollapsed();
  expect(screen.getByLabelText(ALT_LABEL)).toBeOnTheScreen();
  expect(screen.getByRole('link', { name: 'LIVER · STRENGTH 9/10' })).toBeOnTheScreen();
  expect(screen.getByRole('link', { name: 'METABOLIC · STRENGTH 5/10' })).toBeOnTheScreen();

  await fireEvent.press(row('ALT'));
  expect(row('ALT')).toBeCollapsed();
  expect(screen.queryByLabelText(ALT_LABEL)).toBeNull();
  expect(screen.queryAllByRole('link')).toHaveLength(0);

  await fireEvent.press(row('GGT'));
  expect(row('GGT')).toBeExpanded();
  expect(row('ALT')).toBeCollapsed();
  expect(screen.getAllByLabelText(/across tests/)).toHaveLength(1);

  await pick('AUG 2026');
  await fireEvent.press(screen.getByRole('tab', { name: 'All results' }));
  expect(row('GGT')).toBeExpanded();
});

test('AC 8 an area chip opens its area', async () => {
  await ready();

  await fireEvent.press(screen.getByRole('link', { name: 'LIVER · STRENGTH 9/10' }));

  expect(router.push).toHaveBeenCalledTimes(1);
  expect(router.push).toHaveBeenCalledWith({ pathname: '/area/[id]', params: { id: 'liver' } });
});

test('AC 9 the drawn buttons do nothing', async () => {
  const repository = answering(network());
  await ready(repository);
  const reads = repository.getReport.mock.calls.length;

  for (const name of ['Full report', 'Reschedule', 'Upload results']) await fireEvent.press(screen.getByRole('button', { name }));

  for (const call of Object.values(router)) expect(call).not.toHaveBeenCalled();
  expect(repository.getReport).toHaveBeenCalledTimes(reads);
});

test('AC 10 AC 16 the next draw card computes the weekday from the date', async () => {
  await ready();
  expectTexts('NEXT DRAW · TUE, JAN 12 · 8:00 AM', FIXTURE.nextDraw.note, 'FEB', 'MAY', 'AUG', 'NOV');
});

test('AC 11 loading shows the skeleton', async () => {
  await show({ getReport: () => new Promise<LabsSnapshot>(() => {}) });
  expect(header()).toBeOnTheScreen();
  expect(screen.getByTestId('labs-loading')).toBeOnTheScreen();
});

test.each([
  ['no draw', { ...FIXTURE, tests: [] }],
  ['no marker', { ...FIXTURE, markers: [] }],
])('AC 11 %s shows the empty state', async (_name, report) => {
  const repository = answering(network(report), network());
  await show(repository);
  expect(await screen.findByText('No blood results yet')).toBeOnTheScreen();
  expect(header()).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('button', { name: 'Refresh' }));

  expect(await screen.findByText('34 IN RANGE')).toBeOnTheScreen();
});

test('AC 11 a failed read shows fixed copy, and Try again reaches fresh rows', async () => {
  const repository = answering(new LabsError('server'), network());
  await show(repository);
  expect(await screen.findByText('Could not load your results')).toBeOnTheScreen();
  expect(header()).toBeOnTheScreen();
  expect(screen.queryByText(/Labs request failed/)).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByText('34 IN RANGE')).toBeOnTheScreen();
  expect(rowNames()).toEqual(OUT);
  expect(screen.queryByText(/showing what was saved/)).toBeNull();
  expect(repository.getReport).toHaveBeenCalledTimes(2);
});

test.each([
  ['offline', 'Offline · showing what was saved at 7:40 AM', new Date(2026, 11, 3, 7, 40)],
  ['server', "Couldn't update · showing what was saved at 7:40 AM", new Date(2026, 11, 3, 7, 40)],
  ['offline', 'Offline · showing what was saved on Dec 2', new Date(2026, 11, 2, 7, 40)],
  ['server', "Couldn't update · showing what was saved on Dec 2", new Date(2026, 11, 2, 23, 59)],
] as const)('AC 11 AC 16 a saved copy (%s) says %s, and Retry clears it', async (reason, label, savedAt) => {
  const repository = answering(cached(reason, savedAt), network());
  await ready(repository);
  expectTexts(label, 'NEXT DRAW · TUE, JAN 12 · 8:00 AM');
  expect(header()).toBeOnTheScreen();
  expect(rowNames()).toEqual(OUT);

  await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));

  await waitFor(() => expect(screen.queryByText(/showing what was saved/)).toBeNull());
  expect(repository.getReport).toHaveBeenCalledTimes(2);
  expect(rowNames()).toEqual(OUT);
});

test.each(['a return to the app', 'a Retry'] as const)('after midnight %s dates yesterday’s saved copy', async (trigger) => {
  const handlers = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    handlers.add(handler as (state: AppStateStatus) => void);
    return { remove: () => void handlers.delete(handler as (state: AppStateStatus) => void) } as ReturnType<typeof AppState.addEventListener>;
  });
  jest.setSystemTime(new Date(2026, 11, 3, 23, 50));
  await ready(answering(cached('offline', new Date(2026, 11, 3, 23, 40))));
  expect(screen.getByText(/saved at 11:40 PM/)).toBeOnTheScreen();
  jest.setSystemTime(new Date(2026, 11, 4, 7));

  if (trigger === 'a Retry') await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
  else await act(async () => handlers.forEach((handler) => handler('active')));

  expect(await screen.findByText(/saved on Dec 3/)).toBeOnTheScreen();
});

const markLeft = () => parseFloat(StyleSheet.flatten(within(row('ALT')).getByTestId('labs-mark').props.style).left);

test('v3f u1 AC 9 the range mark follows the picked draw', async () => {
  await ready();
  expect(markLeft()).toBeCloseTo(65);

  await pick('AUG 2026');
  expect(markLeft()).toBeCloseTo(55);

  await pick('FEB 2026');
  await fireEvent.press(screen.getByRole('tab', { name: 'All results' }));
  expect(markLeft()).toBeCloseTo(38.75);
});

test('v3f u1 AC 3 a failed refetch keeps the report on screen', async () => {
  const repository = answering(network(), new LabsError('server'));
  await ready(repository);
  const client = clients[clients.length - 1];

  await act(() => client.refetchQueries({ queryKey: LABS_QUERY_KEY }));

  await waitFor(() => expect(client.getQueryState(LABS_QUERY_KEY)?.status).toBe('error'));
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  expectTexts('COMPREHENSIVE PANEL · 42 BIOMARKERS');
  expect(rowNames()).toEqual(OUT);
  expect(screen.queryByText('Could not load your results')).toBeNull();
  expect(repository.getReport).toHaveBeenCalledTimes(2);
});

test('v3f u1 AC 10 the first out of range marker opens, not the first marker', async () => {
  const first = ['HbA1c', 'GGT', 'ALT'].map((name) => FIXTURE.markers.find((marker) => marker.name === name)!);
  const markers = [...first, ...FIXTURE.markers.filter((marker) => !first.includes(marker))];
  await ready(answering(network({ ...FIXTURE, markers })));

  expect(row('GGT')).toBeExpanded();
  expect(row('ALT')).toBeCollapsed();
});

const about = (name: string) => FIXTURE.markers.find((m) => m.name === name)!.description;

test('AC 4 (u5) only the open row describes its marker', async () => {
  await ready();
  expect(screen.getByText('An enzyme released when liver cells are stressed.')).toBeOnTheScreen();
  expect(screen.queryByText(about('GGT'))).toBeNull();

  await fireEvent.press(row('GGT'));

  expect(screen.getByText(about('GGT'))).toBeOnTheScreen();
  expect(screen.queryByText(about('ALT'))).toBeNull();
});

test('AC 4 (u5) the description is the report text', async () => {
  const markers = FIXTURE.markers.map((marker) => ({ ...marker, description: `Changed text for ${marker.name}.` }));
  await ready(answering(network({ ...FIXTURE, markers })));

  expect(screen.getByText('Changed text for ALT.')).toBeOnTheScreen();
  expect(screen.queryByText(about('ALT'))).toBeNull();
});

test('AC 5 (u5) in-range bars are the brighter green and the history band is unchanged', async () => {
  await ready();

  expect(OPTIMAL_BAND).toBe('#3E7A57');
  for (const segment of strip().in) expect(StyleSheet.flatten(segment.props.style).backgroundColor).toBe('#3E7A57');
  expect(StyleSheet.flatten(within(row('ALT')).getByTestId('labs-band').props.style).backgroundColor).toBe('#3E7A57');
  expect(screen.getByTestId('labs-history-band').props.fill).toEqual({ type: 0, payload: processColor('#2F5A41') });
});

test('AC 7 (u5) the area chips are 38 tall', async () => {
  await ready();

  for (const name of ['LIVER · STRENGTH 9/10', 'METABOLIC · STRENGTH 5/10']) {
    expect(StyleSheet.flatten(screen.getByRole('link', { name }).props.style).minHeight).toBe(38);
  }
});

test('AC 12 the ALT bar geometry', () => {
  const bar = barGeometry(52, [7, 35], [0, 80]);
  expect(bar.bandLeft).toBeCloseTo(8.75);
  expect(bar.bandWidth).toBeCloseTo(35);
  expect(bar.mark).toBeCloseTo(65);
  expect(barGeometry(400, [7, 35], [0, 80]).mark).toBe(100);
  expect(barGeometry(20, [null, 80], [40, 160])).toMatchObject({ bandLeft: 0, mark: 0 });
});

test('AC 12 the ALT chart geometry', () => {
  const chart = chartGeometry([31, 36, 44, 52], 3, [7, 35], 0);
  expect(chart.points.map((p) => p.x)).toEqual([20, 123, 226, 329]);
  expect(chart.points[3].y.toFixed(1)).toBe('10.6');
  expect(chart.bandY.toFixed(1)).toBe('22.2');
  expect(chart.bandHeight.toFixed(1)).toBe('19.1');
  expect(chartGeometry([31, 36, 44, 52], 1, [7, 35], 0).points).toHaveLength(2);
});

test('every draw stays inside the 350-wide chart', () => {
  const five = chartGeometry([31, 36, 44, 52, 40], 4, [7, 35], 0).points.map((p) => p.x);
  expect(five).toEqual([20, 97.5, 175, 252.5, 330]);
  expect(chartGeometry([31], 0, [7, 35], 0).points.map((p) => p.x)).toEqual([20]);
});

test('AC 12 range limits are inclusive and a null low has no bound', () => {
  expect(flagFor(35, 7, 35)).toBe('IN RANGE');
  expect(flagFor(7, 7, 35)).toBe('IN RANGE');
  expect(flagFor(35.01, 7, 35)).toBe('HIGH');
  expect(flagFor(6.9, 7, 35)).toBe('LOW');
  expect(flagFor(0, null, 100)).toBe('IN RANGE');
});

it('puts the open marker explanation in a panel-colored box', async () => {
  await ready();
  const style = StyleSheet.flatten(screen.getByTestId('labs-detail').props.style);
  expect(style.backgroundColor).toBe('#141418'); // labs-explanation-panel AC 1
});

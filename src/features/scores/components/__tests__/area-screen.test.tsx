import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Share, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import AreaRoute from '@/app/area/[id]';
import { Fonts, StatusColors } from '@/constants/theme';
import { FakeSource } from '@/shared/health/fake-source';
import type { HealthRepository } from '@/shared/health/health-repository';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import { LabsApiClient } from '@/shared/labs/api-client';
import { createFakeTransport, FAKE_BASE_URL } from '@/shared/labs/fake-transport';
import { FIXTURE } from '@/shared/labs/fixtures';
import { createMemoryLabsCache } from '@/shared/labs/labs-cache';
import { LabsRepositoryProvider } from '@/shared/labs/labs-context';
import { createRepository, type LabsRepository } from '@/shared/labs/labs-repository';
import { LabsError, type LabsReport, type LabsSnapshot } from '@/shared/labs/types';

import { curveGeometry, historyGeometry, potentialLabelX, youLabelX } from '../area-charts';
import { AreaScreen } from '../area-screen';

jest.mock('expo-router', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    router: { back: jest.fn(), canGoBack: jest.fn(), replace: jest.fn(), setParams: jest.fn(), dismissTo: jest.fn(), push: jest.fn() },
    useFocusEffect: jest.fn(),
    useLocalSearchParams: jest.fn(),
    Redirect: ({ href }: { href: string }) => <Text>{`redirect ${href}`}</Text>,
  };
});
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const ORDER = ['Liver', 'Kidney', 'Metabolic', 'Heart', 'Longevity', 'Lung', 'Brain', 'Inflammation'];
const DISCLAIMER = 'Estimates from models in development. Not a diagnosis; review results with your doctor.';

const clients: QueryClient[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(router.canGoBack).mockReturnValue(true);
});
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

async function show(
  node: React.ReactNode = <AreaScreen id="liver" />,
  repository: LabsRepository = fakeRepository(),
  health: HealthRepository = new FakeSource(),
) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  const wrap = (child: React.ReactNode) => (
    <GestureHandlerRootView>
      <QueryClientProvider client={client}>
        <HealthRepositoryProvider repository={health}>
          <LabsRepositoryProvider repository={repository}>{child}</LabsRepositoryProvider>
        </HealthRepositoryProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
  const view = await render(wrap(node));
  return { client, rerender: (child: React.ReactNode) => view.rerender(wrap(child)) };
}
const loaded = () => screen.findByText("WHAT'S DRIVING IT · POINTS");
const expectTexts = (...texts: string[]) => {
  for (const text of texts) expect(screen.getByText(text)).toBeOnTheScreen();
};
const tree = () => JSON.stringify(screen.toJSON());
const back = () => screen.getByRole('button', { name: 'Back to scores' });
const chips = () => screen.getAllByRole('tab');
const selectedChips = () => chips().filter((chip) => chip.props.accessibilityState.selected).map((chip) => chip.props.accessibilityLabel);

test('AC 4 Liver shows the score, curve, drivers, history, actions and disclaimer', async () => {
  await show();
  await loaded();

  expectTexts('SCORES /', 'POOR · LIVER', '181', 'POTENTIAL', '256', '−11 SINCE AUG', '19%');
  expect(screen.getByText(/^Higher than .* of men aged 35–39$/)).toBeOnTheScreen();
  expect(
    screen.getByRole('image', {
      name: 'Score distribution for men 35 to 39. Your Liver score of 181 is higher than 19 percent of them.',
    }),
  ).toBeOnTheScreen();
  expectTexts('← LOWERS', 'RAISES →', 'ALT', '52 U/L', '−11', 'Triglycerides', '168 mg/dL', '−7', 'GGT', '−3', 'Albumin', '4.6 g/dL', '+2');
  expectTexts('Points above or below the peer average. Add them to 200 to get your score.');
  expectTexts('LAST 4 TESTS', 'WHAT MOVES IT', '01', '02', ...FIXTURE.areas[7].actions, DISCLAIMER);
  expect(screen.getByRole('image', { name: 'Liver score over four tests: 204, 198, 192, 181' })).toBeOnTheScreen();
  for (const text of ['204', '198', '192', 'FEB', 'MAY', 'AUG', 'NOV', 'AVG 200', 'YOU', '150', '250']) {
    expect(tree()).toContain(`"${text}"`);
  }
  expect(tree()).not.toContain('NaN');
});

test.each([
  ['kidney', '+4 SINCE AUG', 'MARGINAL · KIDNEY'],
  ['metabolic', 'NO CHANGE SINCE AUG', 'AVERAGE · METABOLIC'],
])('AC 4 %s reads its change', async (id, delta, status) => {
  await show(<AreaScreen id={id} />);
  await loaded();

  expectTexts(delta, status);
});

test('u4 AC 3 the chips wrap in the shared order and set the route param', async () => {
  const view = await show();
  await loaded();
  expect(chips().map((chip) => chip.props.accessibilityLabel)).toEqual(ORDER);
  expect(selectedChips()).toEqual(['Liver']);
  const list = screen.getByTestId('area-chips');
  expect(list.props.accessibilityRole).toBe('tablist');
  expect(list.props.accessibilityLabel).toBe('Health area');
  expect(list.props.horizontal).toBeUndefined();
  expect(StyleSheet.flatten(list.props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, paddingHorizontal: 20 });
  const chip = (name: string) => StyleSheet.flatten(screen.getByRole('tab', { name }).props.style);
  expect(chip('Liver')).toMatchObject({ paddingTop: 14, paddingBottom: 12, borderBottomWidth: 2, borderBottomColor: StatusColors.poor });
  expect(chip('Kidney').borderBottomColor).toBe('transparent');

  await fireEvent.press(screen.getByRole('tab', { name: 'Kidney' }));
  expect(router.setParams).toHaveBeenCalledWith({ id: 'kidney' });
  expect(selectedChips()).toEqual(['Liver']);

  await view.rerender(<AreaScreen id="kidney" />);
  expect(selectedChips()).toEqual(['Kidney']);
  expect(chip('Kidney').borderBottomColor).toBe(StatusColors.marginal);
  expect(screen.getByText('MARGINAL · KIDNEY')).toBeOnTheScreen();
});

const POTENTIAL_LINE = 'Potential is the score this area would reach if every out-of-range biomarker were optimal.';
const care = (status: string) =>
  `A ${status} score is a signal to look closer, not a diagnosis. Most people move it within one or two tests.`;
const shareLink = () => screen.queryByRole('button', { name: 'Share this with my doctor' });

test.each([
  ['liver', 'poor'],
  ['kidney', 'marginal'],
  ['metabolic', null],
  ['lung', null],
  ['brain', null],
])('u4 AC 4 AC 5 %s explains Potential and shows the care card only when %s', async (id, status) => {
  await show(<AreaScreen id={id} />);
  await loaded();

  expectTexts(POTENTIAL_LINE);
  if (status) {
    expectTexts(care(status));
    expect(shareLink()).toBeOnTheScreen();
  } else {
    expect(screen.queryByText(/signal to look closer/)).toBeNull();
    expect(shareLink()).toBeNull();
  }
});

test('u4 AC 6 sharing sends the card sentence and nothing else', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  await show();
  await loaded();
  expect(share).not.toHaveBeenCalled();

  await fireEvent.press(shareLink()!);

  expect(share).toHaveBeenCalledTimes(1);
  expect(share.mock.calls[0]).toStrictEqual([{ message: care('poor') }]);
  expectTexts('POOR · LIVER', care('poor'));
  share.mockRestore();
});

test('u4 AC 7 a rejected share leaves the screen as it was and logs nothing', async () => {
  const share = jest.spyOn(Share, 'share').mockRejectedValue(new Error('sheet failed'));
  await show();
  await loaded();
  const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => jest.spyOn(console, method));
  const before = tree();

  await fireEvent.press(shareLink()!);
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(share).toHaveBeenCalledWith({ message: care('poor') });
  expectTexts('POOR · LIVER', care('poor'));
  expect(tree()).toBe(before);
  for (const log of logs) {
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  }
  share.mockRestore();
});

test('u4 AC 8 the curve has three axis labels', async () => {
  await show();
  await loaded();

  for (const label of ['150', 'AVG 200', '250']) expect(tree()).toContain(`"${label}"`);
  for (const label of ['175', '225']) expect(tree()).not.toContain(`"${label}"`);
});

test('u4 AC 11 the history values are drawn in the mono face', async () => {
  await show();
  await loaded();

  // react-native-svg renders SvgText as a host text node holding a span with the string.
  const nodes: { props: Record<string, unknown> }[] = [];
  const walk = (node: any) => {
    if (!node || typeof node === 'string') return;
    if (node.props?.font && JSON.stringify(node.children).includes('"204"')) nodes.push(node);
    node.children?.forEach(walk);
  };
  walk(screen.toJSON());
  expect(nodes).toHaveLength(1);
  expect(nodes[0].props.font).toMatchObject({ fontFamily: Fonts.mono, fontSize: 11 });
});

test('AC 6 back goes back, or replaces with Scores without history', async () => {
  await show();
  await loaded();

  await fireEvent.press(back());
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalled();

  jest.mocked(router.canGoBack).mockReturnValue(false);
  await fireEvent.press(back());
  expect(router.replace).toHaveBeenCalledWith('/scores');
  expect(router.back).toHaveBeenCalledTimes(1);
});

test('u5 AC 11 a driver opens the panel without navigating and an action goes to Activity', async () => {
  await show();
  await loaded();
  expect(screen.queryByText('See in Labs')).toBeNull();
  expect(screen.getByRole('button', { name: 'Albumin, 4.6 g/dL, raises your score by 2 points' })).toBeOnTheScreen();
  expect(screen.queryByRole('link', { name: /your score by/ })).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'ALT, 52 U/L, lowers your score by 11 points' }));
  expect(screen.getByText('See in Labs')).toBeOnTheScreen();
  expect(router.dismissTo).not.toHaveBeenCalled();
  expect(router.push).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  await fireEvent.press(screen.getByText(FIXTURE.areas[7].actions[1]));
  expect(router.dismissTo).toHaveBeenLastCalledWith('/activity');
});

test('AC 6 an unknown id redirects to Scores once ready', async () => {
  await show(<AreaScreen id="spleen" />);

  expect(await screen.findByText('redirect /scores')).toBeOnTheScreen();
});

test('AC 6 the route passes a string id on and redirects otherwise', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'kidney' });
  await show(<AreaRoute />);
  await loaded();
  expect(selectedChips()).toEqual(['Kidney']);

  jest.mocked(useLocalSearchParams).mockReturnValue({ id: ['kidney', 'liver'] });
  await show(<AreaRoute />);
  expect(screen.getByText('redirect /scores')).toBeOnTheScreen();
});

test('AC 7 AC 13 loading keeps Back over skeleton blocks and does not redirect', async () => {
  await show(<AreaScreen id="spleen" />, { getReport: () => new Promise<LabsSnapshot>(() => {}) });

  expect(back()).toBeOnTheScreen();
  expect(screen.getByTestId('scores-loading')).toBeOnTheScreen();
  expect(screen.queryByText('redirect /scores')).toBeNull();
});

test('AC 7 an error keeps Back, hides the raw message and retries', async () => {
  const good = fakeRepository();
  const getReport = jest
    .fn<Promise<LabsSnapshot>, []>()
    .mockRejectedValueOnce(new LabsError('offline'))
    .mockImplementation(() => good.getReport());
  await show(undefined, { getReport });
  await screen.findByText('Could not load your results');
  expect(back()).toBeOnTheScreen();
  expect(tree()).not.toContain('Labs request');

  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  await loaded();
});

test('AC 7 empty keeps Back and refreshes', async () => {
  const getReport = jest.fn(answering({ ...FIXTURE, areas: [] }).getReport);
  await show(undefined, { getReport });
  await screen.findByText('No results yet');
  expect(back()).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(getReport).toHaveBeenCalledTimes(2));
});

test('AC 7 with a single test there is no delta', async () => {
  const report: LabsReport = {
    ...FIXTURE,
    tests: FIXTURE.tests.slice(-1),
    areas: FIXTURE.areas.map((area) => ({ ...area, scores: area.scores.slice(-1) })),
  };
  await show(undefined, answering(report));
  await loaded();

  expect(screen.queryByText(/SINCE/)).toBeNull();
  expectTexts('LAST TEST');
  expect(screen.getByRole('image', { name: 'Liver score over one test: 181' })).toBeOnTheScreen();
  expect(tree()).not.toContain('NaN');
});

test('the percentile uses the report peer group mean and sd', async () => {
  await show(undefined, answering({ ...FIXTURE, peerGroup: { ...FIXTURE.peerGroup, mean: 181, sd: 10 } }));
  await loaded();

  expectTexts('50%');
  expect(screen.getByRole('image', { name: /higher than 50 percent of them\.$/ })).toBeOnTheScreen();
});

test('AC 9 test months render without shifting a day', async () => {
  const days = ['2026-02-01', '2026-05-01', '2026-08-01', '2026-11-01'];
  const report: LabsReport = { ...FIXTURE, tests: FIXTURE.tests.map((t, i) => ({ ...t, drawnOn: days[i] })) };
  await show(undefined, answering(report));
  await loaded();

  expectTexts('−11 SINCE AUG');
  for (const month of ['FEB', 'MAY', 'AUG', 'NOV']) expect(tree()).toContain(`"${month}"`);
});

test.each(['offline', 'server'] as const)('AC 12 a cached snapshot (%s) is ready', async (reason) => {
  await show(undefined, { getReport: async () => ({ source: 'cache', report: FIXTURE, savedAt: '2026-12-03T07:40:00.000Z', reason }) });

  await loaded();
  expect(screen.getByText('POOR · LIVER')).toBeOnTheScreen();
});

const NEUTRAL_LIVER = 'Zone 2 cardio, 150 min a week. The habit most linked to lowering ALT in people with your profile.';
const DEMO_CLAIMS = {
  lung: [
    'Up 12 points since February.',
    'Up 12 points since February, in step with your rising cardio minutes.',
  ],
  kidney: [
    'A daily walk is a good habit. Steady low-intensity movement supports kidney health.',
    'Keep your daily walks. Steady low-intensity movement tracks with your eGFR gains over three tests.',
  ],
  liver: [NEUTRAL_LIVER, `${NEUTRAL_LIVER} You are at 95 this week.`],
};
const fixtureActions = (id: string) => FIXTURE.areas.find((area) => area.id === id)!.actions;

test.each(['lung', 'kidney', 'liver'] as const)('u2 AC 1 %s on a real health source drops the demo claim', async (id) => {
  const [neutral, demo] = DEMO_CLAIMS[id];
  await show(<AreaScreen id={id} />, undefined, real);
  await loaded();

  expectTexts(neutral);
  expect(screen.queryByText(demo)).toBeNull();
});

test.each(['lung', 'kidney', 'liver'])('u2 AC 2 %s on the fake health source keeps the fixture actions', async (id) => {
  await show(<AreaScreen id={id} />);
  await loaded();

  expectTexts(...fixtureActions(id));
});

test('u2 AC 4 a cached snapshot is gated the same way', async () => {
  await show(
    undefined,
    { getReport: async () => ({ source: 'cache', report: FIXTURE, savedAt: '2026-12-03T07:40:00.000Z', reason: 'offline' }) },
    real,
  );
  await loaded();

  expectTexts(NEUTRAL_LIVER);
  expect(screen.queryByText(DEMO_CLAIMS.liver[1])).toBeNull();
});

test('u2 AC 5 a real health source shows other action text as sent', async () => {
  const actions: [string, string] = ['Server action one.', 'Server action two.'];
  const report: LabsReport = { ...FIXTURE, areas: FIXTURE.areas.map((a) => (a.id === 'liver' ? { ...a, actions } : a)) };
  await show(undefined, answering(report), real);
  await loaded();

  expectTexts('Server action one.', 'Server action two.');
});

const numbers = (value: unknown) => (JSON.stringify(value).match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

test('AC 8 the curve clamps scores outside the domain', () => {
  for (const [score, potential] of [[90, 100], [320, 400], [181, 256]]) {
    const geometry = curveGeometry(score, potential);
    expect(JSON.stringify(geometry)).not.toMatch(/NaN|null/);
    expect(geometry.youX).toBeGreaterThanOrEqual(0);
    expect(geometry.youX).toBeLessThanOrEqual(350);
    expect(geometry.youY).toBeGreaterThanOrEqual(0);
    expect(geometry.youY).toBeLessThanOrEqual(124);
    expect(geometry.potX).toBeGreaterThanOrEqual(0);
    expect(geometry.potX).toBeLessThanOrEqual(340);
    for (const n of [...numbers(geometry.curve), ...numbers(geometry.area)]) {
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(350);
    }
  }
  expect(curveGeometry(90, 400)).toMatchObject({ youX: 0, potX: 340 });
  expect(curveGeometry(181, 256).youX).toBeCloseTo(119);
  expect(curveGeometry(181, 256).potX).toBeCloseTo(294);
  expect(curveGeometry(320, 400).youX).toBe(350);
  expect(curveGeometry(130, 280)).toMatchObject({ youX: 0, potX: 340 });
  expect(curveGeometry(275, 280).youX).toBeCloseTo((145 / 150) * 350);
});

test('AC 8 the POTENTIAL label stays whole and clear of the YOU marker', () => {
  const half = 30; // half the width of the 11 px mono label
  expect(potentialLabelX(127.5, 315)).toBe(315);
  expect(potentialLabelX(185, 340)).toBe(320);
  for (const [score, potential] of [[245, 250], [130, 132], [280, 284]]) {
    const { youX, potX } = curveGeometry(score, potential);
    const x = potentialLabelX(youX, potX);
    expect(Math.abs(x - youX)).toBeGreaterThan(half);
    expect(x - half).toBeGreaterThanOrEqual(0);
    expect(x + half).toBeLessThanOrEqual(350);
  }
});

test('AC 8 the YOU label stays whole at both edges', () => {
  expect(youLabelX(curveGeometry(90, 200).youX)).toBe(10);
  expect(youLabelX(curveGeometry(320, 400).youX)).toBe(340);
  expect(youLabelX(127.5)).toBe(127.5);
});

test.each([
  ['Liver', [204, 198, 192, 181], 176, 215],
  ['a history inside the default span', [198, 205], 185, 215],
  ['a history wider than the default span', [180, 240], 175, 245],
])('u4 AC 9 history geometry scales %s', (_name, scores, lo, hi) => {
  const y = (v: number) => 76 - ((v - lo) / (hi - lo)) * 58;
  const { avgY, points } = historyGeometry(scores);

  expect(avgY).toBeCloseTo(y(200));
  points.forEach((point, i) => expect(point.y).toBeCloseTo(y(scores[i])));
});

test.each([
  ['a score below the domain', [200, 90]],
  ['a score above the domain', [320, 200]],
  ['one point', [181]],
  ['a flat history', [200, 200, 200, 200]],
])('AC 8 history geometry stays in the viewBox for %s', (_name, scores) => {
  const { avgY, points } = historyGeometry(scores);

  expect(points).toHaveLength(scores.length);
  for (const y of [avgY, ...points.map((p) => p.y)]) {
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThanOrEqual(96);
  }
  for (const { x } of points) {
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThanOrEqual(350);
  }
  if (scores.length === 1) expect(points[0].x).toBe(175);
});

const showArea = (repository: LabsRepository) => show(undefined, repository);
const OLD_COPY = new Date(2026, 0, 2, 12).toISOString();
const copy = (reason: 'offline' | 'server', savedAt = OLD_COPY): LabsSnapshot => ({ source: 'cache', report: FIXTURE, savedAt, reason });
const saved = (reason: 'offline' | 'server', savedAt?: string): LabsRepository => ({ getReport: async () => copy(reason, savedAt) });
const retryButton = () => screen.queryByRole('button', { name: 'Retry' });

test.each([
  ['offline', /^Offline · showing what was saved on /],
  ['server', /^Couldn't update · showing what was saved on /],
] as const)('u3 AC 1 a saved copy (%s) says so over the report', async (reason, line) => {
  await showArea(saved(reason));
  await loaded();

  expect(within(screen.getByTestId('area-content')).getByText(line)).toBeOnTheScreen();
  expect(retryButton()).toBeOnTheScreen();
});

test('u3 AC 2 Retry reads again and a network answer removes the banner', async () => {
  const getReport = jest
    .fn<Promise<LabsSnapshot>, []>()
    .mockResolvedValueOnce(copy('offline'))
    .mockResolvedValue({ source: 'network', report: FIXTURE, savedAt: '2026-12-03T07:40:00.000Z' });
  await showArea({ getReport });
  await loaded();

  await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));

  await waitFor(() => expect(retryButton()).toBeNull());
  expect(getReport).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(/showing what was saved/)).toBeNull();
});

test('u3 AC 3 a network report has no banner and no Retry', async () => {
  await showArea(answering(FIXTURE));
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
    await showArea(repository);
    await loaded();

    expect(StyleSheet.flatten(screen.getByTestId('area-root').props.style).paddingTop).toBe(paddingTop);
  } finally {
    insets.mockImplementation(original);
  }
});

const drawn = (id: string) => screen.getByTestId(id).props;

test('u3 AC 10 the curve is drawn', async () => {
  await show();
  await loaded();

  // Liver: score 181, potential 256. The bell itself is fixed, not data.
  expect(drawn('area-curve').d).toBe(curveGeometry(181, 256).curve);
});

test('u3 AC 10 the YOU line sits at the score', async () => {
  await show();
  await loaded();

  expect(Number(drawn('area-curve-you').x1)).toBeCloseTo(119);
});

test('u3 AC 10 the history line follows the scores', async () => {
  await show();
  await loaded();

  expect(drawn('area-history-line').d).toBe('M16 34.4 122 43.3 228 52.2 334 68.6');
});

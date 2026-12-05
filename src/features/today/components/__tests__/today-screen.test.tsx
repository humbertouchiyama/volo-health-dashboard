/** @jest-environment ./jest/time-zone-environment.js */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react-native';
import { router, useFocusEffect } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, AppState, Dimensions, StyleSheet, type AppStateStatus } from 'react-native';

import { Colors } from '@/constants/theme';
import { FakeSource } from '@/shared/health/fake-source';
import { HealthSourceError, type HealthRepository } from '@/shared/health/health-repository';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import { READ_FAILED, type HealthWeekResult } from '@/shared/health/types';
import { HEALTH_WEEK_KEY, useHealthWeek } from '@/shared/health/use-health-week';
import { FIXTURE } from '@/shared/labs/fixtures';
import { LABS_QUERY_KEY, LabsRepositoryProvider } from '@/shared/labs/labs-context';
import type { LabsRepository } from '@/shared/labs/labs-repository';
import { LabsError, type LabsReport, type LabsSnapshot } from '@/shared/labs/types';

import { toActivity, useToday, type TodayModel, type TodayState } from '../../hooks/use-today';
import { radius } from '../score-map';
import { savedTime } from '../format';
import { TodayView } from '../today-screen';

declare function setTimeZone(zone: string | undefined): void; // jest/time-zone-environment.js

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const ACTIVITY = { steps: 6482, zone2Today: 22, zone2Week: 95, sleepMinutes: 432, restingBpm: 56 };
const NONE = { steps: null, zone2Today: null, zone2Week: null, sleepMinutes: null, restingBpm: null };
const model = (over: Partial<TodayModel> = {}): TodayModel => ({ date: '2026-12-03', report: FIXTURE, activity: ACTIVITY, gap: null, ...over });
const ready = (over: Partial<TodayModel> = {}): TodayState => ({ status: 'ready', model: model(over) });
const REASON = "It's the habit most linked to lower ALT, and your next draw is Jan 12.";
const DISCLAIMER = 'Estimates from models in development. Not a diagnosis; review results with your doctor.';
const SAVED = new Date(2026, 11, 3, 7, 40).toISOString();

const clients: QueryClient[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useFocusEffect).mockImplementation((effect) => useEffect(effect, [effect]));
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});

afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const expectTexts = (...texts: string[]) => {
  for (const text of texts) expect(screen.getByText(text)).toBeOnTheScreen();
};
const tree = () => JSON.stringify(screen.toJSON());
const areaButtons = () => screen.getAllByRole('button').filter((b) => /^\w+, \d+, /.test(b.props.accessibilityLabel));
const panel = () => within(screen.getByTestId('selected-panel'));
const barWidth = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style).width;

describe('AC 4 ready view', () => {
  test('AC 4 shows the header, intro, panel, legend, stats, coaching and disclaimer', async () => {
    await render(<TodayView state={ready()} />);

    expectTexts('VOLO', 'LM', 'Thu, Dec 3 · Test of Nov 18', 'Welcome back, Luke.', FIXTURE.summary.headline);
    expect(screen.getByRole('button', { name: 'Profile and settings' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'VOLO Age 34.6, 2.4 years younger than your age. Open VOLO Age' })).toBeOnTheScreen();
    expect(tree()).toContain('"34.6"');
    expect(tree()).toContain('"−2.4 Y"');
    for (const text of ['Liver', '181', 'POOR']) expect(panel().getByText(text)).toBeOnTheScreen();
    expect(panel().getByText('−11 SINCE AUG · 19TH PERCENTILE FOR AGE')).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: 'Open' })).toBeOnTheScreen();
    expectTexts('NOV 18', 'AUG 12', 'TAP AN AREA TO INSPECT', 'Biggest changes since August', 'Today', 'All activity');
    expect(screen.queryByText('PEER AVG')).toBeNull();
    expectTexts('STEPS', '6,482', 'of 8,000', 'ZONE 2', '22 min', '95 of 150 this week', 'SLEEP', '7:12', 'RHR 56 bpm');
    expectTexts('LIVER', `55 min of Zone 2 left this week. ${REASON}`, DISCLAIMER);
    expect(screen.queryByText('Sharpen your scores')).toBeNull();
  });

  test('AC 4 the movers read Liver then Kidney', async () => {
    await render(<TodayView state={ready()} />);

    const rows = screen.getAllByTestId(/^mover-/);
    expect(rows.map((row) => row.props.testID)).toEqual(['mover-liver', 'mover-kidney']);
    for (const text of ['Liver', 'ALT and triglycerides rose', '181', '−11']) expect(within(rows[0]).getByText(text)).toBeOnTheScreen();
    for (const text of ['Kidney', 'eGFR up for the third test in a row', '190', '+4'])
      expect(within(rows[1]).getByText(text)).toBeOnTheScreen();
  });

  test('AC 4 the map draws the eight labels and scores', async () => {
    await render(<TodayView state={ready()} />);

    for (const area of FIXTURE.areas) {
      expect(tree()).toContain(`"${area.shortName}"`);
      expect(tree()).toContain(`"${area.scores.at(-1)}"`);
    }
    expect(tree()).toContain('"AVG 200"');
    expect(tree()).not.toContain('NaN');
  });

  test('AC 4 no movers hides the section', async () => {
    const report: LabsReport = { ...FIXTURE, summary: { ...FIXTURE.summary, moved: [] } };
    await render(<TodayView state={ready({ report })} />);

    expect(screen.queryByText(/Biggest changes/)).toBeNull();
  });

  test('AC 4 with one test there is no delta, previous legend or mover list', async () => {
    const report: LabsReport = {
      ...FIXTURE,
      tests: FIXTURE.tests.slice(-1),
      areas: FIXTURE.areas.map((area) => ({ ...area, scores: area.scores.slice(-1) })),
    };
    await render(<TodayView state={ready({ report })} />);

    expect(panel().getByText('19TH PERCENTILE FOR AGE')).toBeOnTheScreen();
    expect(screen.queryByText('AUG 12')).toBeNull();
    expect(screen.queryByText(/SINCE/)).toBeNull();
    expect(screen.queryByText(/Biggest changes/)).toBeNull();
    expectTexts('NOV 18', 'TAP AN AREA TO INSPECT');
    expect(screen.getByRole('button', { name: 'Liver, 181, Poor' })).toBeOnTheScreen();
    expect(tree()).not.toContain('NaN');
  });
});

type Node = { type: string; props: Record<string, any>; children: (Node | string)[] | null };
const nodes = (type: string) => {
  const found: Node[] = [];
  const walk = (node: Node | string) => {
    if (typeof node === 'string') return;
    if (node.type === type) found.push(node);
    node.children?.forEach(walk);
  };
  ([screen.toJSON()].flat() as unknown as Node[]).forEach(walk);
  return found;
};
const ringRadii = (disc: number) =>
  nodes('RNSVGCircle')
    .filter((c) => c.props.cx === 180 && c.props.cy === 180 && c.props.r !== disc)
    .map((c) => c.props.r);
const ringsFor = (scores: number[]) => scores.map((s) => 18 + ((s - 130) / 150) * 122);
const range = (from: number, to: number, step: number) => Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step);
const svgTexts = () =>
  nodes('RNSVGText').map((text) => ({
    content: (text.children?.[0] as Node).props.content as string,
    x: text.props.x[0] as number,
    y: text.props.y[0] as number,
    opacity: text.props.opacity as number | undefined,
  }));

describe('u3 radar', () => {
  test('u3 AC 1 radius runs from 18 at 130 to 140 at 280', () => {
    expect(radius(130)).toBe(18);
    expect(radius(280)).toBe(140);
    expect(radius(200)).toBeCloseTo(74.93, 2);
  });

  test('u3 AC 1 the map rings are 140 to 280 step 10', async () => {
    await render(<TodayView state={ready()} />);

    const expected = ringsFor(range(140, 280, 10));
    expect(expected).toHaveLength(15);
    expect(ringRadii(44)).toEqual(expected);
  });

  test('u3 AC 1 the skeleton rings are 140 to 260 step 20', async () => {
    await render(<TodayView state={{ status: 'loading' }} />);

    const expected = ringsFor(range(140, 260, 20));
    expect(expected).toHaveLength(7);
    expect(ringRadii(34)).toEqual(expected);
  });

  test('u3 AC 2 unselected nodes and scores sit at 0.7, the selected one at 1', async () => {
    await render(<TodayView state={ready()} />);

    const areaNodes = nodes('RNSVGCircle').filter((c) => c.props.r === 4 || c.props.r === 6);
    expect(areaNodes.map((c) => c.props.opacity).sort()).toEqual([0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 1]);
    const scores = svgTexts().filter((t) => FIXTURE.areas.some((a) => String(a.scores.at(-1)) === t.content));
    expect(scores.map((t) => t.opacity).sort()).toEqual([0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 1]);
    const names = svgTexts().filter((t) => FIXTURE.areas.some((a) => a.shortName === t.content));
    expect(names.map((t) => t.opacity)).toEqual(Array(8).fill(undefined));
  });

  test('u3 AC 2 the current polygon is filled with the radar violet', async () => {
    await render(<TodayView state={ready()} />);

    const filled = nodes('RNSVGPath').filter((p) => p.props.fillOpacity === 0.14);
    expect(filled).toHaveLength(1);
    expect(filled[0].props.fill.payload).toBe(0xff7b6cf6);
  });

  test('u3 AC 9 labels and the average caption sit where the artboard puts them', async () => {
    await render(<TodayView state={ready()} />);

    const texts = svgTexts();
    const after = (name: string) => texts[texts.findIndex((t) => t.content === name) + 1];
    expect(texts.find((t) => t.content === 'LONGEVITY')?.y).toBe(22);
    expect(after('LONGEVITY').y).toBe(43);
    expect(after('LIVER').content).toBe('181');
    expect(after('LIVER').y).toBeCloseTo(88.93, 2);
    expect(texts.find((t) => t.content === 'AVG 200')).toMatchObject({ x: 212, y: 108 });
  });
});

describe('u3 AC 5 the activity link', () => {
  test('is 44 dp tall without growing the heading', async () => {
    await render(<TodayView state={ready()} />);

    const link = screen.getByRole('link', { name: 'All activity' });
    expect(StyleSheet.flatten(link.props.style)).toMatchObject({ minHeight: 44, marginVertical: -12 });
    expect(link.props.hitSlop).toBeUndefined();
  });
});

describe('AC 5 selection', () => {
  test('AC 5 pressing Brain moves the panel and the selected state', async () => {
    await render(<TodayView state={ready()} />);
    const selected = () => areaButtons().filter((b) => b.props.accessibilityState.selected).map((b) => b.props.accessibilityLabel);
    expect(areaButtons()).toHaveLength(8);
    expect(selected()).toEqual(['Liver, 181, Poor, down 11 since August']);

    await fireEvent.press(screen.getByRole('button', { name: 'Brain, 245, Excellent, up 3 since August' }));

    for (const text of ['Brain', '245', 'EXCELLENT']) expect(panel().getByText(text)).toBeOnTheScreen();
    expect(selected()).toEqual(['Brain, 245, Excellent, up 3 since August']);
  });

  test('AC 5 an unchanged area says so', async () => {
    await render(<TodayView state={ready()} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Longevity, 205, Average, unchanged since August' }));

    expect(panel().getByText('NO CHANGE SINCE AUG · 59TH PERCENTILE FOR AGE')).toBeOnTheScreen();
  });
});

describe('AC 6 navigation', () => {
  test.each([
    ['the center', () => screen.getByRole('button', { name: /Open VOLO Age$/ }), '/age'],
    ['Open', () => screen.getByRole('link', { name: 'Open' }), '/area/liver'],
    ['a mover row', () => screen.getByTestId('mover-kidney'), '/area/kidney'],
    ['coaching', () => screen.getByTestId('today-coaching'), '/activity'],
    ['All activity', () => screen.getByRole('link', { name: 'All activity' }), '/activity'],
  ])('AC 6 %s pushes its route', async (_name, find, route) => {
    await render(<TodayView state={ready()} />);

    await fireEvent.press(find());

    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith(route);
  });

  test.each([
    ['steps', 'steps'],
    ['zone2', 'heart'],
    ['sleep', 'sleep'],
  ])('u3 AC 4 the %s tile opens Activity on the %s chart', async (id, metric) => {
    await render(<TodayView state={ready()} />);

    await fireEvent.press(screen.getByTestId(`today-stat-${id}`));

    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/activity', params: { metric, at: expect.any(String) } });
  });

  test('u3 AC 4 two tile taps are two requests', async () => {
    await render(<TodayView state={ready()} />);

    await fireEvent.press(screen.getByTestId('today-stat-sleep'));
    await fireEvent.press(screen.getByTestId('today-stat-sleep'));

    const [first, second] = jest.mocked(router.push).mock.calls.map(([href]) => (href as unknown as { params: { at: string } }).params.at);
    expect(first).not.toBe(second);
  });

  test('AC 6 Open follows the selected area', async () => {
    await render(<TodayView state={ready()} />);
    await fireEvent.press(screen.getByRole('button', { name: /^Brain, / }));

    await fireEvent.press(screen.getByRole('link', { name: 'Open' }));

    expect(router.push).toHaveBeenCalledWith('/area/brain');
  });
});

describe('AC 7 missing values', () => {
  test('AC 7 all-null activity shows dashes, empty bars and the reason alone', async () => {
    await render(<TodayView state={ready({ activity: NONE })} />);

    expectTexts('— min', '— of 150 this week', 'RHR —', REASON);
    expect(screen.getAllByText('—')).toHaveLength(2);
    for (const id of ['bar-steps', 'bar-zone2', 'bar-sleep']) expect(barWidth(id)).toBe('0%');
    expect(tree()).not.toContain('NaN');
  });

  test('AC 7 zero is a value', async () => {
    await render(<TodayView state={ready({ activity: { ...ACTIVITY, steps: 0, zone2Today: 0, zone2Week: 0 } })} />);

    expectTexts('0', '0 min', '0 of 150 this week', `150 min of Zone 2 left this week. ${REASON}`);
    expect(screen.queryByText('—')).toBeNull();
  });

  test('AC 7 bars cap at the target', async () => {
    await render(<TodayView state={ready({ activity: { ...ACTIVITY, steps: 20000, zone2Week: 200 } })} />);

    expect([barWidth('bar-steps'), barWidth('bar-zone2'), barWidth('bar-sleep')]).toEqual(['100%', '100%', '90%']);
    expectTexts('20,000', `Zone 2 target met this week. ${REASON}`);
  });
});

describe('AC 10 loading', () => {
  test('AC 10 shows the skeleton and no score or health text', async () => {
    await render(<TodayView state={{ status: 'loading' }} />);

    expect(screen.getByLabelText('Loading your scores')).toBeOnTheScreen();
    expect(screen.getByText('VOLO')).toBeOnTheScreen();
    expect(screen.queryByText(/\d/)).toBeNull();
    expect(screen.queryByText(/Welcome|Liver|STEPS/)).toBeNull();
  });

  const pulse = () => {
    const loop = { start: jest.fn(), stop: jest.fn(), reset: jest.fn() };
    return { loop, spy: jest.spyOn(Animated, 'loop').mockReturnValue(loop) };
  };

  test('AC 10 the pulse runs when motion is allowed and stops on unmount', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    const { loop } = pulse();
    const view = await render(<TodayView state={{ status: 'loading' }} />);
    await waitFor(() => expect(loop.start).toHaveBeenCalledTimes(1));
    expect(loop.stop).not.toHaveBeenCalled();

    await view.unmount();

    expect(loop.stop).toHaveBeenCalledTimes(1);
  });

  test('AC 10 reduce motion keeps the skeleton still', async () => {
    const { spy } = pulse();
    await render(<TodayView state={{ status: 'loading' }} />);
    await act(async () => {});

    expect(spy).not.toHaveBeenCalled();
  });
});

const offline = (over: Partial<Extract<TodayState, { status: 'offline' }>> = {}) =>
  ({
    status: 'offline',
    model: model({ activity: { ...ACTIVITY, steps: 2140, zone2Today: 0 } }),
    savedAt: SAVED,
    activityReadAt: SAVED,
    retry: jest.fn(),
    ...over,
  }) as Extract<TodayState, { status: 'offline' }>;

describe('America/Sao_Paulo', () => {
  beforeAll(() => setTimeZone('America/Sao_Paulo'));
  afterAll(() => setTimeZone(undefined));

  test('AC 9 the earlier-day split uses device-local time', () => {
    expect(savedTime('2026-12-03T02:30:00Z', '2026-12-03')).toBe('Dec 2, 11:30 PM');
  });
});

describe('AC 12 offline view', () => {
  test('AC 12 shows the saved time, the stale stats and the offline list', async () => {
    const state = offline();
    await render(<TodayView state={state} />);

    expectTexts(
      "You're offline. Showing data from 7:40 AM.",
      'Thu, Dec 3 · Test of Nov 18',
      'Welcome back, Luke.',
      FIXTURE.summary.headline,
      "Scores come from your last test, so they're current. Today's activity may be behind.",
      '2,140',
      '0 min',
      '7:12',
      'AVAILABLE OFFLINE',
      'All scores, VOLO Age and lab results',
      'Your weekly plan',
      'Booking and sharing need a connection',
    );
    expect(screen.getAllByText('AS OF 7:40 AM')).toHaveLength(3);
    expect(screen.queryByText(DISCLAIMER)).toBeNull();
    expect(screen.queryByRole('button', { name: /Open VOLO Age/ })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(state.retry).toHaveBeenCalledTimes(1);
  });

  test.each([new Date(2026, 11, 2, 9), new Date(2031, 5, 20, 9)])(
    'AC 12 a save from the day before the read carries its date, device date %s',
    async (device) => {
      jest.useFakeTimers({ now: device });
      const state = offline({ savedAt: new Date(2026, 11, 2, 7, 40).toISOString() });
      const view = await render(<TodayView state={state} />);

      expect(screen.getByText("You're offline. Showing data from Dec 2, 7:40 AM.")).toBeOnTheScreen();
      jest.setSystemTime(new Date(2040, 0, 1));
      await view.rerender(<TodayView state={{ ...state }} />);
      expect(screen.getByText("You're offline. Showing data from Dec 2, 7:40 AM.")).toBeOnTheScreen();
    },
  );

  test('u3 AC 6 a late-evening save keeps its local day', async () => {
    await render(<TodayView state={offline({ savedAt: new Date(2026, 11, 2, 23, 30).toISOString() })} />);

    expect(screen.getByText("You're offline. Showing data from Dec 2, 11:30 PM.")).toBeOnTheScreen();
  });

  test('u3 AC 7 Retry is 44 dp tall with no hit slop', async () => {
    await render(<TodayView state={offline()} />);

    const retry = screen.getByRole('button', { name: 'Retry' });
    expect(StyleSheet.flatten(retry.props.style)).toMatchObject({ height: 44, paddingHorizontal: 12 });
    expect(retry.props.hitSlop).toBeUndefined();
  });

  test('AC 12 without an activity read there is no AS OF line', async () => {
    await render(<TodayView state={offline({ activityReadAt: null, model: model({ activity: NONE }) })} />);

    expect(screen.queryByText(/AS OF/)).toBeNull();
    expect(screen.getByText('— min')).toBeOnTheScreen();
    expect(screen.getAllByText('—')).toHaveLength(2);
  });
});

describe('AC 13 empty and error', () => {
  test.each([
    ['empty', 'No test results yet.'],
    ['error', 'Could not load your results.'],
  ] as const)('AC 13 %s shows its line and retries', async (status, line) => {
    const retry = jest.fn();
    await render(<TodayView state={{ status, retry }} />);

    expectTexts('VOLO', line);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});

const snapshot = (over: Partial<LabsReport> = {}): LabsSnapshot => ({ source: 'network', report: { ...FIXTURE, ...over }, savedAt: SAVED });
const cached = (reason: 'offline' | 'server'): LabsSnapshot => ({ source: 'cache', report: FIXTURE, savedAt: SAVED, reason });

const health = (read?: HealthRepository['getWeek']) => {
  const source = new FakeSource();
  const getWeek = jest.spyOn(source, 'getWeek');
  if (read) getWeek.mockImplementation(read);
  return { source, getWeek, requestAccess: jest.spyOn(source, 'requestAccess') };
};

const useNothing = () => {};

async function hook(getReport: LabsRepository['getReport'], repository: HealthRepository = health().source, useExtra: () => unknown = useNothing) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <LabsRepositoryProvider repository={{ getReport }}>
        <HealthRepositoryProvider repository={repository}>{children}</HealthRepositoryProvider>
      </LabsRepositoryProvider>
    </QueryClientProvider>
  );
  const view = await renderHook(
    () => {
      useExtra();
      return useToday();
    },
    { wrapper },
  );
  return { ...view, client };
}

type Hooked = Awaited<ReturnType<typeof hook>>;
const modelOf = (result: Hooked['result']) => {
  const state = result.current;
  if (state.status !== 'ready' && state.status !== 'offline') throw new Error(`no model in ${state.status}`);
  return state.model;
};

const appState = () => {
  const handlers = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    handlers.add(handler as (state: AppStateStatus) => void);
    return { remove: () => void handlers.delete(handler as (state: AppStateStatus) => void) } as ReturnType<typeof AppState.addEventListener>;
  });
  return handlers;
};
const comeBack = (handlers: ReturnType<typeof appState>) => act(async () => handlers.forEach((handler) => handler('active')));
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

// Loads a good read, then rejects or replaces the next one on a return to the app.
async function reread(view: Hooked, handlers: ReturnType<typeof appState>, getWeek: jest.SpyInstance, next: HealthRepository['getWeek']) {
  await waitFor(() => expect(modelOf(view.result).activity).toEqual(ACTIVITY));
  const reads = getWeek.mock.calls.length;
  getWeek.mockImplementation(next);
  await comeBack(handlers);
  await waitFor(() => expect(getWeek).toHaveBeenCalledTimes(reads + 1));
  await waitFor(() => expect(view.client.getQueryState([...HEALTH_WEEK_KEY, 37])?.fetchStatus).toBe('idle'));
  await flush();
}
const rejected = () => Promise.reject(new Error('x'));
const refused = async (): Promise<HealthWeekResult> => ({ status: 'permissionDenied' });
const READ_AT = new Date(2026, 11, 3, 18, 30).toISOString();

describe('AC 3 reads', () => {
  test('AC 3 health waits for labs, then reads with the report age', async () => {
    const repository = health();
    let answer!: (value: LabsSnapshot) => void;
    const { result } = await hook(() => new Promise((resolve) => (answer = resolve)), repository.source);
    expect(result.current.status).toBe('loading');
    expect(repository.getWeek).not.toHaveBeenCalled();

    await act(async () => answer(snapshot()));

    await waitFor(() => expect(modelOf(result).activity).toEqual(ACTIVITY));
    expect(repository.getWeek).toHaveBeenCalledTimes(1);
    expect(repository.getWeek).toHaveBeenCalledWith({ age: 37 });
    expect(modelOf(result).date).toBe('2026-12-03');
    expect(modelOf(result).report).toEqual(FIXTURE);
  });

  test('AC 3 failed labs reads health with no age and shows error', async () => {
    const repository = health();
    const { result } = await hook(() => Promise.reject(new LabsError('server')), repository.source);

    await waitFor(() => expect(repository.getWeek).toHaveBeenCalledWith({ age: null }));
    expect(result.current.status).toBe('error');
  });
});

describe('AC 8 AC 9 health gaps', () => {
  test('AC 8 a partial grant keeps steps and sleep and never makes Zone 2 zero', async () => {
    const full = await new FakeSource().getWeek({ age: 37 });
    if (full.status === 'permissionDenied') throw new Error('fixture');
    const partial: HealthWeekResult = {
      status: 'ok',
      data: { ...full.data, days: full.data.days.map((day) => ({ ...day, zone2Minutes: null, heart: null })) },
    };
    const { result } = await hook(async () => snapshot(), health(async () => partial).source);

    await waitFor(() => expect(modelOf(result).activity.steps).toBe(6482));
    expect(modelOf(result).activity).toEqual({ ...NONE, steps: 6482, sleepMinutes: 432 });
    await render(<TodayView state={result.current} />);
    expectTexts('6,482', '7:12', '— min', '— of 150 this week', 'RHR —');
  });

  test.each([
    ['permissionDenied', refused, 'denied'],
    ['a HealthSourceError', () => Promise.reject(new HealthSourceError('notInstalled')), 'notInstalled'],
    ['an update required', () => Promise.reject(new HealthSourceError('updateRequired')), 'notInstalled'],
    ['an unsupported device', () => Promise.reject(new HealthSourceError('unsupported')), 'unsupported'],
    ['another error', () => Promise.reject(new Error('MARKER')), 'failed'],
  ] as const)('AC 9 %s keeps Today ready with no activity', async (_name, read, gap) => {
    const repository = health(read);
    const { result } = await hook(async () => snapshot(), repository.source);

    await waitFor(() => expect(repository.getWeek).toHaveBeenCalled());
    await act(async () => {});
    expect(result.current.status).toBe('ready');
    expect(modelOf(result).activity).toEqual(NONE);
    await waitFor(() => expect(modelOf(result).gap).toBe(gap));
    expect(result.current.status).toBe('ready');
    expect(repository.requestAccess).not.toHaveBeenCalled();
  });

  test('AC 4 an empty week has no gap', async () => {
    const source = new FakeSource({ scenario: 'empty' });
    const view = await hook(async () => snapshot(), source);

    await waitFor(() => expect(view.client.getQueryState([...HEALTH_WEEK_KEY, 37])?.status).toBe('success'));
    await flush();
    expect(modelOf(view.result)).toMatchObject({ activity: NONE, gap: null });
  });

  test('AC 4 a read still loading has no gap', async () => {
    const repository = health(() => new Promise(() => {}));
    const { result } = await hook(async () => snapshot(), repository.source);

    await waitFor(() => expect(repository.getWeek).toHaveBeenCalledWith({ age: 37 }));
    expect(modelOf(result)).toMatchObject({ activity: NONE, gap: null });
  });

  test('AC 3 a re-read answering permissionDenied clears the values', async () => {
    const handlers = appState();
    const repository = health();
    const view = await hook(async () => snapshot(), repository.source);

    await reread(view, handlers, repository.getWeek, refused);

    await waitFor(() => expect(modelOf(view.result).gap).toBe('denied'));
    expect(modelOf(view.result).activity).toEqual(NONE);
  });

  test('AC 9 toActivity maps an empty week to nulls', async () => {
    const empty = await new FakeSource({ scenario: 'empty' }).getWeek({ age: null });

    expect(toActivity(empty)).toEqual(NONE);
    expect(toActivity(undefined)).toEqual(NONE);
  });
});

describe('AC 11 states', () => {
  test('AC 11 an offline cache is offline with the read time', async () => {
    const { result } = await hook(async () => cached('offline'));

    await waitFor(() => expect(result.current).toMatchObject({ status: 'offline', savedAt: SAVED }));
    await waitFor(() => expect(result.current).toMatchObject({ activityReadAt: new Date(2026, 11, 3, 18, 30).toISOString() }));
  });

  test('AC 12 offline without activity has no read time and takes the device date', async () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 9, 12), advanceTimers: true });
    const { result } = await hook(async () => cached('offline'), health(() => Promise.reject(new Error('x'))).source);

    await waitFor(() => expect(result.current.status).toBe('offline'));
    expect(result.current).toMatchObject({ activityReadAt: null });
    expect(modelOf(result).date).toBe('2026-12-09');
  });

  test('AC 12 the model date is the health read date, whatever the device date', async () => {
    jest.useFakeTimers({ now: new Date(2031, 0, 5, 12), advanceTimers: true });
    const view = await hook(async () => cached('offline'));
    await waitFor(() => expect(modelOf(view.result).activity.steps).toBe(6482));
    jest.setSystemTime(new Date(2033, 3, 1, 12));

    await view.rerender({});

    expect(modelOf(view.result).date).toBe('2026-12-03');
    expect(view.result.current).toMatchObject({ savedAt: SAVED });
  });

  test('AC 11 a server cache is ready', async () => {
    const { result } = await hook(async () => cached('server'));

    await waitFor(() => expect(result.current.status).toBe('ready'));
  });

  test.each(['offline', 'server', 'invalid'] as const)('AC 11 a %s failure without data is error', async (reason) => {
    const { result } = await hook(() => Promise.reject(new LabsError(reason)));

    await waitFor(() => expect(result.current.status).toBe('error'));
  });

  test('AC 11 no tests is empty', async () => {
    const { result } = await hook(async () => snapshot({ tests: [] }));

    await waitFor(() => expect(result.current.status).toBe('empty'));
  });
});

describe('retry and focus', () => {
  test('retry reads labs and health again, and kept data wins over a refetch error', async () => {
    const getReport = jest.fn(async () => cached('offline'));
    const repository = health();
    const { result, client } = await hook(getReport, repository.source);
    await waitFor(() => expect(modelOf(result).activity.steps).toBe(6482));
    const report = modelOf(result).report;
    const labs = getReport.mock.calls.length;
    const weeks = repository.getWeek.mock.calls.length;
    getReport.mockRejectedValue(new LabsError('offline'));

    await act(async () => {
      const state = result.current;
      if (state.status === 'offline') state.retry();
    });

    await waitFor(() => expect(getReport).toHaveBeenCalledTimes(labs + 1));
    await waitFor(() => expect(repository.getWeek).toHaveBeenCalledTimes(weeks + 1));
    await waitFor(() => expect(client.getQueryState(LABS_QUERY_KEY)?.error).toBeInstanceOf(LabsError));
    await flush();
    expect(result.current.status).toBe('offline');
    expect(modelOf(result).report).toBe(report);
  });

  test('retry from error loads the report', async () => {
    const getReport = jest.fn<Promise<LabsSnapshot>, []>(() => Promise.reject(new LabsError('offline')));
    const repository = health();
    const { result } = await hook(getReport, repository.source);
    await waitFor(() => expect(result.current.status).toBe('error'));
    getReport.mockImplementation(async () => snapshot());

    await act(async () => {
      const state = result.current;
      if (state.status === 'error') state.retry();
    });

    await waitFor(() => expect(result.current.status).toBe('ready'));
    await waitFor(() => expect(repository.getWeek).toHaveBeenCalledWith({ age: 37 }));
  });

  test('a tab focus refetches without cancelling a read in flight', async () => {
    let focus!: () => void;
    jest.mocked(useFocusEffect).mockImplementation((effect) => void (focus = effect as () => void));
    const getReport = jest.fn(async () => snapshot());
    const repository = health();
    const { result } = await hook(getReport, repository.source);
    await waitFor(() => expect(modelOf(result).activity.steps).toBe(6482));
    expect([getReport.mock.calls.length, repository.getWeek.mock.calls.length]).toEqual([1, 1]);

    await act(async () => {
      focus();
      focus();
    });

    await waitFor(() => expect(getReport).toHaveBeenCalledTimes(2));
    expect(repository.getWeek).toHaveBeenCalledTimes(2);
  });

  test('returning to the app refreshes labs and health', async () => {
    const handlers = new Set<(state: AppStateStatus) => void>();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      handlers.add(handler as (state: AppStateStatus) => void);
      return { remove: () => void handlers.delete(handler as (state: AppStateStatus) => void) } as ReturnType<typeof AppState.addEventListener>;
    });
    const getReport = jest.fn(async () => snapshot());
    const repository = health();
    const { result } = await hook(getReport, repository.source);
    await waitFor(() => expect(modelOf(result).activity.steps).toBe(6482));

    await act(async () => handlers.forEach((handler) => handler('background')));
    expect([getReport.mock.calls.length, repository.getWeek.mock.calls.length]).toEqual([1, 1]);
    await act(async () => handlers.forEach((handler) => handler('active')));

    await waitFor(() => expect(getReport).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(repository.getWeek).toHaveBeenCalledTimes(2));
  });

  test('a return after midnight with unchanged data moves the date', async () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 3, 23), advanceTimers: true });
    const handlers = new Set<(state: AppStateStatus) => void>();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      handlers.add(handler as (state: AppStateStatus) => void);
      return { remove: () => void handlers.delete(handler as (state: AppStateStatus) => void) } as ReturnType<typeof AppState.addEventListener>;
    });
    const saved = cached('offline');
    const denied = health(async () => ({ status: 'permissionDenied' }));
    const { result } = await hook(async () => saved, denied.source);
    await waitFor(() => expect(result.current.status).toBe('offline'));
    expect(modelOf(result).date).toBe('2026-12-03');
    jest.setSystemTime(new Date(2026, 11, 4, 7));

    await act(async () => handlers.forEach((handler) => handler('active')));

    await waitFor(() => expect(modelOf(result).date).toBe('2026-12-04'));
  });

  test('a focus while labs is pending starts no health read', async () => {
    let focus!: () => void;
    jest.mocked(useFocusEffect).mockImplementation((effect) => void (focus = effect as () => void));
    const getReport = jest.fn(() => new Promise<LabsSnapshot>(() => {}));
    const repository = health();
    await hook(getReport, repository.source);

    await act(async () => focus());

    expect(getReport).toHaveBeenCalledTimes(1);
    expect(repository.getWeek).not.toHaveBeenCalled();
  });
});

describe('H1 a failed re-read keeps the last read', () => {
  test.each([
    ['AC 1', 'ready', snapshot()],
    ['AC 2', 'offline', cached('offline')],
  ] as const)('%s the %s view keeps every activity value', async (_ac, status, labs) => {
    const handlers = appState();
    const repository = health();
    const view = await hook(async () => labs, repository.source);

    await reread(view, handlers, repository.getWeek, rejected);

    expect(view.client.getQueryState([...HEALTH_WEEK_KEY, 37])?.status).toBe('error');
    expect(view.result.current.status).toBe(status);
    expect(modelOf(view.result)).toMatchObject({ date: '2026-12-03', activity: ACTIVITY, gap: null });
    if (status === 'offline') expect(view.result.current).toMatchObject({ activityReadAt: READ_AT });
  });

  test('AC 19 after midnight the kept read still speaks of its own day', async () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 3, 23), advanceTimers: true });
    const handlers = appState();
    const repository = health();
    const view = await hook(async () => cached('offline'), repository.source);
    await waitFor(() => expect(modelOf(view.result).activity).toEqual(ACTIVITY));
    jest.setSystemTime(new Date(2026, 11, 4, 7));

    await reread(view, handlers, repository.getWeek, rejected);

    expect(view.client.getQueryState([...HEALTH_WEEK_KEY, 37])?.status).toBe('error');
    expect(modelOf(view.result)).toMatchObject({ date: '2026-12-03', activity: ACTIVITY, gap: null });
    expect(view.result.current).toMatchObject({ status: 'offline', activityReadAt: READ_AT });
    await render(<TodayView state={view.result.current} />);
    expectTexts('Thu, Dec 3 · Test of Nov 18', '6,482', '22 min', '7:12', "You're offline. Showing data from 7:40 AM.");
    expect(screen.getAllByText('AS OF 6:30 PM')).toHaveLength(3);
  });
});

describe('M1 the health gap line', () => {
  const GAPS = [
    ['denied', "Volo can't read your activity"],
    ['notInstalled', 'Health Connect needs installing'],
    ['unsupported', "Apple Health isn't available"],
    ['failed', READ_FAILED],
  ] as const;
  const views = {
    ready: (gap: TodayModel['gap']) => ready({ activity: NONE, gap }),
    offline: (gap: TodayModel['gap']) => offline({ activityReadAt: null, model: model({ activity: NONE, gap }) }),
  };

  describe.each(['ready', 'offline'] as const)('%s view', (name) => {
    test.each(GAPS)('AC 5 the %s gap shows its line and opens Activity', async (gap, line) => {
      await render(<TodayView state={views[name](gap)} />);

      const link = screen.getByTestId('today-health-gap');
      expect(link.props.accessibilityRole).toBe('link');
      expect(StyleSheet.flatten(link.props.style)).toMatchObject({ minHeight: 44 });
      expect(StyleSheet.flatten(within(link).getByText(line).props.style).color).toBe(Colors.dark.warn);
      await fireEvent.press(link);

      expect(router.push).toHaveBeenCalledTimes(1);
      expect(router.push).toHaveBeenCalledWith('/activity');
    });

    test('AC 5 without a gap there is no line', async () => {
      await render(<TodayView state={views[name](null)} />);

      expect(screen.queryByTestId('today-health-gap')).toBeNull();
    });
  });

  test.each([
    ['ready', '"All activity"', '"STEPS"'],
    ['offline', "Today's activity may be behind.", '"STEPS"'],
  ] as const)('AC 5 the %s view puts the line above the stats', async (name, above, below) => {
    await render(<TodayView state={views[name]('failed')} />);

    const [first, line, last] = [above, READ_FAILED, below].map((text) => tree().indexOf(text));
    expect(first).toBeGreaterThan(-1);
    expect(line).toBeGreaterThan(first);
    expect(last).toBeGreaterThan(line);
  });
});

const savedOf = (result: Hooked['result']) => (result.current.status === 'ready' ? result.current.saved : undefined);

describe('M2 a saved report', () => {
  test.each([
    ['the day after', new Date(2026, 11, 4, 12), SAVED, "Couldn't update · showing what was saved on Dec 3"],
    ['just after midnight', new Date(2026, 11, 3, 0, 30), new Date(2026, 11, 2, 23, 59).toISOString(), "Couldn't update · showing what was saved on Dec 2"],
  ])('AC 6 a server cache is labelled by the device date, %s', async (_name, device, savedAt, label) => {
    jest.useFakeTimers({ now: device, advanceTimers: true });
    const { result } = await hook(async () => ({ ...cached('server'), savedAt }));

    await waitFor(() => expect(modelOf(result).date).toBe('2026-12-03'));
    await waitFor(() => expect(modelOf(result).activity).toEqual(ACTIVITY));
    expect(result.current.status).toBe('ready');
    expect(savedOf(result)?.label).toBe(label);
  });

  test('AC 6 a network report has no saved mark', async () => {
    const { result } = await hook(async () => snapshot());

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(savedOf(result)).toBeUndefined();
  });

  test('AC 6 an offline cache is still offline', async () => {
    const { result } = await hook(async () => cached('offline'));

    await waitFor(() => expect(result.current.status).toBe('offline'));
    expect(result.current).not.toHaveProperty('saved');
  });

  test('AC 8 retry followed by a network answer removes the mark', async () => {
    const getReport = jest.fn<Promise<LabsSnapshot>, []>(async () => cached('server'));
    const { result } = await hook(getReport);
    await waitFor(() => expect(savedOf(result)).toBeDefined());
    getReport.mockImplementation(async () => snapshot());

    await act(async () => savedOf(result)?.retry());

    await waitFor(() => expect(savedOf(result)).toBeUndefined());
    expect(result.current.status).toBe('ready');
  });

  const LABEL = "Couldn't update · showing what was saved on Dec 3";
  const inset = () =>
    jest.spyOn(jest.requireMock('react-native-safe-area-context'), 'useSafeAreaInsets').mockReturnValue({ top: 47, bottom: 0, left: 0, right: 0 });
  const topPadding = () => StyleSheet.flatten(screen.getByTestId('today-ready').props.style).paddingTop;

  test('AC 7 the banner shows the label, retries, keeps the map and takes the top inset', async () => {
    inset();
    const retry = jest.fn();
    await render(<TodayView state={{ status: 'ready', model: model(), saved: { label: LABEL, retry } }} />);

    expectTexts(LABEL, 'Welcome back, Luke.');
    expect(screen.getByRole('button', { name: /Open VOLO Age$/ })).toBeOnTheScreen();
    expect(areaButtons()).toHaveLength(8);
    expect(topPadding()).toBe(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  test('AC 7 without a saved copy the screen keeps the inset and has no Retry', async () => {
    inset();
    await render(<TodayView state={ready()} />);

    expect(topPadding()).toBe(47);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });
});

describe('M5 the score map', () => {
  // The artboard geometry: eight spokes from the top, 45 degrees apart, around (180, 180).
  const spoke = (i: number, r: number) => {
    const angle = -Math.PI / 2 + (i * Math.PI) / 4;
    return [180 + Math.cos(angle) * r, 180 + Math.sin(angle) * r];
  };
  const outline = (at: number) => FIXTURE.areas.flatMap((area, i) => spoke(i, 18 + ((area.scores.at(at)! - 130) / 150) * 122));

  test('M5 the map draws the previous and the current outline from the scores', async () => {
    await render(<TodayView state={ready()} />);

    const outlines = nodes('RNSVGPath').filter((p) => /z$/i.test(p.props.d));
    expect(outlines).toHaveLength(2);
    outlines.forEach((path, n) => {
      const drawn = (path.props.d.match(/-?\d+(\.\d+)?/g) as string[]).map(Number);
      const expected = outline(n === 0 ? -2 : -1);
      expect(drawn).toHaveLength(16);
      drawn.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 1));
    });
    expect(outlines[0].props.strokeDasharray).toEqual([3, 3]);
    expect(outlines[1].props.strokeDasharray ?? null).toBeNull();
  });

  test('M5 each tap target sits on its own spoke', async () => {
    await render(<TodayView state={ready()} />);

    const scale = Math.min(1, (Dimensions.get('window').width - 10) / 380);
    expect(FIXTURE.areas).toHaveLength(8);
    FIXTURE.areas.forEach((area, i) => {
      const button = screen.getByRole('button', { name: new RegExp(`^${area.name}, \\d+, `) });
      const style = StyleSheet.flatten(button.props.style);
      const [x, y] = spoke(i, 122);
      expect((style.left as number) + (style.width as number) / 2).toBeCloseTo((x + 10) * scale, 5);
      expect((style.top as number) + (style.height as number) / 2).toBeCloseTo(y * scale, 5);
    });
  });

  test('M5 the lowest area is selected, wherever it sits', async () => {
    const areas = FIXTURE.areas.map((area) => (area.id === 'brain' ? { ...area, scores: [...area.scores.slice(0, -1), 150] } : area));
    await render(<TodayView state={ready({ report: { ...FIXTURE, areas } })} />);

    for (const text of ['Brain', '150']) expect(panel().getByText(text)).toBeOnTheScreen();
    const selected = areaButtons().filter((b) => b.props.accessibilityState.selected);
    expect(selected).toHaveLength(1);
    expect(selected[0].props.accessibilityLabel).toMatch(/^Brain, 150, /);
  });
});

describe('M6 VOLO Age against the calendar age', () => {
  const aged = (years: number): LabsReport => ({
    ...FIXTURE,
    tests: FIXTURE.tests.map((t) => ({ ...t, bioAge: t.calendarAge + years })),
  });
  const fillOf = (content: string) =>
    nodes('RNSVGText').find((text) => (text.children?.[0] as Node).props.content === content)?.props.fill.payload;

  test.each([
    ['M6 an older age', 2, '+2.0 Y', 0xffff8a73, 'VOLO Age 39.0, 2.0 years older than your age. Open VOLO Age'],
    ['M6 the same age', 0, '0.0 Y', 0xff8b8d94, 'VOLO Age 37.0, the same as your age. Open VOLO Age'],
  ])('%s', async (_name, years, short, fill, label) => {
    await render(<TodayView state={ready({ report: aged(years) })} />);

    expect(fillOf(short)).toBe(fill);
    expect(screen.getByRole('button', { name: label })).toBeOnTheScreen();
  });
});

describe('L5 reads and listeners', () => {
  const never = () => new Promise<never>(() => {});

  test('L5 unmount removes the app state listener', async () => {
    const handlers = appState();
    const view = await hook(async () => snapshot());
    await waitFor(() => expect(modelOf(view.result).activity).toEqual(ACTIVITY));
    expect(handlers.size).toBe(1);

    await view.unmount();

    expect(handlers.size).toBe(0);
  });

  test('L5 retry restarts reads already in flight', async () => {
    const getReport = jest.fn<Promise<LabsSnapshot>, []>(async () => cached('offline'));
    const repository = health();
    const { result } = await hook(getReport, repository.source);
    await waitFor(() => expect(modelOf(result).activity).toEqual(ACTIVITY));
    getReport.mockImplementation(never);
    repository.getWeek.mockImplementation(never);
    const calls = () => [getReport.mock.calls.length, repository.getWeek.mock.calls.length];
    expect(calls()).toEqual([1, 1]);
    const retry = async () => {
      await act(async () => {
        const state = result.current;
        if (state.status === 'offline') state.retry();
      });
      await flush();
    };

    await retry();
    expect(calls()).toEqual([2, 2]);
    await retry();
    expect(calls()).toEqual([3, 3]);
  });

  test('L5 a focus while labs is pending refetches no health week', async () => {
    let focus!: () => void;
    jest.mocked(useFocusEffect).mockImplementation((effect) => void (focus = effect as () => void));
    const repository = health();
    // Another reader keeps an active week, so only the guard stops a refetch.
    const view = await hook(never, repository.source, () => useHealthWeek(50));
    await waitFor(() => expect(view.client.getQueryState([...HEALTH_WEEK_KEY, 50])?.status).toBe('success'));
    expect(repository.getWeek).toHaveBeenCalledTimes(1);

    await act(async () => focus());
    await flush();

    expect(repository.getWeek).toHaveBeenCalledTimes(1);
  });
});

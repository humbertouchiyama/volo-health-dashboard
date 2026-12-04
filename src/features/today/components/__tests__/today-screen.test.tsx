import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react-native';
import { router, useFocusEffect } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, AppState, StyleSheet, type AppStateStatus } from 'react-native';

import { FakeSource } from '@/shared/health/fake-source';
import { HealthSourceError, type HealthRepository } from '@/shared/health/health-repository';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import type { HealthWeekResult } from '@/shared/health/types';
import { FIXTURE } from '@/shared/labs/fixtures';
import { LabsRepositoryProvider } from '@/shared/labs/labs-context';
import type { LabsRepository } from '@/shared/labs/labs-repository';
import { LabsError, type LabsReport, type LabsSnapshot } from '@/shared/labs/types';

import { toActivity, useToday, type TodayModel, type TodayState } from '../../hooks/use-today';
import { savedTime } from '../format';
import { TodayView } from '../today-screen';

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const ACTIVITY = { steps: 6482, zone2Today: 22, zone2Week: 95, sleepMinutes: 432, restingBpm: 56 };
const NONE = { steps: null, zone2Today: null, zone2Week: null, sleepMinutes: null, restingBpm: null };
const model = (over: Partial<TodayModel> = {}): TodayModel => ({ date: '2026-12-03', report: FIXTURE, activity: ACTIVITY, ...over });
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
    expectTexts('NOV 18', 'AUG 12', 'PEER AVG', 'Moved since last test', 'Today', 'Activity');
    expectTexts('STEPS', '6,482', 'of 8,000', 'ZONE 2', '22 min', '95 / 150 wk', 'SLEEP', '7:12', 'RHR 56 bpm');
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

    expect(screen.queryByText('Moved since last test')).toBeNull();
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
    expect(screen.queryByText('Moved since last test')).toBeNull();
    expect(screen.getByRole('button', { name: 'Liver, 181, Poor' })).toBeOnTheScreen();
    expect(tree()).not.toContain('NaN');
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
    ['the stats', () => screen.getByTestId('today-stats'), '/activity'],
    ['coaching', () => screen.getByTestId('today-coaching'), '/activity'],
    ['Activity', () => screen.getByRole('link', { name: 'Activity' }), '/activity'],
  ])('AC 6 %s pushes its route', async (_name, find, route) => {
    await render(<TodayView state={ready()} />);

    await fireEvent.press(find());

    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith(route);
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

    expectTexts('— min', '— / 150 wk', 'RHR —', REASON);
    expect(screen.getAllByText('—')).toHaveLength(2);
    for (const id of ['bar-steps', 'bar-zone2', 'bar-sleep']) expect(barWidth(id)).toBe('0%');
    expect(tree()).not.toContain('NaN');
  });

  test('AC 7 zero is a value', async () => {
    await render(<TodayView state={ready({ activity: { ...ACTIVITY, steps: 0, zone2Today: 0, zone2Week: 0 } })} />);

    expectTexts('0', '0 min', '0 / 150 wk', `150 min of Zone 2 left this week. ${REASON}`);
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

const inSaoPaulo = process.env.TZ === 'America/Sao_Paulo' ? test : test.skip;

inSaoPaulo('AC 9 the earlier-day split uses device-local time', () => {
  expect(savedTime('2026-12-03T02:30:00Z', '2026-12-03')).toBe('Dec 2, 11:30 PM');
});

describe('AC 12 offline view', () => {
  test('AC 12 shows the saved time, the stale stats and the offline list', async () => {
    const state = offline();
    await render(<TodayView state={state} />);

    expectTexts(
      'Offline · showing what was saved at 7:40 AM',
      'Thu, Dec 3 · Test of Nov 18',
      'Welcome back, Luke.',
      FIXTURE.summary.headline,
      "Scores come from your last test, so they're current. Today's activity may be behind.",
      '2,140',
      '0 min',
      '7:12',
      'AVAILABLE OFFLINE',
      'All scores, VOLO™ Age and lab results',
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

      expect(screen.getByText('Offline · showing what was saved at Dec 2, 7:40 AM')).toBeOnTheScreen();
      jest.setSystemTime(new Date(2040, 0, 1));
      await view.rerender(<TodayView state={{ ...state }} />);
      expect(screen.getByText('Offline · showing what was saved at Dec 2, 7:40 AM')).toBeOnTheScreen();
    },
  );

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

async function hook(getReport: LabsRepository['getReport'], repository: HealthRepository = health().source) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <LabsRepositoryProvider repository={{ getReport }}>
        <HealthRepositoryProvider repository={repository}>{children}</HealthRepositoryProvider>
      </LabsRepositoryProvider>
    </QueryClientProvider>
  );
  return renderHook(() => useToday(), { wrapper });
}

type Hooked = Awaited<ReturnType<typeof hook>>;
const modelOf = (result: Hooked['result']) => {
  const state = result.current;
  if (state.status !== 'ready' && state.status !== 'offline') throw new Error(`no model in ${state.status}`);
  return state.model;
};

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
    expectTexts('6,482', '7:12', '— min', '— / 150 wk', 'RHR —');
  });

  test.each([
    ['permissionDenied', async (): Promise<HealthWeekResult> => ({ status: 'permissionDenied' })],
    ['a HealthSourceError', () => Promise.reject(new HealthSourceError('notInstalled'))],
    ['another error', () => Promise.reject(new Error('MARKER'))],
  ])('AC 9 %s keeps Today ready with no activity', async (_name, read) => {
    const repository = health(read);
    const { result } = await hook(async () => snapshot(), repository.source);

    await waitFor(() => expect(repository.getWeek).toHaveBeenCalled());
    await act(async () => {});
    expect(result.current.status).toBe('ready');
    expect(modelOf(result).activity).toEqual(NONE);
    expect(repository.requestAccess).not.toHaveBeenCalled();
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
    const { result } = await hook(getReport, repository.source);
    await waitFor(() => expect(modelOf(result).activity.steps).toBe(6482));
    const labs = getReport.mock.calls.length;
    const weeks = repository.getWeek.mock.calls.length;
    getReport.mockRejectedValue(new LabsError('offline'));

    await act(async () => {
      const state = result.current;
      if (state.status === 'offline') state.retry();
    });

    await waitFor(() => expect(getReport).toHaveBeenCalledTimes(labs + 1));
    await waitFor(() => expect(repository.getWeek).toHaveBeenCalledTimes(weeks + 1));
    expect(result.current.status).toBe('offline');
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

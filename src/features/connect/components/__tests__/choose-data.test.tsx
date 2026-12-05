import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import type { ReactElement } from 'react';
import { Platform } from 'react-native';

import ConnectRoute from '@/app/connect';
import { FakeSource } from '@/shared/health/fake-source';
import type { HealthRepository } from '@/shared/health/health-repository';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import { HEALTH_DATA_TYPES, type HealthAccess, type HealthDataType } from '@/shared/health/types';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
  usePathname: jest.fn(() => '/connect'),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const clients: QueryClient[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  jest.replaceProperty(Platform, 'OS', 'android');
});

afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
  jest.restoreAllMocks();
});

const repo = (over: Partial<HealthRepository> = {}) => Object.assign(new FakeSource(), over);
const granted: HealthAccess = { status: 'granted', types: ['steps'], pastData: 'offered' };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}

async function mount(ui: ReactElement, repository: HealthRepository = repo()) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  const reset = jest.spyOn(client, 'resetQueries');
  const view = await render(
    <QueryClientProvider client={client}>
      <HealthRepositoryProvider repository={repository}>{ui}</HealthRepositoryProvider>
    </QueryClientProvider>,
  );
  return { reset, view };
}

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const toggle = (name: string) => fireEvent.press(screen.getByRole('switch', { name }));
const navigations = () =>
  [router.push, router.replace, router.dismissTo].reduce((sum, fn) => sum + jest.mocked(fn).mock.calls.length, 0);

const LABELS = ['Steps', 'Workouts', 'Heart rate', 'Resting heart rate', 'Sleep', 'VO₂ max'];
const USES = [
  'ACTIVITY · DAILY GOAL',
  'WEEKLY PLAN · LIVER · METABOLIC',
  'HEART · LUNG TRENDS',
  'HEART TREND',
  'BRAIN · RECOVERY',
  'HEART · LONGEVITY',
];

async function openChoose(repository?: HealthRepository, source = 'Health Connect') {
  const mounted = await mount(<ConnectRoute />, repository);
  await press(`Continue with ${source}`);
  return mounted;
}

describe('AC 2 Android choose', () => {
  test('AC 2 six switches on, footer 6 OF 6', async () => {
    await openChoose();

    expect(screen.getByText('STEP 2 OF 4 · CHOOSE DATA')).toBeOnTheScreen();
    expect(screen.getByText('What Volo will read')).toBeOnTheScreen();
    expect(
      screen.getByText(
        "Each type shows which part of Volo uses it. Switching one off here means Volo won't ask for it. You confirm on the next screen.",
      ),
    ).toBeOnTheScreen();
    const switches = screen.getAllByRole('switch');
    expect(switches).toHaveLength(6);
    expect(switches.map((node) => node.props.accessibilityLabel)).toEqual(LABELS);
    switches.forEach((node) => expect(node).toBeChecked());
    for (const use of USES) expect(screen.getByText(use)).toBeOnTheScreen();
    expect(screen.getByText('6 OF 6 TYPES · READ ONLY')).toBeOnTheScreen();
    expect(button('Continue to Health Connect')).toBeEnabled();
  });

  test('AC 11 header lights two dashes on Choose', async () => {
    await openChoose();
    expect(screen.getByRole('image', { name: 'Step 2 of 4' })).toBeOnTheScreen();
  });

  test('AC 2 toggling updates footer', async () => {
    await openChoose();

    await toggle('Sleep');

    expect(screen.getByText('5 OF 6 TYPES · READ ONLY')).toBeOnTheScreen();
    expect(screen.getByRole('switch', { name: 'Sleep' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Steps' })).toBeChecked();

    await toggle('Sleep');
    expect(screen.getByText('6 OF 6 TYPES · READ ONLY')).toBeOnTheScreen();
  });

  test('no type on disables continue', async () => {
    const requestAccess = jest.fn();
    await openChoose(repo({ requestAccess }));

    for (const label of LABELS) await toggle(label);

    expect(screen.getByText('0 OF 6 TYPES · READ ONLY')).toBeOnTheScreen();
    expect(button('Continue to Health Connect')).toBeDisabled();
    await press('Continue to Health Connect');
    expect(requestAccess).not.toHaveBeenCalled();
  });

  test('AC 4 all on asks for every type', async () => {
    const requestAccess = jest.fn(async () => granted);
    await openChoose(repo({ requestAccess }));

    await press('Continue to Health Connect');

    expect(requestAccess).toHaveBeenCalledTimes(1);
    expect(requestAccess).toHaveBeenCalledWith([...HEALTH_DATA_TYPES]);
  });

  test('AC 4 requests only the switched-on reads', async () => {
    const requestAccess = jest.fn(async () => granted);
    await openChoose(repo({ requestAccess }));

    await toggle('Workouts');
    await toggle('Sleep');
    await press('Continue to Health Connect');

    const off: HealthDataType[] = ['workouts', 'distance', 'sleep'];
    const expected = HEALTH_DATA_TYPES.filter((type) => !off.includes(type));
    expect(expected).toEqual(['steps', 'heartRate', 'restingHeartRate', 'vo2Max']);
    expect(requestAccess).toHaveBeenCalledTimes(1);
    expect(requestAccess).toHaveBeenCalledWith(expected);
  });

  test('AC 4 Workouts alone asks for workouts and distance', async () => {
    const requestAccess = jest.fn(async () => granted);
    await openChoose(repo({ requestAccess }));

    for (const label of LABELS.filter((name) => name !== 'Workouts')) await toggle(label);
    await press('Continue to Health Connect');

    expect(requestAccess).toHaveBeenCalledWith(['workouts', 'distance']);
  });

  test('one request while pending', async () => {
    const answer = deferred<HealthAccess>();
    const requestAccess = jest.fn(() => answer.promise);
    await openChoose(repo({ requestAccess }));

    await press('Continue to Health Connect');
    await press('Continue to Health Connect');

    expect(requestAccess).toHaveBeenCalledTimes(1);
    expect(button('Continue to Health Connect')).toBeDisabled();
    await act(async () => answer.resolve(granted));
  });
});

describe('AC 3 iOS choose', () => {
  test('AC 3 iOS list has no switches', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ platform: 'ios' });
    const requestAccess = jest.fn(async () => granted);
    await openChoose(repo({ requestAccess }), 'Apple Health');

    expect(screen.getByText('What Volo will ask for')).toBeOnTheScreen();
    expect(
      screen.getByText('Each type shows which part of Volo uses it. On the next screen your iPhone lets you switch off any of them.'),
    ).toBeOnTheScreen();
    for (const text of [...LABELS, ...USES]) expect(screen.getByText(text)).toBeOnTheScreen();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(screen.getByText('6 TYPES · READ ONLY · YOU CHOOSE ON THE NEXT SCREEN')).toBeOnTheScreen();

    await press('Continue to Apple Health');

    expect(requestAccess).toHaveBeenCalledTimes(1);
    expect(requestAccess).toHaveBeenCalledWith([...HEALTH_DATA_TYPES]);
  });
});

describe('AC 5 sheet answers', () => {
  test('AC 5 granted replaces with /importing', async () => {
    const { reset } = await openChoose(repo({ requestAccess: jest.fn(async () => granted) }));

    await press('Continue to Health Connect');

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/importing'));
    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(navigations()).toBe(1);
  });

  test('AC 5 notInstalled goes to /activity', async () => {
    const { reset } = await openChoose(repo({ requestAccess: jest.fn(async (): Promise<HealthAccess> => ({ status: 'notInstalled' })) }));

    await press('Continue to Health Connect');

    await waitFor(() => expect(router.dismissTo).toHaveBeenCalledWith('/activity'));
    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(navigations()).toBe(1);
  });
});

describe('AC 13 dev step param', () => {
  test('AC 13 ?step=choose opens Choose in dev, intro when __DEV__ is false', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ step: 'choose' });
    const dev = await mount(<ConnectRoute />);
    expect(screen.getByText('What Volo will read')).toBeOnTheScreen();
    await dev.view.unmount();

    const flag = globalThis as unknown as { __DEV__: boolean };
    const was = flag.__DEV__;
    flag.__DEV__ = false;
    try {
      await mount(<ConnectRoute />);
      expect(screen.queryByText('What Volo will read')).toBeNull();
      expect(button('Continue with Health Connect')).toBeOnTheScreen();
    } finally {
      flag.__DEV__ = was;
    }
  });

  test('?step=bogus opens the intro', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ step: 'bogus' });
    await mount(<ConnectRoute />);
    expect(button('Continue with Health Connect')).toBeOnTheScreen();
  });
});

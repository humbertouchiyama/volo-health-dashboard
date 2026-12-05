import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import type { ReactElement } from 'react';
import { Platform, StyleSheet, type PressableProps, type PressableStateCallbackType } from 'react-native';

import { memoryConnectionStore } from '@/shared/health/connection-store';
import { FakeSource } from '@/shared/health/fake-source';
import type { HealthRepository } from '@/shared/health/health-repository';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import type { HealthAccess } from '@/shared/health/types';
import { FIXTURE } from '@/shared/labs/fixtures';
import { LabsRepositoryProvider } from '@/shared/labs/labs-context';
import type { LabsRepository } from '@/shared/labs/labs-repository';

import { CONNECT_TYPES } from '../../hooks/use-connect';
import { ConnectScreen } from '../connect-screen';
import { DoneScreen } from '../done-screen';
import { ImportingScreen } from '../importing-screen';
import { DisconnectSheet, ManageScreen } from '../manage-screen';

let mockReduced = true;
const mockStyles: { label?: string; style: PressableProps['style'] }[] = [];

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(() => ({})),
  usePathname: jest.fn(() => '/connect'),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/shared/motion/reduced-motion', () => ({ useMotionReduced: () => mockReduced }));
// A spy around the real component: it marks the node and records the caller style.
jest.mock('@/shared/motion/press-feedback', () => {
  const { createElement } = jest.requireActual('react');
  const actual = jest.requireActual('@/shared/motion/press-feedback');
  return {
    PressFeedback: (props: PressableProps) => {
      mockStyles.push({ label: props.accessibilityLabel, style: props.style });
      return createElement(actual.PressFeedback, { ...props, testID: `press:${props.accessibilityLabel}` });
    },
  };
});

const clients: QueryClient[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  mockReduced = true;
  mockStyles.length = 0;
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  jest.replaceProperty(Platform, 'OS', 'android');
});

afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
  jest.restoreAllMocks();
});

const never = <T,>() => new Promise<T>(() => {});
const repo = (over: Partial<HealthRepository> = {}) => Object.assign(new FakeSource(), over);
const stoppedRepo = (over: Partial<HealthRepository> = {}) =>
  Object.assign(new FakeSource({ store: memoryConnectionStore({ stopped: true }) }), over);
const offered: HealthAccess = { status: 'granted', types: ['steps'], pastData: 'offered' };
const withPast = (over: Partial<HealthRepository> = {}) => repo({ getAccess: async () => offered, ...over });
const labs: LabsRepository = { getReport: async () => ({ source: 'network', report: FIXTURE, savedAt: '' }) };

async function mount(ui: ReactElement, repository: HealthRepository = repo()) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  await render(
    <QueryClientProvider client={client}>
      <LabsRepositoryProvider repository={labs}>
        <HealthRepositoryProvider repository={repository}>{ui}</HealthRepositoryProvider>
      </LabsRepositoryProvider>
    </QueryClientProvider>,
  );
}

const params = (value: Record<string, string>) => jest.mocked(useLocalSearchParams).mockReturnValue(value);
const sheet = () => within(screen.getByTestId('disconnect-sheet'));
// Release-first, as a hold of 130 ms or more: RNTL drops a pressOut fired once the control is disabled.
const press = async (node: Parameters<typeof fireEvent>[0]) => {
  await fireEvent(node, 'pressIn');
  await fireEvent(node, 'pressOut');
  await fireEvent.press(node);
};
const appears = (name: string) => screen.findByRole('button', { name });

type Scope = Pick<typeof screen, 'queryAllByRole'>;
type Case = [state: string, setup: () => Promise<Scope>, labels: string[]];

const CASES: Case[] = [
  [
    'intro',
    async () => {
      await mount(<ConnectScreen />);
      return screen;
    },
    ['Not now', 'Continue with Health Connect'],
  ],
  [
    'choose',
    async () => {
      params({ step: 'choose' });
      await mount(<ConnectScreen />);
      return screen;
    },
    ['Not now', ...CONNECT_TYPES.map((type) => type.label), 'Continue to Health Connect'],
  ],
  [
    'declined, Android',
    async () => {
      params({ step: 'declined' });
      await mount(<ConnectScreen />);
      return screen;
    },
    ['Not now', 'Try again', 'Open Health Connect settings', 'Continue without it'],
  ],
  [
    'declined, iOS',
    async () => {
      params({ step: 'declined', platform: 'ios' });
      await mount(<ConnectScreen />);
      return screen;
    },
    ['Not now', 'Open Settings', 'Continue without it'],
  ],
  [
    'importing',
    async () => {
      await mount(<ImportingScreen />, repo({ getHistoryCount: () => never() }));
      await appears('Continue in background');
      return screen;
    },
    ['Not now', 'Continue in background'],
  ],
  [
    'done',
    async () => {
      await mount(<DoneScreen />, withPast());
      await appears('Allow past data');
      return screen;
    },
    ['Allow past data', 'See my plan'],
  ],
  [
    'manage connected',
    async () => {
      await mount(<ManageScreen />, withPast());
      await appears('Allow past data');
      return screen;
    },
    ['Back to Activity', 'Change data types in Health Connect', 'Allow past data', 'Disconnect'],
  ],
  [
    'manage sheet',
    async () => {
      await mount(<ManageScreen />);
      await fireEvent.press(await appears('Disconnect'));
      return sheet();
    },
    ['Disconnect', 'Cancel'],
  ],
  [
    'manage stopped',
    async () => {
      await mount(<ManageScreen />, stoppedRepo());
      await appears('Reconnect Health Connect');
      return screen;
    },
    ['Back to Activity', 'Back to Activity', 'Reconnect Health Connect'],
  ],
];

test.each(CASES)('AC 1 AC 2 %s: every control has press feedback and styles no pressed state', async (_state, setup, labels) => {
  const scope = await setup();

  const nodes = (['button', 'switch', 'link'] as const).flatMap((role) => scope.queryAllByRole(role));
  const found = nodes.map((node) => node.props.accessibilityLabel as string);
  for (const label of labels) {
    expect(found.filter((name) => name === label).length).toBeGreaterThanOrEqual(labels.filter((name) => name === label).length);
  }
  expect(nodes.map((node) => node.props.testID)).toEqual(found.map((name) => `press:${name}`));
  for (const { label, style } of mockStyles) {
    if (typeof style !== 'function') continue;
    const at = (pressed: boolean) => ({ label, style: StyleSheet.flatten(style({ pressed } as PressableStateCallbackType)) });
    expect(at(true)).toEqual(at(false));
  }
});

type Disabled = [control: string, setup: () => Promise<ReturnType<typeof screen.getByTestId>>, opacity: number];

const control = (label: string) => screen.getByTestId(`press:${label}`);
const started = async (label: string) => {
  await appears(label);
  await press(control(label));
  return control(label);
};

const DISABLED: Disabled[] = [
  [
    'Continue with nothing selected',
    async () => {
      params({ step: 'choose' });
      await mount(<ConnectScreen />);
      for (const type of CONNECT_TYPES) await press(control(type.label));
      return control('Continue to Health Connect');
    },
    0.6,
  ],
  [
    'Continue while requesting',
    async () => {
      params({ step: 'choose' });
      await mount(<ConnectScreen />, repo({ requestAccess: () => never() }));
      return started('Continue to Health Connect');
    },
    0.6,
  ],
  [
    'Done: Allow past data',
    async () => {
      await mount(<DoneScreen />, withPast({ requestPastData: () => never() }));
      return started('Allow past data');
    },
    0.6,
  ],
  [
    'Manage: Allow past data',
    async () => {
      await mount(<ManageScreen />, withPast({ requestPastData: () => never() }));
      return started('Allow past data');
    },
    0.8,
  ],
  [
    'Manage: Start reading again',
    async () => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      await mount(<ManageScreen />, stoppedRepo({ requestAccess: () => never() }));
      return started('Start reading again');
    },
    0.8,
  ],
  [
    'Sheet confirm',
    async () => {
      await mount(<ManageScreen />, repo({ disconnect: () => never() }));
      await fireEvent.press(await appears('Disconnect'));
      const confirm = () => sheet().getByTestId('press:Disconnect');
      await press(confirm());
      return confirm();
    },
    0.8,
  ],
];

test.each(DISABLED)('AC 3 %s stays dimmed and disabled after release', async (_control, setup, opacity) => {
  const node = await setup();

  await waitFor(() => {
    expect(node).toBeDisabled();
    expect(node).toHaveAnimatedStyle({ opacity });
  });
});

test.each([
  [true, 'none'],
  [false, 'fade'],
])('AC 4 reduced motion %s opens the disconnect sheet with animationType %s', async (reduced, animationType) => {
  mockReduced = reduced;

  await render(<DisconnectSheet os="android" visible onConfirm={async () => {}} onClose={() => {}} />);

  expect(screen.getByTestId('disconnect-modal').props.animationType).toBe(animationType);
});

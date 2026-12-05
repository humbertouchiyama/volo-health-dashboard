import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { router, Stack } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import { ScrollView, StyleSheet, Text } from 'react-native';

import Labs from '@/app/(tabs)/labs';
import TabsLayout from '@/app/(tabs)/_layout';
import LabsFocus from '@/app/labs-focus';
import { LabsApiClient } from '@/shared/labs/api-client';
import { createFakeTransport, FAKE_BASE_URL } from '@/shared/labs/fake-transport';
import { FIXTURE } from '@/shared/labs/fixtures';
import { createMemoryLabsCache } from '@/shared/labs/labs-cache';
import { LabsRepositoryProvider } from '@/shared/labs/labs-context';
import { createRepository, type LabsRepository } from '@/shared/labs/labs-repository';
import { labsFocusHref } from '@/shared/labs/marker-view';
import { LabsError, type LabsReport, type LabsSnapshot } from '@/shared/labs/types';

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const fakeRepository = (): LabsRepository =>
  createRepository({
    client: new LabsApiClient(FAKE_BASE_URL, createFakeTransport({ isOnline: async () => true, latencyMs: 0 })),
    cache: createMemoryLabsCache(),
    now: () => new Date(),
  });
const network = (report: LabsReport = FIXTURE): LabsSnapshot => ({ source: 'network', report, savedAt: new Date().toISOString() });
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

let repository: LabsRepository;
const clients: QueryClient[] = [];

function Layout() {
  const client = clients[clients.length - 1];
  return (
    <QueryClientProvider client={client}>
      <LabsRepositoryProvider repository={repository}>
        <Stack screenOptions={{ headerShown: false }} />
      </LabsRepositoryProvider>
    </QueryClientProvider>
  );
}
const stub = (name: string) => {
  const Stub = () => <Text>{`${name} stub`}</Text>;
  return Stub;
};
const routes = {
  _layout: Layout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': stub('today'),
  '(tabs)/scores': stub('scores'),
  '(tabs)/activity': stub('activity'),
  '(tabs)/labs': Labs,
  'labs-focus': LabsFocus,
  'area/[id]': stub('area'),
};

beforeEach(() => {
  repository = fakeRepository();
  clients.push(new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } }));
  jest.mocked(ScrollView.prototype.scrollTo).mockClear();
});
afterEach(() => clients.splice(0).forEach((client) => client.clear()));

const NAMES = FIXTURE.markers.map((marker) => marker.name);
const FOOTER = '21 key biomarkers shown of 42';
const row = (name: string) => screen.getByTestId(`marker-${name}`);
const rowNames = () => screen.queryAllByTestId(/^marker-/).map((node) => String(node.props.testID).slice('marker-'.length));
const expanded = () => screen.queryAllByTestId(/^marker-/).filter((node) => node.props.accessibilityState.expanded);
const filled = () =>
  screen
    .queryAllByTestId(/^labs-row-/)
    .filter((node) => StyleSheet.flatten(node.props.style).backgroundColor === '#15151B')
    .map((node) => String(node.props.testID).slice('labs-row-'.length));
const layout = (name: string, y: number) =>
  fireEvent(screen.getByTestId(`labs-row-${name}`), 'layout', { nativeEvent: { layout: { x: 0, y, width: 390, height: 90 } } });
const watched = () =>
  screen
    .queryAllByTestId(/^labs-row-/)
    .filter((node) => node.props.onLayout)
    .map((node) => String(node.props.testID).slice('labs-row-'.length));
const back = (name: string) => screen.getByRole('button', { name });
const tabs = () => screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel);
const selected = () =>
  screen
    .getAllByRole('tab')
    .filter((tab) => tab.props.accessibilityState.selected)
    .map((tab) => tab.props.accessibilityLabel);

async function open(url: string) {
  const app = await renderRouter(routes, { initialUrl: url });
  await screen.findByText(FOOTER);
  return app;
}
async function fromArea() {
  const app = await renderRouter(routes, { initialUrl: '/area/lung' });
  await act(() => router.push(labsFocusHref('hemoglobin', 'lung')));
  await screen.findByText(FOOTER);
  return app;
}

test('AC 5 the focused view lists every marker with the focused one open', async () => {
  const app = await fromArea();

  expect(app.getPathname()).toBe('/labs-focus');
  expect(screen.getByText('LUNG / LABS')).toBeOnTheScreen();
  expect(rowNames()).toEqual(NAMES);
  expect(rowNames()).toHaveLength(21);
  expect(expanded().map((node) => node.props.testID)).toEqual(['marker-Hemoglobin']);
  expect(screen.queryByRole('header', { name: 'Labs' })).toBeNull();
  for (const name of ['NOV 2026', 'Out of range', 'All results']) expect(screen.queryByRole('tab', { name })).toBeNull();
  expect(screen.queryByText('COMPREHENSIVE PANEL · 42 BIOMARKERS')).toBeNull();
  expect(screen.queryByTestId('labs-strip-in')).toBeNull();
});

test('AC 6 only the focused row is filled', async () => {
  await fromArea();

  expect(filled()).toEqual(['Hemoglobin']);
});

// A prop, not a scrollTo command: Android runs commands before the pending mount, so the list would stay at the top.
const offset = () => screen.getByTestId('labs-focus-list').props.contentOffset;

test('AC 7 the list starts at the row above the focused one, set once', async () => {
  await fromArea();

  expect(watched()).toEqual(['Homocysteine']);
  expect(offset()).toBeUndefined();
  await layout('Homocysteine', 900);
  expect(offset()).toEqual({ x: 0, y: 900 });
  await layout('Homocysteine', 1200);

  expect(offset()).toEqual({ x: 0, y: 900 });
  expect(ScrollView.prototype.scrollTo).not.toHaveBeenCalled();
});

test('AC 7 the first marker is its own anchor', async () => {
  await open('/labs-focus?marker=alt');

  await layout('ALT', 0);

  expect(offset()).toEqual({ x: 0, y: 0 });
  expect(filled()).toEqual(['ALT']);
});

test('AC 7 a second opening, for another marker, gets its own start', async () => {
  const app = await fromArea();
  await layout('Homocysteine', 900);
  await fireEvent.press(back('Back to Lung'));
  expect(app.getPathname()).toBe('/area/lung');

  await act(() => router.push(labsFocusHref('rdw', 'lung')));
  await screen.findByText(FOOTER);

  expect(watched()).toEqual(['Hemoglobin']);
  expect(offset()).toBeUndefined();
  await layout('Hemoglobin', 1000);
  expect(offset()).toEqual({ x: 0, y: 1000 });
});

test('a marker swapped in place gets its own start and open row', async () => {
  await fromArea();
  await layout('Homocysteine', 900);
  await fireEvent.press(row('ALT'));

  await act(() => router.navigate(labsFocusHref('rdw', 'lung')));
  await screen.findByText(FOOTER);

  expect(expanded().map((node) => node.props.testID)).toEqual(['marker-RDW']);
  expect(offset()).toBeUndefined();
  await layout('Hemoglobin', 1000);
  expect(offset()).toEqual({ x: 0, y: 1000 });
});

test('AC 8 back returns to the area it was pushed from', async () => {
  const app = await fromArea();

  await fireEvent.press(back('Back to Lung'));

  expect(app.getPathname()).toBe('/area/lung');
});

test('AC 8 with no history back goes to Labs', async () => {
  const app = await open('/labs-focus?marker=hemoglobin&from=lung');

  await fireEvent.press(back('Back to Lung'));

  expect(app.getPathname()).toBe('/labs');
});

test('AC 9 the bar has four tabs with Labs selected', async () => {
  await fromArea();

  expect(tabs()).toEqual(['Today', 'Scores', 'Activity', 'Labs']);
  expect(selected()).toEqual(['Labs']);
});

async function fromToday() {
  const app = await renderRouter(routes, { initialUrl: '/' });
  await act(() => router.push('/area/lung'));
  await act(() => router.push(labsFocusHref('hemoglobin', 'lung')));
  await screen.findByText(FOOTER);
  return app;
}

test('AC 9 pressing Labs dismisses to the Labs tab', async () => {
  const app = await fromToday();

  await fireEvent.press(screen.getByRole('tab', { name: 'Labs' }));

  expect(app.getPathname()).toBe('/labs');
  expect(router.canDismiss()).toBe(false);
});

test('AC 9 pressing Today dismisses to Today', async () => {
  const app = await fromToday();

  await fireEvent.press(screen.getByRole('tab', { name: 'Today' }));

  expect(app.getPathname()).toBe('/');
  expect(router.canGoBack()).toBe(false);
  expect(router.canDismiss()).toBe(false);
});

test('AC 10 an unknown marker opens, fills and scrolls nothing', async () => {
  await open('/labs-focus?marker=nope&from=lung');

  expect(rowNames()).toHaveLength(21);
  expect(expanded()).toHaveLength(0);
  expect(filled()).toEqual([]);
  expect(watched()).toEqual([]);
  expect(ScrollView.prototype.scrollTo).not.toHaveBeenCalled();
});

test('AC 10 no marker redirects to Labs', async () => {
  const app = await renderRouter(routes, { initialUrl: '/labs-focus?from=lung' });

  expect(await screen.findByRole('header', { name: 'Labs' })).toBeOnTheScreen();
  expect(app.getPathname()).toBe('/labs');
});

test.each(['', '&from=nope'])('AC 10 AC 12 without a known area (%s) the header says LABS', async (from) => {
  await open(`/labs-focus?marker=hemoglobin${from}`);

  expect(screen.getByText('LABS')).toBeOnTheScreen();
  expect(screen.queryByText(/\/ LABS/)).toBeNull();
  expect(back('Back')).toBeOnTheScreen();
});

test('AC 12 the open row closes and keeps its fill', async () => {
  await fromArea();

  await fireEvent.press(row('Hemoglobin'));

  expect(row('Hemoglobin')).toBeCollapsed();
  expect(expanded()).toHaveLength(0);
  expect(filled()).toEqual(['Hemoglobin']);
});

test('AC 12 the footer, the next draw and the area chip', async () => {
  const app = await fromArea();

  expect(screen.getByText(FOOTER)).toBeOnTheScreen();
  expect(screen.getByText('NEXT DRAW · TUE, JAN 12 · 8:00 AM')).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('link', { name: 'LUNG · STRENGTH 8/10' }));

  expect(app.getPathname()).toBe('/area/lung');
});

const URL = '/labs-focus?marker=hemoglobin&from=lung';

test('AC 12 loading shows the skeleton under the header', async () => {
  repository = { getReport: () => new Promise<LabsSnapshot>(() => {}) };

  await renderRouter(routes, { initialUrl: URL });

  expect(screen.getByTestId('labs-loading')).toBeOnTheScreen();
  expect(screen.getByText('LABS')).toBeOnTheScreen();
  expect(back('Back')).toBeOnTheScreen();
});

test.each([
  ['empty', () => network({ ...FIXTURE, markers: [] }), 'No blood results yet', 'Refresh'],
  ['error', () => new LabsError('server'), 'Could not load your results', 'Try again'],
] as const)('AC 12 the %s state recovers to the rows', async (_name, first, text, action) => {
  repository = answering(first(), network());
  await renderRouter(routes, { initialUrl: URL });
  expect(await screen.findByText(text)).toBeOnTheScreen();
  expect(back('Back')).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('button', { name: action }));

  expect(await screen.findByText(FOOTER)).toBeOnTheScreen();
  expect(rowNames()).toHaveLength(21);
  expect(back('Back to Lung')).toBeOnTheScreen();
});

test('AC 12 a saved copy shows the banner, and Retry clears it', async () => {
  let call = 0;
  repository = {
    getReport: async () =>
      call++ === 0 ? { source: 'cache', report: FIXTURE, savedAt: new Date().toISOString(), reason: 'offline' } : network(),
  };
  await open(URL);
  expect(screen.getByText(/showing what was saved/)).toBeOnTheScreen();
  expect(back('Back to Lung')).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));

  await waitFor(() => expect(screen.queryByText(/showing what was saved/)).toBeNull());
  expect(rowNames()).toHaveLength(21);
  expect(back('Back to Lung')).toBeOnTheScreen();
});

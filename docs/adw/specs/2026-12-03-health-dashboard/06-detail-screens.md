```yaml
unit: u6
intent: health-dashboard
depth: D2
packaging: chain A / sub-PR 6
after: [u5]
verify: bash -c 'f=src/features/health/components/__tests__/detail-screen.test.tsx; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; CI=1 npx jest "$f" && npx tsc --noEmit'
merge: hold
```

# Detail screens for steps, heart rate and sleep

## Problem

The summary screen shows three cards that lead nowhere. `docs/mockup.html` opens a detail screen
from each: a chart or stage bar, three figures and a Back button. u5 provides the data
(`getStepsHistory`, `getHeartRate`, `getSleep`). No screen reads it yet.

## Approaches

- **One dynamic route, one screen, one hook (chosen).** `detail/[metric]` renders `DetailScreen`,
  and `useDetail(metric)` returns one union. The state handling is written once.
- Three routes with three screens and hooks. Simpler types, but the five states are written three times.
- Reuse `useSummary` data. No new query, but it ties detail to the summary shape and leaves u5's
  per-metric methods unused.

## Change

`H/` is `src/features/health/`. u1 to u5 are already in the branch: read their code first, and reuse
their theme tokens, `state-view.tsx`, the formatters, `STEP_GOAL` and the sleep stage bar from
`summary-cards.tsx`. Export any of these that is still private instead of writing a second copy.

### Route and navigation

- `src/app/detail/[metric].tsx`: reads `metric` with `useLocalSearchParams`. A value that passes
  `isDetailMetric` renders `<DetailScreen metric={metric} />`; anything else renders
  `<Redirect href="/" />`. Nothing else lives in the file.
- `src/app/_layout.tsx`: the root navigator is a `Stack` with entries `index` and `detail/[metric]`,
  headers hidden, inside the providers already there.
- Summary cards are pressable (`accessibilityRole="button"`). `summary-cards.tsx` reports the press
  through an `onOpen(metric: DetailMetric)` prop. `summary-screen.tsx` pushes the typed href
  `{ pathname: '/detail/[metric]', params: { metric } }`. No string concatenation, no `as` cast on the href.
- A card with no data still opens its detail, which then shows the empty state.

### State: `H/hooks/use-detail.ts`

```ts
type DetailMetric = 'steps' | 'heart-rate' | 'sleep';
type DetailData =
  | { metric: 'steps'; today: string; days: StepsDay[] }
  | { metric: 'heart-rate'; samples: HeartRateSample[] }
  | { metric: 'sleep'; session: SleepSession };
type DetailState =
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'error'; message: string; retry(): void }
  | { status: 'permissionDenied'; request(): void; openSettings?(): void }
  | { status: 'ready'; data: DetailData };
```

- Exports `DetailMetric`, `isDetailMetric(value: unknown): value is DetailMetric`, `useDetail(metric)`
  and `useRefreshDetail(metric)`.
- Uses TanStack Query and `useHealthRepository()`, with `retry: false`. The query key is
  `['health', 'detail', metric, today]`.
- `useRefreshDetail(metric)` returns a function that resets that detail query (`loading`, then a new
  read), as `useRefreshSummary` does (u3).
- `openSettings` is set only when the repository has `openSettings` (u4), and calls it.
- Calls: steps `getStepsHistory(7)`; heart rate `getHeartRate(today)`; sleep `getSleep(today)`.
  `today` is `toLocalDate(new Date())` from `H/data/local-date.ts` (u2). Under u5,
  `getSleep(today)` is last night.
- `ok` with an empty array is `empty`.
- A rejection is `error`, with `message` from `toErrorMessage` in `H/hooks/use-summary.ts` (u3,
  extended by u4 with the "not installed / needs update" messages). Do not copy the mapping.
- `request()` calls `requestPermissions()` and then invalidates all health queries, so the summary
  refreshes too. A refusal or a rejected request behaves as it does in `useSummary`.

### Screen: `H/components/detail-screen.tsx`

Every state shows a Back button and the title `Steps`, `Heart rate` or `Sleep`. Back calls
`router.back()`, or `router.replace('/')` when `router.canGoBack()` is false (deep link). The four
non-ready states use `state-view.tsx` with the summary's copy and buttons: Refresh on empty calls
the `useRefreshDetail` function; permission denied also shows `Open Health Connect settings` when
`openSettings` is set. The ready state scrolls and shows:

| Metric | Subtitle | Visual | Three figures (value, label) |
|---|---|---|---|
| steps | `Last 7 days` | `StepsChart` | average, `Daily average` · max, `Best day, <Ddd>` · `N of M`, `Days over goal` |
| heart-rate | `Today, <n> samples` (`1 sample`) | `HeartRateChart` | `Lowest bpm` · `Average bpm` · `Highest bpm` |
| sleep | `Last night, <duration>` | stage bar, then `HH:MM to HH:MM` | percent, `Deep` · `Light` · `REM` |

All figures are computed from the data; no mockup literal is copied.

- Averages and percentages use `Math.round`. Step numbers are formatted as on the summary (`12,034`).
- `M` is the number of days returned. A day is over goal when `count > STEP_GOAL` (8000).
  A tie for best day goes to the most recent.
- Sleep duration and clock times match the summary card (local time, `7h 12m`).
- A stage percent is that kind's total time over the time of all stages. With no stages the bar is
  omitted and the three figures show `–`. `awake` and `unknown` appear in the bar only.

### Charts: `H/components/charts.tsx`

`react-native-svg`, `viewBox` 320 x 170, full width, colours from the theme so dark mode works.
Each chart has `accessibilityRole="image"` and the mockup's label: `Steps per day, last 7 days`,
`Heart rate samples, today`. The scale maths is exported as pure functions:

- `stepsScale(days)` returns `{ max, ticks }`: `max` is the highest count rounded up to a multiple
  of 2000, at least 2000; ticks are `[0, max / 2, max]`, labelled `0`, `7k`, `14k`.
- `heartRateScale(samples)` returns `{ min, max, ticks }`: `min = floor((lowest - 10) / 10) * 10`,
  `max = ceil((highest + 10) / 10) * 10`; ticks are min, rounded midpoint, max.
- `StepsChart`: one bar per day, oldest left, weekday under each. The bar dated `today` uses the
  accent colour, the others the softer tint. Parse `YYYY-MM-DD` as a local date, not `new Date(string)`.
- `HeartRateChart`: samples sorted by time, x placed by local time of day, axis labels
  `00 06 12 18 24`. A single sample is drawn as a dot.

## Non-goals

Tooltips, zoom, animation, downsampling, date picking, other ranges, the history tab and tab bar (u7),
a "synced" badge, new permissions, changes to the repository interface or sources, new dependencies.

## Acceptance criteria

`T` is `CI=1 npx jest src/features/health/components/__tests__/detail-screen.test.tsx`. Each test
title starts with its AC number.

- AC 1: `T` passes: for steps with the days 7421, 9810, 12034, 4120, 8265, 10102, 6482
  (2026-11-26 to 2026-12-02) the screen shows `8,319`, `12,034`, `Best day, Sat` and `4 of 7`.
- AC 2: `T` passes: for heart-rate samples 58, 56, 57, 71, 84, 76, 92, 68, 74, 81, 66, 61 the screen
  shows `Today, 12 samples`, lowest `56`, average `70`, highest `92`.
- AC 3: `T` passes: for a 22:48 to 06:00 local session with stages the screen shows
  `Last night, 7h 12m`, `22:48 to 06:00` and the computed Deep, Light and REM percentages; with
  `stages: []` it shows three `–`.
- AC 4: `T` passes: loading, empty, error, permissionDenied and ready each render with the title and
  Back button; `ok` with `[]` renders empty.
- AC 5: `T` passes: Retry reads again and reaches ready; pressing Refresh on empty reads again and
  reaches ready; Allow access calls `requestPermissions` and reaches ready once the repository allows
  it; with a repository that has `openSettings`, pressing `Open Health Connect settings` calls it
  once, and with `FakeSource` the button is absent.
- AC 6: `T` passes: pressing each summary card calls `router.push` with `/detail/[metric]` and its
  metric; Back calls `router.back`, or `router.replace('/')` when it cannot go back.
- AC 7: `T` passes: the route renders the screen for the three metrics and redirects for `weight`.
- AC 8: `T` passes: `stepsScale` gives max 14000 for the AC 1 days and 2000 for all zeros;
  `heartRateScale` gives 40 to 110 for the AC 2 samples and a non-zero range for one sample; both
  charts expose their labels and render with one data point.
- AC 9: `bash -c 'f="src/app/detail/[metric].tsx"; [ -f "$f" ] && [ "$(wc -l < "$f")" -le 40 ] && ! grep -qE "useQuery|fetch" "$f" && ! grep -rq "react-native-health-connect" src/app src/features/health/components src/features/health/hooks'` exits 0.
- AC 10: `npx tsc --noEmit && npx expo lint && CI=1 npx jest` exits 0, earlier tests included.
- AC 11: `npx expo export --platform android --output-dir .cache/export` exits 0.
- AC 12: `TZ=America/Sao_Paulo CI=1 npx jest src/features/health/components/__tests__/detail-screen.test.tsx`
  passes: west of Greenwich, date-only strings still give the right weekday.

## Not covered by tests

Tests do not see chart drawing, real stack navigation, Android's back gesture or dark mode. The owner
checks these on the phone: open each card, compare the charts with the mockup in light and dark, go
back. This is a declared skip.

## Implementation

Use superpowers:test-driven-development.

1. Read the versioned Expo docs (`https://docs.expo.dev/versions/v58.0.0/`) for Router `Stack`,
   typed routes and `react-native-svg` before writing code.
2. Write `H/components/__tests__/detail-screen.test.tsx` first. Mock `expo-router`. Wrap renders in
   `HealthRepositoryProvider` and a fresh `QueryClient` with retries off. Fix the data by spying on
   `FakeSource` methods, and build timestamps from local `new Date(y, m, d, h, min)` so results do
   not depend on the machine's time zone. Fix the clock where "today" matters.
3. `charts.tsx` scales, then charts.
4. `use-detail.ts`, then `detail-screen.tsx`.
5. Route file, `_layout.tsx`, then card presses in `summary-cards.tsx` and `summary-screen.tsx`.
6. Run the verify command, AC 9 to AC 12, then delete `.cache/export`.

Files: `src/app/detail/[metric].tsx` (new), `src/app/_layout.tsx`, `H/hooks/use-detail.ts` (new),
`H/components/detail-screen.tsx` (new), `H/components/charts.tsx` (new),
`H/components/summary-cards.tsx`, `H/components/summary-screen.tsx`, the test (new). A small export
or extraction in another `H/` file to share a formatter, constant or error message is in scope.

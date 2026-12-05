---
unit: u3
intent: volo-c1
depth: D2
packaging: chain A / sub-PR 1
after: []
verify: bash -c 'f=src/features/today/components/__tests__/navigation-router.test.tsx; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; CI=1 npx jest src/features/bio-age src/features/today src/features/activity && npx tsc --noEmit'
base: adw/volo-v2-f1
merge: hold
---

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-c1/ (no artboard covers this unit: it changes navigation only)

# u3: VOLO Age back arrow; Today tiles open the matching chart (items 4, 5)

## Problem

- The VOLO Age back arrow always lands on Today, also when the user came from the Scores tab.
- On Today, the Steps, Zone 2 and Sleep tiles all open Activity on whatever chart it shows (Steps on a first visit).

## Root cause (read at `origin/adw/volo-v2-f1` 66a823e)

- `bio-age-screen.tsx:19`: `goBack = () => router.dismissTo('/')`, labelled "Back to today". It names a destination and ignores history.
- `today-activity.tsx:37`: one `Pressable` (`today-stats`) wraps all three tiles, and `today-screen.tsx:23` `openActivity` pushes `/activity` with no metric.
- `metric-chart.tsx:40`: `useState<MetricId>('steps')` is the only input to the chart choice. A param read only as the initial value would be ignored by a mounted Activity tab.

Reproduced with `renderRouter` over the real routes, on a throwaway copy of the base: Scores, VOLO Age segment, `/age`, "Back to today" ends on `/` with Today selected; pressing `today-stats` ends on `/activity` with Steps selected.

Same harness, router behaviour the fix relies on (expo-router 58.0.34):

| Action | Observed |
|---|---|
| `router.back()` from `/age`, entered from Scores | `/scores`, VOLO Age segment still selected |
| cold start on `/age` | `canGoBack()` false; `dismissTo('/')` lands on `/` |
| push `/activity` with params, tab already mounted | the tab receives the new params |
| leave and return by the tab bar | params are kept |
| later bare `push('/activity')` | params become `{}`; the tab stays mounted |

## The change

### Back arrow (item 4)

`goBack = () => (router.canGoBack() ? router.back() : router.dismissTo('/'))`, label `Back`. The same shape as `manage-screen.tsx:19`. Never navigate to `/scores`: the segment is local state and survives only a real back.

### Tiles (item 5)

| Tile | `metric` | Chart |
|---|---|---|
| STEPS | `steps` | Steps |
| ZONE 2 | `heart` | Heart |
| SLEEP | `sleep` | Sleep |

- Each tile is its own `Pressable` (`accessibilityRole="link"`, testID `today-stat-<id>`). The container becomes a `View` without testID. Styles stay on the same boxes; `hitSlop={{ top: 16, bottom: 16 }}` keeps the row's padding tappable.
- `TodayActivityBlock` gets `onOpenMetric(metric: 'steps' | 'heart' | 'sleep'): void`. `onOpen()` stays for "All activity" and coaching. Do not merge them: `onPress={onOpen}` would pass the press event as the metric.
- A tile pushes `{ pathname: '/activity', params: { metric, at } }`, where `at` is a module counter, so every tap is a new request.
- `ActivityScreen` passes `metric` and `at` to `MetricSection`. The params stay on the route, so they survive `HealthGate` and the loading state, where `MetricSection` is not mounted yet.
- `MetricSection` applies a request when its `metric:at` key is new, by adjusting state during render:

```tsx
const asked = TABS.find(([id]) => id === metric)?.[0];
const request = asked && `${asked}:${at ?? ''}`;
const [chart, setChart] = useState({ request, id: asked ?? 'steps' });
if (asked && request !== chart.request) setChart({ request, id: asked }); // each tile tap applies once (u3 spec)
const selected = chart.id;
// a chart tab press: setChart({ ...chart, id })
```

### Decisions (⚠ lines)

- Nonce, not consume-and-clear: `router.setParams` acts on the focused route, which need not be Activity when the data arrives.
- No `key` remount on `at`: a bare push empties the params, and a remount would reset the user's chart.
- A missing or unknown `metric` changes nothing. A hand-typed link without `at` applies once per metric; nothing in the app sends one.
- If `MetricSection` remounts (error, then retry), it opens on the chart named by the current route params, else Steps.
- Unchanged: "All activity", the coaching row, Area "What moves it" links, `platform` param, routes in `src/app/`.

## Acceptance criteria

- AC 1: With history, the VOLO Age arrow calls `router.back()` once and not `dismissTo`. Its label is "Back".
- AC 2: With no history, it calls `dismissTo('/')` once.
- AC 3: Real router: from the Scores tab on the VOLO Age segment, open `/age`, press Back: path `/scores`, VOLO Age segment selected.
- AC 4: Each tile pushes `/activity` once with its own `metric` from the table and an `at`; two taps give different `at` values.
- AC 5: "All activity" and coaching still push exactly `'/activity'`.
- AC 6: Activity first mounted with `metric` `heart` or `sleep` opens on that chart, also when the data arrives after a loading state, and through `ActivityRoute` (`HealthGate`).
- AC 7: Real router, Activity already mounted: the Sleep tile selects Sleep; after a manual switch to Steps and a return to Today, the Sleep tile selects Sleep again; the Zone 2 tile selects Heart.
- AC 8: Real router: after a manual chart choice, leaving by the tab bar and returning, or pressing "All activity", keeps that chart.
- AC 9: With no `metric`, or an unknown one, Activity opens on Steps.
- AC 10: The tests this unit adds pass, none skipped, under `TZ=UTC` and `TZ=Pacific/Auckland`, and the unit drops none of u1's zone pins. Skips that already exist are not this AC's concern.

Declared limits: Jest cannot check touch areas, Android hardware back or layout; the owner checks them on the phone.

## Visual scope

Visual scope: none — no pixel is meant to change: a label, press targets and which existing chart is selected; each tile keeps its styles on the same box.

## Implementation

Sub-PR 1 also holds u1, which edits `today-screen.test.tsx` and `activity-screen.test.tsx`: add to its version, drop none of its zone pins. New tests must not depend on the time zone. Paths below are under `src/features/`. Write each test first and see it fail.

| # | File | Change | Command |
|---|---|---|---|
| 1 | `bio-age/components/__tests__/bio-age-screen.test.tsx` | Mock router gains `back`, `canGoBack`. `back()` finds name `Back`. Replace the `dismissTo` assertion at the end of the navigation test with two cases: `canGoBack` true (AC 1), false (AC 2). | `CI=1 npx jest src/features/bio-age` (red) |
| 2 | `bio-age/components/bio-age-screen.tsx` | New `goBack` (line 19) with a one-line comment `// Back to the caller; Today when there is no history (u3 spec).`; label `Back` (line 30). | same (green) |
| 3 | `today/components/__tests__/today-screen.test.tsx` | In `AC 6 %s pushes its route` delete the `the stats` row; keep the others. Add `test.each` over `[['steps','steps'],['zone2','heart'],['sleep','sleep']]`: press `today-stat-<id>`, expect one push of `{ pathname: '/activity', params: { metric, at: expect.any(String) } }`. Add one test: two presses give different `at`. | `CI=1 npx jest src/features/today` (red) |
| 4 | `today/components/today-activity.tsx` | Add `onOpenMetric` to `Props`. Stats container becomes `View`. `Stat` takes `onPress`, and its root becomes the `Pressable` described above, same style array. Each of the three passes `() => onOpenMetric(...)` per the table. | `npx tsc --noEmit` |
| 5 | `today/components/today-screen.tsx` | Add `let chartRequests = 0;` and `openMetric = (metric) => router.push({ pathname: '/activity', params: { metric, at: String(++chartRequests) } })`; pass `onOpenMetric={openMetric}`. | `CI=1 npx jest src/features/today` (green) |
| 6 | `activity/components/__tests__/activity-screen.test.tsx` | Under `describe('the screen')`, with `useLocalSearchParams` mocked per test and reset to `{}` after: AC 6 (`heart`, `sleep`; one through `ActivityRoute`; the loading case is covered by `mount` then `ready()`), AC 9 (`bogus`). Assert the selected tab. | `CI=1 npx jest src/features/activity` (red) |
| 7 | `activity/components/metric-chart.tsx` | `MetricSection` takes `metric?: string; at?: string`; replace the `useState` at line 40 with the snippet above; tab `onPress` sets `{ ...chart, id }`. | |
| 8 | `activity/components/activity-screen.tsx` | In `ActivityScreen`, `const params = useLocalSearchParams<{ metric?: string; at?: string }>()` before the `switch`; pass both to `MetricSection`. | `CI=1 npx jest src/features/activity` (green) |
| 9 | new `today/components/__tests__/navigation-router.test.tsx` | `renderRouter` over the real routes, with the mocks, `settle` and `beforeEach` of `connect/components/__tests__/launch-router.test.tsx`, a ready `FakeSource`, plus `age: AgeRoute`. Tests for AC 3, AC 7, AC 8. Drive by `fireEvent.press` (tab names, `today-stat-sleep`, `today-stat-zone2`, `All activity`, `Back`); open `/age` from Scores by pressing an area row in the VOLO Age segment; `settle()` after each navigation. | `CI=1 npx jest src/features/today` |
| 10 | all | Gates of profile §5, 1 to 4; remove `.cache/export` after gate 4. AC 10: run the two zone commands, confirm no added test is listed as skipped, and confirm the diff of the two shared test files removes no u1 pin. | `CI=1 TZ=UTC npx jest src/features/bio-age src/features/today src/features/activity --verbose`, the same with `TZ=Pacific/Auckland`, `npx tsc --noEmit`, `npx expo lint`, `CI=1 npx jest`, `npx expo export --platform android --output-dir "$WT/.cache/export"` |

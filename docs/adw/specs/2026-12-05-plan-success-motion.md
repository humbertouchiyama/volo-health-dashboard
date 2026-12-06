---
unit: u1
intent: plan-success-motion
depth: D2
packaging: independent
after: []
verify: bash -c 'for f in src/features/activity/components/__tests__/week-plan-motion.test.tsx .maestro/visual/activity-goal.yaml; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; CI=1 npx jest src/features/activity src/shared/health src/shared/visual && npx tsc --noEmit'
merge: hold
---

# Week's plan: success colour and motion for filled days and reached goals (u1)

## Problem

On Activity, "THIS WEEK'S PLAN" (`src/features/activity/components/week-plan.tsx`) draws a reached goal like an unreached one: the big done number is always `colors.fg`, the row knows nothing about being met, and the day squares appear with no motion.

## Change

- A row is **met** when its done value is known and `done >= goal`. A `—` value is never met.
- A met row's big number is `STATUS_COLOR.excellent` (#3DBE7A). No new token; `src/constants/theme.ts` is not edited (open PR #57 edits it).
- Filled squares pop in, staggered by column (40 ms per column, 220 ms, small overshoot). The white fill scales over the empty-colour slot, so no hole shows. Empty squares do not move.
- A met number goes from `fg` to green with a 15 % scale pulse (360 ms), starting at 460 ms, after the last square.
- What has already been shown is remembered in a map held by `ActivityScreen`, keyed by row and **date** (squares) or row (goal). It outlives the loading, error and blocked swaps that remount the plan, and dies with the screen. A refresh animates only what turned on since.
- Reduced motion (`useMotionReduced`) shows the final state at once.
- A new `goalMet` fake scenario and `activity-goal` visual state. The default fake week is unchanged.

Out of scope: haptics, Today and other screens, persistence, FOR area colours, new dependencies.

## Approaches

1. **Chosen:** a small feature-local entrance hook on Reanimated shared values plus the screen-held map. Same pattern as `src/shared/motion/draw-in.ts`; it stays in the feature because only one uses it.
2. Reanimated `entering` layout animations: shorter, but they replay on every remount.
3. The map in `useActivity` or at module level: mixes motion into data state, or outlives the screen.

## Decisions

- Q1, should reaching a goal also give a haptic? **No** (goal reached is visual only).
- Proposal decisions: only rows with done >= goal are met; the big done number turns green, "/ goal" line stays muted, squares stay white, FOR area colours unchanged. Plays once per screen mount, plus when a refresh while mounted newly fills a day or newly meets a goal; no replay on tab focus; nothing persisted. Filled squares pop in with a short left-to-right stagger; met value turns green with a small scale pulse; empty squares do not move. Reduced motion shows final state at once. Met row's accessibility label also says goal reached. Activity week plan only. A `—` value is never met. Keep plan-day-filled testIDs and exact labels for unmet rows. No haptics.

## Acceptance criteria

- **AC 1** A row is met when its done value is known and at least the goal, equality included. A `—` row is never met, even with goal 0.
- **AC 2** A met row's done number ends #3DBE7A; an unmet one stays `fg`. "/ goal" stays muted, squares white, FOR colours as today.
- **AC 3** A met row's label reads `…, N active days, goal reached, for …`. Unmet labels and the `plan-day-filled` / `plan-day` testIDs are unchanged.
- **AC 4** On first show, filled squares scale from 0 to 1, later columns later. Empty squares have no moving part.
- **AC 5** On first show, a met number starts `fg`, pulses above scale 1 after the squares, and rests green at scale 1.
- **AC 6** The same data does not replay: not on a refetch or tab focus, and not when loading, error or "plan unavailable" removed the plan and it came back.
- **AC 7** While mounted, a newly filled date animates only its square and a newly met row only its number. When the 7-day window shifts, dates already shown filled do not replay. A square is identified by the week's local `YYYY-MM-DD` day string (`week.days[i].date`), never by a timestamp or its column.
- **AC 8** With reduced motion, squares and numbers are final from the first frame.
- **AC 9** `activity-goal` shows Zone 2 `160` of 150 min and Strength `2` of 2 sessions met, Intervals `0` of 1 unmet. The `activity` week stays 95, 1, 0.

## Verification limits

Jest and the `activity-goal` render show states, not motion feel or timing on a device: that is the owner's phone check (declared skip, build.md §6). No CI runs on PRs; `fake-source.ts` is shared with other tests and the smoke runner, so the full Jest gate runs.

## Implementation

> **Executed by:** /adw:build §3.1 implementer.

Paths under `src/`; `A/` is `features/activity/`. Reanimated is 4.7.1 (`package.json`); `withDelay(ms, animation, reduceMotion)` and `Easing.back` exist in it. The React compiler is on.

| # | File | Change | Command and expected result |
|---|---|---|---|
| 1 | `A/components/__tests__/week-plan-motion.test.tsx` (new) | Block T below | `CI=1 npx jest src/features/activity/components/__tests__/week-plan-motion.test.tsx` fails |
| 2 | `shared/health/__tests__/fake-source.test.ts`, `shared/visual/__tests__/scenario.test.ts` | Add the two tests of block F | `CI=1 npx jest src/shared/health src/shared/visual` fails on the new tests only |
| 3 | `shared/visual/scenario.ts` | Add `\| 'goalMet'` to `FakeHealthScenario`; after `activity` add `'activity-goal': { route: '/activity', flags: { network: 'online', health: 'goalMet' } },` | with row 5 |
| 4 | `.maestro/visual/activity-goal.yaml` (new) | Copy `activity.yaml`; open `healthdashboard://visual/activity-goal`; wait `visible: "Zone 2 cardio, .*goal reached.*"` | with row 5 |
| 5 | `shared/health/fake-source.ts` | Block S | row 2 command passes |
| 6 | `A/hooks/use-activity.ts` | Block H | `npx tsc --noEmit` errors name only the new test file |
| 7 | `A/components/plan-entrance.ts` (new) | Block E | with row 9 |
| 8 | `A/components/week-plan.tsx` | Block W | with row 9 |
| 9 | `A/components/activity-screen.tsx` | Import `useState` and `type PlanMemory`; beside the other hooks, above the `switch`: `const [planMemory] = useState<PlanMemory>(() => new Map());`; pass `memory={planMemory}` to `<WeekPlan>` | the frontmatter `verify` passes |
| 10 | gates | none | `npx tsc --noEmit && npx expo lint && CI=1 npx jest && npx expo export --platform android --output-dir .cache/export && rm -rf .cache/export` all pass |
| 11 | renders | build.md §23; `activity` shows no green number, `activity-goal` shows `160` and `2` green and `0` white | `bash scripts/visual/render.sh activity activity-goal` exits 0 |

### Block T: the new test

Copy the `expo-router` and `react-native-safe-area-context` mocks from `activity-motion.test.tsx`. Mock `../../hooks/use-activity` as `{ ...jest.requireActual(...), useActivity: () => mockState }`. Use fake timers and `setMotionReduced(false)` in `beforeEach`, real timers in `afterEach`; `advance` and `animatedOf` as in `shared/motion/__tests__/press-feedback.test.tsx`.

```tsx
type Row = NonNullable<ActivityView['plan']>[number];
const DATES = ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
const row = (on: number[], { done = '95', met = false, from = 0 } = {}): Row => {
  const dates = DATES.slice(from, from + 7);
  return { id: 'zone2', name: 'Zone 2 cardio', hint: 'Easy', forLabel: 'FOR LIVER', tone: 'muted', goal: '150 min', done, met, dates, filled: dates.map((_, i) => on.includes(i)) };
};
const plan = (rows: Row[] | null, memory: PlanMemory) => <WeekPlan letters={['F', 'S', 'S', 'M', 'T', 'W', 'T']} rows={rows} memory={memory} />;
const scales = () => screen.getAllByTestId('plan-day-fill').map((node) => animatedOf(node).transform[0].scale);
const GREEN = { color: STATUS_COLOR.excellent, transform: [{ scale: 1 }] };
const WHITE = { color: Colors.dark.fg, transform: [{ scale: 1 }] };
```

| Test name | Arrange and act | Assert |
|---|---|---|
| AC 1 met needs a known value at or over the goal | `buildActivityView` on the `goalMet` `FakeSource` week (age 37) with Zone 2 / Strength / Intervals targets at goals 160 / 2 / 1; again at Zone 2 161; again with `granted: ['steps']`, `zone2Minutes: null` on every day and all goals 0 | `met` is `[true, true, false]`; first row false at 161; all false and `done` `—`; `dates` equal the week's `days[i].date` and each matches `/^\d{4}-\d{2}-\d{2}$/` (AC 7) |
| AC 2 AC 3 colour and label | `setMotionReduced(true)`; render a met row `done: '160'` and an unmet row (id `strength`, name `Strength`, `done: '1'`) | `160` has `GREEN`, `1` has `WHITE`; labels `Zone 2 cardio, Easy, 160 of 150 min, 2 active days, goal reached, for liver` and `Strength, Easy, 1 of 150 min, 2 active days, for liver` exist |
| AC 4 squares pop left to right | `row([0, 6])`; read, advance 100, advance 600 | `[0, 0]`; first `> 0` and second `0`; `[1, 1]`. `plan-day-filled` count 2, `plan-day` count 5 |
| AC 5 the met number turns green with a pulse | `row([0], { done: '160', met: true })`; read, advance 640, advance 400 | `WHITE`; scale `> 1`; `GREEN` |
| AC 6 a removed and returned plan does not replay | met row, advance 1000, `rerender(plan(null, memory))`, rerender the same row | scales all 1 and `GREEN` with no advance |
| AC 7 only what turned on animates | `row([0, 2])`, advance 1000, rerender `row([0, 2, 6], { done: '160', met: true })` | scales `[1, 1, 0]`, number `WHITE`; after 1000: `[1, 1, 1]`, `GREEN` |
| AC 7 a shifted window replays nothing | `row([1, 3])`, advance 1000, `rerender(plan(null, memory))`, rerender `row([0, 2], { from: 1 })` | scales `[1, 1]` with no advance |
| AC 8 reduced motion is final | `setMotionReduced(true)`; met row | scales 1 and `GREEN` with no advance |
| AC 6 the screen keeps the memory across loading | render `ActivityScreen` in a `QueryClientProvider` (a new `QueryClient`; `useSettingsLink` needs it) around a `HealthRepositoryProvider`, with `mockState` ready (view from the `goalMet` week, `syncedAt: 0`, `nothingSeen: false`, `refreshing: false`, no-op `refresh`); advance 1000; set `{ status: 'loading' }`, rerender; set ready, rerender; end with `client.clear()` | every fill scale 1 and `160` is `GREEN` with no advance |

Pass a fresh `new Map()` as `memory` in each test.

### Block F: fake and scenario tests

- `fake-source.test.ts`, `plan-success-motion AC 9 the goalMet week meets Zone 2 and strength`: `withHealth('goalMet')`, `getWeek({ age: 37 })`; `days.map((d) => d.zone2Minutes)` is `[33, 0, 40, 0, 35, 30, 22]`; strength workout dates are `['2026-12-01', '2026-11-28']`; no `interval` workout. Existing default-week tests stay untouched.
- `scenario.test.ts`, `plan-success-motion AC 9 the goal state resolves to Activity with its flow`: `resolveScenario('activity-goal', true)` equals row 3's value; the flow file exists (same `fs` idiom as the `u5 AC 10` test).

### Block S: `fake-source.ts`

```ts
// Meets the Zone 2 and strength goals; the default week is unchanged (plan-success-motion spec AC 9).
const GOAL_ZONE2 = [33, 0, 40, 0, 35, 30, 22];
const GOAL_WORKOUT: FakeWorkout = { id: 'fake-4', kind: 'strength', title: 'Strength, upper body', day: 1, from: [18, 0], to: [18, 40], minutes: 40, distanceMeters: null, avgBpm: null, zone2Minutes: 0, exerciseCount: 5 };
```

`buildWeek` takes a fourth parameter `goalMet: boolean`; it reads `(goalMet ? GOAL_ZONE2 : ZONE2)[i]` and maps over `goalMet ? [...WORKOUTS, GOAL_WORKOUT] : WORKOUTS`. `getWeek` passes `scenario === 'goalMet'`.

### Block H: `use-activity.ts`

- The `ActivityView['plan']` row type gains `dates: string[]; met: boolean`.
- In `planRows`, add `dates: week.days.map((day) => day.date)` to the shared `row` object.
- Zone 2: `const total = minutes.length ? sum(minutes) : null;`. Sessions: `const total = known ? sum(perDay) : null;`. Both return `done: total === null ? DASH : String(total)` and `met: total !== null && total >= goal`.

### Block E: `plan-entrance.ts`

```ts
import { useEffect, useState } from 'react';
import { cancelAnimation, type EasingFunction, type EasingFunctionFactory, ReduceMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { useMotionReduced } from '@/shared/motion/reduced-motion';

export type PlanMemory = Map<string, boolean>;
type Timing = { delay: number; duration: number; easing: EasingFunction | EasingFunctionFactory };

// 0 to 1 when a value first shows as on; the memory outlives plan remounts (plan-success-motion spec AC 6).
export function useEntrance(memory: PlanMemory, key: string, on: boolean, { delay, duration, easing }: Timing) {
  const reduced = useMotionReduced();
  const [enter] = useState(() => on && memory.get(key) !== true);
  const progress = useSharedValue(enter && !reduced ? 0 : 1);

  useEffect(() => {
    memory.set(key, on);
  }, [memory, key, on]);

  useEffect(() => {
    if (reduced || !enter) {
      cancelAnimation(progress);
      progress.set(1);
    } else if (progress.get() === 0) {
      const timing = withTiming(1, { duration, easing, reduceMotion: ReduceMotion.Never });
      progress.set(withDelay(delay, timing, ReduceMotion.Never));
    }
  }, [reduced, enter, progress, delay, duration, easing]);

  return progress;
}
```

`on` is fixed for a mounted caller: callers put it in their React `key`.

### Block W: `week-plan.tsx`

- `WeekPlan` takes a required `memory: PlanMemory` and passes it to each `PlanRow`.
- Imports: `Animated, { Easing, interpolateColor, useAnimatedStyle }` from `react-native-reanimated`; `useEntrance`, `type PlanMemory`.
- Module constants (easings built once, so the effect does not re-run):

```ts
const STAGGER_MS = 40;
const POP = { duration: 220, easing: Easing.out(Easing.back(2)) };
const PULSE = { delay: 460, duration: 360, easing: Easing.linear };
const PULSE_SCALE = 0.15;
```

- Label: insert `${row.met ? ', goal reached' : ''}` right after the active-days text, inside the non-`—` branch.
- Replace the square `View` with `<DaySquare key={`${row.dates[i]}:${filled}`} memory={memory} id={`${row.id}:${row.dates[i]}`} filled={filled} column={i} today={i === row.filled.length - 1} />`, and the done `Text` with `<DoneValue key={String(row.met)} memory={memory} id={row.id} met={row.met} value={row.done} />`.

```tsx
function DaySquare({ memory, id, filled, column, today }: { memory: PlanMemory; id: string; filled: boolean; column: number; today: boolean }) {
  const colors = useColors();
  const progress = useEntrance(memory, id, filled, { delay: column * STAGGER_MS, ...POP });
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: progress.get() }] }));
  return (
    <View testID={filled ? 'plan-day-filled' : 'plan-day'} style={[styles.day, { backgroundColor: colors.line }, today && { boxShadow: `0 0 0 1px ${colors.muted}` }]}>
      {filled && <Animated.View testID="plan-day-fill" style={[styles.fill, { backgroundColor: colors.fg }, pop]} />}
    </View>
  );
}

function DoneValue({ memory, id, met, value }: { memory: PlanMemory; id: string; met: boolean; value: string }) {
  const { fg } = useColors();
  const progress = useEntrance(memory, `${id}:goal`, met, PULSE);
  const style = useAnimatedStyle(() => {
    const p = progress.get();
    if (!met || p <= 0) return { color: fg, transform: [{ scale: 1 }] };
    const color = p >= 0.5 ? STATUS_COLOR.excellent : interpolateColor(p, [0, 0.5], [fg, STATUS_COLOR.excellent]);
    return { color, transform: [{ scale: 1 + PULSE_SCALE * Math.sin(Math.PI * p) }] };
  });
  return <Animated.Text style={[styles.done, style]}>{value}</Animated.Text>;
}
```

- Keep the "last square is today" comment on the `today` prop. Add style `fill: { flex: 1, borderRadius: 2 }`.

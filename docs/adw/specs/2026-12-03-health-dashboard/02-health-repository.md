```yaml
unit: u2
intent: health-dashboard
depth: D2
packaging: chain A / sub-PR 2
after: [u1]
verify: bash -c 'f=src/features/health/data/__tests__/fake-source.test.ts; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; CI=1 npx jest "$f" && npx tsc --noEmit'
merge: hold
```

# Health data types, repository and fake source

## Problem

The app has no health feature yet. Screens (u3, u6, u7) and the Health Connect source (u4, u5) need
one shared set of types, one repository interface (`docs/architecture.md` D2), a source that works
without a device, and a way to hand a source to the UI.

## Change

Add the data layer of `src/features/health/` (below: `H/`). No UI, no hooks for screen state, no
app wiring (u3), no Health Connect code (u4), no history or detail methods (u5). No new dependency.

### Approaches considered

| Question | Options | Choice |
|---|---|---|
| Injecting the source | React context · module-level singleton · Zustand store | Context. Tests pass any source as a prop; a singleton needs module mocks; Zustand is not needed yet (D4). |
| Fake data | static dated literals · random generator · fixed values with dates derived from `now` | Fixed values, derived dates. Static dates go stale; random values cannot be asserted. |
| Today's heart rate times | fixed 00:00 to 22:00 slots (future samples in the morning) · only past slots (count varies, one sample after midnight) · 12 samples spread from local midnight to `now` | Spread. Always the mockup's 12 values, never in the future. Spacing is 2 hours when `now` is 22:00. |

### Shared definitions (binding for later units)

`H/types.ts`

```ts
export type StepsDay = { date: string; count: number }; // date: local YYYY-MM-DD
export type HeartRateSample = { time: string; bpm: number }; // time: ISO 8601 instant
export type SleepStage = { kind: 'awake' | 'light' | 'deep' | 'rem' | 'unknown'; start: string; end: string };
export type SleepSession = { start: string; end: string; stages: SleepStage[] };
export type TodaySummary = {
  date: string;
  steps: number | null;
  stepsWeek: StepsDay[];
  heartRate: HeartRateSample[];
  sleep: SleepSession | null;
};
export type RepositoryResult<T> = { status: 'ok'; data: T } | { status: 'empty' } | { status: 'permissionDenied' };
```

`H/data/health-repository.ts`

```ts
export interface HealthRepository {
  getTodaySummary(): Promise<RepositoryResult<TodaySummary>>;
  requestPermissions(): Promise<boolean>;
}
```

Contract every source follows:

| Item | Rule |
|---|---|
| dates | `date` fields are the device's local calendar day. Never cut from `toISOString()`. |
| instants | `time`, `start`, `end` are ISO 8601 strings that `new Date()` parses. |
| `stepsWeek` | Exactly 7 consecutive local days, oldest first, last is `TodaySummary.date`. A day without records has `count: 0`. |
| `steps` | Today's total, equal to the last `stepsWeek` count; `null` when today has no step record. |
| `heartRate` | Samples of `date` only, oldest first. `[]` when none. |
| `sleep` | The latest finished night, `null` when none. `stages` are ordered, inside the session, not overlapping; may be `[]`. |
| `empty` | No steps in the 7 days, no heart rate and no sleep. Partial data is `ok`. |
| `permissionDenied` | A result, not a rejection. |
| failures | The promise rejects with an `Error`. Its message is safe to show: no health values (D8). |
| `requestPermissions` | Resolves `true` when read access is granted, `false` when refused; rejects on failure. |

### Local day helper

`H/data/local-date.ts` exports `toLocalDate(date: Date): string`, the local `YYYY-MM-DD` built from
the local year, month and day, zero-padded. u4 and u5 need the same rule, so it is not private to
the fake. Step back whole days with local calendar arithmetic, not by subtracting 24 hours (DST).

### FakeSource

`H/data/fake-source.ts`

```ts
type FakeScenario = 'ready' | 'empty' | 'error' | 'permissionDenied';
export class FakeSource implements HealthRepository {
  constructor(options?: { scenario?: FakeScenario; now?: Date });
}
```

- `scenario` defaults to `'ready'`. A given `now` is copied at construction. Without it, the clock is read on each call.
- Same `scenario` and `now` give deep-equal results. No randomness, no artificial delay. Each call returns new objects.

| Scenario | `getTodaySummary()` | `requestPermissions()` |
|---|---|---|
| `ready` | `ok` with the data below | `true` |
| `empty` | `{ status: 'empty' }` | `true` |
| `error` | rejects `new Error('Something went wrong while reading your data.')` | `true` |
| `permissionDenied` | `{ status: 'permissionDenied' }` until access is requested | `true`; this instance then behaves as `ready` |

Ready data, all relative to `now` in local time:

| Field | Value |
|---|---|
| `date` | `toLocalDate(now)` |
| `stepsWeek` counts, oldest first | 7421, 9810, 12034, 4120, 8265, 10102, 6482 |
| `steps` | 6482 |
| `heartRate` bpm, oldest first | 58, 56, 57, 71, 84, 76, 92, 68, 74, 81, 66, 61 |
| `heartRate` times | sample `i` (0 to 11) at `midnight + round(i * (now - midnight) / 11)` ms, `midnight` = local 00:00 of `now` |
| `sleep.end` | the latest local 06:00 that is not after `now` (before 06:00 it is yesterday's) |
| `sleep.start` | `end` minus 432 minutes (22:48 the evening before, outside DST changes) |

Sleep stages, contiguous from `sleep.start`, as kind and minutes:
awake 10, light 50, deep 55, light 45, rem 30, awake 10, light 60, deep 40, rem 35, light 52, rem 30, awake 15.

The mockup's literals disagree with its own data. The fake holds only raw data; later units compute
from it. With these values: week mean 8319, 4 of 7 days over 8000, best day 12034; heart rate lowest
56, mean 70, highest 92, latest 61 (the mockup says 3 of 7, 71 and "72 bpm now").

### Injection

`H/data/repository-context.tsx`

```ts
export function HealthRepositoryProvider(props: { repository: HealthRepository; children: React.ReactNode }): React.JSX.Element;
export function useHealthRepository(): HealthRepository;
```

The hook returns the provided instance. Outside a provider it throws
`Error('useHealthRepository needs a HealthRepositoryProvider')`; there is no silent default source.
The caller keeps the instance stable across renders.

### Left to the implementer

Internal helper functions, test layout, and how the fake stores its data. Imports inside the feature
are relative. No `index.ts` barrel.

## Acceptance criteria

Below, `T` = `CI=1 npx jest src/features/health/data/__tests__/fake-source.test.ts` and
`C` = `CI=1 npx jest src/features/health/data/__tests__/repository-context.test.tsx`.
Each test title starts with its AC number. Tests build `now` from local components
(`new Date(2026, 11, 2, 22, 0)`, a Wednesday) and compare local components, so they pass in any zone.

- AC 1 (`T`): with that `now`, `ready` returns `ok`, `date` `2026-12-02`, `steps` 6482, and `stepsWeek` dated `2026-11-26` to `2026-12-02` with the counts above.
- AC 2 (`T`): computed from the result, the week sum is 58234, the rounded mean 8319, 4 days exceed 8000, and the maximum 12034 falls on `2026-11-28`.
- AC 3 (`T`): the 12 heart rate values match; times are local 00:00, 02:00 and so on to 22:00; lowest 56, rounded mean 70, highest 92, latest 61.
- AC 4 (`T`): sleep runs from local 2026-12-01 22:48 to 2026-12-02 06:00; stages are contiguous and cover it; minutes are deep 95, light 207, rem 95, awake 35.
- AC 5 (`T`): for `now` at local 00:30 and at 23:30 on 2026-12-02, `date` is `2026-12-02`, every sample falls on that local day and none is after `now`; at 00:30 sleep ends 2026-12-01 06:00.
- AC 6 (`T`): two sources with the same `now` return deep-equal results; mutating a result or the passed `Date` does not change the next result; without `now`, under Jest fake timers, `date` follows the system time between calls.
- AC 7 (`T`): `empty` returns exactly `{ status: 'empty' }`; `error` rejects with the message above; `requestPermissions()` resolves `true` in all four scenarios.
- AC 8 (`T`): `permissionDenied` returns exactly `{ status: 'permissionDenied' }`, repeatedly; after `requestPermissions()` the same instance returns `ok`, and a new instance is still denied.
- AC 9 (`T`): for `now` = `new Date(2026, 10, 3, 12, 0)`, `stepsWeek` is `2026-10-28` to `2026-11-03` with no gap or repeat, and the sleep session lasts 432 minutes. For `now` = `new Date(2026, 2, 9, 0, 30)`, `stepsWeek` is `2026-03-03` to `2026-03-09` with no gap or repeat (under `TZ=America/New_York`, subtracting 24 hours skips `2026-03-08`).
- AC 10: the whole of `T` passes under `TZ=America/Sao_Paulo`, `TZ=America/New_York` and `TZ=Pacific/Kiritimati` (each as `TZ=<zone> T`).
- AC 11 (`C`, required: `verify:` does not run this file, so run `C` as well): inside the provider the hook returns the same instance; without a provider it fails with the message above. `await` the Testing Library `renderHook` so either its sync or async form works.
- AC 12: `npx tsc --noEmit`, `npx expo lint` and `CI=1 npx jest` pass.
- AC 13: `bash -c '! grep -rnE "react-native-health-connect|console\.|AsyncStorage" src/features/health'` passes.

## Implementation

Test first (superpowers:test-driven-development). All paths under `src/features/health/`.

| # | File | Change | Command |
|---|---|---|---|
| 1 | `src/features/health/types.ts` (new) | the types above | `npx tsc --noEmit` |
| 2 | `src/features/health/data/health-repository.ts` (new) | `HealthRepository` | `npx tsc --noEmit` |
| 3 | `src/features/health/data/__tests__/fake-source.test.ts` (new) | tests for AC 1 to 9, failing first | `CI=1 npx jest src/features/health/data/__tests__/fake-source.test.ts` |
| 4 | `src/features/health/data/local-date.ts` (new) | `toLocalDate` | `npx tsc --noEmit` |
| 5 | `src/features/health/data/fake-source.ts` (new) | `FakeSource` | `TZ=Pacific/Kiritimati CI=1 npx jest src/features/health/data/__tests__/fake-source.test.ts` |
| 6 | `src/features/health/data/__tests__/repository-context.test.tsx` (new) | test for AC 11, failing first | `CI=1 npx jest src/features/health/data/__tests__/repository-context.test.tsx` |
| 7 | `src/features/health/data/repository-context.tsx` (new) | provider and hook | same as step 6 |
| 8 | none | AC 10, 12, 13 and the `verify:` command | `npx tsc --noEmit && npx expo lint && CI=1 npx jest` |

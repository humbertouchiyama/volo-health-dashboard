```yaml
unit: u7
intent: health-dashboard
depth: D2
packaging: chain A / sub-PR 7
after: [u5, u6]
verify: bash -c 'f=src/features/health/components/__tests__/history-screen.test.tsx; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; CI=1 npx jest "$f" && npx tsc --noEmit'
merge: hold
```

# History tab and tab navigation

## Problem

The mockup (`docs/mockup.html`) has two tabs, Summary and History. History lists steps for the last 7 days, and tapping a day opens the steps detail. After u1 to u6 the app has the summary screen, `getStepsHistory(days)` (u5) and the route `/detail/[metric]` (u6), but no History screen and no tabs. `docs/architecture.md` D6 asks for tabs plus a detail stack.

## Change

- The root stack holds a `(tabs)` group and u6's detail screen. Detail is pushed over the tabs, so the tab bar is hidden there. This follows D6 and differs from the mockup, which keeps the bar visible.
- Two tabs: **Summary** (the existing screen, moved, still at `/`) and **History** (`/history`).
- History shows the title "History", the subtitle "Steps, last 7 days", and one row per day, newest first: day name ("Today" for the local current date), date ("26 Nov"), a bar relative to the best day shown, and the step count ("7,421").
- Every row opens `/detail/steps`.
- All states of D3 are handled: loading, empty with Refresh, error with retry, permission denied with request (and u4's settings button), ready.
- A grant or refresh made on Summary makes History read again.

Non-goals: a per-day detail, the daily goal on rows, tab icons, the mockup's inset line on the active tab, refresh on tab focus or app resume, any sync badge (Q1: sync is deferred), SQLite, Zustand.

## Approaches

| Approach | Trade-off |
|---|---|
| **JavaScript tabs, `expo-router/js-tabs` (chosen)** | Text-only bar styled from our theme tokens, matches the mockup, plain React components. Not the platform's native bar. |
| `expo-router/native-tabs` (the template's choice) | Native look, but expects platform styling and icons the mockup does not have. |
| A segmented switch inside one screen | Smallest, but no real routes, against D6. |

`import { Tabs } from 'expo-router'` is marked deprecated in the installed expo-router 58.0.33 (`build/exports.d.ts`). The tabs guide on docs.expo.dev still shows it. The installed package wins.

## Acceptance criteria

In the commands, `T` is `src/features/health/components/__tests__/history-screen.test.tsx` and `H` is `src/features/health`. AC 1 to AC 5 and AC 7 to AC 9 are named tests in `T`, run by `CI=1 npx jest "$T"`.

- **AC 1** With a repository whose `getStepsHistory` stays pending, the screen shows u3's loading skeleton (`summary-loading`). The ready case calls `getStepsHistory(7)`.
- **AC 2** With `FakeSource` (ready), there is one row per day returned, newest first. The first row reads "Today" when its date is the local current date. Each row's count equals the repository's value, formatted with a thousands separator. Expected values are read from the fake, not copied from the mockup.
- **AC 3** The best day's bar is 100% wide and every other bar is `round(count / best * 100)`%. `toHistoryRows` with all counts 0 gives 0 for every percent (no `NaN`).
- **AC 4** Pressing a row calls `router.push` once with the steps detail route (`expo-router` mocked).
- **AC 5** Scenarios `empty`, `error` and `permissionDenied` each show u3's matching state view under the title "History". An `ok` result with no days shows empty. Pressing retry after a failure, and "Allow access" after a denial followed by a granted request, both end in the rows (stub repository that changes its answer).
- **AC 6** The date labels are correct across a month boundary west of UTC: `toHistoryRows` with `2026-11-30` and `2026-12-01`, today `2026-12-01`, gives "Mon" / "30 Nov" and "Today" / "1 Dec". `TZ=America/Sao_Paulo CI=1 npx jest "$T"` passes.
- **AC 7** With a stub that answers `empty` and then `ok`, pressing "Refresh" reads `getStepsHistory` again and reaches the rows.
- **AC 8** Permission denied with a stub that has `openSettings`: pressing "Open Health Connect settings" calls it once. With `FakeSource({scenario:'permissionDenied'})` the button is absent.
- **AC 9** With History mounted, once on denied and once on ready, the stub changes its answer and the test calls `queryClient.resetQueries({ queryKey: ['health'] })`: `getStepsHistory` is called again and the new rows show.
- **AC 10** Routes are in place: `bash -c 'test -f "src/app/(tabs)/_layout.tsx" && test -f "src/app/(tabs)/index.tsx" && test -f "src/app/(tabs)/history.tsx" && test ! -e src/app/index.tsx && grep -q "expo-router/js-tabs" "src/app/(tabs)/_layout.tsx" && grep -qF "(tabs)" src/app/_layout.tsx'`
- **AC 11** The history route is thin: `bash -c 'f="src/app/(tabs)/history.tsx"; [ $(wc -l < "$f") -le 40 ] && ! grep -qE "useQuery|fetch" "$f"'`
- **AC 12** No sync badge and no direct library use in the new UI: `bash -c '! grep -rniE --exclude-dir=__tests__ "synced|react-native-health-connect" src/app src/features/health/components src/features/health/hooks'`
- **AC 13** The whole app still passes: `npx tsc --noEmit`, `npx expo lint`, `CI=1 npx jest`, and `npx expo export --platform android --output-dir .cache/export` (delete `.cache/export` after).

**Declared skip, owner checks on the phone:** switching tabs, the tab bar's look in light and dark, a row opening the steps detail, and Back returning to the History tab. The tests mock the router and do not see real tab navigation.

## Implementation

Read the code u3, u5 and u6 actually landed first, and reuse its state views, theme tokens, number and date helpers, test wrapper and navigation call. The names below that those units own are not restated here.

Files (`H` as above):

| File | Content |
|---|---|
| `src/app/(tabs)/index.tsx` | `git mv` from `src/app/index.tsx`, content unchanged apart from import paths |
| `src/app/(tabs)/history.tsx` | renders `HistoryScreen`, nothing else |
| `src/app/(tabs)/_layout.tsx` | `Tabs` from `expo-router/js-tabs` |
| `src/app/_layout.tsx` | the root `Stack` names the `(tabs)` screen |
| `H/hooks/use-history.ts` | `useHistory()` and the pure `toHistoryRows` |
| `H/components/history-screen.tsx` | `HistoryScreen` |
| `H/components/__tests__/history-screen.test.tsx` | AC 1 to AC 9 |

**Root layout.** Providers, theme and splash handling stay where u3 to u6 put them. u6 leaves a root `Stack` with headers hidden, which stays. It names `(tabs)` as a screen, replacing any `index` entry. u6's Back button then returns to whichever tab pushed the detail.

**Tabs layout.** Screens `index` (title "Summary") and `history` (title "History"). `headerShown: false`, because each screen draws its own header. Active tint is the theme accent, inactive the muted token, bar background and top border from the surface and line tokens for both schemes. Without an icon the library draws a placeholder glyph, so hide it:

```tsx
screenOptions={{ headerShown: false, tabBarIcon: () => null, tabBarIconStyle: { display: 'none' } }}
```

Safe-area handling on History matches what the summary screen does.

**Hook.** Interfaces:

```ts
type HistoryRow = { date: string; dayLabel: string; dateLabel: string; count: number; percent: number };
type HistoryState =
  | { status: 'loading' } | { status: 'empty'; refresh(): void }
  | { status: 'error'; message: string; retry(): void }
  | { status: 'permissionDenied'; request(): void; openSettings?(): void }
  | { status: 'ready'; data: HistoryRow[] };
function toHistoryRows(days: StepsDay[], today: string): HistoryRow[];
```

- TanStack Query over `useHealthRepository().getStepsHistory(7)`, `retry: false`, query key `['health','history', today]`. The `'health'` prefix is what lets Summary's `request()` and refresh (u3) reset it.
- `message` comes from `toErrorMessage` (exported by `use-summary.ts`, extended by u4), so "Health Connect not installed / needs update" reads the same everywhere.
- `refresh()` resets the history query: loading shows, then it reads again.
- `request()` calls `requestPermissions()` and, once it settles (`true`, `false` or rejected, no unhandled rejection), resets the `['health']` prefix, so both tabs read again.
- `openSettings` is set only when the repository has `openSettings` (u4), and calls it.
- `toHistoryRows` sorts by date, newest first, without mutating the input. It does not invent missing days: it shows what the repository returns.
- `today` is `toLocalDate(new Date())` from `H/data/local-date.ts` (u2). Never pass such a string to `new Date(string)`, which reads it as UTC and shifts the day. Build the date from its numeric parts.
- Weekday and month names come from constant English arrays, so Hermes and Node agree.

**Screen.** `useHistory()` with an exhaustive switch on `status`. Pass `refresh`, `retry`, `request` and `openSettings` to u3's state view. The ghost button "Open Health Connect settings" renders only when `openSettings` is set. If u4 left that button inside `summary-screen.tsx`, move it into `state-view.tsx` so both screens share it. Rows follow the mockup's `.row`: a fixed-width day column, a flexible track, a right-aligned count with tabular digits. Each row is one pressable with role `button` and a label that includes day, date and steps. Give the bar fill a `testID` per date so AC 3 can read its width. Navigate as u6 does from the summary cards:

```ts
router.push({ pathname: '/detail/[metric]', params: { metric: 'steps' } });
```

**Order.** Write the test first (superpowers:test-driven-development), then hook and screen, then move the route and add the layouts, then run AC 10 to AC 13.

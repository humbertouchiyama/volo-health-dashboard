```yaml
unit: u3
intent: health-dashboard
depth: D2
packaging: chain A / sub-PR 3
after: [u2]
verify: bash -c 'f=src/features/health/components/__tests__/summary-screen.test.tsx; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; CI=1 npx jest "$f" && ! grep -rqE "themed-text|themed-view|animated-icon|hint-row|web-badge" src && npx tsc --noEmit'
merge: hold
```

# Summary screen with all states; Expo template removed

`H/` below means `src/features/health/`.

## Problem

The app still shows the Expo starter (welcome screen, Explore tab, themed template components).
u2 provides health types, `HealthRepository`, `FakeSource` and the repository context, but no screen
reads them. `docs/mockup.html` defines the "Today" summary and its states. `docs/architecture.md`
asks for one state union (D3), TanStack Query for health data (D4) and thin routes (D1).

## Goals and non-goals

Goals: the app opens on "Today", fed by `FakeSource`, in all five states; light and dark follow the
mockup tokens; no template code remains.

Not in this unit:
- Health Connect, the dev source switch, the "Open Health Connect settings" button (through the
  repository's optional `openSettings`) and the "not installed" message: all u4.
- Detail screens and tappable cards (u6). Tabs and History (u7).
- "Synced" badge (no sync exists). The mockup's "Screen state:" tag (a mockup aid).
- Custom fonts (Space Grotesk, Inter): system font. Skeleton shimmer: static blocks.
- Zustand, pull to refresh, refetch on app foreground.
- Removing other npm dependencies the template used, or changing `app.json`.

## Approaches

1. `useQuery` inside `useSummary`, mapped to the union. Matches D3 and D4; the screen only switches
   on `status`. **Chosen.**
2. Hand-written `useEffect` and `useState`: no new dependency, but redoes cache, refetch and race
   handling and contradicts D4.
3. Components call `useQuery` themselves: less code, but state leaks into UI and booleans return.

For the sparkline, `react-native-svg` is chosen over bar-shaped `View`s (not the mockup's line, and
u6 needs SVG charts anyway).

## Change

### Dependencies and config
- `npx expo install @tanstack/react-query react-native-svg` (updates `package.json` and
  `package-lock.json`; `react-native-svg` is the SDK 58 bundled version).
- Remove the `reset-project` script from `package.json`.
- `react-native-svg` is a **native module**: an existing dev build must be rebuilt. The owner runs,
  in the main checkout only, `npx expo prebuild --platform android --clean` then
  `npx expo run:android`. Never in a worktree. The PR body says this.
- `package.json` is merge-protected: the owner signs.
- If Jest cannot load either new package, the fix stays in the test file; a needed Jest config
  change is reported as such in the PR body.

### Deletions (owned by this unit)
- `src/app/explore.tsx`, `src/global.css`, `scripts/reset-project.js`
- `src/components/` (all 11 files), `src/hooks/` (all 3 files)
- `assets/images/`: `expo-badge.png`, `expo-badge-white.png`, `expo-logo.png`, `logo-glow.png`,
  `react-logo.png`, `react-logo@2x.png`, `react-logo@3x.png`, `tutorial-web.png`, `tabIcons/` (6)
- Kept because `app.json` references them: `icon.png`, `splash-icon.png`, `favicon.png`,
  `android-icon-*.png`, `assets/expo.icon/`.
- `README.md`: drop the "Get a fresh project" section, which names the deleted script.

### Theme: `src/constants/theme.ts`
Replace the contents. No `global.css` import. Exports `Colors` (`light`, `dark`), `useColors()`
(follows the system scheme through React Native's `useColorScheme`; anything but `dark` is light)
and `Spacing` (existing scale).

| Token | Light | Dark |
|---|---|---|
| surface (screen) | `#FFFFFF` | `#132327` |
| surface2 (cards) | `#F3F7F8` | `#192D32` |
| fg | `#14282C` | `#E3EEEF` |
| muted | `#566C71` | `#92A9AD` |
| line | `#D3DEE0` | `#25393D` |
| accent | `#0E7C86` | `#52C5CE` |
| accentInk | `#FFFFFF` | `#062428` |
| accentSoft | `#D7EEF0` | `#163A3F` |
| accentLight (light sleep) | `#75B3B9` | `#388188` |
| warn (REM) | `#9A6410` | `#E0A84A` |
| crit | `#B3372B` | `#F08A7E` |
| critSoft | `#F8E1DE` | `#3A1F1C` |

### Routes
- `src/app/_layout.tsx`: creates one `QueryClient` and one `new FakeSource()` outside render; wraps
  a headerless `Stack` in `QueryClientProvider`, `HealthRepositoryProvider` and expo-router's
  `ThemeProvider` (default or dark theme with `background` set to `surface`); adds `StatusBar`
  style `auto`. Remove `SplashScreen.preventAutoHideAsync()`: its only `hideAsync` call is in the
  deleted overlay, so keeping it would leave the splash stuck.
- `src/app/index.tsx`: renders `SummaryScreen` and nothing else.

### State: `H/hooks/use-summary.ts`
`useSummary()` returns exactly:

```ts
| {status:'loading'} | {status:'empty'} | {status:'error'; message:string; retry(): void}
| {status:'permissionDenied'; request(): void} | {status:'ready'; data: TodaySummary}
```

- Query key `['health','today']` (every health query key starts with `'health'`), function
  `repository.getTodaySummary()`, `retry: false` (a local read; the user retries with the button).
- Mapping, by query status first: pending is `loading`; error is `error` (even if older data is
  cached); success maps `ok` to `ready`, `empty` to `empty`, `permissionDenied` to
  `permissionDenied`.
- `message` comes from `toErrorMessage(error: unknown): string`, exported here so later units share
  one mapping (u4 adds its availability messages to it). In this unit it always returns "Something
  went wrong while reading your data. Nothing was changed. Try again." Raw error text is never
  shown or logged (D8).
- `retry()` refetches. `request()` calls `repository.requestPermissions()` and, once it settles
  (resolved `true`, `false` or rejected; no unhandled rejection), resets every query under the
  `['health']` prefix.
- `empty` carries no callback in the union, so the same file also exports `useRefreshSummary()`,
  returning a function that resets the same prefix.
- The reset (`resetQueries`) shows `loading`, then mounted queries read again. The prefix matters
  because other health screens (u7's History tab) stay mounted.

### UI: `H/components/`
- `summary-screen.tsx` (`SummaryScreen`): safe area, scroll view, title "Today", and an exhaustive
  switch on `status` (a new variant must fail `tsc`).
- `state-view.tsx`: the centred note (round icon, title, body, button) and the loading skeleton
  (three 96-high blocks, `testID="summary-loading"`).
- `summary-cards.tsx`: the three cards, their formatting helpers, and `export const STEP_GOAL = 8000`.
  Cards are plain views, not pressable.

| State | Icon | Title | Body | Button |
|---|---|---|---|---|
| empty | `0` | No health records yet | Health Connect has no steps, heart rate or sleep to show. Add data there, then refresh. | Refresh |
| error | `!` (crit on critSoft) | Could not read Health Connect | the hook's `message` | Try again |
| permissionDenied | `●` | Allow access to see your data | This app reads steps, heart rate and sleep. It never changes them. | Allow access |

Icons other than error use accent on accentSoft. Buttons have `accessibilityRole="button"`.

### Ready state: every number is computed from `data`
- Header sub-line: `data.date` as "Wed 2 Dec". Build the date from its year, month and day parts;
  `new Date('YYYY-MM-DD')` is UTC and shifts the day west of Greenwich. English names.
- **Steps:** count with en-US separators, "of 8,000"; progress bar and "N% of daily goal" with
  `N = min(100, round(steps / STEP_GOAL * 100))`. `0` is a value; `null` shows "No data".
- **Heart rate:** samples arrive oldest first (u2). Big number is the last one, "bpm now". "Resting N bpm
  today" is the lowest sample. Sparkline (`testID="heart-rate-sparkline"`): polyline in a 300 by 36
  view box, stretched to card width, x by index, y scaled min to max with 4 padding. Equal values
  draw a flat middle line (no division by zero); one sample draws no sparkline. No samples shows
  "No data".
- **Sleep:** total is session `end - start` as "7h 12m" (as the mockup; includes awake time). Stage
  bar: durations summed per kind, widths proportional, order deep, light, rem, awake, unknown
  (`line` colour); kinds with no time are left out (`testID="sleep-stage-<kind>"`); no stages, no
  bar. "Last night, HH:MM to HH:MM" in local 24-hour time. `null` shows "No data".
- No "Synced" text anywhere.

## Left to the builder
Style values (from the mockup CSS), component props, helper names, test structure.

## Acceptance criteria

`T` = `CI=1 npx jest src/features/health/components/__tests__/summary-screen.test.tsx`. Tests render
`SummaryScreen` inside a fresh `QueryClientProvider` and `HealthRepositoryProvider`. Exact-number
and transition cases use a hand-written `HealthRepository` stub, not `FakeSource`'s sample values.
Times in fixtures are built from local date parts, so results do not depend on the time zone.

- AC 1 (`T`): while the read is unresolved, "Today" and `summary-loading` show.
- AC 2 (`T`): `FakeSource({scenario:'ready'})` shows the Steps, Heart rate and Sleep cards;
  `empty`, `error` and `permissionDenied` scenarios each show their title and button from the table.
- AC 3 (`T`): stub with date `2026-12-02`, 6482 steps, samples whose last is
  61 and lowest 56, and a session 22:48 to 06:00 shows "Wed 2 Dec", "6,482", "81% of daily goal",
  "61", "Resting 56 bpm today", "7h 12m", "Last night, 22:48 to 06:00", the sparkline, and no
  "Synced".
- AC 4 (`T`): 12034 steps shows "100% of daily goal"; `null` steps, no samples and `null` sleep show
  three "No data" and no sparkline or stage segment; a single sample or equal samples render without
  "NaN" in the tree.
- AC 5 (`T`): sleep with repeated and missing stage kinds renders one segment per present kind, in
  the stated order.
- AC 6 (`T`): a read that rejects once with a marker message shows the fixed error copy and not the
  marker; pressing "Try again" reaches ready.
- AC 7 (`T`): pressing "Refresh" on empty reads again and reaches ready.
- AC 8 (`T`): pressing "Allow access" calls `requestPermissions` once and reaches ready when the next
  read is `ok`; when `requestPermissions` rejects and the next read is still denied, the denied view
  returns.
- AC 9: `bash -c 'for p in src/app/explore.tsx src/components src/hooks src/global.css scripts/reset-project.js assets/images/{expo-badge,expo-badge-white,expo-logo,logo-glow,react-logo,react-logo@2x,react-logo@3x,tutorial-web}.png assets/images/tabIcons; do [ ! -e "$p" ] || { echo "still there $p"; exit 1; }; done'`
- AC 10: `bash -c '! grep -rqE "themed-text|themed-view|animated-icon|hint-row|web-badge|global\.css|preventAutoHideAsync" src && ! grep -q "reset-project" package.json README.md'`
- AC 11: `node -e "const d=require('./package.json').dependencies; process.exit(d['@tanstack/react-query'] && d['react-native-svg'] ? 0 : 1)"`
- AC 12: `bash -c '! grep -rqE "react-native-health-connect|useQuery|fetch\(" src/app src/features/health/components'`
- AC 13: `npx tsc --noEmit && npx expo lint && CI=1 npx jest`
- AC 14: `npx expo export --platform android --output-dir .cache/export` succeeds (delete the output
  after); `npx expo-doctor` reports no new failure.
- AC 15: `bash -c '! grep -rnE "console\.(log|info|warn|error|debug)" src/app src/features/health'`
- AC 16 (`T`): with data seeded under `['health','probe']` and `['other']`, both "Refresh" on empty
  and a granted "Allow access" clear the health probe and keep the other.

## Declared skips
Tests see states and bundling only. Mockup look, dark mode, layout, splash dismissal and the
sparkline drawing are checked by the owner on the phone, after the native rebuild.

## Implementation

> **Executed by:** /adw:build §3.1 implementer.

Order, test first (`superpowers:test-driven-development`):

1. Check u2's landed names (`H/types.ts`, `H/data/*`) before writing; they are the contract.
2. Before writing Expo or library code, follow `AGENTS.md`: SDK 58 versioned docs for expo-router,
   status bar, splash screen and `react-native-svg`; TanStack Query's installed version for its API.
3. Install the two packages.
4. Write the test file (AC 1 to 8 and 16); see it fail. Give the test `QueryClient` settings that leave no
   timers open (for example `gcTime: Infinity` and `clear()` after each test).
5. `theme.ts`, `use-summary.ts`, the three components; tests pass.
6. Rewire `_layout.tsx` and `index.tsx`, then delete the template files, script and README section.
   Delete before `tsc`, since old template files import the removed theme exports.
7. Run AC 9 to 15 and the header `verify`. State the native rebuild in the PR body.

Files: `package.json`, `package-lock.json`, `README.md`, `src/app/_layout.tsx`, `src/app/index.tsx`,
`src/constants/theme.ts`, `H/hooks/use-summary.ts`,
`H/components/{summary-screen,summary-cards,state-view}.tsx`,
`H/components/__tests__/summary-screen.test.tsx`, plus the deletions above.

---
unit: u2
intent: volo-c1
depth: D2
packaging: chain A / sub-PR 2
after: []
verify: bash -c 'd=src/shared/labs/demo-claims.ts; [ -f "$d" ] || { echo "VERIFY missing $d"; exit 1; }; for p in "u2 AC 6:src/shared/labs/__tests__/fixtures.test.ts" "u2 AC 3:src/features/scores/components/__tests__/scores-screen.test.tsx" "u2 AC 1:src/features/scores/components/__tests__/area-screen.test.tsx"; do grep -q "${p%%:*}" "${p#*:}" || { echo "VERIFY missing test ${p%%:*}"; exit 1; }; done; CI=1 npx jest src/features/scores src/shared/labs && npx tsc --noEmit'
base: adw/volo-v2-f1
merge: hold
---

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-c1/ (no artboard covers this unit: it only withholds text on real health sources)

# u2: Demo claims and the model line only with demo health data (items 2, 6)

## Problem

A phone on a real health source, with no `EXPO_PUBLIC_LABS_API_URL` (the default), shows invented demo text as fact:

- Area Liver: "You are at 95 this week.", whatever the real Zone 2 minutes are, including none or no access.
- Area Lung: "in step with your rising cardio minutes". Area Kidney: "Keep your daily walks. … tracks with your eGFR gains over three tests."
- Scores footer: "MODEL JUPITER 1.2 · REFERENCE UK BIOBANK", an invented model and reference.

## Root cause (read at `origin/adw/volo-v2-f1` 66a823e)

- The labs source and the health source are chosen independently. `create-labs-repository.ts` falls back to the fake transport when no base URL is set, and `fake-transport.ts` serves `FIXTURE` on any device. `createHealthRepository` meanwhile picks Health Connect or HealthKit.
- `FIXTURE` mixes lab-derived text with claims about the user's activity (`fixtures.ts:47`, `:95`, `:107`) and an invented model (`:10`).
- `use-scores.ts` `toView` passes `area.actions` through and always builds `modelLine`; it never reads the health source. `area-screen.tsx` and `scores-screen.tsx` render both as given.
- Owner answer Q5 (v3) gated one claim at its one consumer (`use-connect.ts:303`, `repository instanceof FakeSource`). No equivalent gate exists on the Scores path.
- No other screen renders these strings: `grep` for `JUPITER`, `Biobank`, `modelLine`, `.model` and `.actions` finds only `fixtures.ts`, `use-scores.ts`, `scores-screen.tsx`, `area-screen.tsx`, the parser and tests.

## Change

1. New `src/shared/labs/demo-claims.ts` owns the demo strings and the rule. It imports types only.
   - `DEMO_MODEL`: `{ name: 'JUPITER', version: '1.2', reference: 'UK Biobank' }`.
   - `DEMO_ACTIONS`: the three claim strings under `lung`, `kidney`, `liver`, exactly as `FIXTURE` holds them today.
   - `neutralAction(action: string): string`: the neutral text for an exact match of a demo string, else the input.
   - `isDemoModel(model: LabsReport['model']): boolean`: all three fields equal `DEMO_MODEL`.

   | Area | Neutral text |
   |---|---|
   | lung | `Up 12 points since February.` |
   | kidney | `A daily walk is a good habit. Steady low-intensity movement supports kidney health.` |
   | liver | `Zone 2 cardio, 150 min a week. The habit most linked to lowering ALT in people with your profile.` |

2. `fixtures.ts` takes the model and the three strings from `demo-claims.ts`. Its values do not change.
3. `useScores` reads `useHealthRepository() instanceof FakeSource`. When false, actions go through `neutralAction`, and `modelLine` is `null` if `isDemoModel(model)`. `ScoresView.modelLine` becomes `string | null`.
4. `scores-screen.tsx` renders the footer only when `modelLine` is not null.

## Decisions

- Gate on the **health** source, as Q5 does, never on the labs source.
- Gate at view time, by exact string match, so reports already cached in SQLite with the old strings are covered. `LabsReport`, `api-client.ts` and the cache stay as they are (public contract).
- A real server's own action text is never replaced. The model line follows the same rule: only the demo model is hidden, and a server's different model still shows.
- If a demo string in `FIXTURE` is ever reworded, its old wording must stay matched while old caches can exist.
- Generic advice and lab-derived statements stay as they are, including "Up 12 points since February." and "in people with your profile".
- For u4 and u5: keep `fixtures.ts` reading from `demo-claims.ts`; any test that mounts a `useScores` consumer now needs a `HealthRepositoryProvider`.

## Acceptance criteria

- **AC 1** With a health repository that is not a `FakeSource`, Area Lung, Kidney and Liver show the neutral text above and none of the three demo strings.
- **AC 2** With a `FakeSource`, those areas show the `FIXTURE` actions unchanged, and Scores shows `MODEL JUPITER 1.2 · REFERENCE UK BIOBANK` in both modes.
- **AC 3** With a non-fake source and the demo model, Scores shows no `MODEL` or `REFERENCE` footer in either mode; rows and notes still render.
- **AC 4** A cached snapshot (`source: 'cache'`) holding the old strings is gated the same way on a non-fake source.
- **AC 5** On a non-fake source, a report with other action text and another model shows both as sent.
- **AC 6** Each `DEMO_ACTIONS` string appears exactly once in `FIXTURE`, and no neutralised `FIXTURE` action matches `this week|rising cardio|your daily walks|your eGFR gains`.
- **AC 7** `FIXTURE` still deep-equals the literal table in `fixtures.test.ts`.

Non-goal: no change to `types.ts`, `api-client.ts` or `labs-cache.ts`.

Partial gate: no real health source runs on a device here. The owner checks Scores and the three Area screens on the phone.

## Visual scope

Visual scope: none — renders run only the fake health source (profile §23), where no pixel changes; the real-source difference cannot be rendered (§23 Blind spots) and AC 1, 3 and 4 cover it in Jest.

## Implementation

Run from the unit worktree after `npm ci`. Tests first (rows 1 to 3), see them red, then rows 5 to 8.

| # | File | Exact change or command |
|---|---|---|
| 1 | `src/shared/labs/__tests__/fixtures.test.ts` | Import `DEMO_ACTIONS`, `DEMO_MODEL`, `isDemoModel`, `neutralAction` from `../demo-claims`. Add test `u2 AC 6`: for each `Object.values(DEMO_ACTIONS)`, count 1 in `FIXTURE.areas.flatMap((a) => a.actions)` and `neutralAction(s) !== s`; every mapped `FIXTURE` action fails the AC 6 regex (flag `i`); `neutralAction('Server text.')` returns it; `isDemoModel(FIXTURE.model)` is true; false for `{ ...DEMO_MODEL, version: '1.3' }`. Leave `EXPECTED` as is. |
| 2 | `src/features/scores/components/__tests__/scores-screen.test.tsx` | Import `FakeSource`, `HealthRepositoryProvider`, type `HealthRepository`. `show(repository = fakeRepository(), health: HealthRepository = new FakeSource())` wraps `<ScoresScreen />` in the provider. Add `const real = {} as HealthRepository; // only its class matters here`. Add `u2 AC 3` (`show(undefined, real)`, `loaded()`, `queryByText(/MODEL\|REFERENCE/)` null, press the `VOLO™ Age` tab, still null, 8 rows, `ageNote` shown). Add `u2 AC 5`: `answering({ ...FIXTURE, model: { name: 'Orion', version: '2.0', reference: 'Example cohort' } })` with `real` shows `MODEL ORION 2.0 · REFERENCE EXAMPLE COHORT`. Existing `AC 2` lines cover the fake footer. |
| 3 | `src/features/scores/components/__tests__/area-screen.test.tsx` | Same imports and `real`. `show` gains a third parameter `health: HealthRepository = new FakeSource()`; `wrap` adds the provider. `test.each` over `['lung', 'kidney', 'liver']` for `u2 AC 1` (real: neutral literal from the table shown, `FIXTURE` string absent) and `u2 AC 2` (default: all `FIXTURE` actions of that area shown). `u2 AC 4`: liver on `real` with a repository answering `{ source: 'cache', report: FIXTURE, savedAt: '2026-12-03T07:40:00.000Z', reason: 'offline' }` shows the neutral text. `u2 AC 5`: liver on `real` with liver `actions: ['Server action one.', 'Server action two.']` shows both. Write the neutral and server strings as literals. |
| 4 | red run | `CI=1 npx jest src/features/scores src/shared/labs` fails: `../demo-claims` missing, `u2 AC 1`, `3`, `4` red. |
| 5 | `src/shared/labs/demo-claims.ts` (new) | Header comment `// Invented demo text, hidden on a real health source (spec volo-c1/02).` Export the four names of Change 1. `DEMO_ACTIONS` is `as const`; the neutral texts live in a `Map<string, string>` keyed by `DEMO_ACTIONS.lung`, `.kidney`, `.liver`; `neutralAction = (a) => NEUTRAL.get(a) ?? a`. |
| 6 | `src/shared/labs/fixtures.ts` | `import { DEMO_ACTIONS, DEMO_MODEL } from './demo-claims';`, `model: DEMO_MODEL,`, and replace the first action of `lung`, `kidney`, `liver` with `DEMO_ACTIONS.lung`, `.kidney`, `.liver`. |
| 7 | `src/features/scores/hooks/use-scores.ts` | Import `FakeSource` from `@/shared/health/fake-source`, `useHealthRepository` from `@/shared/health/repository-context`, `isDemoModel`, `neutralAction` from `@/shared/labs/demo-claims`. Type `modelLine: string \| null`. `toView(report, demo: boolean)`: `actions: demo ? area.actions : area.actions.map(neutralAction)`; `modelLine: demo \|\| !isDemoModel(model) ? <existing template> : null`. In `useScores`, before any return: `const demo = useHealthRepository() instanceof FakeSource;` with comment `// Same demo gate as owner answer Q5 (spec volo-c1/02).`; call `toView(report, demo)`. |
| 8 | `src/features/scores/components/scores-screen.tsx` | `{data.modelLine && <Text style={styles.model}>{data.modelLine}</Text>}` |
| 9 | gates | the header `verify:` command, then `npx expo lint`, `CI=1 npx jest`, `npx expo export --platform android --output-dir "$PWD/.cache/export"` then delete `.cache/export`. |

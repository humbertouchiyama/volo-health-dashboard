```yaml
unit: u3
intent: volo-v2
depth: D2
packaging: chain A / sub-PR 3
after: [u2]
verify: bash -c 'for f in src/shared/health/health-connect-source.ts src/shared/health/__tests__/local-date.test.ts; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; ! grep -rn "features/health" src && ! grep -q "detail/\[metric\]" src/app/_layout.tsx && CI=1 npx jest src/shared/health src/shared/ui && npx tsc --noEmit'
merge: hold
```

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/ (no artboard: this unit draws nothing)

# u3: Retire v1 UI, move health data to `src/shared/health/`

## Handoff decisions

- Q5 — Accept `src/shared/health/` as the data layer without editing `.claude/rules/` or `docs/architecture.md`: yes, follow-up recorded; moved library imports there are not a rule 1 violation (decided).

## Approved answers

Q1, Q2 and Q3 do not change this unit (permissions are u4's). Decided in the proposal: v1 screens are retired.

## Problem

v2 replaces every v1 screen, and its health data is read by several features (Today, Activity, Connect).
The data layer sits inside `src/features/health/`, which another feature may not import (D1), and the
v1 screens, hooks and detail route would stay as dead code under the new shell.

## Change

- Move `src/features/health/data/**` and `src/features/health/types.ts` flat into `src/shared/health/`
  (the layout u4 and u5 build on). Only import paths change.
- Delete `src/features/health/{components,hooks}` with their tests, and `src/app/detail/[metric].tsx`.
- Root layout: new import paths, no `detail/[metric]` screen.
- Add a small `local-date` test: the date helpers stay, and the deleted screen tests were their cover.

### Approaches

1. **Move and delete in one sweep (chosen).** One reviewable unit; over 8 files, on purpose.
2. Leave re-export shims in `features/health/`. Rejected: fails the verify and leaves two paths.
3. Delete each v1 screen in the unit that replaces it. Rejected: keeps cross-feature imports alive until u11.

### Non-goals

No behaviour change in sources, mapper, repository or types. No new permission, read or dependency
change (`react-native-svg` stays for u8). No pruning of theme tokens. No edit to `package.json`,
`app.json`, `.claude/**`, `docs/architecture.md` or `AGENTS.md`.

### Data-layer location and rule #1

`src/shared/health/` is the health data layer from this unit on. `adw-rules-project.md` rule 1 and
profile §13/§14 still name `src/features/*/data/`; their intent (library calls only in the data layer)
holds, so `react-native-health-connect` under `src/shared/health/` is not a finding. It stays Blocking
anywhere else in `src/`. Updating those docs is not this unit's work.

## Acceptance criteria

- **AC 1** The six `data/*.ts` files, `repository-context.tsx`, the four data test files and `types.ts`
  are in `src/shared/health/` (tests in `__tests__/`), as git renames whose only edits are import paths.
- **AC 2** `src/features/health/` and `src/app/detail/` no longer exist.
- **AC 3** `grep -rn "features/health" src` finds nothing.
- **AC 4** The root layout still wraps the app in `QueryClientProvider` and `HealthRepositoryProvider`
  with `createHealthRepository()`, registers no `detail/[metric]` screen, and the Android export bundles.
- **AC 5** `local-date` tests cover weekday and day labels across a month boundary, and rejection of an
  impossible date, a timestamp and an empty string.
- **AC 6** The full Jest run passes. Moved tests keep their test count; the file count is the pre-change
  count, minus the three v1 screen test files, plus one.
- **AC 7** `react-native-health-connect` is imported only under `src/shared/health/`.
- **AC 8** The tab routes are unchanged (u2 already renders `TabPlaceholder` on each) and the
  `src/shared/ui` tests pass.

## Edge and trap domains (build.md §11)

- **Health data:** library calls move with their files; SDK status, permission, denied and empty
  handling are unchanged and stay covered by the moved tests. Between u3 and u7/u8 no screen reads
  health data on the integration branch; `main` is unaffected (`merge: hold`).
- **Storage:** nothing is persisted; the deleted hooks only used the in-memory query cache.
- **Logging:** no `console.` line added. `HealthSourceError` messages are unchanged.
- **Date/TZ:** `local-date.ts` moves unchanged. A date-only `YYYY-MM-DD` is a local day, parsed from
  parts, never `new Date(string)`; instants stay ISO 8601. AC 5 guards this.
- **Sync/retry:** the v1 UI read-retry paths (Try again, Refresh, Allow access then re-read, in the
  deleted screens and hooks) go with this unit. No upload or queue is involved; u7/u8 own the replacement.
- **Permissions config:** `app.json` untouched.
- **Old deep link** `healthdashboard://detail/...`: the route is gone, Expo Router shows its unmatched screen.

## Visual scope

Visual scope: none — a move and a deletion of screens u2 already left unrouted; no v2 area is drawn or altered.

## Implementation

Run from the worktree root, after profile §4 provisioning. u1 and u2 land first: in `src/app/`, only
`_layout.tsx` and `detail/[metric].tsx` still import `features/health`.

| # | Files | Change | Command / expected |
|---|---|---|---|
| 1 | none | Record the Jest baseline (files and tests) | `CI=1 npx jest` passes; note both counts and the tests per file under `features/health` |
| 2 | `src/features/health/{components,hooks}`, `src/app/detail/` | Delete v1 UI, hooks, their tests and the detail route | `git rm -r -q --ignore-unmatch src/features/health/components src/features/health/hooks src/app/detail` |
| 3 | `src/shared/health/**` | Move the data layer, its tests and `types.ts` | `mkdir -p src/shared/health && git mv src/features/health/data/__tests__ src/shared/health/__tests__ && git mv src/features/health/data/*.ts src/features/health/data/*.tsx src/features/health/types.ts src/shared/health/ && rmdir src/features/health/data src/features/health` |
| 4 | `src/shared/health/*.ts` | `'../types'` becomes `'./types'` | `perl -pi -e "s{'\.\./types'}{'./types'}g" src/shared/health/*.ts` |
| 5 | `src/shared/health/__tests__/*` | `'../../types'` becomes `'../types'` | `perl -pi -e "s{'\.\./\.\./types'}{'../types'}g" src/shared/health/__tests__/*.ts*` |
| 6 | `src/app/_layout.tsx` and any other `src/` importer of the data layer or types | `@/features/health/data/x` becomes `@/shared/health/x`; `@/features/health/types` becomes `@/shared/health/types` | block B |
| 7 | `src/app/_layout.tsx` | Delete the line `<Stack.Screen name="detail/[metric]" />`. Keep everything else u1/u2 put there | edit |
| 8 | none | No old path is left | `git grep -n "features/health" -- src` prints nothing |
| 9 | `src/shared/health/__tests__/local-date.test.ts` | Create with block A | `CI=1 npx jest src/shared/health` passes, 5 files |
| 10 | none | Verify the moves and the library boundary | `git add -A src && git diff --cached -M --stat` shows renames; `git grep -l "react-native-health-connect" -- src` lists only `src/shared/health/` paths |
| 11 | none | Gates 1 to 4 | `npx tsc --noEmit`; `npx expo lint`; `CI=1 npx jest` (counts per AC 6); `npx expo export --platform android --output-dir "$PWD/.cache/export"`, then `rm -rf .cache/export` |
| 12 | none | Run the header `verify:`, then commit `refactor: retire v1 UI and move health data to src/shared/health` | exit 0 |

Block A:

```ts
import { formatDayMonth, parseLocalDate, weekday } from '../local-date';

test('AC 5 weekday and day label read a local date across a month boundary', () => {
  expect([weekday('2026-11-30'), weekday('2026-12-01')]).toEqual(['Mon', 'Tue']);
  expect([formatDayMonth('2026-11-30'), formatDayMonth('2026-12-01')]).toEqual(['30 Nov', '1 Dec']);
});

test.each(['2026-02-30', '2026-12-01T00:00:00Z', ''])('AC 5 %p is not a local date', (value) => {
  expect(() => parseLocalDate(value)).toThrow('Expected a local date as YYYY-MM-DD.');
});
```

Block B:

```bash
git grep -l '@/features/health' -- src | xargs perl -pi -e 's{\@/features/health/(data/|(?=types\b))}{\@/shared/health/}g'
```

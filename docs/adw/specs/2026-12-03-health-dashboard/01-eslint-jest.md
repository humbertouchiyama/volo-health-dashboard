```yaml
unit: u1
intent: health-dashboard
depth: D2
packaging: chain A / sub-PR 1
after: []
verify: bash -c 'for f in eslint.config.js jest.config.js src/__tests__/setup.test.tsx; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done && npx expo lint && npx tsc --noEmit && CI=1 npx jest src/__tests__/setup.test.tsx'
merge: hold
```

# u1: ESLint and Jest (jest-expo, Testing Library)

> **Executed by:** /adw:build §3.1 implementer.

## Problem

The project has no ESLint config and no test runner, so profile gates 2 and 3 cannot run and no
later unit can prove its work (`docs/architecture.md` D7). The base commit `8ab66b2` also fails
gates that this unit has to pass:

- `npx tsc --noEmit` reports one error in the template file `src/components/app-tabs.web.tsx`.
- In a fresh worktree it reports two more (CSS imports), because `expo-env.d.ts` is gitignored.
- A first lint reports one error in `src/hooks/use-color-scheme.web.ts`.
- `npx expo-doctor` fails the version check for `expo`, `expo-router` and `@expo/ui`, whose newer
  SDK 58 releases are expected. Gate 5 runs here because `package.json` changes.

## Change

- Add ESLint with the Expo flat config (`eslint.config.js`).
- Add Jest 30 with the `jest-expo` preset and React Native Testing Library 14 (`jest.config.js`,
  a `test` script, one smoke test).
- Declare the global types in `tsconfig.json`, so typecheck does not depend on generated files.
- Fix the two template errors without changing behavior. u3 deletes both files.
- Align the three drifted Expo packages.
- List the two new config files in the build profile's gate files.

## Approaches

| Question | Options | Choice and why |
|---|---|---|
| Jest config place | `jest` key in `package.json` (the Expo guide) · `jest.config.js` | `jest.config.js`: the approved verify requires it. |
| Global types | `types: ["jest"]` only · `types: ["jest", "expo/types"]` · commit `expo-env.d.ts` | The second: `expo/types` declares the CSS imports. The first leaves a fresh worktree red; `expo-env.d.ts` is generated and ignored. |
| Template errors | exclude the files from lint and tsc · minimal fix | Minimal fix: an exclusion would outlive the files. |
| Version drift | skip gate 5 · `expo.install.exclude` · align | Align: patch releases plus one `@expo/ui` minor, chosen by Expo for SDK 58. |

Q2 — expo-doctor already fails on main; update expo, expo-router, @expo/ui in u1: yes (decided)

## Non-goals

- Prettier, coverage thresholds, Maestro, CI.
- Tests of template code. A global mock of `react-native-health-connect` (u4 owns its mocks).
- Any change to `app.json`.
- `npm audit` findings.

## Constraints and facts checked

A throwaway copy of the base commit, with this change applied, passed the verify command, all of
profile gates 1 to 5, and lint, tsc and Jest from a path under `.claude/worktrees/`.

- Install only with `npx expo install` (profile §4). Docs: `https://docs.expo.dev/develop/unit-testing/`
  and `https://docs.expo.dev/guides/using-eslint/`.
- Resolved versions then: `jest` 30.5.2, `jest-expo` 58.0.16, `@types/jest` 30.0.0,
  `@testing-library/react-native` 14.1.1, `test-renderer` 1.3.2, `eslint` 9.39.5,
  `eslint-config-expo` 58.0.4. Newer patches are fine; majors must match.
- Keep `eslint` on 9: npm's latest is 10, and the Expo config's plugin peers stop at 9.
- `@react-native/jest-preset` is a peer of `jest-expo` and must follow React Native: pin `0.88.1`.
- `test-renderer` is a peer of Testing Library 14. Both peers are declared, not left to npm.
- In Testing Library 14 `render` is async and must be awaited. Its matchers need no setup file.
- `jest-expo` resolves the `@/` aliases. It cannot load `src/constants/theme.ts`, which imports a
  CSS file, so the smoke test imports no app code. u3 removes that import.
- ESLint must be configured by hand before the first `npx expo lint`, which otherwise installs
  packages and writes files on its own.
- Jest run from the main checkout must not pick up copies under `.claude/worktrees/`.

## Acceptance criteria

- AC 1: lint is configured and clean:
  `[ -f eslint.config.js ] && grep -q 'eslint-config-expo/flat' eslint.config.js && npx expo lint`
  exits 0 and leaves `git status --porcelain` unchanged.
- AC 2: `npx tsc --noEmit` exits 0 in a checkout that has no `expo-env.d.ts` and no `.expo/`.
- AC 3: `CI=1 npx jest src/__tests__/setup.test.tsx` reports 1 suite and 1 test passed.
- AC 4: `CI=1 npx jest` reports exactly 1 test suite, passed.
- AC 5: `npm test -- --ci` exits 0.
- AC 6: `grep -q 'jest-expo' jest.config.js && grep -q 'claude' jest.config.js` exits 0.
- AC 7: `npm ls jest jest-expo @types/jest @testing-library/react-native test-renderer @react-native/jest-preset eslint eslint-config-expo --depth=0`
  exits 0, and `node -e 'const p=require("./package.json");process.exit(p.devDependencies["@react-native/jest-preset"]==="0.88.1"?0:1)'`
  exits 0.
- AC 8: `npm ci` exits 0 from the committed lockfile.
- AC 9: `npx expo-doctor` reports no failed check.
- AC 10: `npx expo export --platform android --output-dir .cache/export` exits 0 (then delete the output).
- AC 11: `git diff --quiet main -- app.json` exits 0.
- AC 12: `sed -n '/^## §7/,$p' .claude/adw/profile/build.md | grep -q 'eslint.config.js  jest.config.js'`
  exits 0.
- AC 13: the `verify:` command exits 0.

## Risks

- `package.json` and `.claude/**` are merge-protected: the owner signs. `.claude/` is also a
  protected path for the writing agent; if the edit is refused, report it and do not work around it.
- Expo may publish newer patches before the build. `npx expo install --fix` follows them. If it
  asks for a major version change or edits `app.json`, stop and report.

## Implementation

Run from the worktree root, in order, after `npm ci`.

| # | Files | Change | Command and expected result |
|---|---|---|---|
| 1 | `package.json`, `package-lock.json` | Add dev dependencies. | `npx expo install jest-expo jest @types/jest @testing-library/react-native test-renderer @react-native/jest-preset@0.88.1 'eslint@^9' eslint-config-expo --dev`; exit 0, all eight under `devDependencies`. |
| 2 | `package.json`, `package-lock.json` | Align drifted Expo packages (expected: `expo` ~58.1.1, `expo-router` ~58.0.34, `@expo/ui` ~58.1.0). | `npx expo install --fix`, then `npx expo-doctor`; no failed check, `git diff --quiet -- app.json` exits 0. |
| 3 | `src/__tests__/setup.test.tsx` (new) | One test, `renders a React Native component`: await `render` of a `Text` containing `health`, then expect `screen.getByText('health')` `toBeOnTheScreen()`. Import only `@testing-library/react-native` and `react-native`. | `CI=1 npx jest src/__tests__/setup.test.tsx`; fails (no preset configured yet). |
| 4 | `jest.config.js` (new) | CommonJS export with `preset: 'jest-expo'`; `testPathIgnorePatterns: ['/node_modules/', '<rootDir>/\\.claude/']`; `modulePathIgnorePatterns: ['<rootDir>/\\.claude/', '<rootDir>/\\.cache/']`. | Same command; 1 passed. |
| 5 | `package.json` | Add script `"test": "jest"`. | `npm test -- --ci`; 1 suite passed. |
| 6 | `tsconfig.json` | Add `"types": ["jest", "expo/types"]` to `compilerOptions`; nothing else. | `npx tsc --noEmit`; only the `app-tabs.web.tsx` error remains. |
| 7 | `src/components/app-tabs.web.tsx` | In `TabButton`, spread `{...(props as PressableProps)}` onto `Pressable`; add `PressableProps` to the `react-native` import. | `npx tsc --noEmit`; exit 0. |
| 8 | `eslint.config.js` (new) | `defineConfig` from `eslint/config` over `expoConfig` from `eslint-config-expo/flat`, plus `{ ignores: ['dist/*', '.cache/*'] }`. | `npx expo lint`; exactly one error, `react-hooks/set-state-in-effect` in `use-color-scheme.web.ts`. |
| 9 | `src/hooks/use-color-scheme.web.ts` | Above `setHasHydrated(true);` add the line below. | `npx expo lint`; exit 0. |
| 10 | `.claude/adw/profile/build.md` | In the §7 code block the line becomes `package.json  tsconfig.json  app.json  eslint.config.js  jest.config.js`. Delete the sentence under the block that asks for this. | AC 12 command; exit 0. |
| 11 | none | Full gates from a clean install. | `npm ci && npx tsc --noEmit && npx expo lint && CI=1 npx jest && npx expo export --platform android --output-dir .cache/export && npx expo-doctor`; all exit 0. Then `rm -rf .cache/export` and run the `verify:` command. |

Line for row 9:

```ts
// eslint-disable-next-line react-hooks/set-state-in-effect -- one-time web hydration flag
```

Commit after rows 2, 5, 9 and 10.

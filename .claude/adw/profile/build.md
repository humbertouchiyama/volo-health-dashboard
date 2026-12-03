## §5 — Gates, cheapest first

Run in the worktree. `<BASE>` is the caller's diff anchor.

| # | Command | Runs when | Notes |
|---|---|---|---|
| 1 | `npx tsc --noEmit` | any `src/` change | |
| 2 | `npx expo lint` | an ESLint config exists | None at setup. The first unit adds it. Before that, skip and say so. |
| 3 | `CI=1 npx jest` | a Jest config exists | `jest-expo` plus Testing Library. None at setup. `CI=1` forces run mode. Gate on the reported **file count**. |
| 4 | `npx expo export --platform android --output-dir "$WT/.cache/export"` | any `src/` change | Catches bundling errors `tsc` cannot see. Delete `.cache/export` after. |
| 5 | `npx expo-doctor` | `package.json` or `app.json` changed | Needs network. A network failure is an environment fault (§10), not a defect. |

No audit script, no gate script.

**Gate commands with `cd` run as subshells** against the worktree path.

### The `verify:` command allowlist

A spec's `verify:` first token must be one of: `cd` `npx` `npm` `CI=1` `bash` `grep` `git` `node`.
Any other tool wraps in `bash -c '…'`.

## §6 — Layer map — which gates a diff obligates

| Diff contains | Gates |
|---|---|
| `src/` | §5 gates 1 to 4 |
| `package.json`, `app.json`, `package-lock.json` | §5 gates 1 to 5 |
| docs / `.claude` only | skip all code gates; say `verification: N/A — docs-only, no code gates apply` |

A native, on-device check (permission dialog, Health Connect data) cannot run in a gate. It is a
**declared skip** and blocks auto-merge: the owner checks it on the phone.

## §7 — Gate files — the tripwire list

```
package.json  tsconfig.json  app.json
```

Add the ESLint config and the Jest config here in the same unit that creates them.

## §9 — CI coverage

No `.github/` workflows. **No CI runs on any PR**: the gates in §5 are the only check.

## §11 — Trap domains

| Domain | Match |
|---|---|
| health data | `react-native-health-connect\|readRecords\|aggregateRecord\|requestPermission\|HealthKit` |
| secrets and storage | `SecureStore\|AsyncStorage\|token\|Authorization` |
| logging | `console\.(log\|info\|warn\|error\|debug)` |
| date/TZ | `new Date\(\|toISOString\|getTimezoneOffset\|Intl\.` |
| sync and queue | `idempot\|queue\|retry\|backoff` |
| permissions config | `app\.json` or `AndroidManifest` changes touching `permission` |

Additional trap domain a critical pass names: any new analytics or crash SDK (health data must not reach it).

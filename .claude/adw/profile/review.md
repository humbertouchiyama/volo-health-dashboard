## §13 — Review layers and their standards docs

| Pattern | Layer | Ref |
|---|---|---|
| `src/app/` | Routes (must be thin) | `docs/architecture.md` D1, D6 |
| `src/features/*/components/` | UI | `docs/architecture.md` D1, D3 |
| `src/features/*/hooks/` | Screen state | `docs/architecture.md` D3, D4 |
| `src/features/*/data/` | Repository, sources, mappers, sync | `docs/architecture.md` D2, D5, D8 |
| `src/shared/health/`, `src/shared/labs/` | Repository, sources, mappers, cache | `docs/architecture.md` D2, D5, D8 |
| `src/shared/` (rest) | Shared code | `docs/architecture.md` D1 |
| `app.json`, `package.json` | Config | `AGENTS.md` |

**Ignore:** lockfiles, `assets/`, images, `.md` docs, `.json` configs unless `app.json` or `package.json`.

## §14 — Risk scoring

| Signal | Pts | Detection |
|---|---|---|
| Data layer (`src/shared/health/`, `src/shared/labs/`, `src/features/*/data/`) | +4 | health values and permissions |
| Token, secure store, auth code | +4 | `SecureStore\|token` in changed lines |
| `app.json` or `package.json` touched | +3 | permissions, dependencies, plugins |
| `.claude/` touched | +3 | affects every future agent run |
| Sync or queue code | +3 | duplicate or lost uploads |
| New feature (>3 added files) | +2 | `git diff --diff-filter=A --name-only` |
| >500 lines changed | +2 | `--stat` |
| >10 files changed | +1 | `--name-only` count |

## §15 — Review emphasis

**Stack context:** Expo SDK 58, React Native 0.88, TypeScript strict, Expo Router, TanStack Query,
expo-sqlite (SQLCipher), `react-native-health-connect`, `@kingstinct/react-native-healthkit`. Health data is PHI-like: treat it as sensitive.

**Weight above style polish:** layer violations (D1, D2) · screen state not modelled as one union
(D3) · health values in logs · token outside secure store · duplicate uploads on retry (D5) ·
permission handling: denied, not installed, no data.

### Blocking severity classes

A finding is upgraded from `Warning` to `Blocking` when it names any of:

- a health value, token or user identifier in a log, error message or analytics event
- a token or health data in `AsyncStorage` or any unencrypted store
- a screen or hook importing a health library or calling `fetch` directly (bypasses the repository)
- `any` type in production code
- a retried upload with no idempotency key
- a permission requested that the feature does not use
- secret or credential leak

## §16 — Project rule tables

| # | Anti-pattern | How to detect | Severity |
|---|---|---|---|
| 1 | Health library call outside the data layer | grep `react-native-health-connect` and `react-native-healthkit` in `src/` outside `src/shared/health/` and `src/features/*/data/` | Blocking |
| 2 | Health value or token in a log | grep `console\.` lines in changed files that print records, samples or tokens | Blocking |
| 3 | Token in `AsyncStorage` | grep `AsyncStorage` in changed files | Blocking |
| 4 | Screen state as booleans | `isLoading` with `isError` or `hasError` in one hook or component | Warning |
| 5 | Feature imports another feature | an import path `features/<a>` inside `features/<b>` | Warning |
| 6 | Logic in a route file | a file in `src/app/` over about 40 lines or with `useQuery` or `fetch` | Warning |
| 7 | Raw library record leaks to UI | UI file uses a library record type instead of our own type | Warning |

Structural checks: a new feature has `components/`, `hooks/`, `data/` only where it needs them. A
new repository method has a test with `FakeSource`.

# Quality rules

For every code change. `docs/architecture.md` explains each decision (D1 to D8).

## Done means

- `npx tsc --noEmit`, `npx expo lint` and `CI=1 npx jest` pass. Report any gate you skipped.
- A behaviour change has a test. Write the failing test first.
- Never delete, skip or weaken a test, or disable a lint rule, to get green.

## Code

- No `any`, no `@ts-ignore`.
- Routes in `src/app/` stay thin: read params, render a screen.
- Only the data layer imports a health library or calls `fetch`.
- A feature never imports another feature. Move shared code to `src/shared/`.
- Screen state is one union type, not booleans.
- Handle every state: loading, empty, error, permission denied, health store unavailable.
- One-line comments only.

## Health data

- No health values or tokens in logs, error messages or analytics.
- Secrets go in `expo-secure-store`. Never `AsyncStorage`.
- Ask only for read permissions that a screen uses.

## Dependencies

- Add with `npx expo install`. Prefer Expo modules.

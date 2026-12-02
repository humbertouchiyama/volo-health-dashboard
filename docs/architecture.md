# Architecture

Practice app: reads health data from Android Health Connect, shows it, syncs it to a fake API.
Read this file before adding a feature. These are the rules.

## Why these choices
The job post names no architecture, only "design patterns, enterprise architecture, reusable components, coding standards". So the criteria are:
1. Testable without a device.
2. Easy for a new developer to find things.
3. Safe for health data (HIPAA).
4. Common in the React Native community, so the team knows it.

If the team uses something else (Redux, another test tool), the answer is: "I chose this for these reasons, and I would follow the team's standard."

## Layers and dependency rule

```
src/app/            routes only. Thin: read params, render a screen. No logic.
src/features/<name>/
  components/       UI of the feature
  hooks/            the screen's state (like a ViewModel)
  data/             repository interface, sources, mappers
  types.ts
src/shared/         used by two or more features. Not before.
```

- Direction: `app` → `components` → `hooks` → `data`. Never the other way.
- A feature never imports another feature. Shared code moves to `src/shared/`.
- UI never calls `react-native-health-connect` or `fetch`. Only the `data/` layer does.

## Decisions

### D1. Feature folders, routes stay thin
- Choice: Expo Router in `src/app/`, code in `src/features/`.
- Alternative: folders by type (`components/`, `hooks/`, `services/`). Simple, but a feature spreads over many folders.
- Why: a feature can change or be deleted in one place. Same idea as modules in an Android app.

### D2. Health data behind a `HealthRepository` interface
- Choice: one interface, two sources: `HealthConnectSource` and `FakeSource`. A mapper turns library records into our own types.
- Alternative: call the library from hooks. Faster to write, but it cannot be tested, and iOS HealthKit later would touch every screen.
- Why: tests use the fake. The demo works if Health Connect blocks us. HealthKit is a new source, not a rewrite.
- Use `aggregateRecord` for daily totals (steps). Use `readRecords` for samples (heart rate).
- Check SDK status before any call. Handle: not installed, permission denied, no data.

### D3. Screen state is one union type
- Choice: `loading | empty | error | permissionDenied | ready`.
- Alternative: separate booleans (`isLoading`, `hasError`). They allow impossible combinations.
- Why: the compiler forces every screen to handle every state.

### D4. Two kinds of state: TanStack Query and Zustand
- Choice: TanStack Query for server and health data (cache, retry, refetch). Zustand for small client state only: session and user preferences. Everything else stays in the component.
- Alternative: Redux Toolkit. Common in large teams, more boilerplate. Right when many developers need strict structure and tooling.
- Alternative: one tool for everything. Mixes server data (can be stale) with client data (always current).
- Why: this split is the common recommendation. Each tool does one job, and Zustand needs almost no code.

### D5. Local database is the source of truth (SQLite)
- Choice: `expo-sqlite`. Store daily summaries, not raw records. Sync is a queue with an idempotency key.
- Alternative: TanStack Query cache persistence only. Fine for simple reads. Not enough for relational data or an upload queue.
- Alternative: op-sqlite. Faster for tens of thousands of rows. We do not need it.
- Why: the app works offline, and a retried upload does not create duplicates.

### D6. Navigation: Expo Router, typed routes
- Choice: file-based routes, tabs plus a detail stack. `typedRoutes` is on.
- Alternative: React Navigation by hand. Expo Router is built on it, and adds deep links for free.

### D7. Testing pyramid
- Choice: `jest-expo` plus React Native Testing Library for repository, mappers, hooks and screens (with `FakeSource`). One Maestro flow for the happy path, if time allows.
- Alternative: Detox. More control, more setup.
- Why: most bugs live in mapping and states. Those are cheap to test.

### D8. Security and PHI
- Ask only for needed permissions: steps, heart rate, sleep. Read only.
- No health values in logs, errors or analytics. No analytics SDK.
- Tokens in `expo-secure-store`, never AsyncStorage.
- Disable Android backup of app data. Clear local data on logout.
- To verify before relying on it: database encryption with SQLCipher through the `expo-sqlite` config plugin.
- To verify: Health Connect only returns data from 30 days before first permission, unless the history permission is granted.

## Sources
- Expo: [folder structure](https://expo.dev/blog/expo-app-folder-structure-best-practices), [local-first](https://docs.expo.dev/guides/local-first.md), [unit testing](https://docs.expo.dev/develop/unit-testing/)
- [react-native-health-connect](https://matinzd.github.io/react-native-health-connect/docs/get-started)
- HIPAA guidance in blogs: [Accountable HQ](https://www.accountablehq.com/post/how-to-handle-phi-in-react-native-hipaa-compliance-best-practices). Not official. Check HHS before relying on it.

```yaml
unit: u2
intent: health-dashboard-f1
depth: D2
packaging: independent / PR 1
after: []
verify: bash -c 'd=src/features/health; a=$d/data/__tests__/health-connect-source.test.ts; b=$d/components/__tests__/summary-screen.test.tsx; c=$d/components/__tests__/detail-screen.test.tsx; e=$d/components/__tests__/history-screen.test.tsx; for f in "$a" "$b" "$c" "$e"; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; for f in "$a" "$b" "$c" "$e"; do grep -q "f1 u2" "$f" || exit 1; done && CI=1 npx jest "$a" "$b" "$c" "$e" && npx tsc --noEmit'
merge: hold
```

# "Open Health Connect settings" is safe when Health Connect is unavailable

## Problem

The permission-denied view on Summary, Detail and History has the button "Open Health Connect settings". If Health Connect is removed or disabled while that view is on screen, a tap still asks Android to open its settings, and the app is expected to crash.

## Root cause and evidence

Read from source, **not reproduced** on a device. Library: `react-native-health-connect` 4.1.3.

- `android/src/main/java/dev/matinzd/healthconnect/HealthConnectManager.kt:40-43` (in the library) calls `startActivity` with no guard.
- `src/index.tsx:85` (in the library) returns `void`, so JS cannot catch a native failure.
- `src/features/health/data/health-connect-source.ts:88-90` calls it without `getSdkStatus()`, against D2 in `docs/architecture.md` ("Check SDK status before any call"). Every other public method goes through `ensureReady()` (lines 126-143).
- The button exists only after a read that passed that check, so the status is stale by the time of the tap.
- `connect-client` 1.1.0 `getSdkStatus` bytecode: below API 28 returns 1; API 28 to 33 returns 3 or 2 from a package check, so a missing provider there is 2 ("needs update" copy); API 34+ asks the platform.

## Change

- `HealthConnectSource.openSettings()` becomes async. It checks `getSdkStatus()` only, without `initialize()`. Status other than 3, or a rejected status call, rejects with `HealthSourceError` and opens nothing: 2 is `updateRequired`, all else is `notInstalled`.
- `HealthRepository.openSettings?()` returns `Promise<void>`.
- The three hooks share one helper that catches a failure and resets the `['health']` queries. The existing `ensureReady()` then produces the existing error state. The screen-state types, components and copy do not change.

**Q1** (what the user sees on tap when Health Connect is unavailable): the screen reads again and shows the existing "not installed" or "needs update" message with "Try again".

If the status call itself rejects and rejects again on the re-read, the screen shows the existing generic error copy with "Try again", because `ensureReady()` is unchanged in that respect.

**Not covered:** a native launch that fails while the status is 3. No pre-check can catch it; closing it needs a library patch or a native change.

## Acceptance criteria

Each of the four test files (source, Summary, Detail, History) must gain at least one test with `f1 u2` in its title that asserts that file's own behaviour: AC 1 to AC 3 in the source test, AC 4, AC 5 and AC 6 in their screen test. `verify:` fails if any of the four files has no such title.

- **AC 1** Status 3: `openSettings()` resolves, opens settings once and does not call `initialize`.
- **AC 2** Status 1 or 0 rejects `HealthSourceError` `notInstalled`, status 2 rejects `updateRequired`; settings are not opened and `initialize` is not called.
- **AC 3** A rejected `getSdkStatus` makes `openSettings()` reject `HealthSourceError` `notInstalled`, with settings not opened.
- **AC 4** Summary: when `openSettings` rejects, a tap reads again and shows the error message of that read and "Try again". A cached `['health', ...]` query of another screen is reset.
- **AC 5** The same on Detail.
- **AC 6** The same on History.
- **AC 7** The existing settings-button tests, whose `openSettings` stub returns `undefined`, pass unedited.
- **AC 8** `npx tsc --noEmit`, `npx expo lint`, `CI=1 npx jest` and `npx expo export --platform android --output-dir .cache/export` pass.

**Partial gate:** Jest mocks the library, so no gate proves the crash is gone on a device. **Declared skip, owner checks on the phone:** on Android 13 or older, reach the permission-denied view, remove or disable Health Connect, return to the app and tap the button.

## Implementation

> **Executed by:** /adw:build §3.1 implementer.

Paths are under `src/features/health/`. Commands run from the repo root. Tests come first. All four test files need their own `f1 u2` title (S1 to S4).

| # | File | Exact change | Command and expected result |
|---|---|---|---|
| 1 | `data/__tests__/health-connect-source.test.ts` | Replace the synchronous test at lines 291-294 with the tests in S1. | `CI=1 npx jest src/features/health/data/__tests__/health-connect-source.test.ts`: the new tests fail. |
| 2 | `components/__tests__/summary-screen.test.tsx` | Append S2. | `CI=1 npx jest src/features/health/components/__tests__/summary-screen.test.tsx`: the new test fails. |
| 3 | `components/__tests__/detail-screen.test.tsx` | Add the S3 test after the one at line 318. | `CI=1 npx jest src/features/health/components/__tests__/detail-screen.test.tsx`: the new test fails. |
| 4 | `components/__tests__/history-screen.test.tsx` | Add the S4 test after the one at line 287. | `CI=1 npx jest src/features/health/components/__tests__/history-screen.test.tsx`: the new test fails. |
| 5 | `data/health-repository.ts` | Line 9 becomes `openSettings?(): Promise<void>;`. | none until step 6 |
| 6 | `data/health-connect-source.ts` | Apply S5: replace lines 88-90; move the two status `if`s of `ensureReady()` (lines 128-131) into a module function `assertAvailable`, and call it there. | step 1 command: passes. |
| 7 | `hooks/use-summary.ts` | Add S6 and `type HealthRepository` to the existing `../data/health-repository` import. Replace line 50 with `...settingsAction(repository, refresh),`. | step 2 command: passes. |
| 8 | `hooks/use-detail.ts` | Replace line 57 with `...settingsAction(repository, refreshAll),`; add `settingsAction` to the `./use-summary` import. | step 3 command: passes. |
| 9 | `hooks/use-history.ts` | Replace line 62 with `...settingsAction(repository, refreshAll),` (not `refresh`, which resets History only); add `settingsAction` to the `./use-summary` import. | step 4 command: passes. |
| 10 | all | Run the gates. Delete `.cache/export` afterwards. Commit steps 1-9. | `npx tsc --noEmit && npx expo lint && CI=1 npx jest && npx expo export --platform android --output-dir .cache/export`: all pass. |

**S1** (inside `describe('HealthConnectSource')`)

```ts
  test('AC 6 f1 u2 openSettings opens Health Connect settings when available', async () => {
    await expect(new HealthConnectSource({ now }).openSettings()).resolves.toBeUndefined();
    expect(mocked.openHealthConnectSettings).toHaveBeenCalledTimes(1);
    expect(mocked.initialize).not.toHaveBeenCalled();
  });

  test.each([
    [1, 'notInstalled'],
    [2, 'updateRequired'],
    [0, 'notInstalled'],
    [null, 'notInstalled'], // null: the status call rejects
  ] as const)('f1 u2 openSettings with status %s rejects %s and opens nothing', async (status, reason) => {
    if (status === null) mocked.getSdkStatus.mockRejectedValue(new Error('x'));
    else mocked.getSdkStatus.mockResolvedValue(status);

    const error = await new HealthConnectSource({ now }).openSettings().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(HealthSourceError);
    expect(error).toMatchObject({ reason });
    expect(mocked.openHealthConnectSettings).not.toHaveBeenCalled();
    expect(mocked.initialize).not.toHaveBeenCalled();
  });
```

**S2**

```tsx
test('f1 u2 Summary: a refused settings open reads again and shows why', async () => {
  const error = new HealthSourceError('notInstalled');
  const client = await renderScreen(
    stub({
      getTodaySummary: jest.fn().mockResolvedValueOnce({ status: 'permissionDenied' }).mockRejectedValue(error),
      openSettings: jest.fn().mockRejectedValue(error),
    }),
  );
  const button = await screen.findByRole('button', { name: SETTINGS });
  client.setQueryData(['health', 'detail', 'steps'], 'old data');

  await fireEvent.press(button);

  expect(await screen.findByText(error.message)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  expect(client.getQueryData(['health', 'detail', 'steps'])).toBeUndefined();
});
```

**S3**

```tsx
test('f1 u2 Detail: a refused settings open reads again and shows why', async () => {
  const error = new HealthSourceError('updateRequired');
  const source = new FakeSource();
  jest.spyOn(source, 'getHeartRate').mockResolvedValueOnce({ status: 'permissionDenied' }).mockRejectedValue(error);
  const openSettings = jest.fn().mockRejectedValue(error);
  const client = await renderDetail('heart-rate', Object.assign(source, { openSettings }));
  const button = await screen.findByRole('button', { name: SETTINGS });
  client.setQueryData(['health', 'today'], 'old data');

  await fireEvent.press(button);

  expect(await screen.findByText(error.message)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  expect(client.getQueryData(['health', 'today'])).toBeUndefined();
});
```

**S4**

```tsx
test('f1 u2 History: a refused settings open reads again and shows why', async () => {
  const error = new HealthSourceError('notInstalled');
  const { source } = stub({ status: 'permissionDenied' }, error);
  const openSettings = jest.fn().mockRejectedValue(error);
  const client = await renderHistory(Object.assign(source, { openSettings }));
  const button = await screen.findByRole('button', { name: SETTINGS });
  client.setQueryData(['health', 'today'], 'old data');

  await fireEvent.press(button);

  expect(await screen.findByText(error.message)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  expect(client.getQueryData(['health', 'today'])).toBeUndefined();
});
```

**S5**

```ts
  // The native launch is unguarded, so check status first (D2, f1 u2).
  async openSettings(): Promise<void> {
    assertAvailable(await getSdkStatus().catch(() => SdkAvailabilityStatus.SDK_UNAVAILABLE));
    openHealthConnectSettings();
  }

// module level
function assertAvailable(status: number): void {
  if (status === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
    throw new HealthSourceError('updateRequired');
  }
  if (status !== SdkAvailabilityStatus.SDK_AVAILABLE) throw new HealthSourceError('notInstalled');
}

// in ensureReady()
    assertAvailable(await getSdkStatus());
```

**S6** (`hooks/use-summary.ts`, exported)

```ts
// A failed open reads again, so the screen shows why (f1 u2).
export function settingsAction(repository: HealthRepository, refresh: () => void): { openSettings?(): void } {
  if (!repository.openSettings) return {};
  const open = async () => {
    try {
      await repository.openSettings?.(); // await also accepts a stub that returns nothing
    } catch {
      refresh();
    }
  };
  return { openSettings: () => void open() };
}
```

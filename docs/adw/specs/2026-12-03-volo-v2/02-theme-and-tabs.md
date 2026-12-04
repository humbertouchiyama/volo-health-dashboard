```yaml
unit: u2
intent: volo-v2
depth: D2
packaging: chain A / sub-PR 2
after: [u1]
verify: bash -c 'f=src/shared/ui/__tests__/shell.test.tsx; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; test ! -e "src/app/(tabs)/history.tsx" && CI=1 npx jest "$f" && npx tsc --noEmit'
merge: hold
```

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/ (`Today.dc.html` and `png/Today.png`: tokens and the bottom `<nav>`; `ScoreMap`, `Move`, `Labs` share that bar)

# u2: Dark theme, fonts and the 4-tab shell

## Approved answers

Q1 and Q2 do not change this unit. Q3 (drawn buttons with no action) has no button here: the profile button belongs to u8. Decided in the proposal: dark theme only; v1 screens are retired.

## Problem

The app still has v1's light and dark teal theme, system fonts and a text-only Summary/History bar. Every v2 screen needs the dark palette, Outfit and JetBrains Mono, and the tabs Today, Scores, Activity and Labs.

## Change

- `src/constants/theme.ts`: one dark palette from the design. All v1 `useColors` key names stay. Adds `lineStrong`, `textSoft`, `StatusColors` and `Fonts`.
- Fonts load at runtime with `useFonts` (SDK 58 font docs); the splash screen stays up until they load or fail.
- A custom tab bar draws the design's four icons, labels and the violet bar on the active tab.
- The four tab routes render a titled placeholder. u7, u8, u9, u11 and u12 replace them.
- `history.tsx` is deleted. The v1 components stay unrouted for u3 to delete.
- A `shell-today` scenario (u1's `src/shared/visual/scenario.ts`) and its Maestro flow render the bar.

**Approach:** a custom `tabBar` on `Tabs` from `expo-router/js-tabs`. Rejected: styling the default bar (the 2 px active bar and spacing need overrides anyway) and `native-tabs` (platform look). Fonts use runtime `useFonts`, not the `expo-font` plugin (it needs a new native build), with one family name per weight, never `fontWeight`. Today shows the placeholder, not v1's Summary: u3 deletes that screen and u8 builds the real one.

## Interfaces for later units

- `Fonts`: `extraLight`, `light`, `regular`, `medium`, `semiBold` (Outfit 200 to 600), `mono`, `monoMedium` (JetBrains Mono 400, 500).
- `StatusColors`: `excellent`, `good`, `average`, `marginal`, `poor`.
- `useColors()`: always the dark palette. `Colors.light` and `Colors.dark` are the same object, kept so v1 tests compile.

## Acceptance criteria

`T` is `src/shared/ui/__tests__/shell.test.tsx`.

- **AC 1** (test) At `/`, the bar has exactly four tabs in the order Today, Scores, Activity, Labs, and only Today is selected.
- **AC 2** (test) Pressing Scores, Activity, Labs and then Today each changes the pathname (`/scores`, `/activity`, `/labs`, `/`), moves the selection and shows that screen's header.
- **AC 3** (test) With fonts pending, no tab renders and `hideAsync` is not called. With fonts loaded, and also with a font error, the tabs render and `hideAsync` is called.
- **AC 4** (test) The selected label uses `Fonts.regular` in `#EDEDEF`; an unselected one uses `#8B8D94`. `useColors()` returns `surface` `#0A0A0C` while the system scheme is light.
- **AC 5** `bash -c 'test ! -e "src/app/(tabs)/history.tsx" && ! grep -rn --exclude-dir=__tests__ "useColorScheme" src'`
- **AC 6** Every v1 `useColors` key still exists: `npx tsc --noEmit` and the full `CI=1 npx jest` pass.
- **AC 7** Route files stay thin (each under 40 lines, no `useQuery` or `fetch`).
- **AC 8** `npx expo lint` and `npx expo export --platform android` pass, and block K counts exactly seven Outfit and JetBrains Mono files in the export.

**Declared skip, owner checks on a device:** splash-to-app hand-off, status bar icons, bottom inset on gesture and 3-button navigation, iOS.

## Edge and trap domains (build.md §11)

- **Health data:** none read or changed. No tab shows health data until u7 and u8.
- **Storage:** nothing persisted.
- **Logging:** no `console.` line. A font error is not logged; the app renders with the system font.
- **Date/TZ:** none. The placeholders show no date.
- **Sync/retry:** none. A failed font load is not retried.
- **Permissions config:** `app.json` and `package.json` are not edited (u1 owns the dark interface style, splash and font packages).
- **Layout:** bar bottom padding is `max(22, insets.bottom)`; the placeholder adds `insets.top`.

## Visual scope

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | shell-today | 0,1528,780,160 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/Today.png | baseline | Four tabs Today, Scores, Activity and Labs with line icons on near-black; Today is white with a violet bar above it. |

No `G` row: the whole shell changes, and the `shell-today` state does not exist at `<BASE>`. Content above the bar is a placeholder and out of scope.

## Implementation

Run from the worktree root after profile §4 provisioning. u1 must be on the branch. API facts: https://docs.expo.dev/versions/v58.0.0/sdk/font/ and https://docs.expo.dev/develop/user-interface/fonts.md.

| # | Files | Change | Command / expected |
|---|---|---|---|
| 1 | `package.json` (read) | Confirm u1 installed the font packages. Only if one is missing: `npx expo install @expo-google-fonts/outfit @expo-google-fonts/jetbrains-mono`, and say so in the PR | `grep -c "@expo-google-fonts/" package.json` prints 2 |
| 2 | `src/shared/ui/__tests__/shell.test.tsx` | Create from block A; write it first and see it fail | `CI=1 npx jest src/shared/ui` fails on missing modules or v1 tabs |
| 3 | `src/constants/theme.ts` | Replace `Colors`, `useColors` and the `react-native` import with block B. Keep `Spacing` unchanged | `npx tsc --noEmit` |
| 4 | `src/shared/ui/use-app-fonts.ts` | Create with block C | |
| 5 | `src/shared/ui/tab-icons.tsx`, `src/shared/ui/tab-bar.tsx` | Create with blocks D and E | |
| 6 | `src/shared/ui/tab-placeholder.tsx` | Create with block F | |
| 7 | `src/app/(tabs)/_layout.tsx` | The default export `TabsLayout` returns block G, with `colors` from `useColors()`, `Tabs` from `expo-router/js-tabs` and `TabBar` from `@/shared/ui/tab-bar` | |
| 8 | `src/app/(tabs)/index.tsx`, `scores.tsx`, `activity.tsx`, `labs.tsx` (same folder) | Each is block H with its own function name and title: `Today`, `Scores`, `Activity`, `Labs` | |
| 9 | `src/app/(tabs)/history.tsx`, `src/features/health/components/__tests__/history-screen.test.tsx` | `git rm "src/app/(tabs)/history.tsx"`. In the test, delete the `HistoryRoute` import and change `renderHistory(new FakeSource(), <HistoryRoute />)` to `renderHistory(new FakeSource())` | `CI=1 npx jest src/features/health` passes |
| 10 | `src/app/_layout.tsx` | Block I. Keep the query client, repository provider, u1's scenario hook and all three `Stack.Screen` entries | `wc -l` under 40 |
| 11 | `src/shared/visual/scenario.ts`, `.maestro/visual/shell-today.yaml` | Add `'shell-today': { route: '/', flags: { network: 'online' } }` to `scenarios`; create the flow from block J | `CI=1 npx jest src/shared/visual` passes |
| 12 | none | Gates 1 to 4, then AC 5 | `npx tsc --noEmit`; `npx expo lint`; `CI=1 npx jest`; `npx expo export --platform android --dump-assetmap --output-dir "$PWD/.cache/export"`; block K prints 7; then `rm -rf .cache/export` |
| 13 | none | Visual loop for V1 per profile §23, then the header `verify:` and commit `feat: dark theme, fonts and four-tab shell` | `bash scripts/visual/render.sh shell-today` |

**Block A** (test setup; then one `test` per AC 1 to AC 4, named `AC n ...`)

```tsx
jest.mock('expo-font', () => ({ ...jest.requireActual('expo-font'), useFonts: jest.fn(() => [true, null]) }));
jest.mock('expo-splash-screen', () => ({
  ...jest.requireActual('expo-splash-screen'),
  preventAutoHideAsync: jest.fn(() => Promise.resolve()),
  hideAsync: jest.fn(() => Promise.resolve()),
}));

const routes = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': Today,
  '(tabs)/scores': Scores,
  '(tabs)/activity': Activity,
  '(tabs)/labs': Labs,
};
// renderRouter and screen come from 'expo-router/testing-library'; route modules from '@/app/...'.
const app = await renderRouter(routes, { initialUrl: '/' });
await fireEvent.press(screen.getByRole('tab', { name: 'Scores' }));
expect(app.getPathname()).toBe('/scores');
expect(screen.getByRole('tab', { name: 'Scores' })).toBeSelected();
expect(screen.getByRole('header', { name: 'Scores' })).toBeOnTheScreen();
// AC 3: jest.mocked(useFonts).mockReturnValue([false, null]) / [false, new Error('font')]
// AC 4: jest.spyOn(require('react-native'), 'useColorScheme').mockReturnValue('light'); renderHook(useColors)
```

The test must not import or mock anything under `features/` or the health library (u3 moves it; rule 1).

**Block B**

```ts
// Tokens from the v2 design snapshot (u2 spec).
const palette = {
  surface: '#0A0A0C', surface2: '#16171A', fg: '#EDEDEF', muted: '#8B8D94',
  line: '#1F2024', lineStrong: '#2A2B30', textSoft: '#C9CACF',
  accent: '#A99EFF', accentInk: '#0A0A0C', accentSoft: '#1A182D', accentLight: '#7B6CF6',
  warn: '#F5B661', crit: '#FF8A73', critSoft: '#3A2A27',
} as const;

export const Colors = { light: palette, dark: palette } as const;

export function useColors() {
  return Colors.dark;
}

export const StatusColors = {
  excellent: '#3DBE7A', good: '#C8EB8A', average: '#E4E4E7', marginal: '#F5B661', poor: '#FF8A73',
} as const;

export const Fonts = {
  extraLight: 'Outfit_200ExtraLight', light: 'Outfit_300Light', regular: 'Outfit_400Regular',
  medium: 'Outfit_500Medium', semiBold: 'Outfit_600SemiBold',
  mono: 'JetBrainsMono_400Regular', monoMedium: 'JetBrainsMono_500Medium',
} as const;
```

**Block C** (`use-app-fonts.ts`). Import `useFonts` from `expo-font`, `* as SplashScreen` from `expo-splash-screen`, and each face from its weight subpath, so unused weights are not bundled: `@expo-google-fonts/outfit/{200ExtraLight,300Light,400Regular,500Medium,600SemiBold}` and `@expo-google-fonts/jetbrains-mono/{400Regular,500Medium}`.

```ts
void SplashScreen.preventAutoHideAsync();

export function useAppFonts(): boolean {
  const [loaded, error] = useFonts({
    Outfit_200ExtraLight, Outfit_300Light, Outfit_400Regular, Outfit_500Medium, Outfit_600SemiBold,
    JetBrainsMono_400Regular, JetBrainsMono_500Medium,
  });
  const ready = loaded || error !== null;
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  return ready;
}
```

**Block D** (`tab-icons.tsx`). Export `TabIcons: Record<string, (color: string) => ReactNode>` keyed by route name. Each is a `react-native-svg` `Svg` 22x22, `viewBox="0 0 24 24"`, `fill="none"`, `stroke={color}`, `strokeWidth={1.5}`:

| key | shapes (from `Today.dc.html`) |
|---|---|
| `index` | circles at 12,12 with r 9, r 5, and r 1.5 filled with `color` |
| `scores` | paths `M12 3 20 8v8l-8 5-8-5V8Z` and `M12 8l4 2.5v3L12 16l-4-2.5v-3Z`; round join |
| `activity` | path `M3 12h4l2-6 4 12 2-6h6`; round cap and join |
| `labs` | paths `M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3` and `M7.5 15h9`; round cap |

**Block E** (`tab-bar.tsx`; props type `BottomTabBarProps` from `expo-router/js-tabs`)

```tsx
export function TabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const colors = useColors();
  return (
    <View accessibilityRole="tablist" style={[styles.bar, { backgroundColor: colors.surface, borderTopColor: colors.line, paddingBottom: Math.max(22, insets.bottom) }]}>
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const title = descriptors[route.key].options.title ?? route.name;
        const color = focused ? colors.fg : colors.muted;
        const onPress = () => {
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        };
        return (
          <Pressable key={route.key} accessibilityRole="tab" accessibilityLabel={title} accessibilityState={{ selected: focused }} onPress={onPress} style={styles.item}>
            {focused && <View style={[styles.marker, { backgroundColor: colors.accent }]} />}
            {TabIcons[route.name]?.(color)}
            <Text style={[styles.label, { color }]}>{title}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// Sizes from the design nav: 80 dp tall with the 22 dp bottom padding (u2 spec).
const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: 1, paddingHorizontal: 8 },
  item: { flex: 1, alignItems: 'center', gap: 5, paddingTop: 10, paddingBottom: 6 },
  marker: { position: 'absolute', top: 0, left: 0, right: 0, height: 2 },
  label: { fontFamily: Fonts.regular, fontSize: 11, lineHeight: 14 },
});
```

**Block F** (`tab-placeholder.tsx`). Export `TabPlaceholder({ title }: { title: string })`: a `flex: 1` view with `backgroundColor: colors.surface`, `paddingTop: insets.top + 14` (`useSafeAreaInsets` from `react-native-safe-area-context`) and `paddingHorizontal: 20`, holding one `Text` with `accessibilityRole="header"`, `colors.fg`, `Fonts.light`, size 26.

**Block G** (`(tabs)/_layout.tsx`): `<Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.surface } }}>` holding one `Tabs.Screen` per route, in this order, with `options.title`: `index` Today, `scores` Scores, `activity` Activity, `labs` Labs.

**Block H** (each tab route): `export default function Today() { return <TabPlaceholder title="Today" />; }`

**Block I** (changes to `src/app/_layout.tsx`)

- Remove the `useColorScheme` and `DefaultTheme` imports; import `useAppFonts` from `@/shared/ui/use-app-fonts`.
- In `RootLayout`, before the `return`: `const colors = useColors();`, `const fontsReady = useAppFonts();`, `if (!fontsReady) return null;`.
- Theme value: `{ ...DarkTheme, colors: { ...DarkTheme.colors, background: colors.surface, card: colors.surface, text: colors.fg, border: colors.line, primary: colors.accent } }`.
- At the top of `RootLayout`, above the early return, keep u1's hook call (`const scenario = useActiveScenario();`), and render `<StatusBar style="light" hidden={scenario !== null} />`.
- Keep the `Stack.Screen` entries `(tabs)`, `detail/[metric]` and `visual/[state]`.

**Block J** (`.maestro/visual/shell-today.yaml`)

```yaml
appId: dev.practice.healthdashboard
---
- stopApp
- clearState
- openLink: healthdashboard://visual/shell-today
- extendedWaitUntil:
    visible: "Scores"
    timeout: 180000
- assertVisible: "Labs"
- waitForAnimationToEnd
```

**Block K** (font count, run before deleting the export)

```bash
node -e 'const m=require(process.argv[1]);const n=Object.values(m).filter(a=>a.type==="ttf"&&/^(Outfit|JetBrainsMono)_/.test(a.name)).length;console.log(n);process.exit(n===7?0:1)' "$PWD/.cache/export/assetmap.json"
```

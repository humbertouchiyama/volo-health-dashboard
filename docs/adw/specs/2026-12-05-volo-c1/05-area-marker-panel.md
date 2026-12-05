---
unit: u5
intent: volo-c1
depth: D2
packaging: chain A / sub-PR 4
after: [u4, u2]
verify: bash -c 'd=src/features/scores/components/__tests__; f=$d/marker-panel.test.tsx; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; for p in "u5 AC 1 :$f" "u5 AC 2 :$f" "u5 AC 3 :$f" "u5 AC 4 :$f" "u5 AC 5 :$f" "u5 AC 6 :$f" "u5 AC 7 :$f" "u5 AC 8 :$f" "u5 AC 9 :$f" "u5 AC 10 :src/shared/visual/__tests__/scenario.test.ts" "u5 AC 11 :$d/area-screen.test.tsx"; do grep -q "${p%%:*}" "${p#*:}" || { echo "VERIFY missing test ${p%%:*}"; exit 1; }; done; CI=1 npx jest src/features/scores src/shared/visual && npx tsc --noEmit'
base: adw/volo-v2-f1
merge: hold
---

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-c1/ (`Area.dc.html` panel; stubs `AreaLungMarker`, `AreaHeartMarker`; `LabsFocus` with `Labs.dc.html` `focus` for the render state)

# u5: Area driver bottom panel with "See in Labs" (item 7, consumer)

## Problem

On Area detail, tapping a driver (Hemoglobin, hs-CRP) runs `router.dismissTo('/labs')` (`area-screen.tsx` `openLabs`, read at `origin/adw/volo-v2-f1` 66a823e). The Area screen is removed, the Labs tab opens at its top with the marker out of view, and there is no way back. `DriverBars` takes `onPress()` with no argument, so the tapped driver is lost.

## Change

A bottom panel on the same Area screen. u4 (spec 04) supplies the nine added markers, `src/shared/labs/marker-view.ts` (`findMarker`, `markerSummary`, `MarkerSummary`, `OPTIMAL_BAND`, `labsFocusHref`) and the route `/labs-focus` (params `marker`, a `Marker.id`, and `from`, an `AreaId`). If u4's merged code differs from these names, the merged code wins.

### Panel content, top to bottom (`Area.dc.html`, `sc-if sheetOpen`)

| Part | With a matching marker | Without one |
|---|---|---|
| grabber, driver name, Close (44x44 X) | shown | shown |
| value and unit | marker's latest value; green when in range, else `crit` | driver's value and unit, `fg` |
| range bar, `OPTIMAL {range} · {FLAG}`, change (`+0.1 VS AUG`, `NO CHANGE`, `FIRST TEST`) | shown | omitted |
| description | the marker's description | omitted |
| effect | `Raises your {Area} score by {N} points.` or `Lowers …`; `1 point` singular; negative points lower, as the driver row label does | same |
| `See in Labs` button | shown | omitted |

A match is `findMarker(report.markers, driver.marker)` (exact name). Only a real API can send an unmatched driver; after u4 every fixture driver matches.

Sizes and colors from the artboard: scrim `rgba(0,0,0,0.6)` over the whole screen; panel pinned to the bottom, background `#141418`, 1 px top border `lineStrong`, top radius 16, padding 8 / 20, bottom `max(28, insets.bottom)`. Grabber 36x4 `#3A3B40`, 8 below. Name 20/25 regular. Value 44/55 extra light, tabular; unit mono 11 muted, baseline aligned, gap 8. Bar 10 high, 10 above: 1 px `lineStrong` track, 3 px optimal band `OPTIMAL_BAND`, 2 px mark. Legend mono 11/14.5 muted, 8 above, flag in the value color. Description 14/21 `textSoft`, 14 above. Effect 13/19.5 muted, 6 above. Button 44 high, 16 above, radius 6, border `lineStrong`, label 14 `fg`.

### Behaviour

- Tapping a driver row opens the panel for it. The rows become `button`s (the design's `aria-haspopup="dialog"`); their labels do not change.
- Close, the scrim, and Android hardware back close the panel. The Area screen keeps its scroll position.
- `See in Labs` calls `router.push(labsFocusHref(marker.id, area.id))`; u4 builds the back header from `from`. The panel stays open underneath, so back returns to it.
- The scrim covers the chips, so they cannot be tapped while the panel is open. An area id change while open (route param) closes the panel.

## Approaches and decisions

| Panel host | Trade-off | Verdict |
|---|---|---|
| In-screen overlay in `AreaScreen` | handles Android back itself; no new dependency | **chosen** |
| React Native `Modal` | free back handling, but stays above the pushed Labs view | rejected (⚠) |
| Transparent-modal route | free history, but a second route and a page in all but looks; the owner chose a panel | rejected |

- Open state is local to `AreaScreen`. Render flows reach the panel with `tapOn` on the driver row, as `manage-android.yaml:9` and `activity-no-sleep.yaml:9` already tap; this replaces the proposal's ⚠ "flows tap nothing", which is false at the base. No route param, so `src/app/area/[id].tsx` is untouched.
- **Hardware back is registered through `useFocusEffect`, only while the panel is mounted.** Area stays mounted under the focused Labs view with the panel open; a plain effect would swallow that view's back press. `app.json` has `predictiveBackGestureEnabled: false`, so `BackHandler` receives it.
- While open, the content behind is hidden from accessibility (`accessibilityElementsHidden`, `importantForAccessibility="no-hide-descendants"`); the panel sets `accessibilityViewIsModal`.
- No slide animation, swipe to dismiss or focus trap beyond the above: the design draws none. No new dependency.
- The panel scrolls inside a `maxHeight: '85%'`, so a large font cannot push `See in Labs` off screen.
- Panel copy follows the approved design: marker description plus the effect sentence (⚠). It adds no health claim, so u2's demo gate is unaffected and stays as merged.

## Acceptance criteria

- **AC 1** On Lung, pressing the Hemoglobin row shows a panel with `Hemoglobin`, `15.1`, `g/dL`, `OPTIMAL 13.5–17.5 · IN RANGE`, `+0.1 VS AUG`, `The protein in red blood cells that carries oxygen.`, `Raises your Lung score by 8 points.` and `See in Labs`. No navigation call is made.
- **AC 2** On Heart, ApoB shows `98`, `OPTIMAL <80 · HIGH` in `crit`, `+3 VS AUG` and `Lowers your Heart score by 6 points.`
- **AC 3** Close, the scrim and Android hardware back each remove the panel; the back handler returns `true`, makes no router call, and its subscription is removed on close and on blur.
- **AC 4** On Lung/Hemoglobin, `See in Labs` calls `router.push` (never `dismissTo`) with `{ pathname: '/labs-focus', params: { marker: 'hemoglobin', from: 'lung' } }`, and the panel is still shown.
- **AC 5** An area id change while open closes the panel: hs-CRP open on Lung, rerendered as Heart (which also has hs-CRP) shows none, and back on Lung it stays closed. While open, the chips are hidden from accessibility.
- **AC 6** A report whose driver has no matching marker shows name, value, unit and effect, with no `OPTIMAL`, no change, no description and no `See in Labs`.
- **AC 7** In pinned `America/Los_Angeles`, with the four tests drawn on `2026-02-01`, `2026-05-01`, `2026-08-01` and `2026-11-01`, the Hemoglobin panel reads `+0.1 VS AUG`.
- **AC 8** Every driver of every `FIXTURE` area opens a panel with a range line and `See in Labs`.
- **AC 9** Points of `1` and `-1` read `point`. With a single test the change reads `FIRST TEST` and nothing shows `NaN`.
- **AC 10** The scenarios `area-marker`, `area-marker-out` and `labs-focus` resolve online to `/area/lung`, `/area/heart` and `/labs-focus` for `hemoglobin` from `lung`; each has a flow in `.maestro/visual/`, and the two panel flows tap Hemoglobin and ApoB.
- **AC 11** Driver rows are `button`s; `WHAT MOVES IT` links still call `dismissTo('/activity')`; with no panel the Area screen looks as before.

Partial gate: renders and Jest cannot show touch, real back history, hardware back on a device, or anything below the first viewport. The owner checks on the phone: open, close three ways, See in Labs, back twice.

## Visual scope

The design `png/` folder is empty, so the three PNGs named below do not exist yet; the artboard sources are the target. Crops were measured by laying out the artboard markup at 390x844 with the app's fonts.

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | area-marker | 0,1063,780,625 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-c1/png/AreaLungMarker.png | baseline | A bottom panel shows Hemoglobin 15.1 in green, its range line, +0.1 VS AUG, two sentences and See in Labs |
| V2 | area-marker | 0,0,780,300 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-c1/png/AreaLungMarker.png | baseline | The Lung header and area chips behind the panel are dimmed |
| V3 | area-marker-out | 0,1021,780,667 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-c1/png/AreaHeartMarker.png | baseline | The panel shows ApoB 98 in red, marked HIGH, with its mark right of the green band, and See in Labs |
| V4 | area-marker-out | 0,0,780,300 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-c1/png/AreaHeartMarker.png | baseline | The Heart header and area chips behind the panel are dimmed |
| V5 | labs-focus | 0,0,780,110 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-c1/png/LabsFocus.png | baseline | A back arrow and LUNG / LABS head the screen, with no Labs title |
| V6 | labs-focus | 0,110,780,1418 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-c1/png/LabsFocus.png | baseline | The row before Hemoglobin leads the list, Hemoglobin is highlighted and open, and there is no draw selector or filters |
| V7 | labs-focus | 0,1528,780,160 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-c1/png/LabsFocus.png | baseline | The tab bar is shown with Labs selected |
| G1 | area | 0,0,780,1688 | base | baseline | The Area screen with no driver chosen is unchanged |

Renders need the debug APK installed on `Pixel_8` (exit 4 otherwise; the profile §4 build exception covers volo-v2 only).

## Implementation

Run in the unit worktree, on a base holding u2 and u4, after `npm ci`. Before any code edit: `bash scripts/visual/render.sh area` and keep `.cache/visual/area.png` as §23 Guard capture says. Read u4's `marker-view.ts`, `src/app/labs-focus.tsx` and its tests, u2's `use-scores.ts`, and the SDK 58 docs for `useFocusEffect` (AGENTS.md). Tests first (rows 1 to 3), red run (row 4), then the code. Each AC's test title starts `u5 AC <n> ` (`verify:` greps it).

| # | File | Exact change or command |
|---|---|---|
| 1 | `src/features/scores/components/__tests__/marker-panel.test.tsx` (new) | First line `/** @jest-environment ./jest/time-zone-environment.js */`. Render `AreaScreen` with the providers `area-screen.test.tsx` uses after u2 (query client, labs repository, `HealthRepositoryProvider` with `FakeSource`). Mock `expo-router` with `router.push` and `useFocusEffect: jest.fn((effect) => useEffect(effect, [effect]))` (require `useEffect` inside the factory). `jest.spyOn(BackHandler, 'addEventListener')` returning `{ remove: jest.fn() }`; call the captured handler inside `act`. Tests for AC 1 to 9; AC 7 in a `describe` with `beforeAll(() => setTimeZone('America/Los_Angeles'))` and `afterAll(() => setTimeZone(undefined))`, declared as `healthkit-mapper.test.ts` does; blur in AC 3 by capturing the `useFocusEffect` cleanup with `mockImplementation`. AC 6 report: `FIXTURE` with `markers` filtered to drop `Hemoglobin`. Query hidden background content with `{ includeHiddenElements: true }`. |
| 2 | `src/features/scores/components/__tests__/area-screen.test.tsx` | Add `push` and `useFocusEffect` to the mock. Replace the driver half of `AC 6 a driver goes to Labs…` with test `u5 AC 11`: driver rows are `button`s, pressing ALT shows `See in Labs`, neither `dismissTo` nor `push` is called; keep the action assertion. |
| 3 | `src/shared/visual/__tests__/scenario.test.ts` | Add `u5 AC 10`: `toEqual` for the three scenarios of row 9 (title `u5 AC 10 …`), a `tapOn` match for `Hemoglobin` and `ApoB` in the panel flows, and `fs.existsSync` of each `.maestro/visual/<state>.yaml` from `process.cwd()`. |
| 4 | red run | `CI=1 npx jest src/features/scores src/shared/visual` fails on the new tests. |
| 5 | `src/features/scores/hooks/use-scores.ts` | Each `AreaView.drivers` item keeps `name`, `value`, `points` and gains `reading: string` (the driver's number), `unit: string` and `marker: MarkerSummary \| null`. In `toView`: `const found = findMarker(report.markers, marker)`; `marker: found ? markerSummary(found, tests) : null` (latest draw by default). Do not import from `features/labs`. Keep u2's demo gate. |
| 6 | `src/features/scores/components/marker-panel.tsx` (new) | `MarkerPanel({ driver, areaName, onClose, onSeeInLabs })`: content, sizes and accessibility as above. Scrim `Pressable` labelled `Close marker details`; X labelled `Close`; name has role `header`; `See in Labs` role `button`, rendered only when `driver.marker`. Back handling: `useFocusEffect(useCallback(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; }); return () => sub.remove(); }, [onClose]))`, comment `// Focus-scoped: the pushed Labs view keeps its own back (spec volo-c1/05).` |
| 7 | `src/features/scores/components/area-charts.tsx` | `DriverBars` `onPress(name: string): void`; `onPress={() => onPress(name)}`; `accessibilityRole="button"`; comment `// One button per driver; …`. |
| 8 | `src/features/scores/components/area-screen.tsx` | Delete `openLabs`. `const [open, setOpen] = useState<{ area: string; driver: string } \| null>(null)`; `if (open && open.area !== id) setOpen(null);` during render; `selected = area?.drivers.find((d) => d.name === open?.driver)`. Wrap bar, chips and detail in a `flex: 1` View carrying the accessibility hiding; render `MarkerPanel` as its sibling when `selected`. `onClose` is a stable `useCallback`. `AreaDetail` takes `onDriver={(driver) => setOpen({ area: area.id, driver })}`. `onSeeInLabs` is `router.push(labsFocusHref(selected.marker.id, area.id))`; it leaves `open` as is. |
| 9 | `src/shared/visual/scenario.ts` | Add `'area-marker': { route: '/area/lung', flags: { network: 'online' } }`; `'area-marker-out'` the same with `/area/heart`; `'labs-focus': { route: labsFocusHref('hemoglobin', 'lung'), flags: { network: 'online' } }`. |
| 10 | `.maestro/visual/area-marker.yaml`, `area-marker-out.yaml`, `labs-focus.yaml` (new) | Copy `area.yaml`; set the `openLink` state to the file stem. Panel flows: after the existing wait add `- tapOn: "Hemoglobin, .*"` (out: `"ApoB, .*"`), then `extendedWaitUntil` visible `See in Labs` (timeout 30000), `waitForAnimationToEnd`. `labs-focus`: wait for `LUNG / LABS`, no tap. |
| 11 | gates | The `verify:` command, then `npx tsc --noEmit`, `npx expo lint`, `CI=1 npx jest`, `npx expo export --platform android --output-dir "$PWD/.cache/export"`, delete `.cache/export`. |
| 12 | visual | `bash scripts/visual/render.sh area area-marker area-marker-out labs-focus`, then profile §23 Compare and /adw:build §3.2a. A V5 to V7 difference caused by u4's layout is fixed in u4's files and reported (the artboard puts the anchor row 22 below the header; unscrolled list: spec 04 Declared gaps). |
| 13 | time zones | After the new tests are green, run unit u1's multi-zone loop (below) on this branch; it must exit 0 with no skipped test. |

```bash
bash -c 'for z in UTC Asia/Tokyo Europe/Berlin America/Los_Angeles America/Santiago America/Sao_Paulo Pacific/Auckland; do out=$(CI=1 TZ=$z npx jest 2>&1) || { echo "$out" | tail -60; exit 1; }; if echo "$out" | grep -Eq "^Tests:.*skipped"; then echo "SKIPPED in $z"; exit 1; fi; done'
```

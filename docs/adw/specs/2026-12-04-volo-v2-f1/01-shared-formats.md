```yaml
unit: u1
intent: volo-v2-f1
depth: D2
packaging: chain A / sub-PR 1
after: []
verify: bash -c 'f=src/shared/ui/__tests__/format.test.ts; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; TZ=America/Sao_Paulo CI=1 npx jest src/shared src/features && ! grep -rnE "▲|▼|— 0" src --include="*.ts" --include="*.tsx" --exclude-dir=__tests__ && npx tsc --noEmit'
merge: hold
```

# Shared US dates, times and +/− change values

## Owner answers

None of Q1..Q7 touches this unit.

## Problem

v2 writes dates day-first, times in 24 hours and changes as arrows. The v3 review asks for US formats (CHANGES.md A1) and signed changes (A2). Re-checked on main:

- `src/shared/health/local-date.ts:25-27` returns `26 Nov`.
- `src/shared/ui/format.ts:12-14` returns `07:40`.
- `src/shared/scores/score-status.ts:28-30` returns `▲ 4`, `▼ 11`, `— 0`; `use-labs.ts:83` builds its own arrows.
- Trap: `use-labs.ts:77`, `area-screen.tsx:98`, `area-charts.tsx:156` and `use-bio-age.ts:25` take the month as `formatDayMonth(x).split(' ')[1]`. In US order that is the day.
- Two flows wait for old date text: `.maestro/visual/today.yaml:11` (`Thu 3 Dec`) and `.maestro/visual/activity-denied.yaml:10` (`26 NOV`).

Designs (in `/Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/`): `Today`, `ScoreMap`, `Area`, `Labs`, `StateOffline`, `StateHealth`, `Move` (sleep axis `10:48 PM`).

## Approaches

1. **Chosen:** keep the shared helpers, change their output, and add a month helper, a weekday-date helper, a wall-time helper and one signed-change helper. Every screen that already calls them follows with no edit.
2. `Intl` / `toLocale*`: rejected. Output depends on the phone's locale and JS engine; the design fixes one format.
3. Reformat at each screen: rejected. It repeats the split trap and lets screens drift.

## The change

| Helper | File | Output |
|---|---|---|
| `formatDayMonth(date)` | local-date.ts | `Nov 18` |
| `monthShort(date)` (new) | local-date.ts | `Nov` |
| `formatWeekdayDate(date)` (new) | local-date.ts | `Thu, Dec 3` |
| `wallTime('HH:mm')` (new) | ui/format.ts | `8:00 AM`; `00:05` is `12:05 AM`, `12:00` is `12:00 PM` |
| `clockTime(instant)` | ui/format.ts | local wall time through `wallTime` |
| `signedChange(n)` (new) | ui/format.ts | `+4`, `−11` (U+2212), `±0` |

The space before `AM`/`PM` is a plain U+0020. `hoursMinutes` (a duration) is unchanged.

Callers:

- `scoreChange` labels come from `signedChange`; its `change` and `color` do not change.
- Labs marker change reads `+8 VS AUG`, `−0.02 VS AUG`; `NO CHANGE` and `FIRST TEST` stay, as in `Labs.dc.html`.
- `NO CHANGE SINCE AUG` on Today and Area stays, as in the designs.
- Labs next draw reads `NEXT DRAW · TUE, JAN 12 · 8:00 AM`. The artboard says `MON`, but the fixture date 2027-01-12 is a Tuesday: the app keeps the computed weekday.
- Today date line reads `Thu, Dec 3 · Test of Nov 18` (uppercased by style). A save from an earlier day reads `Dec 2, 7:40 AM`.
- Blocked view, Today legend, Scores subtitle and Activity sleep axis follow from the helpers with no edit.

Not in this unit: banner and other copy, fixture strings that hold dates (u2), "aging" spelling (u5), ™ (u2, u3, u6), layout changes on the v3 artboards.

## Acceptance criteria

- AC 1: `formatDayMonth('2026-12-01')` is `Dec 1`, `monthShort` of it is `Dec`, `formatWeekdayDate('2026-12-03')` is `Thu, Dec 3`. Invalid input still throws.
- AC 2: `clockTime` and `wallTime` print 12-hour time with no leading zero on the hour, including both 12 o'clock cases.
- AC 3: changes of 4, −11 and 0 read `+4`, `−11`, `±0` with the same colors as before. No `▲`, `▼` or `— 0` is left in production source.
- AC 4: month labels on Labs (draws, chart points, change text), Area (delta line, history chart) and VOLO Age (pace) read `FEB`, `MAY`, `AUG`, `NOV`, never a day number.
- AC 5: Today shows `Thu, Dec 3 · Test of Nov 18`, legend `NOV 18` / `AUG 12`, `AS OF 7:40 AM`, and saved times `7:40 AM` (today) or `Dec 2, 7:40 AM` (earlier).
- AC 6: Labs shows the next-draw line above, and saved copies read `at 7:40 AM` or `on Dec 2`.
- AC 7: Scores subtitle ends `· NOV 18`; the blocked view reads `Weekly plan paused · last data NOV 26`; the fake night's sleep axis is `10:48 PM`, `2:24 AM`, `6:00 AM`.
- AC 8: the `today` and `activity-denied` flows wait for the new text and render.
- AC 9: date-only values (`YYYY-MM-DD`) and zoneless wall times (`nextDraw.at`, split in `use-labs.ts`) format from their parts, with no day or hour shift. Instants, and the today or earlier-day split (`toLocalDate`), use device-local time. Tested under `TZ=America/Sao_Paulo`.

## Visual scope

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | today | 40,147,520,36 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Today.png@40,148,520,36 | baseline | The date line reads THU, DEC 3 and TEST OF NOV 18 |
| V2 | today | 60,1204,560,36 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Today.png@60,1206,560,36 | baseline | The selected area change reads minus 11 SINCE AUG with no arrow |
| V3 | today | 150,1279,290,40 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Today.png@82,1282,290,40 | baseline | The legend dates read NOV 18 and AUG 12 |
| V4 | scores | 36,129,520,36 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ScoreMap.png@36,128,520,36 | baseline | The subtitle ends with NOV 18 |
| V5 | scores | 650,385,100,930 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ScoreMap.png | baseline | Row changes read with plus, minus or plus-minus signs |
| V6 | area | 530,388,220,34 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Area.png@530,484,220,34 | baseline | The change reads minus 11 SINCE AUG with no arrow |
| V7 | labs | 550,711,200,34 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Labs.png@550,712,200,34 | baseline | The ALT change reads plus 8 VS AUG |
| V8 | today-offline | 36,771,640,32 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StateOffline.png@36,796,640,32 | baseline | The three activity values read AS OF 7:40 AM |
| V9 | activity-denied | 36,588,520,34 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StateHealth.png@36,632,520,34 | baseline | The paused line ends with last data NOV 26 |
| G1 | today | 36,196,720,185 | base | baseline | The greeting and headline are unchanged |
| G2 | scores | 36,385,300,930 | base | baseline | Area names and statuses are unchanged |
| G3 | area | 36,250,300,175 | base | baseline | The status line and large score are unchanged |
| G4 | labs | 36,712,320,34 | base | baseline | The ALT optimal range and flag are unchanged |
| G5 | today-offline | 36,660,640,100 | base | baseline | The activity labels and values are unchanged |
| G6 | activity-denied | 36,460,720,110 | base | baseline | The what still works block is unchanged |
| G7 | bio-age | 36,955,710,36 | base | baseline | The pace chart months still read FEB, MAY, AUG, NOV |

The sleep axis and the Area history months are not covered by a render row; tests cover them.

## Implementation

Paths are relative to the worktree root. Steps run in order; tests go red before the code.

| # | Files | Exact change or command |
|---|---|---|
| 1 | — | `npm ci`, then, before any edit, the guard capture: `bash scripts/visual/render.sh today scores area labs today-offline activity-denied bio-age` and copy the images as profile §23 Guard capture says. |
| 2 | `src/shared/health/__tests__/local-date.test.ts`, new `src/shared/ui/__tests__/format.test.ts` | local-date: expect `['Nov 30','Dec 1']`; add `monthShort` and `formatWeekdayDate` cases (AC 1). format: `wallTime` on `00:05`, `08:00`, `12:00`, `23:59` gives `12:05 AM`, `8:00 AM`, `12:00 PM`, `11:59 PM`; `clockTime` of a locally built 07:40 `Date` ISO string gives `7:40 AM`; `[4,-11,0].map(signedChange)` gives `+4`, `−11`, `±0`. AC 9, run only when `process.env.TZ` is `America/Sao_Paulo` (else `test.skip`): `clockTime('2026-12-03T10:40:00Z')` is `7:40 AM`; in local-date, `formatDayMonth('2026-12-01')` stays `Dec 1`. |
| 3 | `src/shared/scores/__tests__/score-status.test.ts` | Line 5 expects `['+4','−11','±0']`. |
| 4 | `src/features/today/components/__tests__/today-screen.test.tsx` | `Thu 3 Dec · Test of 18 Nov` to `Thu, Dec 3 · Test of Nov 18`; `18 NOV` / `12 AUG` to `NOV 18` / `AUG 12` (also the `queryByText`); `▼ 11` to `−11`, `▲ 4` to `+4`; `07:40` to `7:40 AM`; `2 Dec 07:40` to `Dec 2, 7:40 AM`. Leave `REASON` and other fixture copy. AC 9, same TZ condition: `savedTime('2026-12-03T02:30:00Z', '2026-12-03')` (from `../format`) is `Dec 2, 11:30 PM`. The Labs heading case in step 6 covers the zoneless wall time. |
| 5 | `src/features/scores/components/__tests__/scores-screen.test.tsx`, `area-screen.test.tsx` | scores: `▼ 11` to `−11`, `▲ 3` to `+3`, `— 0` to `±0`; `· 18 NOV` to `· NOV 18`; `· 1 NOV` to `· NOV 1`; the no-delta query becomes `queryByText(/^[+−±]\d+$/)`. area: arrows to signs. Its existing history-month assertions (`area-screen.test.tsx:84-86` and `:229`) cover AC 4 for the chart; add none. |
| 6 | `src/features/labs/components/__tests__/labs-screen.test.tsx` | `▲ 8 VS` to `+8 VS`; `▼ 0.02 VS AUG` to `−0.02 VS AUG`; `NEXT DRAW · TUE 12 JAN · 08:00` to `NEXT DRAW · TUE, JAN 12 · 8:00 AM`; `at 07:40` to `at 7:40 AM`; `on 2 Dec` to `on Dec 2`. |
| 7 | `src/shared/health-blocked/__tests__/blocked-view.test.tsx`, `src/features/activity/components/__tests__/activity-screen.test.tsx` | `last data 26 NOV` to `last data NOV 26`. Sleep axis strings, including the tree check: `22:48` to `10:48 PM`, `02:24` to `2:24 AM`, `06:00` to `6:00 AM`; DST table `01:54` to `1:54 AM`, `02:24` to `2:24 AM`. Workout and night input times stay. |
| 8 | — | `TZ=America/Sao_Paulo CI=1 npx jest src/shared src/features`; expect failures only from steps 2 to 7. The existing VOLO Age month test needs no edit. |
| 9 | `src/shared/health/local-date.ts` | Add `export function monthShort(date: string)` returning `MONTHS[parseLocalDate(date)[1]]`; `formatDayMonth` returns `` `${monthShort(date)} ${parseLocalDate(date)[2]}` ``; add `export const formatWeekdayDate = (date: string) => `` `${weekday(date)}, ${formatDayMonth(date)}` ``. |
| 10 | `src/shared/ui/format.ts` | Add `wallTime(time: string)`: split on `:`, hour `Number(h) % 12 \|\| 12`, minutes as given, suffix `AM` below 12 else `PM`. `clockTime` returns `` wallTime(`${date.getHours()}:${pad(date.getMinutes())}`) ``. Add `signedChange(n: number)`: `+n` if positive, `−` plus `Math.abs(n)` if negative, else `±0`. |
| 11 | `src/shared/scores/score-status.ts` | In `scoreChange`, each `label` is `signedChange(change)`, imported from `@/shared/ui/format`. |
| 12 | `src/features/today/components/format.ts` | `introDate` uses `formatWeekdayDate(today)`; drop the unused `weekday` import. `savedTime` earlier-day branch returns `` `${formatDayMonth(day)}, ${clockTime(instant)}` ``. |
| 13 | `src/features/labs/hooks/use-labs.ts` | `monthOf` is `monthShort(date).toUpperCase()`. `changeText` returns `` `${signedChange(diff)} VS ${months[draw - 1]}` `` after the unchanged zero check. Heading: `` `NEXT DRAW · ${formatWeekdayDate(nextDate).toUpperCase()} · ${wallTime(nextTime)}` ``. Fix imports (`formatDayMonth` stays for the saved label; `weekday` goes). |
| 14 | `src/features/scores/components/area-screen.tsx`, `area-charts.tsx`, `src/features/bio-age/hooks/use-bio-age.ts` | Replace each `formatDayMonth(x).split(' ')[1].toUpperCase()` with `monthShort(x).toUpperCase()` and swap the import. |
| 15 | `.maestro/visual/today.yaml`, `.maestro/visual/activity-denied.yaml` | today line 11: `visible: "Thu, Dec 3.*\|THU, DEC 3.*"` (write a bare pipe in the YAML). activity-denied line 10: `visible: "Weekly plan paused · last data NOV 26"`. |
| 16 | — | Gates: `npx tsc --noEmit`; `npx expo lint`; `CI=1 npx jest`; `npx expo export --platform android --output-dir "$PWD/.cache/export"` then delete `.cache/export`; the `verify:` command above; `! grep -rn "split(' ')\[1\]" src/features`. |
| 17 | all of the above | `git add src .maestro && git commit -m "feat(formats): US dates, 12-hour times and signed changes"` with the run's attribution lines. |
| 18 | — | Visual verify per the table: the same `render.sh` call as step 1, then compare. |

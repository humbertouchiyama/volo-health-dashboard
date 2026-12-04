```yaml
unit: u2
intent: volo-v2-f1
depth: D1
packaging: chain A / sub-PR 2
after: [u1]
verify: bash -c 'CI=1 npx jest src/shared/labs src/shared/visual src/features && ! grep -n "™\|12 Jan" src/shared/labs/fixtures.ts && npx tsc --noEmit'
merge: hold
```

# u2: v3 copy and biomarker descriptions in the fake API, new button violet

## Owner answers
- **Q5**: the "Zone 2 minutes rose 40%" line is demo data only. This unit stores it in the fake API. u9
  shows it only with the fake health source; real devices show its neutral line. u2 renders neither.

Designs, in `/Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/`: `Today`, `ScoreMap`, `Area`,
`BioAge`, `Labs`, `Connect`, `StateHealth` `.dc.html` (CHANGES.md A3 to A7, A9, B2).

## Problem and evidence (current state)
All paths under `src/`.
- `shared/labs/fixtures.ts` holds v2 copy: next draw `:19`, area actions `:30,39,59-60,72,96,108`,
  movers `:130-131`, coaching `:133`, notes `:135,137,139`. `™` at `:137,139`; "12 Jan" at `:133,139`.
- No biomarker description exists: `shared/labs/types.ts:29-39`, `api-client.ts:132-147`.
- No first-insight text exists: `types.ts:69-77`.
- `constants/theme.ts:5` has `accentLight: '#7B6CF6'`; the v3 buttons are `#6A5AE0`. The same token fills
  the Today radar (`features/today/components/score-map.tsx:128`), which `Today.dc.html:41` keeps `#7B6CF6`.

## Change
1. `fixtures.ts`: the strings below, verbatim (straight apostrophes). Every other string and number stays.

| field | new value |
|---|---|
| `nextDraw.note` | `Fast for 10 hours before. Skip hard workouts for 48 hours so hs-CRP and ALT show your usual levels.` |
| longevity `actions[0]` | `Two strength sessions a week. Muscle mass is closely linked to longevity.` |
| heart `actions[1]` | `ApoB pulls this score down the most. Worth raising with your doctor at your next visit.` |
| brain `actions[0]` | `Keep a steady sleep schedule. Consistency is the habit most linked to this score.` |
| brain `actions[1]` | `Your omega-3 index is just under the 8% target, the last gap to close.` |
| inflammation `actions[1]` | `Avoid hard workouts in the 48 hours before a draw. They can raise hs-CRP.` |
| kidney `actions[1]` | `Drink water before your draw. Being dehydrated can lower eGFR on the day.` |
| liver `actions[1]` | `Cutting back on alcohol is the next biggest step. It lowers GGT and triglycerides too.` |
| `summary.moved` liver `why` | `ALT and triglycerides rose` |
| `summary.moved` kidney `why` | `eGFR up for the third test in a row` |
| `summary.coaching.reason` | `It's the habit most linked to lower ALT, and your next draw is Jan 12.` |
| `summary.scoresNote` | `Each line runs from your score to your potential, the score that area would reach if every out-of-range biomarker were optimal. A longer line means more room to gain. Liver has the most.` |
| `summary.ageNote` | `VOLO Age is how old each system looks from your blood, measured against people of known age. Liver reads 4.8 years older than you, so that is where you have the most to gain.` |
| `summary.biggestLever` | `Liver reads 41.8, the only area over 3 years older than you. Bringing ALT into range is the change most likely to lower your VOLO Age on Jan 12.` |
| `summary.firstInsight` (new) | `First insight: your Zone 2 minutes rose 40% since August, over the same months your Lung score climbed 12 points.` |

   `scoresNote` says **Liver** although `ScoreMap.dc.html` says "Metabolic": the data gives Liver the
   larger gap (75 against 70).

2. Add a required `description: string` to `Marker`, with these values (`Labs.dc.html`):

| marker id | `description` |
|---|---|
| `alt` | `An enzyme released when liver cells are stressed.` |
| `ggt` | `A liver enzyme that rises with alcohol and fatty liver.` |
| `tg` | `Fat in your blood, raised by sugar, alcohol and inactivity.` |
| `apob` | `Counts the particles that carry cholesterol into artery walls.` |
| `ldl` | `Cholesterol carried by LDL, often called bad cholesterol.` |
| `egfr` | `How well your kidneys filter blood.` |
| `creatinine` | `A muscle waste product your kidneys clear.` |
| `omega3` | `Share of omega-3 fats in your red blood cells.` |
| `hscrp` | `A sensitive marker of inflammation in the body.` |
| `hba1c` | `Your average blood sugar over about three months.` |
| `glucose` | `Blood sugar after not eating for 8 hours or more.` |
| `homocysteine` | `An amino acid linked to B-vitamin status and blood vessels.` |

3. Add a required `summary.firstInsight: string` to `LabsReport`. The type field and the parser check
   for both new fields go in `types.ts` and `api-client.ts` (`str`, like their neighbours).
4. `constants/theme.ts`: `accentLight` becomes `#6A5AE0`. Add `radarFill: '#7B6CF6'` to the palette. u2
   edits no production file under `features/`: u3 owns `score-map.tsx` and switches it to
   `colors.radarFill`. Until u3 lands, the Today radar fill follows `accentLight`.
5. Tests: update the literals in `shared/labs/__tests__/fixtures.test.ts` and
   `features/today/components/__tests__/today-screen.test.tsx` (`REASON` `:26`, movers `:75-76`; keep
   whatever change values u1 left there). Add the AC 3 cases to `api-client.test.ts`.
6. If `.maestro/visual/today.yaml` still waits for the v2 date after u1, change that wait to
   `Thu, Dec 3.*|THU, DEC 3.*` before the guard capture.

Not here: showing the descriptions (u5), showing the first insight (u9), any other screen copy or layout.

## Acceptance criteria
- **AC 1**: `FIXTURE` deep-equals the test's literal tables, with every string of both tables above.
  `fixtures.ts` contains no `™` and no `12 Jan`.
- **AC 2**: `FIXTURE` survives `parseLabsReport(JSON.stringify(FIXTURE))` unchanged, `description` and
  `firstInsight` included.
- **AC 3**: a body with a marker lacking `description`, or with `summary.firstInsight` missing, gives
  `LabsError('invalid')`. So an older cached report is a miss and is deleted (existing behaviour of
  `labs-cache.ts`; no migration). The first offline launch after the upgrade has no saved copy.
- **AC 4**: `scoresNote` still contains `Liver has the most`; `ageNote` still contains `4.8 years older`.
- **AC 5**: `accentLight` is `#6A5AE0` in both color schemes; primary buttons take it through the token.
  The palette has `radarFill: '#7B6CF6'`; until u3 uses it, the Today radar fill follows `accentLight`.
- **AC 6**: consumers read both new fields only through the labs repository. Nothing new is logged.

## Visual scope
| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | connect-android | 56,1552,110,72 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Connect.png | baseline | The main button is the deeper violet |
| V2 | connect-ios | 56,1552,110,72 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOS.png | baseline | The iPhone main button is the deeper violet |
| V3 | activity-denied | 56,1292,120,72 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StateHealth.png | baseline | The Open Health Connect button is the deeper violet |
| V4 | activity-nohc | 56,1292,120,72 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StateNoHC.png | baseline | The Google Play button is the deeper violet |
| V5 | today | 40,1472,340,32 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Today.png@40,1475,340,32 | baseline | The Liver row reads ALT and triglycerides rose |
| G1 | today | 40,150,520,230 | base | baseline | The date line and the welcome headline look as before |
| G2 | connect-android | 40,56,260,36 | base | baseline | The step bar at the top keeps its light violet |

The other changed strings sit below the first viewport or on screens that later units wire up; tests
cover them.

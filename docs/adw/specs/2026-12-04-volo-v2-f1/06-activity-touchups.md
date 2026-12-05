```yaml
unit: u6
intent: volo-v2-f1
depth: D1
packaging: chain A / sub-PR 6
after: [u1, u2]
verify: bash -c 'CI=1 npx jest src/features/activity src/shared/health-blocked && ! grep -rn "min in zone\|NOT YET TIED\|™" src/features/activity src/shared/health-blocked --exclude-dir=__tests__ && npx tsc --noEmit'
merge: hold
```

# u6: Activity and blocked-view touch-ups (CHANGES.md A8, A11)

Designs, in `/Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/`: `Move.dc.html` + `png/Move.png`; `StateHealth.dc.html` (`K.denied`, `K.nohc`) + `png/StateHealth.png`, `png/StateNoHC.png`.

## Owner answers

- **Q1:** real resting heart rate, no derived fallback. u7 owns the read; u6 does not change the heart metric.
- **Q7:** without sleep data the weekly plan and sessions stay. u10 builds that state on top of this unit's plan.

## Problem and root cause

v2 built these screens to the v2 artboards; the v3 artboards changed them. Confirmed on `main` (`01ec712`), paths under `src/`:

| Evidence | Today | v3 |
|---|---|---|
| `features/activity/hooks/use-activity.ts:69,75` | goals `150 min`, `2`, `1` | `150 min`, `2 sessions`, `1 session` |
| `features/activity/components/week-plan.tsx:50-52` | name and FOR line only | a hint between them |
| `week-plan.tsx:80,90` | letters `marginRight: 74`, total width 62 | 96 and 84 |
| `week-plan.tsx:31-35` | nothing under the rows | a note |
| `use-activity.ts:82` | `NOT YET TIED TO A SCORE` | `NOT USED IN YOUR SCORES` |
| `use-activity.ts:157` | `22 min in zone` | `22 min in Zone 2` |
| `features/activity/components/session-list.tsx:20-21,47` | `Log session`, 6 px vertical padding | `Log a session`, 44 tall target |
| `shared/health-blocked/blocked-view.tsx:79` | `VOLO™ Scores, VOLO™ Age and lab results` | no ™ |

`GOAL 8K` already ships (`metric-chart.tsx:98`): no change.

## Change

Production files: the four in the table. No new file, dependency, state or flow.

**Exact copy** (from the artboards):

| Where | String |
|---|---|
| Zone 2 cardio hint | `Easy pace, you can still talk` |
| Strength hint | `Any full-body session` |
| Intervals hint | `Short hard efforts with rests` |
| Goals, drawn after `/ ` | `150 min` · `2 sessions` · `1 session` |
| Under the plan rows | `Filled squares are days with a session.` |
| Link label of a metric with no linked area (Steps in the fixture) | `NOT USED IN YOUR SCORES` |
| Sessions button, text and accessibility label | `Log a session` |
| Session meta, zone part | `22 min in Zone 2` (`<n> min in Zone 2`) |
| Blocked views, "WHAT STILL WORKS" first line | `VOLO Scores, VOLO Age and lab results` |

- Hints are Activity UI copy keyed by plan id, not fixture or API data. A plan row of the view carries its hint.
- Goal text: `<goal> min` for Zone 2; otherwise `<goal> session` when the goal is 1, else `<goal> sessions`.
- The row's accessibility label also reads the hint.
- Hint: 12 pt regular, muted, line height 15, 2 below the name; FOR stays 4 below it. Name and FOR may wrap, as drawn.
- Note: 12 pt regular, muted, line height 15, 10 below the last row. Shown only when the rows show (not with "Plan unavailable right now").
- "Log a session" keeps no action (v2 Q3). Its target is at least 44 tall, with negative vertical margin (-12) so the header does not grow.
- The Android denied body stays `Volo has no access in Health Connect. Allow it to see your activity.` (v2 spec 07 owner change), although `StateHealth.dc.html` draws another.
- The heart chart's dashed line stays unlabeled (v2 owner change).

**From producers, not built here:** u1 gives US dates and times (`last data NOV 26`, 12-hour sleep axis) and owns those test strings and `.maestro/visual/activity-denied.yaml`; u2 gives the new button violet. Their merged code wins.

## Acceptance criteria

- **AC 1** With the design data the three plan rows show their hints and `/ 150 min`, `/ 2 sessions`, `/ 1 session`; done values and filled days are unchanged. Each row's accessibility label contains its hint.
- **AC 2** The note shows under the plan rows and is absent when `targets` is null.
- **AC 3** Steps shows `NOT USED IN YOUR SCORES`, muted; Heart and Sleep keep their `LINKED TO …` labels; the goal line still reads `GOAL 8K`.
- **AC 4** The ride's meta is `45 min · avg 132 bpm · 22 min in Zone 2`; without zone minutes no meta contains `in Zone 2`.
- **AC 5** A button named `Log a session` exists, pressing it neither navigates nor reads, and its style is at least 44 tall.
- **AC 6** The denied and not-installed views read `VOLO Scores, VOLO Age and lab results`; their other copy and actions are unchanged.

## Tests

Update first, see red, then change code: `features/activity/components/__tests__/activity-screen.test.tsx` (goal texts, hints, note, steps link, metas, button name) and `shared/health-blocked/__tests__/blocked-view.test.tsx` (the ™ line). The negative assertion `not.toContain('in zone')` must become `'in Zone 2'`, or it passes for the wrong reason.

## Trap domains

None touched: copy and layout only. The diff leaves reads, permissions, storage, logging, date code and `app.json` alone.

## Visual scope

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | activity | 0,230,780,60 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Move.png | baseline | The seven day letters sit over the day squares, further left than before. |
| V2 | activity | 0,290,780,620 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Move.png | baseline | Each plan row has a hint under its name, and the goals read 150 min, 2 sessions and 1 session. |
| V3 | activity | 0,915,780,60 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Move.png | baseline | A note under the plan says filled squares are days with a session. |
| V4 | activity | 0,1010,780,300 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Move.png | baseline | The Steps tab sits below the note and its tag reads NOT USED IN YOUR SCORES. |
| V5 | activity | 0,1340,780,188 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Move.png | baseline | The step bars and the GOAL 8K line reach the tab bar. |
| V6 | activity-denied | 0,524,780,105 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StateHealth.png@0,570,780,105 | baseline | What still works names VOLO Scores and VOLO Age without a trademark sign, last data NOV 26. |
| V7 | activity-nohc | 0,680,780,105 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StateNoHC.png@0,678,780,105 | baseline | What still works names VOLO Scores and VOLO Age without a trademark sign, last data NONE. |
| G1 | activity | 0,0,780,200 | base | baseline | The Activity title and the synced line are unchanged. |
| G2 | activity-denied | 0,0,780,510 | base | baseline | The access-off title and body are unchanged. |
| G3 | activity-denied | 0,1250,780,438 | base | baseline | The Open Health Connect button, the link under it and the tab bar are unchanged. |
| G4 | activity-nohc | 0,0,780,665 | base | baseline | The install title and body are unchanged. |
| G5 | activity-nohc | 0,1250,780,438 | base | baseline | The Google Play button, the link under it and the tab bar are unchanged. |

V6 is offset on the design because the kept Android denied body is one line shorter. The Sessions block is now below the first viewport: AC 4 and AC 5 cover it, and the owner checks it on the phone.

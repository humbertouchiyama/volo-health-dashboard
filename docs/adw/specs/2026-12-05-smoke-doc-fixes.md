---
unit: u1
intent: smoke-doc-fixes
depth: D2
packaging: independent
after: []
verify: bash -c 'B=.claude/adw/profile/build.md; K=.claude/skills/app-smoke/SKILL.md; row() { grep -E "^\| \*\*$1\*\* \|" "$B" | grep -qF -- "$2" || { echo "VERIFY $1: $2"; exit 1; }; }; row "Blind spots" "the only check of \`scripts/visual/**\` and \`.maestro/visual/**\`"; row "Blind spots" "Driver probe"; row Launch "only when there are no walker rows and no lost driver"; row Result "\`G9<nn>\` gap, case and device \`-\`"; row Evidence "a \`G\` row for that screen and device"; row "Blind spots" "\`src/shared/visual/__tests__/scenario.test.ts\` only checks"; row "Blind spots" "from the checkout that runs Launch, not from the PR sha"; row Launch "a lost driver gives \`not runnable\`"; row Launch "even for a partial walk"; row Launch "so run Audit"; row Evidence "run whose Audit exits 0"; row Evidence "pair of a walked device"; row Renders "\`.web.js\`, \`.web.jsx\`, \`.web.ts\` and \`.web.tsx\` files"; for s in "\`android-small\` or \`iphone-smoke\` → itself" "join words with \`,\`, \`/\` or \`and\`"; do grep -qF -- "$s" "$K" || { echo "VERIFY skill: $s"; exit 1; }; done; for s in "the render is their only check" "A stop after Launch returns writes" "passed or failed" "\`.web.\` files"; do if grep -qF -- "$s" "$B"; then echo "VERIFY stale: $s"; exit 1; fi; done; V="$(sed -n "s/^verify: //p" docs/adw/specs/2026-12-04-app-smoke.md | head -1)"; [ -n "$V" ] || { echo "VERIFY no app-smoke verify"; exit 1; }; bash -c "$V" && CI=1 npx jest'
merge: hold
---

# Fix the smoke runner doc errors left by PR #28 (u1)

Visual scope: none — documentation only

## Problem

PR #28 merged into main as cf9e3bf with six statements in `.claude/` that are wrong or incomplete against `scripts/smoke`. An agent that trusts them can misread a smoke result or skip a device.

## Change

Documentation only: five rows of `.claude/adw/profile/build.md` and one added line in `.claude/skills/app-smoke/SKILL.md`. Exact text is in Implementation. Out of scope: any other wording, and the code gaps (a partial walk can finalize `clean`; a malformed `D` row can leave its case counted as passed).

## Root cause (lines at origin/main 6a5ba94)

| # | Doc line | What it says or omits | Evidence |
|---|---|---|---|
| 1 | build.md:89 Blind spots | the render is the only check of `.maestro/**` | `scripts/visual/render.sh:141,218` runs only `.maestro/visual/$state.yaml`; `scripts/smoke/smoke.sh:638` runs `$R/.maestro/smoke/probe.yaml`, `$R` being the runner's own checkout (`smoke.sh:12`, `:396`) |
| 2 | build.md:61 Launch | any stop writes `not run` | `scripts/smoke/audit.js:78-85`: lost driver first, `not run` only with no rows, else `clean` or `defects` |
| 3 | build.md:67 Result | no `G9<nn>` gap | `audit.js:44-55` |
| 4 | build.md:68 Evidence | one image per screen and device pair | `audit.js:135,144-148`: a `G` row alone satisfies a pair; the check is skipped on `not run` and `not runnable`. `smoke.sh:701-716` can refuse or fail a shot |
| 5 | SKILL.md:23-24 | no token words, no separators | `scripts/smoke/cases.js:5-14,25-27` |
| 6 | build.md:74 Renders | `.web.` files | `scripts/smoke/renders.js:33`: `/\.web\.[jt]sx?$/` |

Correction to the intent and triage wording for item 1: "no test there reads `.maestro/**`" is also false. `src/shared/visual/__tests__/scenario.test.ts:145-149` checks that three `.maestro/visual/` flows exist and matches a `tapOn` line in two. It runs no flow. The new row says so. Those lines and flows arrived with #41 (6a5ba94), so the sentence is false on any base without it.

## Acceptance criteria

- **AC 1** Blind spots says what `scenario.test.ts` checks, that past it the render is the only check of `scripts/visual/**` and `.maestro/visual/**`, and that `.maestro/smoke/**` is run only by the Driver probe, from the checkout that runs Launch, not the PR sha.
- **AC 2** Launch says `not run` needs no walker rows and no lost driver, a lost driver gives `not runnable`, written rows give `clean` or `defects` even for a partial walk, and to run Audit.
- **AC 3** Result names the `G9<nn>` gap: case and device `-`, result `malformed row <id>`.
- **AC 4** Evidence says that on a `clean` or `defects` run whose Audit exits 0, each `## Screens` pair of a walked device has an image, a `G` row, or both.
- **AC 5** SKILL.md maps the words `android-small` and `iphone-smoke` to themselves and names the separators `,`, `/` and `and`.
- **AC 6** Renders names `.web.js`, `.web.jsx`, `.web.ts` and `.web.tsx` files.
- **AC 7** (§11 secrets and storage) The changed rows hold only the device-token placeholder `<token>` and device names, no credential.
- **AC 8** Only the two files change (build.md 5 lines replaced, SKILL.md 1 line added) and `verify:` exits 0.

No gate checks prose against `scripts/smoke`: the reviewer reads each new sentence against the evidence above.

## Implementation

Run from a worktree of origin/main whose base contains #41 (6a5ba94); `$WT` is its root.

| # | File | Change | Command |
|---|---|---|---|
| 1 | (worktree) | require #41 in the base (stop if it fails), then install for Jest | `cd "$WT" && git merge-base --is-ancestor 6a5ba94 HEAD && npm ci` |
| 2 | `.claude/adw/profile/build.md` | edits B1 to B5 (Blind spots, Launch, Result, Evidence, Renders) | script below |
| 3 | `.claude/skills/app-smoke/SKILL.md` | edit S1: new line after the device word map | same script run |
| 4 | both | diff is 6 insertions, 5 deletions in two files | `cd "$WT" && git diff --stat` |
| 5 | both | no credential in added lines; expect no output | command C5 |
| 6 | (gate) | run `verify:`; expect exit 0 | command C6 |
| 7 | both | commit | `cd "$WT" && git add .claude/adw/profile/build.md .claude/skills/app-smoke/SKILL.md && git commit -m "[adw smoke-doc-fixes u1] Fix the smoke runner doc errors left by PR #28"` |

Commands C5 and C6:

```sh
# C5
cd "$WT" && git diff -U0 -- .claude | grep '^+' | grep -E 'sk-|ghp_|AKIA|Bearer |[A-Za-z0-9_]{40,}'
# C6
cd "$WT" && bash -c "$(sed -n 's/^verify: //p' /Users/humbertocosta/dev/Projects/health-dashboard/docs/adw/specs/2026-12-05-smoke-doc-fixes.md | head -1)"
```

Script for steps 2 and 3 (each old text must occur exactly once):

```bash
cd "$WT" && python3 - <<'PY'
import pathlib
def sub(path, old, new):
    p = pathlib.Path(path)
    t = p.read_text(encoding='utf-8')
    assert t.count(old) == 1, (path, old, t.count(old))
    p.write_text(t.replace(old, new), encoding='utf-8')

B = '.claude/adw/profile/build.md'
# B1 Blind spots
sub(B, "but no test there reads `scripts/visual/**` or `.maestro/**`: the render is their only check.",
       "but no test there reads `scripts/visual/**`, and `src/shared/visual/__tests__/scenario.test.ts` only checks that three `.maestro/visual/` flows exist and matches a `tapOn` line in two, running none. Past that, the render is the only check of `scripts/visual/**` and `.maestro/visual/**`; `.maestro/smoke/**` is run only by the §21 Driver probe, from the checkout that runs Launch, not from the PR sha.")
# B2 Launch
sub(B, "A stop after Launch returns writes `verdict: not run — <state>: <reason>` and releases",
       "A stop after Launch returns also releases and writes the result: `verdict: not run — <state>: <reason>` only when there are no walker rows and no lost driver; a lost driver gives `not runnable`, and rows already written give `clean` or `defects` even for a partial walk, so run Audit")
# B3 Result
sub(B, "case `AC-<n>` or `SCREEN-<n>`;",
       "case `AC-<n>` or `SCREEN-<n>`, except a `G9<nn>` gap, case and device `-`, result `malformed row <id>`, which `audit.js finalize` adds for each walker line that starts like a row and does not parse;")
# B4 Evidence
sub(B, "Listed screens: `<run>/screens/SCREEN-<n>-<token>.png`, one per `## Screens` pair, passed or failed",
       "Listed screens: on a `clean` or `defects` run whose Audit exits 0, each `## Screens` pair of a walked device has an image `<run>/screens/SCREEN-<n>-<token>.png`, a `G` row for that screen and device, or both")
# B5 Renders
sub(B, "another platform's files, `.web.` files,",
       "another platform's files, `.web.js`, `.web.jsx`, `.web.ts` and `.web.tsx` files,")

# S1
sub('.claude/skills/app-smoke/SKILL.md',
    "`phone`, `all` or no `Device` line → every walked token.\n",
    "`phone`, `all` or no `Device` line → every walked token.\n  A word `android-small` or `iphone-smoke` → itself; one line may join words with `,`, `/` or `and`.\n")
PY
```

#!/usr/bin/env python3
"""adw-compact.py: a SessionStart hook (matcher `compact`). After a compaction inside an ADW run, it
tells the session which contract text to read again.

A compaction keeps a summary and drops the contract text the run needs next: the `subscription-locks`
run compacted 8 times. A summary is not the contract. When the repo shows a run in progress (a
`<git-common-dir>/adw-runs/<slug>/` folder, or an `adw-*` worktree under `.claude/worktrees/`), this
hook returns `additionalContext` that names the files to re-read before the next action.

Register it in `.claude/settings.json` under `SessionStart` with matcher `compact` (README,
"Install"). It prints nothing when no run is in progress or the repo cannot be read.
"""
import json
import os
import re
import subprocess
import sys
import time

FRESH = 24 * 3600  # older traces are leftovers of a dead run, not a run in progress


def run_state(cwd):
    """(slugs with a run folder, adw worktree names, the common dir), or None outside a git checkout."""
    p = subprocess.run(["git", "-C", cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"],
                       capture_output=True, text=True)
    if p.returncode:
        return None
    common = p.stdout.strip()
    now = time.time()

    def fresh(*paths):
        times = []
        for path in paths:
            if os.path.isdir(path):
                times += [os.path.getmtime(os.path.join(path, f)) for f in os.listdir(path)] + [os.path.getmtime(path)]
            elif os.path.exists(path):
                times.append(os.path.getmtime(path))
        return bool(times) and now - max(times) < FRESH

    runs = os.path.join(common, "adw-runs")
    slugs = sorted(d for d in os.listdir(runs) if os.path.isdir(os.path.join(runs, d))
                   and fresh(os.path.join(runs, d))) if os.path.isdir(runs) else []
    wt_dir = os.path.join(os.path.dirname(common), ".claude", "worktrees")
    # a worktree's activity shows in its git admin dir: HEAD's reflog and the index move with each commit
    wts = sorted(d for d in os.listdir(wt_dir) if d.startswith("adw-") and
                 fresh(os.path.join(common, "worktrees", d, "logs", "HEAD"), os.path.join(common, "worktrees", d, "index"))
                 ) if os.path.isdir(wt_dir) else []
    return slugs, wts, common


def context(slugs, wts, common):
    named = slugs or sorted({re.sub(r"^adw-(?:trial-|close-)?(.+?)(?:-u\d+|-pr\d+)?$", r"\1", w) for w in wts})
    cache = os.path.join(os.path.dirname(common), ".claude", "adw", "cache", "commands")
    if not os.path.isdir(cache):
        cache = os.path.join(os.path.dirname(common), "commands")
    lines = ["ADW: this repo has an ADW run active in the last 24 h (%s). If this session is running it, "
             "the compaction that just ran dropped the contract text, and the summary above is not the contract." % ", ".join(named),
             "Before your next action, read again from `%s/`:" % cache,
             "- the command you were running: `adw-init.md` from the `## Phase` heading the summary names; or `adw-build.md` "
             "whole, then the part file its section map gives for the phase the summary names (`adw-build-loop.md` in Phase 3);",
             "- `adw-core.md` §7 (what each surface prints and when the run stops)."]
    for s in slugs:
        f = os.path.join(common, "adw-runs", s, "proposal.md")
        if os.path.isfile(f):
            lines.append("- `%s`: the frozen proposal of `%s`. Compose every unit prompt and Phase 4 check from it, "
                         "not from the summary." % (f, s))
    lines.append("Then continue the run. A summary line that conflicts with the files loses. "
                 "If this session is not running an ADW run, ignore this note.")
    return "\n".join(lines)


def main():
    try:
        event = json.load(sys.stdin)
    except ValueError:
        return 0
    if not isinstance(event, dict) or event.get("source", "compact") != "compact":
        return 0
    try:
        state = run_state(event.get("cwd") or os.getcwd())
    except OSError:
        return 0
    if not state or not (state[0] or state[1]):
        return 0
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "SessionStart",
                                             "additionalContext": context(*state)}}))
    return 0


if __name__ == "__main__":
    sys.exit(main())

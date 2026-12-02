#!/usr/bin/env python3
"""adw-continue.py: a Stop hook. It keeps an ADW run from ending on a line that says the run goes on.

adw-init prints `Next: nothing — building <units>` (Phase 5) or `gate skipped — …` (Phase 2) as the
text of the message whose tool call continues the run. A message that holds that line and no tool
call ends the turn, and the run with it: 3 of 9 building handoffs did that (2026-09-20 to 10-01).

When the turn's last assistant message holds either line at the start of a line and called no tool,
this hook blocks the stop once, with the step to run. It honours `stop_hook_active`, so a second
stop in the same turn always goes through: it never loops.

Register it in `.claude/settings.json` under `Stop` (README, "Install"). It reads only its input
and the transcript it names, and prints nothing when it allows the stop.
"""
import json
import re
import sys

BUILDING = re.compile(r"^\s*Next:\s*nothing\s*[—-]+\s*building\b", re.M)
SKIPPED = re.compile(r"^\s*gate skipped\s*[—-]", re.M)
REASONS = (
    (BUILDING, "adw-continue: your last message printed `Next: nothing — building`, so the run goes on in "
               "this turn. Invoke `/adw-build <slug>` now (adw-init Phase 5 step 3). Print no other text."),
    (SKIPPED, "adw-continue: your last message printed `gate skipped —`, so nothing waits. Start Phase 3 now "
              "with its first dispatch (adw-init Phase 2, \"the skip test\"). Print no other text."),
)


def last_turn(path):
    """(text, called_a_tool) of the transcript's last assistant message."""
    entries = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            try:
                e = json.loads(line)
            except ValueError:
                continue
            if isinstance(e, dict) and e.get("type") in ("assistant", "user"):
                entries.append(e)
    while entries and entries[-1].get("type") != "assistant":
        entries.pop()
    if not entries:
        return "", False
    mid = (entries[-1].get("message") or {}).get("id")
    parts = []
    for e in reversed(entries):
        m = e.get("message") or {}
        if e.get("type") != "assistant" or (mid and m.get("id") != mid):
            break
        parts.append(m.get("content"))
        if not mid:
            break
    text, tool = [], False
    for content in reversed(parts):
        if isinstance(content, str):
            text.append(content)
            continue
        for block in content or []:
            if isinstance(block, dict) and block.get("type") == "text":
                text.append(block.get("text") or "")
            elif isinstance(block, dict) and block.get("type") == "tool_use":
                tool = True
    return "\n".join(text), tool


def decide(event):
    """The block reason, or None to let the stop through."""
    if event.get("stop_hook_active"):
        return None
    text, tool = None, False
    # Stop fires when a turn ends, so its last message called no tool: a tool call would have
    # continued the turn. The transcript path is the fallback for a harness without the field.
    if isinstance(event.get("last_assistant_message"), str):
        text = event["last_assistant_message"]
    elif event.get("transcript_path"):
        try:
            text, tool = last_turn(event["transcript_path"])
        except OSError:
            return None
    if not text or tool:
        return None
    for rx, why in REASONS:
        if rx.search(text):
            return why
    return None


def main():
    try:
        event = json.load(sys.stdin)
    except ValueError:
        return 0
    why = decide(event) if isinstance(event, dict) else None
    if why:
        print(json.dumps({"decision": "block", "reason": why}))
    return 0


if __name__ == "__main__":
    sys.exit(main())

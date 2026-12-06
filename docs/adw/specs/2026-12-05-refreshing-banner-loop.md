---
unit: u1
intent: refreshing-banner-loop
depth: D2
packaging: independent
after: []
verify: bash -c 'for f in metro.config.js src/__tests__/metro-config.test.ts; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done && CI=1 npx jest src/__tests__/metro-config.test.ts'
merge: hold
---

# Stop agent and build folders from triggering the developer reload banner

## Approved answers

- **Q1** Was it the thin developer bar at the very top of a test build, while agents or builds ran on this Mac? **yes** (the owner sent a screenshot of the blue "Refreshing..." bar, shown on the Today screen).

## Problem

On a debug build, the blue "Refreshing..." bar appeared and disappeared in a loop, then stopped. It was reported on Activity and also shows on Today. It is React Native's developer reload bar, so no app screen changes.

## Root cause

The dev server (`expo start` in the main checkout) watches the whole project root, including `.claude/` (agent worktrees) and `.cache/` (smoke build, renders). Every write there to a watched extension shows the bar, although nothing in the app changed. The loop lasts as long as the writes do.

| Link | Evidence (installed packages) |
|---|---|
| The text and show/hide | `react-native/Libraries/Utilities/HMRClient.js`: "Refreshing..." on a non-initial `update-start` (216-224), hidden when pending reaches 0 (233-236). No such string in `src/` |
| Sent before anything is computed | `@expo/metro/node_modules/metro/src/HmrServer.js` (0.88.1, the copy `expo start` loads; not the top-level `metro`) 252-273: `_handleFileChange` sends `update-start` (269-272), then prepares the delta (273) |
| Any file-map change counts | `@expo/metro/node_modules/metro/src/DeltaBundler/DeltaCalculator.js` subscribes (30) and emits `change` (170); the graph filter (207-208) comes later |
| Nothing excludes these folders | `@expo/metro-file-map` (swapped in by `@expo/cli`'s `createFileMap-fork.js`) excludes only `.git`, `.hg`, `.cxx` (`build/lib/isWatcherExcluded.js`) plus `resolver.blockList` (`@expo/metro-config/build/ExpoMetroConfig.js` 362-371); the repo has no `metro.config.js` |

**Reproduced** on 2026-12-05 on a throwaway copy of `HEAD`, Metro on port 8097, with a websocket client on `/hot` (no device). Three writes each:

| Written file | `update-start`, no config | with the change below |
|---|---|---|
| `.claude/worktrees/x/src/a.ts` | 3, each update empty | 0 |
| `.cache/smoke/build/src/a.ts` | 3, empty | 0 |
| `.cache/visual/today.png` | 3, empty | 0 |
| `.claude/worktrees/x/a.md` (unwatched extension) | 0 | 0 |
| `src/app/_layout.tsx` | 3, one module each | 3, one module each |

The same held with the config in a copy rooted inside `.claude/worktrees/`, and `expo export` there succeeded. Which writes caused the owner's own sighting is unknown. The on-screen bar was not observed here.

## Change

New root `metro.config.js`, following the SDK 58 Metro page (`https://docs.expo.dev/versions/v58.0.0/config/metro/`): extend `getDefaultConfig(__dirname)` from `expo/metro-config` and append one `resolver.blockList` entry.

```js
const defaults = [config.resolver.blockList].flat();
const root = __dirname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Agent and build writes must not reload the app (spec 2026-12-05-refreshing-banner-loop).
const toolDirs = new RegExp(`^${root}[\\\\/]\\.(?:claude|cache)(?:[\\\\/]|$)`, defaults[0].flags);
config.resolver.blockList = [...defaults, toolDirs];
```

- Anchored to this root: a project that itself lives in `.claude/worktrees/` or `.cache/smoke/build` blocks only its own subfolders.
- Same flags as the defaults, or Metro throws when it joins the list. Default entries stay.
- `(?:[\\/]|$)` also matches the folder itself when it is first created.
- No root-relative `^\.(claude|cache)/` alternative: the absolute pattern alone gave 0 above (`@expo/metro-file-map/build/index.js` 847 tests absolute paths), so it adds nothing.

Out of scope: app code, other folders. Saving real app source (even an unimported file under `src/`) still shows the bar.

## Acceptance criteria

- **AC 1** With a live dev server, writes to watched-extension files under `<root>/.claude/` and `<root>/.cache/` send no `update-start`.
- **AC 2** With the same server, a write to app source still sends an update.
- **AC 3** The block list matches `<root>/.claude/worktrees/x/...` and `<root>/.cache/smoke/build/...`.
- **AC 4** It matches neither `<root>/src/app/_layout.tsx` nor a `<root>/node_modules/...` file.
- **AC 5** A project whose root is inside `.claude/worktrees/` or `.cache/smoke/build` is not blocked itself and still bundles.
- **AC 6** The default `.expo/types` exclusion survives, and all entries share one set of flags.
- **AC 7** The diff is the two files below; §5 gates 1 to 4 pass.

## After merge

The running dev server keeps the old setup until the owner merges, pulls and restarts `expo start`. No automated check watches a live server afterwards; the owner's device confirms the bar is gone.

## Implementation

Run in the unit worktree, provisioned with `npm ci`. Never use ports 8081, 8082 or 8083, a phone or an emulator.

| # | Files | Change | Command and expected result |
|---|---|---|---|
| 1 | `src/__tests__/metro-config.test.ts` | New, `/** @jest-environment node */`. Load the source of `metro.config.js` with `new Function('require','module','__dirname', source)`, passing a fake root and a `require` whose `getDefaultConfig` returns the real `expo/metro-config` defaults for the repo. `tsc` has no Node types: use `declare const __dirname: string` and `jest.requireActual('fs')`, no `node:` imports. `describe.each` over roots `/p/app`, `/p/app/.claude/worktrees/x`, `/p/a+b (1)/.cache/smoke/build`; assert AC 3, 4, 5, 6 by testing `<root>/<path>` against the entries. For AC 6 test the directory `<root>/.expo/types` (the default is end-anchored and does not match files inside) | `CI=1 npx jest src/__tests__/metro-config.test.ts` fails: no `metro.config.js` |
| 2 | none (probe in a `mktemp -d` folder) | Save the probe below as `probe.js` there; start the server and run it, before the config exists | Commands below. Prints `3` on all four lines: reproduced |
| 3 | `metro.config.js` | New: `require('expo/metro-config')`, `const config = getDefaultConfig(__dirname)`, the snippet under Change, `module.exports = config` | step 1 command passes, 3 tests |
| 4 | none | Restart the spare-port server and rerun the probe; then stop the server | Prints `0`, `0`, `0`, `3` (AC 1, 2). The worktree is itself under `.claude/worktrees/` (AC 5) |
| 5 | none | Gates; remove `.cache/export` afterwards | `npx tsc --noEmit && npx expo lint && CI=1 npx jest && npx expo export --platform android --output-dir "$PWD/.cache/export"` all pass |
| 6 | the two new files | Commit; `git status --short` shows no probe leftovers | `git diff --stat main...HEAD -- . ':!docs/adw/**'` lists only the two files |

Steps 2 and 4, from the worktree root (`P` is the temp folder). `CI` must be unset or Metro does not watch. If 8097 is busy, pick another free port outside 8081-8083.

```bash
env -u CI EXPO_PUBLIC_HEALTH_SOURCE=fake npx expo start --port 8097 --localhost </dev/null >"$P/metro.log" 2>&1 &
until curl -s localhost:8097/status | grep -q running; do perl -e 'select(undef,undef,undef,1)'; done
node "$P/probe.js" "$PWD" 8097
kill %1; rm -rf .claude/worktrees/probe .cache/probe src/zz-probe.ts
```

If `kill %1` leaves the port busy, stop only the process `lsof -ti tcp:8097` names.

```js
// Counts update-start per written file (spec 2026-12-05-refreshing-banner-loop).
const fs = require('fs'), path = require('path');
const [root, port] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const headers = { 'expo-platform': 'android', accept: 'application/expo+json,application/json' };
  const url = (await (await fetch(`http://localhost:${port}/`, { headers })).json()).launchAsset.url;
  await (await fetch(url)).text();
  const ws = new WebSocket(`ws://localhost:${port}/hot`);
  let n = 0;
  ws.onmessage = (e) => { if (JSON.parse(e.data).type === 'update-start') n++; };
  await new Promise((r) => (ws.onopen = r));
  ws.send(JSON.stringify({ type: 'register-entrypoints', entryPoints: [url] }));
  await wait(6000);
  for (const rel of ['.claude/worktrees/probe/a.ts', '.cache/probe/a.ts', '.cache/probe/a.png', 'src/zz-probe.ts']) {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await wait(1500);
    n = 0;
    for (let i = 0; i < 3; i++) { fs.writeFileSync(file, `export const n = ${i};\n`); await wait(1500); }
    console.log(rel, n);
  }
  process.exit(0);
})();
```

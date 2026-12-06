/** @jest-environment node */

// tsc has no Node types here.
declare const __dirname: string;

type MetroConfig = { resolver: { blockList: RegExp | RegExp[] } };
type MetroModule = { exports?: MetroConfig };

const { readFileSync } = jest.requireActual<{
  readFileSync: (file: string, encoding: 'utf8') => string;
}>('fs');
const expoMetro = jest.requireActual<{ getDefaultConfig: (root: string) => MetroConfig }>(
  'expo/metro-config',
);
const repo = `${__dirname}/../..`;

// Runs metro.config.js as if it lived at `root`, on top of the real Expo defaults.
function loadBlockList(root: string): RegExp[] {
  const source = readFileSync(`${repo}/metro.config.js`, 'utf8');
  const fakeRequire = () => ({ getDefaultConfig: () => expoMetro.getDefaultConfig(repo) });
  const loaded: MetroModule = {};
  new Function('require', 'module', '__dirname', source)(fakeRequire, loaded, root);
  return [loaded.exports?.resolver.blockList ?? []].flat();
}

describe.each(['/p/app', '/p/app/.claude/worktrees/x', '/p/a+b (1)/.cache/smoke/build'])(
  'metro.config.js at %s',
  (root) => {
    it('blocks only its own tool folders and keeps the Expo defaults', () => {
      const blockList = loadBlockList(root);
      const blocked = (path: string) => blockList.some((entry) => entry.test(`${root}/${path}`));

      expect(blocked('.claude/worktrees/x/src/a.ts')).toBe(true);
      expect(blocked('.cache/smoke/build/src/a.ts')).toBe(true);
      expect(blocked('.claude')).toBe(true);
      expect(blocked('.cache')).toBe(true);
      expect(blocked('src/app/_layout.tsx')).toBe(false);
      expect(blocked('node_modules/expo/index.js')).toBe(false);
      expect(blocked('.expo/types')).toBe(true);
      expect(new Set(blockList.map((entry) => entry.flags)).size).toBe(1);
    });
  },
);

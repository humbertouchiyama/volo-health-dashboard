#!/usr/bin/env node
// Prints each changed file no walked device renders. Usage: renders.js <sha> <tokens> [<base> [<walked>]] < names. Spec: Renders placement.
const { execFileSync } = require('child_process');

const A = 'android-small';
const I = 'iphone-smoke';
const PLATFORM = { [A]: 'android', [I]: 'ios' };
const OTHER = { [A]: 'ios', [I]: 'android' };
const FAKE_SOURCE = /^src\/shared\/health\/(health-connect|healthkit)-(source|mapper)\.ts$/;
const TEST = /(^|\/)__tests__\/|\.test\.[^/]+$/;
const BRANCH = /Platform\.OS|Platform\.select|EXPO_OS|\bos\s*[!=]==/;
const ROOT_FILES = new Set(['app.json', 'package.json', 'package-lock.json', 'babel.config.js', 'metro.config.js', 'tsconfig.json']);
const APP_NATIVE = ['plugins', 'android.permissions', 'android.blockedPermissions', 'ios.entitlements', 'ios.infoPlist', 'web'];

function under(key, prefix) {
  return key === prefix || key.startsWith(prefix + '.');
}

function appJsonPrinted(token, diff) {
  if (diff === null) return true;
  for (const raw of diff) {
    const k = raw.replace(/^expo\./, '');
    if (APP_NATIVE.some((p) => under(k, p))) return true;
    if (under(k, OTHER[token])) return true;
  }
  return false;
}

// True when the token does not run the file.
function printedFor(file, token, io, walked) {
  if (TEST.test(file)) return true;
  if (FAKE_SOURCE.test(file)) return true;
  if (/\.web\.[jt]sx?$/.test(file)) return true;
  if (file === 'app.json') return appJsonPrinted(token, io.appJsonDiff());
  if (!file.startsWith('src/')) return !(file.startsWith('assets/') || ROOT_FILES.has(file));
  if (file.includes(`.${OTHER[token]}.`)) return true;
  const m = file.match(/^(.*)\.([jt]sx?)$/);
  if (m && !/\.(ios|android|native|web)$/.test(m[1]) && io.exists(`${m[1]}.${PLATFORM[token]}.${m[2]}`)) return true;
  const text = io.read(file);
  if (text === null) return true;
  if (walked.length === 1 && BRANCH.test(text)) return true;
  return false;
}

// walked: every device of the run, when tokens asks about one of them.
function place(files, tokens, io, walked = tokens) {
  return files.filter((f) => tokens.every((t) => printedFor(f, t, io, walked)));
}

function flatten(v, prefix, out) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const k of Object.keys(v)) flatten(v[k], prefix ? `${prefix}.${k}` : k, out);
  } else {
    out[prefix] = JSON.stringify(v);
  }
  return out;
}

function appKeysDiff(a, b) {
  const fa = flatten(a || {}, '', {});
  const fb = flatten(b || {}, '', {});
  const keys = new Set([...Object.keys(fa), ...Object.keys(fb)]);
  return [...keys].filter((k) => fa[k] !== fb[k]);
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
}

function gitOk(args) {
  try {
    git(args);
    return true;
  } catch {
    return false;
  }
}

function readAt(sha, file) {
  try {
    return git(['show', `${sha}:${file}`]);
  } catch {
    return null;
  }
}

function appJsonAt(sha) {
  const t = readAt(sha, 'app.json');
  if (t === null) return {};
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}

function main(argv, input) {
  const [sha, tokenArg, base, walkedArg] = argv;
  const fail = (msg) => {
    process.stderr.write(`renders: ${msg}\n`);
    return 1;
  };
  if (!sha || !tokenArg) return fail('usage: renders.js <sha> <tokens> [<base> [<walked>]]');
  const tokens = tokenArg.split(',').filter(Boolean);
  if (tokens.length === 0 || tokens.some((t) => !PLATFORM[t])) return fail(`unknown token in ${tokenArg}`);
  const walked = walkedArg ? walkedArg.split(',').filter(Boolean) : tokens;
  if (walked.some((t) => !PLATFORM[t])) return fail(`unknown token in ${walkedArg}`);
  const files = input.replace(/\r/g, '').split('\n').map((s) => s.trim()).filter(Boolean);
  if (files.length === 0) return fail('no file names on stdin');
  if (!gitOk(['cat-file', '-e', `${sha}^{commit}`])) return fail(`unknown sha ${sha}`);
  let mergeBase = null;
  if (base !== undefined && base !== '') {
    if (!gitOk(['cat-file', '-e', `${base}^{commit}`])) return fail(`unknown base ${base}`);
    try {
      mergeBase = git(['merge-base', base, sha]).trim();
    } catch {
      return fail(`no merge-base of ${base} and ${sha}`);
    }
  }
  let diffCache;
  const io = {
    read: (f) => readAt(sha, f),
    exists: (f) => gitOk(['cat-file', '-e', `${sha}:${f}`]),
    appJsonDiff: () => {
      if (diffCache !== undefined) return diffCache;
      if (mergeBase === null) return (diffCache = null);
      const a = appJsonAt(mergeBase);
      const b = appJsonAt(sha);
      diffCache = a === null || b === null ? null : appKeysDiff(a, b);
      return diffCache;
    },
  };
  for (const f of place(files, tokens, io, walked)) process.stdout.write(f + '\n');
  return 0;
}

if (require.main === module) {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => (input += d));
  process.stdin.on('end', () => {
    process.exitCode = main(process.argv.slice(2), input);
  });
}

module.exports = { place, appKeysDiff, printedFor };

#!/usr/bin/env node
// Writes and audits a smoke run's result. Usage: audit.js finalize <run> | check <run> <sha>. Spec: Finalize, AC 4.
const fs = require('fs');
const path = require('path');
const { parseCases, parseScreens } = require('./cases');

const ROW = /^\|\s*([PDGSI])([0-9]+)\s*\|(.*)\|\s*$/;
const HEADER = '| id | case | device | result | severity | evidence |';
const BUNDLED = { 'android-small': 'Android Bundled', 'iphone-smoke': 'iOS Bundled' };

function readRows(text) {
  const rows = [];
  for (const line of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    const m = line.match(ROW);
    if (!m) continue;
    const cells = m[3].split('|').map((c) => c.trim());
    if (cells.length !== 5) continue;
    const [c, device, result, severity, evidence] = cells;
    rows.push({ id: m[1] + m[2], kind: m[1], case: c, device, result, severity, evidence });
  }
  return rows;
}

function readOr(file, fallback) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return fallback;
  }
}

function firstLine(file) {
  const t = readOr(file, null);
  return t === null ? null : t.replace(/\r/g, '').split('\n')[0].trim();
}

// Line 1 is the walker's own verdict line: never trusted.
function walkerBody(run) {
  const t = readOr(path.join(run, 'walk', 'result.md'), '');
  return t.replace(/\r\n?/g, '\n').split('\n').slice(1);
}

// Ids of lines that start like a row and do not parse as one.
function malformedIds(lines) {
  return lines.flatMap((l) => {
    const m = l.match(/^\s*\|\s*([PDGSI][0-9]+)\s*\|/);
    return m && readRows(l).length === 0 ? [m[1]] : [];
  });
}

// A row that cannot be read may be a defect: it becomes a gap, never nothing.
function walkerRows(run) {
  const body = walkerBody(run);
  const gaps = malformedIds(body).map((id, i) => ({ id: `G${900 + i}`, kind: 'G', case: '-', device: '-', result: `malformed row ${id}`, severity: '-', evidence: '-' }));
  return [...readRows(body.join('\n')), ...gaps];
}

function buildSha(run) {
  const m = readOr(path.join(run, 'build.txt'), '').match(/^sha (\S+)$/m);
  return m ? m[1] : null;
}

function devices(run) {
  return (firstLine(path.join(run, 'in', 'devices.txt')) || '').split(',').filter(Boolean);
}

function cleanCell(s) {
  return String(s).replace(/[|\r\n]/g, ' ').trim();
}

function finalize(run) {
  const rows = walkerRows(run);
  const lost = firstLine(path.join(run, 'ctl', 'driver-lost'));
  const state = firstLine(path.join(run, 'ctl', 'state')) || 'launch';
  const reason = firstLine(path.join(run, 'ctl', 'reason')) || 'stopped before the walk';
  let verdict;
  let lostLine = null;
  if (lost) {
    const [token, ...rest] = lost.split(' ');
    const why = rest.join(' ') || 'probe failed';
    verdict = `verdict: not runnable — ${token}: ${why}`;
    lostLine = `driver lost: ${token} — ${why}`;
  } else if (rows.length === 0) {
    verdict = `verdict: not run — ${state}: ${reason}`;
  } else {
    const d = rows.filter((r) => r.kind === 'D');
    const b = d.filter((r) => r.severity === 'blocking');
    const g = rows.filter((r) => r.kind === 'G');
    verdict = d.length === 0 && g.length === 0 ? 'verdict: clean' : `verdict: defects ${d.length} (${b.length} blocking), gaps ${g.length}`;
  }
  const out = [verdict, `build: ${buildSha(run) || 'none'} · devices ${devices(run).join(',')}`];
  if (lostLine) out.push(lostLine);
  out.push('', HEADER, '|---|---|---|---|---|---|');
  for (const r of rows) out.push(`| ${r.id} | ${[r.case, r.device, r.result, r.severity, r.evidence].map(cleanCell).join(' | ')} |`);
  fs.writeFileSync(path.join(run, 'result.md'), out.join('\n') + '\n');
  return verdict;
}

function hasImage(ev) {
  return ev !== '' && ev !== '-';
}

function inside(run, rel) {
  const abs = path.resolve(run, rel);
  return abs.startsWith(path.resolve(run) + path.sep) ? abs : null;
}

function check(run, sha) {
  const fails = [];
  const text = readOr(path.join(run, 'result.md'), '');
  const verdict = text.split('\n')[0];
  const rows = readRows(text.split('\n').slice(1).join('\n'));
  const steps = readOr(path.join(run, 'ctl', 'step.log'), '')
    .split('\n')
    .map((l) => l.trim().split(/\s+/))
    .filter((f) => f.length >= 6);
  const blocked = new Set(readOr(path.join(run, 'in', 'blocked.txt'), '').split(/\s+/).filter(Boolean));
  for (const r of rows) {
    if (hasImage(r.evidence)) {
      const abs = inside(run, r.evidence);
      if (!abs || !fs.existsSync(abs)) fails.push(`audit: ${r.id} image missing ${r.evidence}`);
    } else if (r.kind === 'D') {
      fails.push(`audit: ${r.id} defect without image`);
    }
    if (r.kind === 'P') {
      if (!steps.some((f) => f[1] === r.case && f[2] === r.device && f[4] === 'pass' && f[5] === r.evidence)) {
        fails.push(`audit: ${r.id} pass not recorded in ctl/step.log`);
      }
      if (blocked.has(r.case)) fails.push(`audit: ${r.id} pass for blocked ${r.case}`);
    }
  }
  const built = buildSha(run);
  if (built !== sha) fails.push(`audit: build sha ${built || 'none'} is not ${sha}`);
  for (const id of malformedIds(walkerBody(run))) fails.push(`audit: ${id} malformed row`);
  if (/^verdict: not run/.test(verdict)) return fails;
  const walked = devices(run);
  const { cases } = parseCases(readOr(path.join(run, 'in', 'cases.md'), ''));
  for (const c of cases) {
    for (const t of (c.tokens || []).filter((x) => walked.includes(x))) {
      // A screen image (S) or a note (I) says nothing about the case's result.
      if (!rows.some((r) => 'PDG'.includes(r.kind) && r.case === c.id && r.device === t)) fails.push(`audit: ${c.id} no row on ${t}`);
    }
  }
  for (const s of parseScreens(readOr(path.join(run, 'in', 'screens.md'), ''))) {
    for (const t of s.tokens.filter((x) => walked.includes(x))) {
      const img = fs.existsSync(path.join(run, 'screens', `${s.id}-${t}.png`));
      const gap = rows.some((r) => r.kind === 'G' && r.case === s.id && r.device === t);
      if (!img && !gap) fails.push(`audit: ${s.id} no image or G row on ${t}`);
    }
  }
  const metro = readOr(path.join(run, 'metro.log'), '');
  for (const t of walked) {
    if (BUNDLED[t] && !metro.includes(BUNDLED[t])) fails.push(`audit: no ${BUNDLED[t]} line in metro.log`);
  }
  return fails;
}

function passedCount(rows) {
  const bad = new Set(rows.filter((r) => r.kind === 'D' || r.kind === 'G').map((r) => r.case));
  return new Set(rows.filter((r) => r.kind === 'P' && !bad.has(r.case)).map((r) => r.case)).size;
}

function main(argv) {
  const [cmd, run, sha] = argv;
  if (cmd === 'finalize' && run) {
    process.stdout.write(finalize(run) + '\n');
    return 0;
  }
  if (cmd === 'check' && run && sha) {
    if (!fs.existsSync(path.join(run, 'result.md'))) {
      process.stdout.write('audit: no result\n');
      return 2;
    }
    const fails = check(run, sha);
    for (const f of fails) process.stdout.write(f + '\n');
    return fails.length ? 1 : 0;
  }
  process.stdout.write('audit: usage: audit.js finalize <run> | check <run> <sha>\n');
  return 2;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { readRows, finalize, check, passedCount };

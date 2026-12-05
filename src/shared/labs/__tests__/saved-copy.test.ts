import { FIXTURE } from '../fixtures';
import { savedCopyLabel } from '../saved-copy';
import type { LabsSnapshot } from '../types';

const network = (savedAt: Date): LabsSnapshot => ({ source: 'network', report: FIXTURE, savedAt: savedAt.toISOString() });
const cached = (reason: 'offline' | 'server', savedAt: Date): LabsSnapshot => ({
  source: 'cache',
  report: FIXTURE,
  savedAt: savedAt.toISOString(),
  reason,
});

test.each([
  ['network', network(new Date(2026, 11, 3, 7, 40)), undefined],
  ['cache, offline', cached('offline', new Date(2026, 11, 3, 7, 40)), 'Offline · showing what was saved at 7:40 AM'],
  ['cache, server', cached('server', new Date(2026, 11, 3, 7, 40)), "Couldn't update · showing what was saved at 7:40 AM"],
  ['cache, offline at midnight', cached('offline', new Date(2026, 11, 3, 0, 0)), 'Offline · showing what was saved at 12:00 AM'],
  ['cache, server the day before', cached('server', new Date(2026, 11, 2, 23, 59)), "Couldn't update · showing what was saved on Dec 2"],
])('v3f u1 AC 1 %s', (_name, snapshot, label) => {
  expect(savedCopyLabel(snapshot, '2026-12-03')).toBe(label);
});

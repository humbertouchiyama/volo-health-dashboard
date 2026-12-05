/** @jest-environment ./jest/time-zone-environment.js */
import { clockTime, signedChange, wallTime } from '../format';

declare function setTimeZone(zone: string | undefined): void; // jest/time-zone-environment.js
setTimeZone('America/Sao_Paulo'); // volo-c1 u1

test('AC 2 wall time is 12-hour with no leading zero on the hour', () => {
  expect(['00:05', '08:00', '12:00', '23:59'].map(wallTime)).toEqual(['12:05 AM', '8:00 AM', '12:00 PM', '11:59 PM']);
});

test('AC 2 clock time reads an instant as local wall time', () => {
  expect(clockTime(new Date(2026, 11, 3, 7, 40).toISOString())).toBe('7:40 AM');
});

test('AC 3 changes are signed, with a true minus', () => {
  expect([4, -11, 0].map(signedChange)).toEqual(['+4', '\u221211', '\u00b10']);
});

test('AC 9 an instant formats in device-local time', () => {
  expect(clockTime('2026-12-03T10:40:00Z')).toBe('7:40 AM');
});

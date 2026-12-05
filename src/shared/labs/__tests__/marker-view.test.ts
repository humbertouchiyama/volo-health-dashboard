/** @jest-environment ./jest/time-zone-environment.js */
import { FIXTURE } from '../fixtures';
import { findMarker, labsFocusHref, markerSummary, monthOf, rangeText } from '../marker-view';

declare function setTimeZone(zone: string | undefined): void; // jest/time-zone-environment.js

const hemoglobin = () => findMarker(FIXTURE.markers, 'Hemoglobin')!;

test('AC 4 the Hemoglobin summary is the latest draw', () => {
  expect(markerSummary(hemoglobin(), FIXTURE.tests)).toMatchObject({
    id: 'hemoglobin',
    name: 'Hemoglobin',
    description: 'The protein in red blood cells that carries oxygen.',
    value: '15.1',
    unit: 'g/dL',
    flag: 'IN RANGE',
    rangeText: '13.5–17.5',
    change: '+0.1 VS AUG',
  });
  const { bar } = markerSummary(hemoglobin(), FIXTURE.tests);
  expect(bar.bandLeft).toBeCloseTo(31.25);
  expect(bar.bandWidth).toBeCloseTo(50);
  expect(bar.mark).toBeCloseTo(51.25);
});

test('AC 4 a given draw is summarised', () => {
  expect(markerSummary(hemoglobin(), FIXTURE.tests, 0)).toMatchObject({ value: '14.8', change: 'FIRST TEST' });
});

test('AC 4 findMarker matches the exact name only', () => {
  expect(findMarker(FIXTURE.markers, 'Hemoglobin')?.id).toBe('hemoglobin');
  expect(findMarker(FIXTURE.markers, 'hemoglobin')).toBeUndefined();
  expect(findMarker(FIXTURE.markers, 'Hemo')).toBeUndefined();
});

test('a null or zero floor reads as under', () => {
  expect(rangeText(null, 100)).toBe('<100');
  expect(rangeText(0, 1)).toBe('<1');
  expect(rangeText(7, 35)).toBe('7–35');
});

test('the focus link names the marker and the area it came from', () => {
  expect(labsFocusHref('hemoglobin', 'lung')).toEqual({ pathname: '/labs-focus', params: { marker: 'hemoglobin', from: 'lung' } });
});

describe('west of UTC', () => {
  beforeAll(() => setTimeZone('America/Los_Angeles'));
  afterAll(() => setTimeZone(undefined));

  test('AC 13 the month is the calendar month of the date', () => {
    expect(monthOf('2026-11-01')).toBe('NOV');
  });
});

import { describe, expect, test } from 'vitest';

import { bucketLabel, niceMax, percentChange, periodFor, zonedMidnight } from './period';

// 15 Dec 2026, 10:30 in Zurich (CET, UTC+1).
const now = new Date('2026-12-15T09:30:00Z');

describe('periodFor', () => {
	test('today starts at midnight in Zurich, in hours, against yesterday until now', () => {
		const period = periodFor('today', now);
		expect(period.from.toISOString()).toBe('2026-12-14T23:00:00.000Z');
		expect(period.bucket).toBe('hour');
		expect(period.previous).toEqual({
			from: new Date('2026-12-14T12:30:00Z'),
			to: new Date('2026-12-14T23:00:00Z')
		});
	});

	test('7 and 30 days include today, in days', () => {
		expect(periodFor('7d', now).from.toISOString()).toBe('2026-12-08T23:00:00.000Z');
		expect(periodFor('30d', now)).toMatchObject({
			from: new Date('2026-11-15T23:00:00Z'),
			bucket: 'day'
		});
	});

	test('year to date starts on 1 January; 12 months in weeks', () => {
		expect(periodFor('ytd', now)).toMatchObject({
			from: new Date('2025-12-31T23:00:00Z'),
			bucket: 'week'
		});
		expect(periodFor('1y', now).bucket).toBe('week');
	});

	test('all time starts at the first activity and has nothing to compare with', () => {
		const period = periodFor('all', now, new Date('2023-05-01T00:00:00Z'));
		expect(period).toMatchObject({ from: new Date('2023-05-01T00:00:00Z'), bucket: 'month' });
		expect(period.previous).toBeNull();
		expect(periodFor('all', now, null).from).toEqual(zonedMidnight(now));
	});

	test('midnight follows daylight saving time', () => {
		expect(zonedMidnight(new Date('2026-07-01T12:00:00Z')).toISOString()).toBe(
			'2026-06-30T22:00:00.000Z'
		);
	});

	test('midnight is right on the days the clocks change', () => {
		// 29 Mar 2026: CET to CEST at 02:00. 25 Oct 2026: CEST to CET at 03:00.
		expect(zonedMidnight(new Date('2026-03-29T10:00:00Z')).toISOString()).toBe(
			'2026-03-28T23:00:00.000Z'
		);
		expect(zonedMidnight(new Date('2026-10-25T10:00:00Z')).toISOString()).toBe(
			'2026-10-24T22:00:00.000Z'
		);
		expect(periodFor('today', new Date('2026-10-25T10:00:00Z')).from.toISOString()).toBe(
			'2026-10-24T22:00:00.000Z'
		);
	});

	test('ranges across a clock change start at local midnight', () => {
		// 27 Oct 2026 (CET); 7 days back is 21 Oct (CEST).
		expect(periodFor('7d', new Date('2026-10-27T10:00:00Z')).from.toISOString()).toBe(
			'2026-10-20T22:00:00.000Z'
		);
		// 2 Apr 2026 (CEST); 30 days back is 4 Mar (CET).
		expect(periodFor('30d', new Date('2026-04-02T10:00:00Z')).from.toISOString()).toBe(
			'2026-03-03T23:00:00.000Z'
		);
		// 1 Jul 2026 (CEST); 1 January is CET.
		expect(periodFor('ytd', new Date('2026-07-01T10:00:00Z')).from.toISOString()).toBe(
			'2025-12-31T23:00:00.000Z'
		);
	});
});

describe('helpers', () => {
	test('percentChange', () => {
		expect(percentChange(12, 10)).toBe(20);
		expect(percentChange(5, 0)).toBeNull();
		expect(percentChange(0, 0)).toBe(0);
		expect(percentChange(3, null)).toBeNull();
	});

	test('niceMax rounds up to 1, 2, 2.5 or 5 × 10^n', () => {
		expect([0, 3, 7, 23, 180, 4100].map(niceMax)).toEqual([1, 3, 10, 25, 200, 5000]);
	});

	test('bucketLabel reads wall-clock bucket starts as they are', () => {
		expect(bucketLabel('2026-12-13T14:00', 'hour')).toBe('14:00');
		expect(bucketLabel('2026-12-13T00:00', 'day')).toBe('13 Dec');
		expect(bucketLabel('2026-12-01T00:00', 'month')).toBe('Dec 2026');
	});
});

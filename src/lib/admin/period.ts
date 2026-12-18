// Time ranges of the admin dashboards (Stats, Marketing): which period a range
// covers, the period before it for comparison, and the chart bucket size. Runs in
// the browser and on the server.
//
// Days start at midnight in ADMIN_TIME_ZONE, the operator's time zone, so "today"
// means the operator's today on any server.

export const ADMIN_TIME_ZONE = 'Europe/Zurich';

export const RANGES = ['today', '7d', '30d', 'ytd', '1y', 'all'] as const;
export type RangeKey = (typeof RANGES)[number];

/** The range a dashboard shows when the URL names none (or an unknown one). */
export const DEFAULT_RANGE: RangeKey = '7d';

export const RANGE_LABELS: Record<RangeKey, string> = {
	today: 'Today',
	'7d': '7 days',
	'30d': '30 days',
	ytd: 'Year to date',
	'1y': '12 months',
	all: 'All time'
};

export type Bucket = 'hour' | 'day' | 'week' | 'month';

export type Period = {
	key: RangeKey;
	from: Date;
	to: Date;
	/** The period just before, of the same length. Null for "all". */
	previous: { from: Date; to: Date } | null;
	bucket: Bucket;
};

const DAY = 86_400_000;

export const isRange = (value: string | null): value is RangeKey =>
	RANGES.includes(value as RangeKey);

// --- Periods ---

const zonedParts = new Intl.DateTimeFormat('en-CA', {
	timeZone: ADMIN_TIME_ZONE,
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit',
	hourCycle: 'h23'
});

/** Wall-clock date and time of `at` in ADMIN_TIME_ZONE. */
function wallClockOf(at: Date) {
	const parts = zonedParts.formatToParts(at);
	const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
	return {
		year: get('year'),
		month: get('month'),
		day: get('day'),
		hour: get('hour'),
		minute: get('minute'),
		second: get('second')
	};
}

/** How far ADMIN_TIME_ZONE is ahead of UTC at `at`, in milliseconds. */
function zoneOffset(at: Date): number {
	const { year, month, day, hour, minute, second } = wallClockOf(at);
	const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
	return wallAsUtc - (at.getTime() - at.getMilliseconds());
}

/**
 * The instant midnight starts the calendar day `year-month-day` in ADMIN_TIME_ZONE.
 * Days out of range roll over (day 0 is the last of the month before).
 */
function startOfZonedDay(year: number, month: number, day: number): Date {
	const wallAsUtc = Date.UTC(year, month - 1, day);
	// The offset at UTC midnight can differ from the one at local midnight (on the day
	// the clocks change), so check it again at the first guess. Zurich never changes
	// its clocks at midnight, so local midnight always exists exactly once.
	const guess = wallAsUtc - zoneOffset(new Date(wallAsUtc));
	return new Date(wallAsUtc - zoneOffset(new Date(guess)));
}

/** Midnight in ADMIN_TIME_ZONE of the day `now` falls on. */
export function zonedMidnight(now: Date): Date {
	const { year, month, day } = wallClockOf(now);
	return startOfZonedDay(year, month, day);
}

/**
 * The period of a range ending `now`. `first` is the oldest recorded activity (for
 * "all"). Buckets keep charts readable: hours for today, days up to two months,
 * weeks up to a year, months beyond.
 */
export function periodFor(key: RangeKey, now: Date, first: Date | null = null): Period {
	const to = now;
	const today = wallClockOf(now);
	const midnight = startOfZonedDay(today.year, today.month, today.day);
	// Calendar days, not 24-hour steps: a day the clocks change lasts 23 or 25 hours.
	const daysBack = (days: number) => startOfZonedDay(today.year, today.month, today.day - days);
	const back = (from: Date, bucket: Bucket): Period => {
		const length = to.getTime() - from.getTime();
		return {
			key,
			from,
			to,
			bucket,
			previous: { from: new Date(from.getTime() - length), to: from }
		};
	};
	switch (key) {
		case 'today':
			return back(midnight, 'hour');
		case '7d':
			return back(daysBack(6), 'day');
		case '30d':
			return back(daysBack(29), 'day');
		case 'ytd': {
			const january1 = startOfZonedDay(today.year, 1, 1);
			return back(january1, to.getTime() - january1.getTime() > 62 * DAY ? 'week' : 'day');
		}
		case '1y':
			return back(daysBack(364), 'week');
		case 'all': {
			const from = first && first < now ? first : midnight;
			const span = to.getTime() - from.getTime();
			const bucket: Bucket = span > 400 * DAY ? 'month' : span > 62 * DAY ? 'week' : 'day';
			return { key, from, to, bucket, previous: null };
		}
	}
}

/** Change against the previous period in percent; null when there is nothing to compare. */
export function percentChange(current: number, previous: number | null): number | null {
	if (previous === null) return null;
	if (previous === 0) return current === 0 ? 0 : null;
	return Math.round(((current - previous) / previous) * 100);
}

// --- Labels ---

// Bucket starts arrive as ADMIN_TIME_ZONE wall-clock text ("2026-12-13T14:00"):
// formatted as UTC, they show exactly those digits.
const wallClock = (at: string) => new Date(`${at}:00Z`);
const format = (options: Intl.DateTimeFormatOptions) =>
	new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' });
const hourFormat = format({ hour: '2-digit', minute: '2-digit' });
const dayFormat = format({ day: 'numeric', month: 'short' });
const weekdayFormat = format({ weekday: 'short', day: 'numeric', month: 'short' });
const monthFormat = format({ month: 'short', year: 'numeric' });

/** Short axis label for a bucket. */
export function bucketLabel(at: string, bucket: Bucket): string {
	const date = wallClock(at);
	switch (bucket) {
		case 'hour':
			return hourFormat.format(date);
		case 'day':
		case 'week':
			return dayFormat.format(date);
		case 'month':
			return monthFormat.format(date);
	}
}

/** What a bucket covers, for tooltips and tables. */
export function bucketTitle(at: string, bucket: Bucket): string {
	const date = wallClock(at);
	switch (bucket) {
		case 'hour':
			return `${weekdayFormat.format(date)}, ${hourFormat.format(date)}`;
		case 'day':
			return weekdayFormat.format(date);
		case 'week':
			return `Week of ${dayFormat.format(date)}`;
		case 'month':
			return monthFormat.format(date);
	}
}

/** "16 Nov 2026" in ADMIN_TIME_ZONE. */
export const periodDateLabel = (iso: string | Date) =>
	new Intl.DateTimeFormat('en-GB', {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		timeZone: ADMIN_TIME_ZONE
	}).format(new Date(iso));

/** A round upper bound for a chart axis: 1, 2, 2.5 or 5 × 10^n. */
export function niceMax(value: number): number {
	if (value <= 4) return Math.max(1, Math.ceil(value));
	const exponent = 10 ** Math.floor(Math.log10(value));
	for (const step of [1, 2, 2.5, 5, 10]) if (value <= step * exponent) return step * exponent;
	return 10 * exponent;
}

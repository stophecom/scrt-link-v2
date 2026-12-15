// Time ranges of the admin dashboards (Stats, Marketing): which period a range
// covers, the period before it for comparison, and the chart bucket size. Runs in
// the browser and on the server.
//
// Days start at midnight in ADMIN_TIME_ZONE, the operator's time zone, so "today"
// means the operator's today on any server.

export const ADMIN_TIME_ZONE = 'Europe/Zurich';

export const RANGES = ['today', '7d', '30d', 'ytd', '1y', 'all'] as const;
export type RangeKey = (typeof RANGES)[number];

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

/** Midnight in ADMIN_TIME_ZONE of the day `now` falls on. */
export function zonedMidnight(now: Date): Date {
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone: ADMIN_TIME_ZONE,
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(now);
	const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
	const sinceMidnight = ((get('hour') * 60 + get('minute')) * 60 + get('second')) * 1000;
	return new Date(now.getTime() - sinceMidnight - now.getMilliseconds());
}

/**
 * The period of a range ending `now`. `first` is the oldest recorded activity (for
 * "all"). Buckets keep charts readable: hours for today, days up to two months,
 * weeks up to a year, months beyond.
 */
export function periodFor(key: RangeKey, now: Date, first: Date | null = null): Period {
	const to = now;
	const midnight = zonedMidnight(now);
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
			return back(new Date(midnight.getTime() - 6 * DAY), 'day');
		case '30d':
			return back(new Date(midnight.getTime() - 29 * DAY), 'day');
		case 'ytd': {
			const year = new Intl.DateTimeFormat('en-CA', {
				timeZone: ADMIN_TIME_ZONE,
				year: 'numeric'
			}).format(now);
			const january1 = zonedMidnight(new Date(`${year}-01-01T12:00:00Z`));
			return back(january1, to.getTime() - january1.getTime() > 62 * DAY ? 'week' : 'day');
		}
		case '1y':
			return back(new Date(midnight.getTime() - 364 * DAY), 'week');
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

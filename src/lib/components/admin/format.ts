// Number and date formatting for the admin dashboards (browser and server). The
// admin area is for the operator, in English.

const numberFormat = new Intl.NumberFormat('en');
const compactFormat = new Intl.NumberFormat('en', {
	notation: 'compact',
	maximumFractionDigits: 1
});

/** 12,345 */
export const formatCount = (value: number) => numberFormat.format(value);

/** 12.3K: for axis labels, where space is short. */
export const formatCompact = (value: number) => compactFormat.format(value);

/** 1.2 GB */
export const formatBytes = (bytes: number) => {
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	let value = bytes;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit++;
	}
	return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
};

/** 12 Dec 2026, 14:05 in the viewer's time zone. */
export const formatDateTime = (date: Date | string) =>
	new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(
		new Date(date)
	);

const relativeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** "3 hours ago", "in 2 days". */
export const formatRelative = (date: Date | string, now = Date.now()) => {
	const seconds = (new Date(date).getTime() - now) / 1000;
	const steps: [Intl.RelativeTimeFormatUnit, number][] = [
		['second', 60],
		['minute', 60],
		['hour', 24],
		['day', 30],
		['month', 12],
		['year', Infinity]
	];
	let value = seconds;
	for (const [unit, size] of steps) {
		if (Math.abs(value) < size) return relativeFormat.format(Math.round(value), unit);
		value /= size;
	}
	return relativeFormat.format(Math.round(value), 'year');
};

/** 1m 05s, 450 ms */
export const formatDuration = (milliseconds: number) => {
	if (milliseconds < 1000) return `${Math.round(milliseconds)} ms`;
	const seconds = Math.round(milliseconds / 1000);
	return seconds < 60
		? `${seconds} s`
		: `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
};

/** Part of a whole in percent, rounded; 0 for an empty whole. */
export const percentOf = (part: number, whole: number) =>
	whole ? Math.round((part / whole) * 100) : 0;

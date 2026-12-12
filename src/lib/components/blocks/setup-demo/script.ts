// Timing for the setup demo on /business (runs in the browser and during SSR).
// Every visual is derived from one time `t` in demo seconds, so playing and jumping
// between steps are deterministic seeks.

import { clamp } from '../white-label-demo/timeline';

/** Demo-second boundaries of the three steps (sign up, domain, customize & publish). */
export const STEP_TIMES = [0, 7, 15, 25] as const;
export const END = STEP_TIMES[STEP_TIMES.length - 1];

/** Moments within each step where the scene is complete; used as the reduced-motion frame. */
export const STEP_DONE_TIMES = [6.8, 14.8, END];

// --- Step 1: sign up, then the welcome wizard creates the organization ---
export const SIGNUP = {
	email: [0.6, 2.2],
	continue: 3.1,
	wizard: 3.8,
	org: [4.3, 5.3],
	save: 5.9,
	created: 6.2
} as const;

// --- Step 2: white-label page, domain form, DNS record, verification ---
export const DOMAIN = {
	name: [7.4, 8.2],
	domain: [8.4, 9.6],
	save: 10.3,
	pending: 10.6,
	refresh: 12.5,
	verified: 13.2
} as const;

// --- Step 3: website editor with live preview, then publish ---
export const EDIT = {
	logo: 16.1,
	primary: 17.1,
	dark: 18.1,
	title: [18.8, 20.0],
	publish: 20.7,
	saved: 21.1,
	live: 21.8
} as const;

/** Index of the step playing at `t` (the last step owns the final frame). */
export const stepAt = (t: number) => {
	for (let i = STEP_TIMES.length - 2; i >= 0; i--) if (t >= STEP_TIMES[i]) return i;
	return 0;
};

/** 0 → 1 progress through step `i` at time `t`. */
export const stepProgress = (t: number, i: number) =>
	clamp((t - STEP_TIMES[i]) / (STEP_TIMES[i + 1] - STEP_TIMES[i]));

// Cursor path: [time, target]. Targets are `data-target` attributes inside the stage.
export const WAYPOINTS: [number, string][] = [
	[2.3, 'enter'],
	[3.0, 'email-continue'],
	[5.8, 'wizard-save'],
	[10.2, 'domain-save'],
	[12.4, 'domain-refresh'],
	[16.0, 'logo'],
	[17.0, 'primary'],
	[18.0, 'dark'],
	[18.6, 'title'],
	[20.6, 'publish']
];
/** When the cursor is shown: [from, to]. */
export const CURSOR_VISIBLE: [number, number][] = [
	[2.3, 6.4],
	[9.7, 13.4],
	[15.5, 21.4]
];
export const CLICKS = [
	SIGNUP.continue,
	SIGNUP.save,
	DOMAIN.save,
	DOMAIN.refresh,
	EDIT.logo,
	EDIT.primary,
	EDIT.dark,
	18.65,
	EDIT.publish
];

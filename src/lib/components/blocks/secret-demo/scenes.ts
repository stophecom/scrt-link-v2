// Timeline of the "how it works" demo on the secret-type pages. Like the white-label demo,
// every visual is derived from a single time `t` (seconds), so steps can seek and loop.
import { SecretType } from '#lib/data/enums.ts';

import { prog, scramble, typed, window4 } from '../white-label-demo/timeline';
/** Secret Requests run the other way round, so they are a demo type but not a SecretType. */
export const REQUEST = 'request';
export type DemoType = SecretType | typeof REQUEST;
export type ScreenView =
	| 'compose'
	| 'link'
	| 'reveal'
	| 'visited'
	| 'destroyed'
	/** Secret Request: the responder's page, then the requester reading the answer. */
	| 'respond'
	| 'inbox';

export const DURATION = 15;

export type StepId = 'create' | 'share' | 'reveal';
export const steps: { id: StepId; start: number }[] = [
	{ id: 'create', start: 0 },
	{ id: 'share', start: 4.9 },
	{ id: 'reveal', start: 7.8 }
];

/** Language-neutral sample content. */
export const demoUrl = 'https://meet.example.com/x7k-29q';
export const demoFile = { name: 'contract-final.pdf', image: 'IMG_0412.jpg', size: '2.4 MB' };
export const demoTimer = 3;
/** What the responder sends back to a Secret Request. */
export const demoAnswer = 'Xk7#mQ2v!pR9-staging';

type CursorTrack = {
	/** [time, target] pairs. Targets are elements measured in the screen, or 'offBottom'. */
	waypoints: [number, string][];
	visible: [number, number][];
	taps: number[];
};

// Shared part: tap "create" then "copy".
const createAndCopy: CursorTrack = {
	waypoints: [
		[2.6, 'offBottom'],
		[3.5, 'create'],
		[4.9, 'create'],
		[5.9, 'copy']
	],
	visible: [[2.6, 6.8]],
	taps: [3.8, 6.2]
};

const pick: CursorTrack = {
	waypoints: [
		[0.1, 'offBottom'],
		[0.8, 'drop']
	],
	visible: [[0.1, 1.5]],
	taps: [1.0]
};

const revealAction = (from: number, at: number): CursorTrack => ({
	waypoints: [
		[from, 'offBottom'],
		[at - 0.2, 'action']
	],
	visible: [[from, at + 0.6]],
	taps: [at]
});

const merge = (...tracks: CursorTrack[]): CursorTrack => ({
	waypoints: tracks.flatMap((c) => c.waypoints).sort((a, b) => a[0] - b[0]),
	visible: tracks.flatMap((c) => c.visible),
	taps: tracks.flatMap((c) => c.taps)
});

export const cursorTracks: Record<DemoType, CursorTrack> = {
	[SecretType.TEXT]: merge(createAndCopy, revealAction(9.8, 10.8)),
	[SecretType.FILE]: merge(pick, createAndCopy, revealAction(8.6, 9.4)),
	[SecretType.SNAP]: merge(pick, createAndCopy),
	[SecretType.REDIRECT]: createAndCopy,
	[SecretType.NEOGRAM]: createAndCopy,
	[REQUEST]: merge(createAndCopy, revealAction(9.9, 10.8))
};

/** Moments the screen cuts to another page (sender → recipient, redirect → destination). */
const cuts: Record<DemoType, number[]> = {
	[SecretType.TEXT]: [7.8],
	[SecretType.FILE]: [7.8],
	[SecretType.SNAP]: [7.8],
	[SecretType.REDIRECT]: [7.8, 9.8, 12.4],
	[SecretType.NEOGRAM]: [7.8],
	// Requester → responder → back to the requester's account.
	[REQUEST]: [7.8, 11.8]
};

/** A representative still per step, used when motion is reduced. */
export const posters: Record<DemoType, Record<StepId, number>> = {
	[SecretType.TEXT]: { create: 3.0, share: 6.6, reveal: 9.6 },
	[SecretType.FILE]: { create: 3.0, share: 6.6, reveal: 10.2 },
	[SecretType.SNAP]: { create: 3.0, share: 6.6, reveal: 9.2 },
	[SecretType.REDIRECT]: { create: 3.0, share: 6.6, reveal: 10.6 },
	[SecretType.NEOGRAM]: { create: 3.0, share: 6.6, reveal: 11.4 },
	[REQUEST]: { create: 3.0, share: 6.6, reveal: 13.8 }
};

const countdown = (t: number, start: number) =>
	t < start ? demoTimer : Math.max(0, Math.ceil(demoTimer - (t - start)));

/** Everything the screen shows at time `t`. */
export function sceneAt(type: DemoType, t: number, secret: string) {
	const content = type === SecretType.REDIRECT ? demoUrl : secret;
	const dip = Math.max(
		0,
		...cuts[type].map((c) => window4(t, c - 0.25, c - 0.05, c + 0.05, c + 0.25))
	);

	const base = {
		text: t < 4.9 ? typed(content, t, 0.4, 2.6) : '',
		showCaret: t > 0.3 && t < 3.7,
		picked: t >= 1.2,
		pressed: null as 'create' | 'copy' | 'action' | null,
		loading: t >= 3.95 && t < 4.9,
		copied: t >= 6.3,
		revealText: '',
		progress: 0,
		countdown: null as number | null,
		/** 1 → 0: time left on the neogram's countdown bar. */
		remaining: 1,
		/** 0 → 1: the neogram's closing line types out. */
		outro: 0,
		burn: 0,
		/** Secret Request: the responder's typed answer. */
		answer: '',
		/** Secret Request: the response is being encrypted and submitted. */
		sending: false,
		/** Secret Request: the requester's browser is decrypting the response. */
		decrypting: false
	};
	const press = (at: number) => t >= at && t < at + 0.2;
	if (press(3.8)) base.pressed = 'create';
	if (press(6.2)) base.pressed = 'copy';

	let view: ScreenView = t < 4.9 ? 'compose' : t < 7.8 ? 'link' : 'reveal';

	if (view === 'reveal') {
		switch (type) {
			case REQUEST:
				if (t < 11.8) {
					view = 'respond';
					// The note decrypts from the link fragment, then the responder types the answer.
					base.revealText = scramble(secret, prog(t, 8.1, 8.9), Math.floor(t * 20));
					base.answer = typed(demoAnswer, t, 9.0, 10.2);
					base.showCaret = t > 8.9 && t < 10.5;
					if (press(10.8)) base.pressed = 'action';
					base.sending = t >= 10.95;
				} else {
					view = 'inbox';
					base.revealText = scramble(demoAnswer, prog(t, 12.3, 13.3), Math.floor(t * 20));
					base.decrypting = t < 13.3;
				}
				break;
			case SecretType.TEXT:
				base.revealText = scramble(secret, prog(t, 8.2, 9.2), Math.floor(t * 20));
				if (press(10.8)) base.pressed = 'action';
				base.burn = prog(t, 11.0, 11.8);
				if (t >= 12.0) view = 'destroyed';
				break;
			case SecretType.FILE:
				base.revealText = scramble(demoFile.name, prog(t, 8.1, 8.8), Math.floor(t * 20));
				if (press(9.4)) base.pressed = 'action';
				base.progress = prog(t, 9.5, 10.9);
				base.burn = prog(t, 11.6, 12.3);
				if (t >= 12.4) view = 'destroyed';
				break;
			case SecretType.SNAP:
				base.countdown = countdown(t, 8.4);
				base.burn = prog(t, 11.4, 12.1);
				if (t >= 12.2) view = 'destroyed';
				break;
			case SecretType.REDIRECT:
				base.revealText = scramble(demoUrl, prog(t, 8.1, 9.2), Math.floor(t * 20));
				if (t >= 9.8) view = 'visited';
				if (t >= 12.4) view = 'destroyed';
				break;
			case SecretType.NEOGRAM:
				// Like the real page: type the message, then the countdown bar and the closing line.
				base.revealText = typed(secret, t, 8.3, 10.0);
				base.countdown = t >= 10.0 ? countdown(t, 10.0) : null;
				base.remaining = 1 - prog(t, 10.0, 10.0 + demoTimer);
				base.outro = prog(t, 10.2, 11.2);
				base.burn = prog(t, 13.1, 13.7);
				if (t >= 13.9) view = 'destroyed';
				break;
		}
	}

	return { ...base, view, dip };
}

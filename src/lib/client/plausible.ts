// Plausible Analytics, via Plausible's official npm tracker (@plausible-analytics/tracker).
// Browser only: every export is a no-op during SSR.
//
// The tracker can be initialised only once per page load, and `track()` throws before
// `init()`. Pageviews are enabled only by the (app) layout; white-label sites send custom
// events without pageviews. Whichever comes first decides, so the (app) layout must call
// `enableAutoPageviews()` before any child component tracks an event (see its JSDoc).

import { type CustomProperties, init, track } from '@plausible-analytics/tracker';

import { browser, dev } from '$app/env';

let initialized = false;

const ensureInitialized = (autoCapturePageviews: boolean) => {
	if (initialized) return;
	initialized = true;

	// Analytics must never break the page: this runs while the (app) layout hydrates.
	try {
		init({
			domain: 'scrt.link',
			// In production, events go to our own origin, which vercel.json rewrites to Plausible,
			// so ad blockers that block plausible.io don't drop them.
			endpoint: `${dev ? 'https://plausible.io' : location.origin}/api/event`,
			captureOnLocalhost: true,
			autoCapturePageviews
		});
	} catch (error) {
		console.warn('Plausible: init failed', error);
	}
};

// --- Pageviews ---

/**
 * Start tracking pageviews: one now, and one per client-side navigation to a new
 * pathname (the tracker wraps `history.pushState` and listens to `popstate`).
 * Call from the (app) layout's script body, not `onMount`: children mount first,
 * and an event they track would otherwise initialise the tracker without pageviews.
 */
export const enableAutoPageviews = () => {
	if (!browser) return;
	ensureInitialized(true);
};

// --- Custom events ---

/** Track a Plausible custom event with optional custom properties. */
export const trackEvent = (eventName: string, props?: CustomProperties) => {
	if (!browser) return;
	ensureInitialized(false);
	// Called from submit handlers (secret creation): a tracking error must not abort them.
	try {
		track(eventName, { props });
	} catch (error) {
		console.warn('Plausible: track failed', error);
	}
};

const SIGNUP_TRACKING_COOKIE = 'signup-tracking';

/**
 * Fire a one-off Plausible "Signup" event when the server flagged a brand-new
 * user via the `signup-tracking` cookie (value = signup method). Reads and clears
 * the cookie so the event fires exactly once. Call on mount of the post-signup
 * landing page (set-password), not globally.
 */
export const consumeSignupTracking = () => {
	if (!browser) return;

	const method = document.cookie
		.split('; ')
		.find((c) => c.startsWith(`${SIGNUP_TRACKING_COOKIE}=`))
		?.split('=')[1];

	if (!method) return;

	document.cookie = `${SIGNUP_TRACKING_COOKIE}=; path=/; max-age=0`;
	trackEvent('Signup', { method, whiteLabelDomain: window.location.host });
};

/**
 * Fire a Plausible "Subscription" event tagged with the subscribed tier. Call on
 * mount of the post-checkout landing page (upgrade-success), which only renders
 * after a resolvable Stripe checkout.
 */
export const trackSubscription = (subscriptionTier: string) => {
	if (!browser) return;
	trackEvent('Subscription', { subscriptionTier, whiteLabelDomain: window.location.host });
};

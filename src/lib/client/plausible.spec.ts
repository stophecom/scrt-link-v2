import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const tracker = vi.hoisted(() => ({ init: vi.fn(), track: vi.fn() }));

vi.mock('@plausible-analytics/tracker', () => tracker);
vi.mock('$app/env', () => ({ browser: true, dev: false }));

// The module keeps "initialised" state, so each test imports a fresh copy.
const load = async () => {
	vi.resetModules();
	return import('./plausible.ts');
};

describe('plausible', () => {
	beforeEach(() => {
		tracker.init.mockClear();
		tracker.track.mockClear();
		vi.stubGlobal('location', { origin: 'https://scrt.link', host: 'scrt.link' });
		vi.stubGlobal('window', { location: { host: 'scrt.link' } });
		vi.stubGlobal('document', { cookie: '' });
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('initialises once with pageviews, sending events to our own origin', async () => {
		const { enableAutoPageviews, trackEvent } = await load();

		enableAutoPageviews();
		enableAutoPageviews();
		trackEvent('SecretCreation', { secretType: 'text' });

		expect(tracker.init).toHaveBeenCalledTimes(1);
		expect(tracker.init).toHaveBeenCalledWith({
			domain: 'scrt.link',
			endpoint: 'https://scrt.link/api/event',
			captureOnLocalhost: true,
			autoCapturePageviews: true
		});
		expect(tracker.track).toHaveBeenCalledWith('SecretCreation', {
			props: { secretType: 'text' }
		});
	});

	it('tracks an event without pageviews when nothing enabled them (white-label)', async () => {
		const { trackEvent } = await load();

		trackEvent('SecretCreation', { secretType: 'request' });

		expect(tracker.init).toHaveBeenCalledTimes(1);
		expect(tracker.init.mock.calls[0][0]).toMatchObject({ autoCapturePageviews: false });
		expect(tracker.track).toHaveBeenCalledTimes(1);
	});

	it('fires Signup once from the signup-tracking cookie and clears it', async () => {
		const { consumeSignupTracking } = await load();
		document.cookie = 'foo=bar; signup-tracking=google';

		consumeSignupTracking();

		expect(tracker.track).toHaveBeenCalledWith('Signup', {
			props: { method: 'google', whiteLabelDomain: 'scrt.link' }
		});
		expect(document.cookie).toBe('signup-tracking=; path=/; max-age=0');
	});

	it('does nothing without the signup-tracking cookie', async () => {
		const { consumeSignupTracking } = await load();

		consumeSignupTracking();

		expect(tracker.init).not.toHaveBeenCalled();
		expect(tracker.track).not.toHaveBeenCalled();
	});

	it('never throws when the tracker does', async () => {
		const { enableAutoPageviews, trackEvent } = await load();
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		tracker.init.mockImplementationOnce(() => {
			throw new Error('ResizeObserver is not defined');
		});
		tracker.track.mockImplementationOnce(() => {
			throw new Error('boom');
		});

		expect(() => enableAutoPageviews()).not.toThrow();
		expect(() => trackEvent('SecretCreation')).not.toThrow();
		expect(warn).toHaveBeenCalledTimes(2);
		warn.mockRestore();
	});

	it('tracks Subscription with the tier', async () => {
		const { trackSubscription } = await load();

		trackSubscription('Secret Agent');

		expect(tracker.track).toHaveBeenCalledWith('Subscription', {
			props: { subscriptionTier: 'Secret Agent', whiteLabelDomain: 'scrt.link' }
		});
	});
});

import { dev } from '$app/environment';

/**
 * Development-only logging.
 *
 * Use this for anything that includes user data (email addresses, OTP codes,
 * invitation tokens, notification endpoints, …). These messages are handy while
 * developing, but must never end up in production logs.
 *
 * For operational logging that is safe in production, use console.log/warn/error
 * directly — but make sure the payload carries no personal data or secrets.
 */
export const devLog = (...args: unknown[]) => {
	if (dev) console.log(...args);
};

export const devWarn = (...args: unknown[]) => {
	if (dev) console.warn(...args);
};

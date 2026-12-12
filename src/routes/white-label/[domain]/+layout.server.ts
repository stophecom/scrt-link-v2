import { error, redirect } from '@sveltejs/kit';

import { isAllowedWithoutMfa, mfaSetupPath } from '#lib/server/mfa-guard.ts';
import { getWhiteLabelSiteOwnerTier } from '#lib/server/whiteLabelSite.ts';
import type { Theme } from '#lib/types.ts';
import { PUBLIC_IMGIX_CDN_URL } from '$app/env/public';

import type { LayoutServerLoad } from './$types';

// Routes excluded from the mandatory encryption guard
const ENCRYPTION_GUARD_EXCLUDED = [
	'/encryption',
	'/set-password',
	'/recover-encryption',
	'/login',
	'/login/password',
	'/signup',
	'/verify-email'
];

export const load: LayoutServerLoad = async ({ locals, url, params }) => {
	const hostNameFromUrl = params.domain || new URL(url).hostname;

	const whiteLabel = locals.whiteLabelSite;
	if (!whiteLabel) {
		throw error(404, 'Site not found.');
	}

	// Site-level access (published, session membership) is enforced in
	// routes/white-label/-guard.ts, which runs before form actions — a check here
	// would only cover page renders, not the actions behind them.

	const { name, logo, logoDarkMode, appIcon, ogImage, theme, enableSecretRequests } = whiteLabel;
	const ownerTier = await getWhiteLabelSiteOwnerTier(whiteLabel);

	const user = locals.user;

	// An organization of the user requires two-factor authentication (see hooks.server.ts).
	if (user?.mfaSetupRequired) {
		const prefix = `/white-label/${hostNameFromUrl}`;
		const relative = new URL(url);
		relative.pathname = url.pathname.replace(prefix, '') || '/';
		if (!isAllowedWithoutMfa(relative)) redirect(302, mfaSetupPath(true));
	}

	// Enforce mandatory encryption setup for authenticated white-label users
	if (user && !user.encryptionEnabled) {
		// Strip the /white-label/domain prefix and any locale prefix (e.g. /en, /de)
		const prefix = `/white-label/${hostNameFromUrl}`;
		let relativePath = url.pathname.replace(prefix, '');
		// Remove locale prefix if present (2-letter or 5-letter like zh-CN)
		relativePath = relativePath.replace(/^\/[a-z]{2}(-[A-Z]{2})?(?=\/|$)/, '');
		const isExcluded = ENCRYPTION_GUARD_EXCLUDED.some(
			(excluded) => relativePath === excluded || relativePath.startsWith(excluded + '/')
		);

		if (!isExcluded) {
			if (!user.hasPassword) {
				redirect(302, '/set-password');
			} else {
				redirect(302, '/encryption');
			}
		}
	}

	const getImageUrl = (src: string | null) =>
		src ? `https://${PUBLIC_IMGIX_CDN_URL}/${src}` : undefined;

	const getLogo = (fileName: string | undefined | null) =>
		fileName ? `https://${PUBLIC_IMGIX_CDN_URL}/${fileName}?auto=compress&w=300` : undefined;

	return {
		user: locals.user,
		ownerTier,
		domain: params.domain,
		name,
		appIcon: getImageUrl(appIcon),
		ogImage: getImageUrl(ogImage),
		logo: getLogo(logo),
		logoDarkMode: getLogo(logoDarkMode),
		theme: theme as Theme,
		enableSecretRequests
	};
};

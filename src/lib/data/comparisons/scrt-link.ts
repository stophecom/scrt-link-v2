// What the comparisons say about scrt.link itself. Shared by every comparison and
// the overview table, so a claim and the plan it depends on can't drift apart.
// Limits mirror `#lib/data/plans.ts`: update both together.
import type { ComparisonOverview } from './types';

export const scrtLinkClaims = {
	files: 'Up to 100 GB (10 MB free)',
	text: 'Up to 100,000 characters (150 free)',
	expiration: '10 minutes – 30 days (24 hours free)',
	viewLimit: 'Up to 1,000 views (paid plans)',
	redirects: 'Yes (free account)',
	requests: 'Yes (Top Secret plans)',
	redirectsAndRequests: 'Redirects free, requests on Top Secret plans',
	api: 'Yes (Top Secret plans)',
	cli: 'Yes (Top Secret plans)',
	browserExtension: 'Chrome, Firefox & Edge (Top Secret plans)',
	teams: 'Yes (Business)',
	withoutAccount: 'Yes (150 characters or 1 MB)'
} as const;

export const scrtLinkOverview: Pick<
	ComparisonOverview,
	'encrypted' | 'openSource' | 'selfHost' | 'shares' | 'maxExpiry' | 'bestFor'
> = {
	encrypted: { verdict: 'yes' },
	openSource: { verdict: 'yes' },
	selfHost: { verdict: 'yes' },
	shares: 'Text, files to 100 GB (paid)',
	maxExpiry: '30 days (paid)',
	bestFor: 'Hosted, end-to-end encrypted, GDPR-compliant sharing'
};

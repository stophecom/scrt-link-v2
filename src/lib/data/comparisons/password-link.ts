import { scrtLinkClaims } from './scrt-link';
import type { Comparison } from './types';

export const passwordLink: Comparison = {
	slug: 'password-link',
	name: 'Password.link',
	website: 'https://password.link',
	category: 'secret-sharing',
	published: true,
	lastVerified: '2026-12-22',

	title: 'scrt.link vs Password.link',
	lead: 'Both encrypt in your browser and keep the full key away from the server. The differences are open source, free limits and price.',

	metaTitle: 'Password.link Alternative — scrt.link vs Password.link',
	metaDescription:
		'Comparing scrt.link and Password.link: client-side encryption, open source, free plan limits, file sharing, custom domains, SSO and pricing, side by side.',
	metaKeywords:
		'password.link alternative, scrt.link vs password.link, one-time password link, zero-knowledge secret sharing, white-label secret sharing',

	summary: `[Password.link](https://password.link) was founded in 2016, is developed and hosted in the EU, and is aimed squarely at IT teams. It encrypts with AES-256-GCM in the browser and splits the key in two: one half goes to the server, the other stays in the link. Neither half is enough on its own, so the service can't decrypt a secret without the link.

On encryption, then, the two make the same promise. What differs is whether you can check it: scrt.link is **open source** under the MIT licence, while Password.link links to no public repository and offers source code access as part of its custom solution.

The other difference is how the plans are built. Password.link meters usage, with **8 secrets a month** on the free plan and 100 on Basic at **$59.99/month**, but includes the API, notifications and audit logs on every plan. scrt.link doesn't meter the number of secrets, and limits size and features by plan instead.`,

	overview: {
		encrypted: { verdict: 'yes' },
		openSource: { verdict: 'no' },
		selfHost: { verdict: 'partial', text: 'Custom contract' },
		shares: 'Text, files (paid)',
		maxExpiry: '500 hours (via API)',
		bestFor: 'Teams that want API and audit logs',
		goodFor: 'IT teams that want notifications, audit logs and an API on every plan.',
		keepInMind: 'No public source code, and the free plan stops at 8 secrets a month.',
		pricing: 'Free for 8 secrets/month, paid from $59.99/month'
	},

	features: [
		{ label: 'End-to-end encrypted in the browser', scrtLink: true, competitor: true },
		{
			label: 'Full decryption key never reaches the server',
			scrtLink: true,
			competitor: 'Yes (server stores one half)'
		},
		{ label: 'Open source', scrtLink: 'Yes (MIT)', competitor: 'No public repository' },
		{ label: 'Self-hostable', scrtLink: true, competitor: 'Custom solution, price on request' },
		{
			label: 'Secrets per month',
			scrtLink: 'Not metered',
			competitor: '8 free, 100 – 1,000 on paid plans'
		},
		{
			label: 'File sharing',
			scrtLink: scrtLinkClaims.files,
			competitor: 'Paid plans (size limit not published)'
		},
		{
			label: 'Expiration',
			scrtLink: scrtLinkClaims.expiration,
			competitor: '1 – 500 hours (via API)'
		},
		{
			label: 'Configurable view limit',
			scrtLink: scrtLinkClaims.viewLimit,
			competitor: '1 – 100 views (via API)'
		},
		{ label: 'Password protection', scrtLink: 'Yes (paid plans)', competitor: true },
		{
			label: 'Secret requests (receive secrets)',
			scrtLink: scrtLinkClaims.requests,
			competitor: 'Every plan (8/month free)'
		},
		{
			label: 'Notifications when opened',
			scrtLink: 'Yes (paid plans)',
			competitor: 'Email, Slack & webhooks'
		},
		{ label: 'Audit logs', scrtLink: 'Yes (Business)', competitor: 'Every plan' },
		{ label: 'IP and country restrictions', scrtLink: false, competitor: 'Every plan' },
		{ label: 'REST API', scrtLink: scrtLinkClaims.api, competitor: 'Every plan' },
		{ label: 'Official CLI', scrtLink: scrtLinkClaims.cli, competitor: 'None listed' },
		{
			label: 'Browser extension',
			scrtLink: scrtLinkClaims.browserExtension,
			competitor: 'Chrome (beta, manual install)'
		},
		{
			label: 'Custom domain',
			scrtLink: 'Yes (Business)',
			competitor: 'From Advanced ($79.99/month)'
		},
		{
			label: 'Single sign-on (SSO)',
			scrtLink: 'Yes (Enterprise)',
			competitor: 'Pro ($99.99/month)'
		},
		{ label: 'Where data is stored', scrtLink: 'Switzerland', competitor: 'EU' }
	],

	keyDifferences: [
		{
			title: 'The same promise on encryption',
			body: 'Password.link generates two key parts in the browser, encrypts with both, and sends the server only one. The other stays in the link. scrt.link keeps the whole key in the URL fragment. Either way, the stored data is useless without the link, and we would rather say so than invent a difference.'
		},
		{
			title: 'Open source, or take their word for it',
			body: 'Client-side encryption is only as trustworthy as the code that performs it. The full scrt.link codebase is public and MIT-licensed, so you can read it, or run it yourself. Password.link publishes how its encryption works, but links to no public repository. Source code access is part of its custom solution.'
		},
		{
			title: 'Metered secrets or metered size',
			body: "Password.link counts secrets: 8 a month for free, 100 on Basic, 400 on Advanced and 1,000 on Pro. scrt.link doesn't count them. Its free tier is limited by size instead: 150 characters of text and 10 MB of files with a free account, with longer text and larger files on paid plans."
		},
		{
			title: 'What Password.link does well',
			body: 'Every plan, including the free one, comes with the API, notifications, audit logs, branding and geo-blocking. On scrt.link, several of those need a higher plan. It also has bulk creation from a CSV file, a Microsoft Teams integration and end-to-end encrypted chats, none of which scrt.link offers.'
		}
	],

	chooseScrtLink: [
		'You want to **read the code** that encrypts your secrets, or self-host it without a custom contract.',
		'You share more than a handful of secrets a month and don’t want to count them.',
		'You are an individual or a small team, and $59.99 a month is more than the job is worth.',
		'You want to share files for free, or send very large ones on a paid plan.'
	],

	chooseCompetitor: [
		'You want an API, audit logs and notifications without moving to a higher plan.',
		'You need to restrict links by IP address or country.',
		'You send secrets in bulk from a CSV file, or work mostly in Microsoft Teams.',
		'You want a vendor that will deploy a custom version in your own environment.'
	],

	faq: [
		{
			heading: 'Is Password.link end-to-end encrypted?',
			body: 'Yes. According to its documentation, secrets are encrypted in the browser with AES-256-GCM using a key made of two parts. The server receives only one part, and the other stays in the link, so the service can’t decrypt a secret without the link.'
		},
		{
			heading: 'Is Password.link open source?',
			body: 'We found no public repository linked from its website. Source code access is offered as part of its custom solution. scrt.link is open source under the MIT licence.'
		},
		{
			heading: 'Is Password.link free?',
			body: 'There is a free plan with 8 secrets and 8 secret requests a month. Its pricing page lists attachments from Basic ($59.99/month), custom domains from Advanced ($79.99/month) and SSO on Pro ($99.99/month), all excluding VAT.'
		},
		{
			heading: 'Can I self-host Password.link?',
			body: 'Only through its custom solution, which is priced on request. scrt.link can be self-hosted from its public source code.'
		}
	]
};

import { scrtLinkClaims } from './scrt-link';
import type { Comparison } from './types';

export const onetimesecret: Comparison = {
	slug: 'onetimesecret',
	name: 'OneTimeSecret',
	website: 'https://onetimesecret.com',
	category: 'secret-sharing',
	published: true,
	lastVerified: '2026-12-16',

	title: 'scrt.link vs OneTimeSecret',
	lead: 'Both create self-destructing links. Only one encrypts the secret in your browser before it reaches the server.',

	metaTitle: 'OneTimeSecret Alternative — scrt.link vs OneTimeSecret',
	metaDescription:
		'Looking for a OneTimeSecret alternative? scrt.link encrypts secrets in your browser, supports files up to 100 GB and configurable view limits. Full side-by-side comparison.',
	metaKeywords:
		'onetimesecret alternative, one time secret alternative, scrt.link vs onetimesecret, secure secret sharing, end-to-end encrypted one-time link',

	summary: `[OneTimeSecret](https://onetimesecret.com) has been running for well over a decade and is the tool most people find first. It is open source, actively developed, and focused — it shares text secrets, once. Recent releases added organisations, SSO, incoming secret requests and a choice of data regions (EU, UK, US, Canada, New Zealand).

The difference that matters is **where encryption happens**. OneTimeSecret encrypts "in transit and at rest": your secret is sent to their server as plaintext over TLS and encrypted there, and the server decrypts it again when the link is opened. scrt.link encrypts in your browser first: the key lives in the part of the URL after the \`#\`, which browsers never send to a server. We cannot read your secret, even if we wanted to.

OneTimeSecret also shares text only — no files — and every link is strictly one view.`,

	overview: {
		encrypted: { verdict: 'no' },
		openSource: { verdict: 'yes' },
		selfHost: { verdict: 'yes' },
		shares: 'Text',
		maxExpiry: '30 days (paid)',
		bestFor: 'Choosing a data region',
		goodFor: 'Sharing text through a long-established service, with a choice of five data regions.',
		keepInMind:
			'Secrets are encrypted on their server, so the service is able to read them. No file sharing.',
		pricing: 'Free plan, paid plans available'
	},

	features: [
		{ label: 'End-to-end encrypted in the browser', scrtLink: true, competitor: false },
		{
			label: 'Secret reaches the server unencrypted',
			scrtLink: 'No',
			competitor: 'Yes (encrypted server-side)'
		},
		{ label: 'Open source', scrtLink: 'Yes (MIT)', competitor: 'Yes (MIT)' },
		{ label: 'Self-hostable', scrtLink: true, competitor: true },
		{ label: 'File sharing', scrtLink: scrtLinkClaims.files, competitor: 'Not supported' },
		{ label: 'One-time (burn after reading) links', scrtLink: true, competitor: true },
		{
			label: 'Configurable view limit',
			scrtLink: scrtLinkClaims.viewLimit,
			competitor: 'One view only'
		},
		{
			label: 'Expiration',
			scrtLink: scrtLinkClaims.expiration,
			competitor: '7 days anonymous, 14 days free account, 30 days paid'
		},
		{
			label: 'Password protection',
			scrtLink: 'Yes (paid plans)',
			competitor: 'Yes (access check, not part of the key)'
		},
		{
			label: 'Secret requests (receive secrets)',
			scrtLink: scrtLinkClaims.requests,
			competitor: true
		},
		{ label: 'One-time redirects', scrtLink: scrtLinkClaims.redirects, competitor: false },
		{ label: 'Choice of data region', scrtLink: false, competitor: 'EU, UK, US, CA, NZ' },
		{ label: 'Single sign-on (SSO)', scrtLink: 'Yes (Enterprise)', competitor: 'Yes (Team Plus)' },
		{ label: 'REST API', scrtLink: scrtLinkClaims.api, competitor: true },
		{ label: 'Official CLI', scrtLink: scrtLinkClaims.cli, competitor: 'None official' },
		{
			label: 'Browser extension',
			scrtLink: scrtLinkClaims.browserExtension,
			competitor: 'None official'
		},
		{ label: 'Custom domain / white-label', scrtLink: 'Yes (Business)', competitor: true },
		{
			label: 'Works without an account',
			scrtLink: scrtLinkClaims.withoutAccount,
			competitor: true
		},
		{ label: 'Ad-free', scrtLink: true, competitor: true }
	],

	keyDifferences: [
		{
			title: 'Where the encryption happens',
			body: 'OneTimeSecret encrypts your secret **on their server**: their own API example posts the secret as plain text, and the service decrypts it when the link is opened. Encryption at rest is meaningfully safer than storing plaintext, but it means the service is in a position to read your secret, and a compromise of the running server is a compromise of the secrets in flight. scrt.link encrypts in the browser and puts the key in the URL fragment — the part after `#` that browsers never transmit. Their own best-practice guide suggests encrypting highly sensitive content yourself before creating the secret.'
		},
		{
			title: 'A passphrase is a lock on the door, not on the box',
			body: 'OneTimeSecret\'s docs are explicit: the optional passphrase is "an access check, not the encryption key". They store a one-way hash and check it before decrypting. That stops someone who only has the link, but it does not take the server out of the picture. On scrt.link, the key itself never leaves your browser, with or without a password.'
		},
		{
			title: 'Text only, versus text and files',
			body: 'OneTimeSecret shares text and nothing else. scrt.link handles both from the same place: text secrets, files up to 100 GB, and one-time redirects. Both tools now let you request a secret, so someone can send *you* something securely.'
		},
		{
			title: 'One view, versus up to a thousand',
			body: 'Every OneTimeSecret link is strictly single-view. That is the right default, but it breaks down when a link needs to reach a team, or when a recipient accidentally opens it on the wrong device. scrt.link lets you set a view limit anywhere from 1 to 1,000 on paid plans, so you can pick the trade-off yourself.'
		}
	],

	chooseScrtLink: [
		'You want the service provider to be **structurally unable** to read your secrets, not just promising not to.',
		'You need to send **files**, not only text.',
		'You want a link that can be opened more than once, or a longer expiration window.',
		'You want an official CLI, browser extensions, and a REST API in the same product.'
	],

	chooseCompetitor: [
		'You want the most established option — it has been running for over a decade and is trusted by a lot of people.',
		'You only ever share text and value a focused interface.',
		'You want a custom domain without paying: their free Basic tier includes one.',
		'You need to pick where your data is stored — they offer EU, UK, US, Canadian and New Zealand regions.',
		'You want to self-host a Ruby app backed by Valkey or Redis.'
	],

	faq: [
		{
			heading: 'Is OneTimeSecret end-to-end encrypted?',
			body: 'No. OneTimeSecret encrypts secrets "in transit and at rest": the secret is sent to their server over TLS and encrypted there, and the server decrypts it when the recipient opens the link. An optional passphrase is an access check — they store a hash of it — not the encryption key. scrt.link encrypts in the browser, before anything is sent.'
		},
		{
			heading: 'Can OneTimeSecret share files?',
			body: 'No. It shares text only. scrt.link supports files up to 100 GB with the same end-to-end encryption as text secrets.'
		},
		{
			heading: 'Is scrt.link open source like OneTimeSecret?',
			body: 'Yes. Both are open source under the MIT license, and both can be self-hosted. You can read the scrt.link source on [GitHub](https://github.com/stophecom/scrt-link-v2) — including the encryption code that runs in your browser.'
		},
		{
			heading: 'How long can a secret live?',
			body: 'OneTimeSecret allows up to 7 days for anonymous users, 14 days with a free account, and up to 30 days on paid plans. scrt.link offers 10 minutes to 7 days, extended to 30 days on the Top Secret plan.'
		},
		{
			heading: 'Do I need an account to use scrt.link?',
			body: 'No. You can create an end-to-end encrypted, self-destructing link without signing up. An account raises the size limits and unlocks password protection, read receipts, longer expiration and higher view limits.'
		}
	]
};

import { scrtLinkClaims } from './scrt-link';
import type { Comparison } from './types';

export const tresoritSend: Comparison = {
	slug: 'tresorit-send',
	name: 'Tresorit Send',
	website: 'https://send.tresorit.com',
	icon: '/images/comparisons/tresorit-send.webp',
	category: 'file-transfer',
	published: true,
	lastVerified: '2026-12-16',

	title: 'scrt.link vs Tresorit Send',
	lead: 'Tresorit Send is end-to-end encrypted and free — but proprietary, files-only, and fixed at 5 GB and 7 days.',

	metaTitle: 'Tresorit Send Alternative — scrt.link vs Tresorit Send',
	metaDescription:
		'Comparing scrt.link and Tresorit Send: two end-to-end encrypted file transfer tools. Open source vs proprietary, file size, expiration, download limits and text secrets side by side.',
	metaKeywords:
		'tresorit send alternative, scrt.link vs tresorit send, end-to-end encrypted file transfer, secure large file sharing, swiss encrypted file sharing',

	summary: `[Tresorit Send](https://send.tresorit.com) is the free file-sharing tool from Tresorit, the encrypted-storage company that is now part of Swiss Post. It is genuinely end-to-end encrypted: files are encrypted with AES-256 before they leave your device, and Tresorit states the decryption key in the link is never stored on its servers.

The limits are fixed rather than chosen: **5 GB per upload, up to 100 files, 7 days, and 10 downloads per file**. It handles files only — no text secrets — and you have to give an email address to create a link. And it is **proprietary**: its FAQ still lists an open-source release and third-party audit as "on our roadmap", years after first promising them.

scrt.link is the open-source counterpart: MIT-licensed, self-hostable, files up to 100 GB, expiry from 10 minutes to 30 days, and text secrets alongside files.`,

	overview: {
		encrypted: { verdict: 'yes' },
		openSource: { verdict: 'no' },
		selfHost: { verdict: 'no' },
		shares: 'Files to 5 GB',
		maxExpiry: '7 days (fixed)',
		bestFor: 'Existing Tresorit customers',
		goodFor: 'encrypted transfers from an established vendor.',
		keepInMind: 'Fixed limits: 7 days and 10 downloads per file.',
		pricing: 'Free'
	},

	features: [
		{ label: 'End-to-end encrypted in the browser', scrtLink: true, competitor: true },
		{ label: 'Decryption key never reaches the server', scrtLink: true, competitor: true },
		{ label: 'Open source', scrtLink: 'Yes (MIT)', competitor: false },
		{ label: 'Self-hostable', scrtLink: true, competitor: false },
		{ label: 'Max file size', scrtLink: scrtLinkClaims.files, competitor: '5 GB, max 100 files' },
		{ label: 'Expiration', scrtLink: scrtLinkClaims.expiration, competitor: '7 days (fixed)' },
		{
			label: 'Configurable view / download limit',
			scrtLink: scrtLinkClaims.viewLimit,
			competitor: '10 downloads per file (fixed)'
		},
		{ label: 'Password protection', scrtLink: 'Yes (paid plans)', competitor: true },
		{ label: 'Revoke a link after sending', scrtLink: true, competitor: 'Yes (admin link)' },
		{ label: 'Read receipts', scrtLink: 'Yes (paid plans)', competitor: 'Yes (email when opened)' },
		{ label: 'Text secrets (passwords, keys, notes)', scrtLink: true, competitor: false },
		{
			label: 'One-time redirects & file requests',
			scrtLink: scrtLinkClaims.redirectsAndRequests,
			competitor: false
		},
		{ label: 'REST API', scrtLink: scrtLinkClaims.api, competitor: 'None official' },
		{ label: 'Official CLI', scrtLink: scrtLinkClaims.cli, competitor: false },
		{ label: 'Browser extension', scrtLink: scrtLinkClaims.browserExtension, competitor: 'Chrome' },
		{ label: 'Custom domain / white-label', scrtLink: 'Yes (Business)', competitor: false },
		{
			label: 'Works without an account',
			scrtLink: scrtLinkClaims.withoutAccount,
			competitor: 'Yes (sender email required)'
		},
		{
			label: 'Where files are stored',
			scrtLink: 'Switzerland',
			competitor: 'Microsoft Azure, Ireland'
		}
	],

	keyDifferences: [
		{
			title: 'Both are end-to-end encrypted — one you can verify',
			body: 'Tresorit Send encrypts client-side with AES-256 and says the keys are stored in the link, not on their servers. We have no reason to doubt it. But the code is proprietary, and an open-source release plus a third-party audit are still only "on our roadmap", years after they were first announced. With scrt.link, the encryption code is MIT-licensed and you can read it before you trust it.'
		},
		{
			title: 'Fixed limits versus chosen limits',
			body: 'Tresorit Send gives you 5 GB, 7 days and 10 downloads per file — no dials. That is fine when it fits and unhelpful when it does not: you cannot make a link die after one download, or in ten minutes, or keep it alive for a month. scrt.link lets you set expiry from 10 minutes to 30 days and view limits from 1 to 1,000.'
		},
		{
			title: 'Files only',
			body: 'Tresorit Send moves files. It has no text-secret feature, so the archive password or API key that goes with the file ends up in email or Slack anyway. scrt.link handles both, with the same encryption and the same self-destructing links.'
		},
		{
			title: 'What Tresorit brings that we do not',
			body: "Tresorit is a substantial company, owned by Swiss Post, with an established compliance posture and a full encrypted-storage product behind Send. Note that Send itself stores files in Microsoft Azure data centres in Ireland, not in Switzerland; Swiss data residency is a feature of Tresorit's paid storage plans. If you are already a Tresorit customer, the single vendor is a real advantage."
		}
	],

	chooseScrtLink: [
		'You want to **audit the code** that encrypts your files, not just be told it is safe.',
		'You need more than 5 GB, or an expiry other than exactly 7 days.',
		'You want to send credentials and notes as well as files.',
		'You want an API, a CLI, your own branded domain, or the option to self-host.'
	],

	chooseCompetitor: [
		'You are already a Tresorit customer and want everything in one vendor.',
		'Your procurement team prefers a large vendor owned by Swiss Post.',
		'5 GB, 7 days and 10 downloads per file happen to fit your use case exactly.',
		'You want a large, established company with formal enterprise support behind the product.'
	],

	faq: [
		{
			heading: 'Is Tresorit Send really end-to-end encrypted?',
			body: 'Tresorit states that files are encrypted with AES-256 before leaving your device and that the decryption key in the download link is never stored on its servers. That is a genuine end-to-end design. The caveat is that the code is proprietary and has not been independently audited or open-sourced; its FAQ still lists both as "on our roadmap".'
		},
		{
			heading: 'What are the limits of Tresorit Send?',
			body: 'Up to 5 GB per upload, a maximum of 100 files, links valid for 7 days, and up to 10 downloads per file. These are fixed. scrt.link supports up to 100 GB, expiry from 10 minutes to 30 days, and view limits you set yourself.'
		},
		{
			heading: 'Is Tresorit Send free?',
			body: 'Yes. Tresorit Send needs no account, only your email address (the admin link is sent there), and Tresorit says it does not plan to make it a paid service. Tresorit’s separate encrypted cloud storage product has paid plans.'
		},
		{
			heading: 'What is the best open-source Tresorit Send alternative?',
			body: 'scrt.link is MIT-licensed, end-to-end encrypted, self-hostable, and supports both files (up to 100 GB) and text secrets. You can read [the source on GitHub](https://github.com/stophecom/scrt-link-v2), including the code that encrypts your files in the browser.'
		}
	]
};

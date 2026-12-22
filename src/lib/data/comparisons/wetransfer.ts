import { scrtLinkClaims } from './scrt-link';
import type { Comparison } from './types';

export const wetransfer: Comparison = {
	slug: 'wetransfer',
	name: 'WeTransfer',
	website: 'https://wetransfer.com',
	icon: '/images/comparisons/wetransfer.webp',
	category: 'file-transfer',
	published: true,
	lastVerified: '2026-12-16',

	title: 'scrt.link vs WeTransfer',
	lead: 'WeTransfer is a convenient, ad-funded way to move big files. Outside its Enterprise plan it is not end-to-end encrypted — it can read what you upload.',

	metaTitle: 'WeTransfer Alternative — scrt.link vs WeTransfer',
	metaDescription:
		'A secure, end-to-end encrypted WeTransfer alternative. scrt.link encrypts files in your browser, self-destructs links after one download, and shows no ads. Side-by-side comparison.',
	metaKeywords:
		'wetransfer alternative, secure wetransfer alternative, encrypted file transfer, send large files securely, self-destructing file link',

	summary: `[WeTransfer](https://wetransfer.com) is the default way a lot of people send big files, and it is genuinely good at that job. But it was built for convenience, not confidentiality.

WeTransfer encrypts your files **in transit (TLS) and at rest (AES-256)** — it holds the keys. End-to-end encryption appears only on its custom-priced Enterprise plan. On Free, Starter, Ultimate and Teams, WeTransfer can technically read your uploads, and their terms grant them a royalty-free license to use your content "for the purposes of operating, developing, and improving the Service". The free plan is funded by advertising, requires an account, and is for non-commercial use only.

scrt.link encrypts files in your browser before upload. The key lives in the URL fragment and is never sent to us, so we cannot read your file — and there is nothing to hand over, sell, or lose.

To be fair to them: WeTransfer's current terms (last updated August 2026) state plainly that **your content isn't used to train AI**. A clause added in July 2025 caused an outcry and was withdrawn within days.`,

	overview: {
		encrypted: { verdict: 'partial', text: 'Enterprise only' },
		openSource: { verdict: 'no' },
		selfHost: { verdict: 'no' },
		shares: 'Files',
		maxExpiry: 'No limit (top plan)',
		bestFor: 'Large files that aren’t sensitive',
		goodFor: 'very large files that aren’t confidential.',
		keepInMind: 'Except on Enterprise, the service is able to read files.',
		pricing: 'Free for non-commercial use, paid plans available'
	},

	features: [
		{ label: 'End-to-end encryption', scrtLink: 'Every plan', competitor: 'Enterprise plan only' },
		{
			label: 'Provider can technically read your files',
			scrtLink: 'No',
			competitor: 'Yes, on self-serve plans (holds the keys)'
		},
		{
			label: 'Max file size',
			scrtLink: scrtLinkClaims.files,
			competitor: 'No limit on Ultimate'
		},
		{
			label: 'Free tier limits',
			scrtLink: 'No transfer quota',
			competitor: '100 GB / month, non-commercial use only'
		},
		{
			label: 'Link expiration',
			scrtLink: scrtLinkClaims.expiration,
			competitor: 'Up to 7 days, unlimited on Ultimate'
		},
		{ label: 'Self-destructs after being opened', scrtLink: true, competitor: false },
		{
			label: 'Configurable view / download limit',
			scrtLink: scrtLinkClaims.viewLimit,
			competitor: false
		},
		{ label: 'Password protection', scrtLink: 'Yes (paid plans)', competitor: 'Paid plans only' },
		{ label: 'Text secrets (passwords, keys, notes)', scrtLink: true, competitor: false },
		{ label: 'Ad-free', scrtLink: true, competitor: 'Free & Starter show ad wallpapers' },
		{ label: 'Open source', scrtLink: 'Yes (MIT)', competitor: false },
		{ label: 'Self-hostable', scrtLink: true, competitor: false },
		{ label: 'Public API', scrtLink: scrtLinkClaims.api, competitor: 'Retired in 2022' },
		{ label: 'Official CLI', scrtLink: scrtLinkClaims.cli, competitor: false },
		{
			label: 'Custom domain / white-label',
			scrtLink: 'Yes (Business)',
			competitor: 'Paid plans only'
		},
		{
			label: 'Send without an account',
			scrtLink: scrtLinkClaims.withoutAccount,
			competitor: 'Account required'
		}
	],

	keyDifferences: [
		{
			title: 'Encrypted for them, or encrypted from them',
			body: 'WeTransfer describes its security accurately: files are encrypted in transit with TLS and at rest with AES-256. What that protects against is someone stealing the disks or sniffing the wire. It does not protect against WeTransfer itself, a rogue employee, a subpoena, or an attacker who gets into the account that holds the keys. WeTransfer now lists end-to-end encryption as an Enterprise feature — which tells you the self-serve plans do not have it. scrt.link never has the key, on any plan, so none of those are attack paths.'
		},
		{
			title: 'The business model shows up in the product',
			body: "WeTransfer's free tier is paid for by advertising: the Free and Starter plans show advertising wallpapers, and the site's consent dialog lists 657 partners. The free plan is also restricted to non-commercial use, so sending client work on it is against their terms. scrt.link has no ads and no advertising partners; paid plans fund the product."
		},
		{
			title: 'A download link is not a secret link',
			body: 'A WeTransfer link stays live for its whole lifetime and can be downloaded repeatedly by anyone who has it — forwarded, pasted into a ticket, or sitting in an inbox. scrt.link links are built to burn: by default the file is destroyed after the first view, and you can set an explicit view limit and expiry.'
		},
		{
			title: 'Files are only half the problem',
			body: 'The credential usually travels with the file — the archive password, the API key, the database dump login. WeTransfer has no text-secret feature at all, so that half ends up in Slack or email anyway. scrt.link handles files and text secrets in the same tool, with the same encryption.'
		}
	],

	chooseScrtLink: [
		'The file is confidential and you need the provider to be **unable** to read it.',
		'You want the link to self-destruct after it is opened, not linger for days.',
		'You are sending credentials, keys, or documents subject to NDA, GDPR or similar obligations.',
		'You want no ads, an open-source codebase you can audit, and the option to self-host.'
	],

	chooseCompetitor: [
		'You are sending large, non-sensitive files — a video cut, photo set, or design assets.',
		'Your recipients already know and trust the WeTransfer flow, and simplicity beats everything.',
		'You want a polished, mainstream product with a long track record and mobile apps.',
		'You need transfers larger than 100 GB — Ultimate has no transfer size limit.'
	],

	faq: [
		{
			heading: 'Is WeTransfer end-to-end encrypted?',
			body: 'Not on its self-serve plans. WeTransfer encrypts files in transit with TLS and at rest with AES-256, but it holds the encryption keys, which means it can technically access your files. Its pricing page lists end-to-end encryption only for the custom-priced Enterprise plan. scrt.link encrypts every file in your browser before upload, on every plan, including free.'
		},
		{
			heading: 'Does WeTransfer train AI on my files?',
			body: 'No. In July 2025 WeTransfer briefly added terms that mentioned machine-learning training; after public backlash the clause was withdrawn within days. The current terms (last updated August 2026) say your content isn\'t used to train AI. They do retain a royalty-free license to use content for "operating, developing, and improving the Service", and their free tier is funded by advertising.'
		},
		{
			heading: 'What is the most secure WeTransfer alternative?',
			body: 'Look for end-to-end encryption where the decryption key never reaches the server, an open-source codebase you can verify, and links that expire. scrt.link does all three: files are encrypted in the browser with the key held in the URL fragment, the code is MIT-licensed on [GitHub](https://github.com/stophecom/scrt-link-v2), and every link self-destructs.'
		},
		{
			heading: 'How large a file can scrt.link send?',
			body: 'Up to 100 GB on the Top Secret plan. Free accounts can send files up to 10 MB, and paid plans start at 1 GB. Files are encrypted in your browser before they are uploaded, at every size.'
		},
		{
			heading: 'How long does a WeTransfer link last compared to scrt.link?',
			body: 'WeTransfer transfers last up to 7 days on Free and Starter; Ultimate allows unlimited expiration and can recover expired transfers. scrt.link links expire between 10 minutes and 30 days, and — unlike WeTransfer — are destroyed as soon as they have been opened the configured number of times.'
		}
	]
};

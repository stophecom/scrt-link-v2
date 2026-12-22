// Editorial content of the /alternatives overview page: which tool fits which
// need, how we compare, our own gaps, and the general FAQ. English only, like the
// comparisons themselves.

// Links are slugs of published comparisons. `scrtLink` puts us among the options.
export const routes: { need: string; advice: string; slugs: string[]; scrtLink?: boolean }[] = [
	{
		need: 'Only the recipient may be able to read it',
		advice:
			'Pick a tool that encrypts in the browser and publishes its code, so the promise can be checked.',
		slugs: ['yopass', 'privatebin'],
		scrtLink: true
	},
	{
		need: 'You want to run it on your own server',
		advice: 'Both are small, open source and simple to operate.',
		slugs: ['privatebin', 'yopass']
	},
	{
		need: 'Your IT team needs audit logs and policies',
		advice:
			'Password Pusher goes deepest on administration. Password.link encrypts in the browser and has audit logs on every plan.',
		slugs: ['password-pusher', 'password-link']
	},
	{
		need: 'The file is huge, but not confidential',
		advice: 'Convenience matters more than encryption here.',
		slugs: ['wetransfer']
	},
	{
		need: 'You need legal proof of delivery',
		advice: 'No one-time link can give you that. Use a registered email service.',
		slugs: ['incamail']
	}
];

export const criteria: { title: string; body: string }[] = [
	{
		title: 'Who can read the secret',
		body: 'The question that matters most. If encryption happens in your browser and the key stays in the link, the provider can’t read what you send. If it happens on the server, you have to trust them.'
	},
	{
		title: 'Whether you can check it',
		body: 'Open source code lets anyone confirm how a tool encrypts. Being able to self-host removes the provider altogether.'
	},
	{
		title: 'What it can send, and for how long',
		body: 'Text or files, how large, and how soon the link stops working. We list the longest expiry each tool offers and note when it needs a paid plan.'
	},
	{
		title: 'Where the facts come from',
		body: 'Each vendor’s own website, documentation and source code. Every detail page shows the date we last checked it.'
	}
];

export const gaps: string[] = [
	'**Free use is limited.** Without a paid plan, text stops at 150 characters and links last 24 hours. The API and secret requests need a Top Secret plan.',
	'**30 days is the maximum.** Password Pusher keeps links for up to 90 days, and PrivateBin has no limit.',
	'**You can’t choose a data region.** Data is stored in Switzerland. OneTimeSecret offers five regions.',
	'**It isn’t legal proof of delivery.** A read receipt tells you a link was opened, not who opened it.'
];

export const faq: { heading: string; body: string }[] = [
	{
		heading: 'What is a one-time secret sharing tool?',
		body: 'It turns a password, note or file into a link that stops working after it has been opened, or after a set time. The secret doesn’t stay behind in an inbox or chat history.'
	},
	{
		heading: 'Can the provider read my secret?',
		body: 'It depends on where encryption happens. With scrt.link, Password.link, PrivateBin, Privnote, Yopass, Wormhole and Tresorit Send, your browser encrypts the secret and the provider never receives the full key. OneTimeSecret and Password Pusher encrypt on the server, so the service is technically able to read it.'
	},
	{
		heading: 'Is self-hosting safer?',
		body: 'It removes the need to trust a provider, but makes you responsible for updates, backups and access to the server. It helps most with tools that encrypt on the server. With end-to-end encryption, the operator can’t read the secrets either way.'
	},
	{
		heading: 'Which tools can send files?',
		body: 'scrt.link, Password.link, Password Pusher, PrivateBin and Yopass send both text and files, with different limits. Wormhole, Tresorit Send and WeTransfer send files only. OneTimeSecret and Privnote send text only.'
	},
	{
		heading: 'What happened to Firefox Send?',
		body: 'Mozilla shut it down in 2020. A community fork of the code is still maintained, and you can host it yourself. [Read the comparison](/alternatives/firefox-send).'
	},
	{
		heading: 'How do I know if someone else opened my link?',
		body: 'If a one-time link no longer works when the recipient opens it, treat the secret as exposed and change it. For more certainty, set a password and send it through a different channel.'
	}
];

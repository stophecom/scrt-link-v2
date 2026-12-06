import { m } from '$lib/paraglide/messages.js';

import accountAndBilling from './accountAndBilling';
import business from './business';
import general from './general';
import product from './product';
import securityAndPrivacy from './securityAndPrivacy';

export const faqCategories = () => [
	{ id: 'general', title: m.proof_north_walrus_ask() },
	{ id: 'product', title: m.great_stock_poodle_link() },
	{ id: 'business', title: 'Business' },
	{
		id: 'securityAndPrivacy',
		title: m.gaudy_ago_firefox_tickle()
	},
	{
		id: 'accountAndBilling',
		title: m.icy_elegant_cockroach_value()
	}
];

export const faq = () => [
	...general(),
	...product(),
	...business(),
	...securityAndPrivacy(),
	...accountAndBilling()
];

// FAQ on the home page: what people ask before sharing a first secret.
// "How does it work" is left out: the how-it-works demo above it answers that.
export const homeFaq = () => {
	const byId = (id: string) => faq().find((item) => item.id === id)!;
	return [
		byId('why'),
		{ heading: m.faq_home_types_heading(), body: m.faq_home_types_body() },
		{ heading: m.faq_encryption_how_heading(), body: m.faq_encryption_how_body() },
		{ heading: m.faq_text_account_heading(), body: m.faq_text_account_body() },
		byId('secret-expiration'),
		byId('recovery'),
		byId('notification'),
		byId('save')
	];
};

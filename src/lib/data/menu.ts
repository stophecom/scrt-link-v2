import type { LucideIcon } from '@lucide/svelte';
import {
	ConciergeBell,
	MessageCircleDashed,
	Paperclip,
	Redo2,
	TypeOutline,
	Zap
} from '@lucide/svelte';

import { m } from '#lib/paraglide/messages.js';

import { chromeExtensionUrl, edgeExtensionUrl, firefoxExtensionUrl, githubUrl } from './app';

export type MenuItem = {
	icon?: LucideIcon;
	href: string;
	label: string;
	externalLink?: boolean;
	badge?: string;
};

export type NavSection = {
	title?: string;
	items: MenuItem[];
};

export type NavGroup = {
	title: string;
	/** Top-level link. When set, the entry has no dropdown. */
	href?: string;
	/** Dropdown contents. A section title renders as a column heading. */
	sections?: NavSection[];
};

export const secretMenu = (): MenuItem[] => [
	{
		icon: TypeOutline,
		href: '/text',
		label: m.aloof_caring_anteater_compose()
	},
	{
		icon: Paperclip,
		href: '/file',
		label: m.flat_warm_file_tab_label()
	},
	{
		icon: Redo2,
		href: '/redirect',
		label: m.bad_royal_kudu_nudge()
	},
	{
		icon: Zap,
		href: '/snap',
		label: m.awake_big_halibut_view()
	},
	{
		icon: MessageCircleDashed,
		href: '/neogram',
		label: 'Neogram'
	},
	{
		icon: ConciergeBell,
		href: '/request',
		label: m.keen_swift_heron_ask(),
		badge: m.heavy_inclusive_yak_skip()
	}
];

export const productMenu = (): MenuItem[] => [
	{
		href: '/pricing',
		label: m.moving_quaint_buzzard_trip()
	},
	{
		href: '/business',
		label: m.business_whitelabel_nav_label()
	},
	{
		href: '/alternatives',
		label: m.alternatives_nav_label()
	},
	{
		href: githubUrl,
		externalLink: true,
		label: 'Github'
	}
];

export const integrationsMenu = (): MenuItem[] => [
	{
		href: '/api-documentation',
		label: 'API Docs'
	},
	{
		href: '/cli',
		label: 'CLI'
	},
	{
		href: '/mcp',
		label: 'MCP (AI agents)'
	},
	{
		href: chromeExtensionUrl,
		externalLink: true,
		label: 'Chrome Extension'
	},
	{
		href: firefoxExtensionUrl,
		externalLink: true,
		label: 'Firefox Extension'
	},
	{
		href: edgeExtensionUrl,
		externalLink: true,
		label: 'Edge Extension'
	}
];

export const companyMenu = (): MenuItem[] => [
	{
		href: '/about',
		label: m.polite_misty_jan_hint()
	},
	{
		href: '/privacy',
		label: m.awake_frail_kitten_hush()
	},
	{
		href: '/security',
		label: m.nice_last_quail_pop()
	},
	{
		href: '/blog',
		label: m.crazy_tired_racoon_offer()
	}
];

export const helpMenu = (): MenuItem[] => [
	{
		href: '/contact',
		label: m.early_bright_salmon_comfort()
	},
	{
		href: '/faq',
		label: m.few_awful_chipmunk_trust()
	},
	{
		href: '/imprint',
		label: m.civil_dizzy_gopher_glow()
	},
	{
		href: 'https://deepwiki.com/stophecom/scrt-link-v2',
		externalLink: true,
		label: 'Wiki'
	}
];

const tos = () => ({
	href: '/terms-of-service',
	label: m.bad_white_baboon_zap()
});

const cookiePolicy = () => ({
	href: '/cookie-policy',
	label: m.dull_tidy_sawfish_find()
});

const privacyPolicy = () => ({
	href: '/privacy-policy',
	label: m.crazy_jumpy_mouse_hush()
});

const acceptableUsePolicy = () => ({
	href: '/acceptable-use-policy',
	label: m.blue_aqua_hornet_link()
});

const imprint = () => ({
	href: '/imprint',
	label: m.basic_cool_fish_conquer()
});

const sla = () => ({
	href: '/sla',
	label: 'Service Level Agreement (SLA)'
});

const gdpr = () => ({
	href: '/gdpr',
	label: 'GDPR'
});

const dpa = (short?: boolean) => ({
	href: '/dpa',
	label: short ? m.dpa_title_short() : m.dpa_title()
});

/**
 * Main navigation. Secrets and Resources open a flyout; White-label and
 * Pricing are top-level links.
 */
export const mainNav = (): NavGroup[] => [
	{
		title: m.funny_swift_jay_promise(),
		sections: [{ items: secretMenu() }]
	},
	{
		// TODO: replace with an i18n key once it exists.
		title: 'Resources',
		sections: [
			{ title: m.integrations_nav_label(), items: integrationsMenu() },
			{
				title: m.chunky_raw_osprey_dial(),
				items: [...companyMenu(), { href: '/alternatives', label: m.alternatives_nav_label() }]
			},
			{ title: m.equal_away_frog_aim(), items: helpMenu() }
		]
	},
	{
		title: m.bold_slim_ram_roam(),
		href: '/business'
	},
	{
		title: m.moving_quaint_buzzard_trip(),
		href: '/pricing'
	}
];

// Menus
export const legalMenu = () => [
	tos(),
	cookiePolicy(),
	privacyPolicy(),
	acceptableUsePolicy(),
	sla(),
	gdpr(),
	dpa()
];
export const imprintMenu = () => [imprint(), gdpr(), dpa(true), privacyPolicy(), cookiePolicy()];

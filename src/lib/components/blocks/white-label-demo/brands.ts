import type { Locale } from '#lib/paraglide/runtime.js';

/**
 * Invented brands for the white-label demo.
 * Only options the real white-label editor supports are varied here:
 * domain, logo (an image, so it may use any typeface), light/dark colors,
 * custom title/lead texts and language. UI font and corner radius stay fixed.
 */
export type DemoColors = {
	background: string;
	foreground: string;
	primary: string;
	primaryForeground: string;
};

export type DemoBrand = {
	id: string;
	domain: string;
	locale?: Locale; // undefined = visitor's locale
	dark: boolean;
	colors: DemoColors;
	/** Static, authored SVG markup (never user input). */
	logo: string;
	title?: string;
	lead?: string;
};

export const defaultBrand: DemoBrand = {
	id: 'scrt',
	domain: 'scrt.link',
	dark: false,
	colors: {
		background: 'hsl(38 37% 97%)',
		foreground: 'hsl(217 51% 12%)',
		primary: '#172941',
		primaryForeground: '#ffffff'
	},
	logo: '' // rendered with the real scrt.link logo component
};

const northwindLogo = `<svg viewBox="0 0 220 40" xmlns="http://www.w3.org/2000/svg"><path d="M6 20 20 4l14 16-14 16Z" fill="none" stroke="#c9a24b" stroke-width="3"/><path d="M14 20 20 13l6 7-6 7Z" fill="#c9a24b"/><text x="44" y="27" font-family="Georgia, 'Times New Roman', serif" font-size="21" letter-spacing="0.5" fill="currentColor">Northwind Legal</text></svg>`;

const kelpLogo = `<svg viewBox="0 0 160 40" xmlns="http://www.w3.org/2000/svg"><circle cx="18" cy="20" r="14" fill="#14b8a6"/><path d="M18 30c0-8 6-10 6-16M18 30c0-6-5-8-5-13" stroke="#fff" stroke-width="2.6" fill="none" stroke-linecap="round"/><text x="40" y="28" font-family="ui-rounded, 'SF Pro Rounded', system-ui, sans-serif" font-weight="700" font-size="23" fill="#0b3b33">kelp health</text></svg>`;

const voltlineLogo = `<svg viewBox="0 0 170 40" xmlns="http://www.w3.org/2000/svg"><rect x="2" y="6" width="28" height="28" rx="4" fill="#d9ff3f"/><path d="M18 10 10 22h6l-2 8 8-12h-6Z" fill="#0a0a0a"/><text x="40" y="28" font-family="ui-monospace, 'SF Mono', Menlo, monospace" font-size="21" fill="#f5f5f5">voltline</text></svg>`;

const atelierLogo = `<svg viewBox="0 0 200 40" xmlns="http://www.w3.org/2000/svg"><circle cx="16" cy="20" r="11" fill="none" stroke="#2a2622" stroke-width="1.5"/><circle cx="16" cy="20" r="3" fill="#b5651d"/><text x="36" y="26" font-family="'Helvetica Neue', Helvetica, Arial, sans-serif" font-weight="300" font-size="16" letter-spacing="5" fill="#2a2622">ATELIER RUHE</text></svg>`;

const pixelfoxLogo = `<svg viewBox="0 0 150 40" xmlns="http://www.w3.org/2000/svg"><rect x="3" y="5" width="32" height="30" rx="8" fill="#ff6b2c" stroke="#3a1d0e" stroke-width="2.5"/><path d="M10 14 14 9l4 6h2l4-6 4 5v8l-9 7-9-7Z" fill="#fff" stroke="#3a1d0e" stroke-width="1.5" stroke-linejoin="round"/><text x="44" y="28" font-family="'Arial Rounded MT Bold', system-ui, sans-serif" font-weight="800" font-size="22" fill="#3a1d0e">pixelfox</text></svg>`;

const kumoLogo = `<svg viewBox="0 0 150 40" xmlns="http://www.w3.org/2000/svg"><path d="M9 28a7 7 0 0 1 1-14 9 9 0 0 1 17-1 7 7 0 0 1 4 15Z" fill="#e7b9c8"/><text x="40" y="28" font-family="'Hiragino Mincho ProN', 'Yu Mincho', serif" font-size="22" fill="#f3e9ee">雲 kumo</text></svg>`;

export const northwind: DemoBrand = {
	id: 'northwind',
	domain: 'vault.northwind.law',
	locale: 'en',
	dark: true,
	colors: {
		background: '#0f1b2d',
		foreground: '#ece3cf',
		primary: '#c9a24b',
		primaryForeground: '#0f1b2d'
	},
	logo: northwindLogo,
	title: 'Send privileged files',
	lead: 'Opened once by your client, then gone for good.'
};

const allBrands: DemoBrand[] = [
	northwind,
	{
		id: 'kelp',
		domain: 'share.kelphealth.com',
		locale: 'en',
		dark: false,
		colors: {
			background: '#f2fbf8',
			foreground: '#0b3b33',
			primary: '#0d9488',
			primaryForeground: '#ffffff'
		},
		logo: kelpLogo,
		title: 'Share lab results',
		lead: 'End-to-end encrypted, just for your patient.'
	},
	{
		id: 'voltline',
		domain: 'secrets.voltline.dev',
		locale: 'en',
		dark: true,
		colors: {
			background: '#0a0a0a',
			foreground: '#f5f5f5',
			primary: '#d9ff3f',
			primaryForeground: '#0a0a0a'
		},
		logo: voltlineLogo,
		title: 'Hand over credentials',
		lead: 'For on-call engineers. One read, then wiped.'
	},
	{
		id: 'atelier',
		domain: 'post.atelier-ruhe.de',
		locale: 'de',
		dark: false,
		colors: {
			background: '#f6f1e8',
			foreground: '#2a2622',
			primary: '#2a2622',
			primaryForeground: '#f6f1e8'
		},
		logo: atelierLogo,
		title: 'Vertraulich teilen',
		lead: 'Einmal lesbar. Danach für immer weg.'
	},
	{
		id: 'pixelfox',
		domain: 'psst.pixelfox.studio',
		locale: 'en',
		dark: false,
		colors: {
			background: '#fff4ec',
			foreground: '#3a1d0e',
			primary: '#ff6b2c',
			primaryForeground: '#ffffff'
		},
		logo: pixelfoxLogo,
		title: 'Psst! Pass it on',
		lead: 'Self-destructs the moment it is read.'
	},
	{
		id: 'kumo',
		domain: 'himitsu.kumo.jp',
		locale: 'ja',
		dark: true,
		colors: {
			background: '#2b1f2a',
			foreground: '#f3e9ee',
			primary: '#e7b9c8',
			primaryForeground: '#2b1f2a'
		},
		logo: kumoLogo,
		title: '秘密を安全に共有',
		lead: '一度だけ読めるリンク。その後は自動で消去。'
	}
];

/**
 * Shown in this order. Dark brands first, then light ones, so the mode flips only once
 * (alternating dark/light every swap reads as flicker).
 */
const ORDER = ['northwind', 'voltline', 'kumo', 'kelp', 'atelier', 'pixelfox'];
export const brandVariants: DemoBrand[] = ORDER.map((id) => allBrands.find((b) => b.id === id)!);

/** Swatches offered in the setup scene. The last one is picked. */
export const setupSwatches = ['#172941', '#0d9488', '#ff6b2c', '#c9a24b'];

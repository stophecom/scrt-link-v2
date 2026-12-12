// Demo data for the setup demo. Reuses the invented Northwind brand from the hero demo,
// so both animations tell the story of the same customer.

import { defaultBrand, type DemoColors, northwind } from '../white-label-demo/brands';
import { EDIT } from './script';

export const DEMO_EMAIL = 'anna@northwind.law';
export const DEMO_ORG = 'Northwind Legal';
export const DEMO_DOMAIN = 'share.northwind.law';
export const DEMO_CNAME = 'cname.vercel-dns.com';

export { northwind };

/** The site as edited so far at time `t`: each editor action applies one Northwind setting. */
export const editorState = (t: number) => {
	const dark = t >= EDIT.dark + 0.1;
	const colors: DemoColors = dark
		? northwind.colors
		: t >= EDIT.primary + 0.2
			? { ...defaultBrand.colors, primary: northwind.colors.primary, primaryForeground: '#0f1b2d' }
			: defaultBrand.colors;
	return {
		logo: t >= EDIT.logo + 0.3 ? northwind.logo : '',
		dark,
		colors,
		fullTitle: northwind.title ?? ''
	};
};

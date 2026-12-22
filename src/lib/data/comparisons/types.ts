export type ComparisonCategory = 'secret-sharing' | 'file-transfer' | 'secure-email';

// `true`/`false` render as icons, strings render as text (e.g. "Up to 30 days").
export type FeatureValue = boolean | string;

export type FeatureRow = {
	label: string;
	scrtLink: FeatureValue;
	competitor: FeatureValue;
};

// `text` replaces the default "Yes" / "Partial" / "No" next to the icon.
export type OverviewFact = { verdict: 'yes' | 'partial' | 'no'; text?: string };

// One row of the overview table and one card on /alternatives.
export type ComparisonOverview = {
	// Encrypted before upload, with a key the provider never receives.
	encrypted: OverviewFact;
	openSource: OverviewFact;
	selfHost: OverviewFact;
	shares: string;
	maxExpiry: string;
	bestFor: string;
	// One short line each: the table already carries the facts.
	// Completes "Good for …", so it starts in lower case.
	goodFor: string;
	keepInMind: string;
	pricing: string;
	// Shown as a badge, e.g. for a discontinued product.
	status?: string;
};

export type Comparison = {
	slug: string;
	name: string;
	website: string;
	// The vendor's own favicon or app icon, served from `static/` so visitors never contact the vendor.
	// Without one, the card shows the first letter of the name.
	icon?: `/images/comparisons/${string}.${'svg' | 'webp'}`;
	category: ComparisonCategory;
	title: string;
	lead: string;
	metaTitle: string;
	metaDescription: string;
	metaKeywords: string;
	summary: string;
	overview: ComparisonOverview;
	features: FeatureRow[];
	keyDifferences: { title: string; body: string }[];
	chooseScrtLink: string[];
	chooseCompetitor: string[];
	// Defaults to "Choose {name} if…". Override where that reads wrong — e.g. a
	// discontinued product, where the real alternative is a community fork.
	chooseCompetitorTitle?: string;
	faq: { heading: string; body: string }[];
	// Every claim on the page is a snapshot. Bump this whenever the facts are re-checked.
	lastVerified: string;
	published: boolean;
};

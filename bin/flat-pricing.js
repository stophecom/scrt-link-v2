// One-off tooling for the move from per-seat to flat-rate organization plans.
//
//   node bin/flat-pricing.js setup   [--apply]   create the flat plan and SLA prices
//   node bin/flat-pricing.js migrate [--apply]   move per-seat org subscriptions to flat prices
//
// Both commands print what they would do and change nothing unless --apply is passed.
// They run locally and only call the Stripe API. They use STRIPE_SECRET_KEY: a key set in
// the shell wins over .env (which holds the test key), and the first line printed says
// "Stripe LIVE mode" or "Stripe test mode". Run against a test key first.
//
// Order for a release:
//   1. Deploy the code to production. Not before: the old code shows the newest active
//      price of each plan and would sell the new flat price per seat.
//   2. Right after, from a checkout of main (after `pnpm install`):
//        read -rs STRIPE_SECRET_KEY && export STRIPE_SECRET_KEY   # paste the live key
//        node bin/flat-pricing.js setup --apply
//        node bin/flat-pricing.js migrate          # dry run: check the list and notes
//        node bin/flat-pricing.js migrate --apply
//        unset STRIPE_SECRET_KEY
//   A restricted key (rk_live_…) with write access to Products, Prices and Subscriptions
//   is enough.

import fs from 'node:fs';

import Stripe from 'stripe';

if (fs.existsSync('.env')) process.loadEnvFile('.env');

const key = process.env.STRIPE_SECRET_KEY;
if (!key) {
	console.error('STRIPE_SECRET_KEY is not set.');
	process.exit(1);
}

const stripe = new Stripe(key, { apiVersion: '2025-02-24.acacia' });
const [command] = process.argv.slice(2);
const apply = process.argv.includes('--apply');
const mode = key.startsWith('sk_live_') || key.startsWith('rk_live_') ? 'LIVE' : 'test';

// Every price is charged in USD, EUR and CHF at the same amount, like the existing ones.
const CURRENCIES = ['eur', 'chf'];

/** Org plans, their lookup-key stem and price in cents. Keep in sync with
 *  ORG_PLAN_LOOKUP_KEYS / SLA_LOOKUP_KEY in src/lib/server/plans.ts. */
const ORG_PLANS = [
	{ name: 'Secret Service', key: 'secret_service', month: 1500, year: 15000 },
	{ name: 'Top Secret Service', key: 'top_secret_service', month: 3900, year: 39000 }
];
const SLA = {
	name: 'Availability SLA',
	description: '99.99% monthly availability commitment',
	key: 'sla',
	month: 2900,
	year: 29000
};
const PERSONAL_KEYS = ['secret', 'top_secret'];
const INTERVALS = /** @type {const} */ (['month', 'year']);

const log = (...args) => console.log(apply ? '' : '[dry run]', ...args);

const findActiveProduct = async (name) => {
	const { data } = await stripe.products.list({ active: true, limit: 100 });
	const matches = data.filter((p) => p.name === name);
	if (matches.length > 1) {
		throw new Error(`Several active products are named "${name}": ${matches.map((p) => p.id)}`);
	}
	return matches[0] ?? null;
};

const priceByLookupKey = async (lookupKey) => {
	const { data } = await stripe.prices.list({ lookup_keys: [lookupKey], limit: 1 });
	return data[0] ?? null;
};

/** Creates the price for `lookupKey` unless an active one with the same amount exists.
 *  A new price takes the lookup key over from any older price that had it. */
const ensurePrice = async ({ productId, lookupKey, amount, interval }) => {
	const existing = await priceByLookupKey(lookupKey);
	const productOf = (p) => (typeof p.product === 'string' ? p.product : p.product.id);
	if (
		existing?.active &&
		existing.unit_amount === amount &&
		existing.recurring?.interval === interval &&
		productOf(existing) === productId
	) {
		console.log(`  ok      ${lookupKey}: ${existing.id}`);
		return;
	}
	log(
		`  create  ${lookupKey}: ${amount / 100} usd/eur/chf per ${interval}` +
			(existing ? ` (takes the key from ${existing.id})` : '')
	);
	if (!apply || !productId) return;
	const price = await stripe.prices.create({
		product: productId,
		currency: 'usd',
		unit_amount: amount,
		recurring: { interval, usage_type: 'licensed' },
		currency_options: Object.fromEntries(CURRENCIES.map((c) => [c, { unit_amount: amount }])),
		lookup_key: lookupKey,
		transfer_lookup_key: true
	});
	console.log(`          created ${price.id}`);
};

const setup = async () => {
	console.log(`Stripe ${mode} mode`);

	for (const plan of ORG_PLANS) {
		const product = await findActiveProduct(plan.name);
		if (!product) throw new Error(`No active product named "${plan.name}".`);
		console.log(`${plan.name} (${product.id})`);
		for (const interval of INTERVALS) {
			await ensurePrice({
				productId: product.id,
				lookupKey: `${plan.key}_${interval}ly`,
				amount: plan[interval],
				interval
			});
		}
	}

	// Found by its metadata, not its name, so a rename updates it instead of adding a second one.
	const { data: activeProducts } = await stripe.products.list({ active: true, limit: 100 });
	const slaProducts = activeProducts.filter((p) => p.metadata?.addon === 'sla');
	if (slaProducts.length > 1) {
		throw new Error(`Several active SLA products: ${slaProducts.map((p) => p.id)}`);
	}
	let slaProduct = slaProducts[0] ?? null;
	if (!slaProduct) {
		log(`create product "${SLA.name}"`);
		if (apply) {
			slaProduct = await stripe.products.create({
				name: SLA.name,
				description: SLA.description,
				metadata: { addon: 'sla' }
			});
		}
	} else if (slaProduct.name !== SLA.name || slaProduct.description !== SLA.description) {
		log(`rename product ${slaProduct.id} "${slaProduct.name}" -> "${SLA.name}"`);
		if (apply) {
			slaProduct = await stripe.products.update(slaProduct.id, {
				name: SLA.name,
				description: SLA.description
			});
		}
	}
	console.log(`${SLA.name} (${slaProduct?.id ?? 'new'})`);
	for (const interval of INTERVALS) {
		await ensurePrice({
			productId: slaProduct?.id,
			lookupKey: `${SLA.key}_${interval}ly`,
			amount: SLA[interval],
			interval
		});
	}

	// Personal plans keep their prices; the app now finds them by lookup key.
	for (const stem of PERSONAL_KEYS) {
		for (const interval of INTERVALS) {
			const lookupKey = `${stem}_${interval}ly`;
			const price = await priceByLookupKey(lookupKey);
			if (!price?.active) {
				console.error(`  MISSING ${lookupKey}: set this lookup key on the active price.`);
				process.exitCode = 1;
			} else {
				console.log(`  ok      ${lookupKey}: ${price.id}`);
			}
		}
	}
};

const ORG_PLAN_NAMES = ORG_PLANS.map((plan) => plan.name);
const LIVE_STATUSES = ['active', 'trialing', 'past_due', 'unpaid'];

/** What an item charges per interval, in the subscription's currency (cents). */
const itemAmount = (item, currency) =>
	(item.price.currency_options?.[currency]?.unit_amount ?? item.price.unit_amount ?? 0) *
	(item.quantity ?? 1);

const formatAmount = (cents, currency, interval) =>
	`${(cents / 100).toFixed(2)} ${currency}/${interval}`;

/**
 * Moves every org subscription still on per-seat billing to one flat plan item:
 * the standard price when it costs the same or less than today, otherwise a
 * price frozen at exactly what the subscription costs today. Nobody pays more.
 * Nothing is charged at the switch (no proration); the next invoice uses it.
 */
const migrate = async () => {
	console.log(`Stripe ${mode} mode`);

	const standard = new Map();
	for (const plan of ORG_PLANS) {
		for (const interval of INTERVALS) {
			const found = await priceByLookupKey(`${plan.key}_${interval}ly`);
			if (!found?.active) throw new Error(`Run setup first: ${plan.key}_${interval}ly is missing.`);
			// currency_options is only returned when expanded: needed to compare EUR/CHF amounts.
			const price = await stripe.prices.retrieve(found.id, { expand: ['currency_options'] });
			standard.set(`${plan.name}:${interval}`, price);
		}
	}

	// Lists can't expand this deep, so products and prices are fetched once each.
	const products = new Map();
	for await (const product of stripe.products.list({ limit: 100 })) {
		products.set(product.id, product);
	}
	const prices = new Map();
	const withDetails = async (item) => {
		if (!prices.has(item.price.id)) {
			prices.set(
				item.price.id,
				await stripe.prices.retrieve(item.price.id, { expand: ['currency_options'] })
			);
		}
		const price = prices.get(item.price.id);
		if (price.billing_scheme !== 'per_unit' || price.transform_quantity) {
			throw new Error(`${price.id} is not a plain per-unit price: migrate this one by hand.`);
		}
		return { ...item, price: { ...price, product: products.get(price.product) } };
	};

	let changed = 0;
	for await (const sub of stripe.subscriptions.list({ status: 'all', limit: 100 })) {
		if (!LIVE_STATUSES.includes(sub.status)) continue;
		const items = await Promise.all(sub.items.data.map(withDetails));
		const isSla = (item) => item.price.product?.metadata?.addon === 'sla';
		const planItem = items.find((item) => ORG_PLAN_NAMES.includes(item.price.product?.name));
		if (!planItem) continue; // a personal plan

		const tier = planItem.price.product.name;
		const interval = planItem.price.recurring.interval;
		const otherItems = items.filter((item) => item !== planItem && !isSla(item));
		const currentAmount = [planItem, ...otherItems].reduce(
			(sum, item) => sum + itemAmount(item, sub.currency),
			0
		);
		const standardPrice = standard.get(`${tier}:${interval}`);
		const standardAmount =
			standardPrice.currency_options?.[sub.currency]?.unit_amount ?? standardPrice.unit_amount;

		const isFlat = otherItems.length === 0 && (planItem.quantity ?? 1) === 1;
		const onStandard = isFlat && planItem.price.id === standardPrice.id;
		const frozenAtOrBelow = isFlat && !planItem.price.lookup_key && currentAmount <= standardAmount;
		if (onStandard || frozenAtOrBelow) continue;

		const toStandard = currentAmount >= standardAmount;
		const seats = items.filter((item) => item !== planItem).length
			? `${planItem.quantity ?? 1} seat(s) + base`
			: `${planItem.quantity ?? 1} seat(s)`;
		log(
			`${sub.id} ${sub.customer} ${tier}, ${seats}, ${sub.status}: ` +
				`${formatAmount(currentAmount, sub.currency, interval)} -> ` +
				(toStandard
					? `standard ${formatAmount(standardAmount, sub.currency, interval)}`
					: `frozen ${formatAmount(currentAmount, sub.currency, interval)}`)
		);
		// Things the switch does not carry over: check these subscriptions by hand.
		if (sub.discounts?.length || sub.discount)
			log(`  note: has a discount, check it still applies`);
		if (sub.schedule) log(`  note: has a subscription schedule, its next phase overrides this`);
		changed++;
		if (!apply) continue;

		await stripe.subscriptions.update(sub.id, {
			proration_behavior: 'none',
			items: [
				{
					id: planItem.id,
					quantity: 1,
					...(toStandard
						? { price: standardPrice.id }
						: {
								price_data: {
									currency: sub.currency,
									product: planItem.price.product.id,
									unit_amount: currentAmount,
									recurring: { interval }
								}
							})
				},
				...otherItems.map((item) => ({ id: item.id, deleted: true }))
			],
			metadata: {
				flat_pricing_migration: toStandard ? 'standard' : 'frozen',
				previous_amount: `${currentAmount} ${sub.currency}/${interval}`
			}
		});
	}
	console.log(`${changed} subscription(s) ${apply ? 'migrated' : 'to migrate'}.`);
};

const commands = { setup, migrate };

if (!commands[command]) {
	console.error('Usage: node bin/flat-pricing.js <setup|migrate> [--apply]');
	process.exit(1);
}
await commands[command]();

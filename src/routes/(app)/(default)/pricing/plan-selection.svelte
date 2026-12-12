<script lang="ts">
	import Check from '@lucide/svelte/icons/check-circle';
	import { PersistedState } from 'runed';
	import type { Stripe } from 'stripe';
	import { toast } from 'svelte-sonner';

	import { api } from '#lib/api.ts';
	import PoweredByStripe from '#lib/assets/images/PoweredByStripe.svg?component';
	import { TRIAL_PERIOD_DAYS } from '#lib/client/constants.ts';
	import getStripe from '#lib/client/stripe.ts';
	import Alert from '#lib/components/ui/alert/alert.svelte';
	import { type Variant } from '#lib/components/ui/alert/index.ts';
	import BigSwitch from '#lib/components/ui/big-switch/big-switch.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import Switch from '#lib/components/ui/switch/switch.svelte';
	import { SupportedCurrency, TierOptions } from '#lib/data/enums.ts';
	import { formatCurrency, formatDate } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale, localizeHref } from '#lib/paraglide/runtime.js';
	import { goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';

	import type { Plan } from '../../../api/v1/plans/+server';
	import type { LayoutServerData } from '../../$types';
	import BusinessPlanSelection from './business-plan-selection.svelte';
	import CurrencySwitcher from './currency-switcher.svelte';
	import PlanView from './plan.svelte';

	type Props = {
		plans: Plan[];
		user: LayoutServerData['user'];
		subscription: Stripe.Subscription | null;
		stripePortalUrl: string | null;
		orgSubscription: Stripe.Subscription | null;
		orgId: string | null;
		orgName: string | null;
		showBusiness?: boolean;
	};
	let {
		plans,
		user,
		subscription,
		stripePortalUrl,
		orgSubscription,
		orgId,
		orgName,
		showBusiness = $bindable(false)
	}: Props = $props();

	let showYearlyPrice = $state(true);

	// Negotiate default currency
	const locale = getLocale();
	const currency = new PersistedState<SupportedCurrency>(
		'currency',
		locale === 'fr' || locale === 'de' ? SupportedCurrency.EUR : SupportedCurrency.USD
	);

	const isSubscriptionCanceled = subscription && !!subscription?.cancel_at;

	// Find the plan item (plans contains plan products only, never the SLA add-on).
	const activeProduct = $derived(
		subscription?.items.data.find((item) => plans.some((p) => p.id === item.plan.product))?.plan
			.product
	);

	const orgPlanNames: string[] = [TierOptions.SECRET_SERVICE, TierOptions.TOP_SECRET_SERVICE];

	// Savings of yearly over monthly billing, for the plans on the shown tab.
	const tabPlanPrices = $derived(
		plans.find((p) => orgPlanNames.includes(p.name) === showBusiness)?.prices
	);

	const yearlyPlanSavings = $derived(
		tabPlanPrices?.yearly?.unit_amount && tabPlanPrices?.monthly?.unit_amount
			? Math.floor(
					(1 - tabPlanPrices.yearly.unit_amount / 12 / tabPlanPrices.monthly.unit_amount) * 100
				)
			: false
	);

	// Sort personal plans only (exclude org plans)
	let plansSorted = $derived(
		plans
			.filter((p) => !orgPlanNames.includes(p.name))
			.sort((a, b) => {
				if (a.prices.monthly.unit_amount && b.prices.monthly.unit_amount) {
					if (a?.prices.monthly.unit_amount < b.prices.monthly.unit_amount) {
						return -1;
					} else {
						return 1;
					}
				}
				return 1;
			})
	);

	const handleSubmit = async (priceId: string) => {
		if (!user) {
			await goto(resolve('signup'));
		}
		try {
			// If customer has a subscription, update it.
			if (subscription?.status && ['active', 'trialing'].includes(subscription.status)) {
				// Create a Checkout Session.
				const response = await api<{ message: string }>(
					`/plans/checkout`,
					{ method: 'PUT' },
					{ priceId, subscriptionId: subscription.id }
				);

				toast.success(response.message);
				await refreshAll();
			} else {
				// Create a Checkout Session.
				const response = await api<Stripe.Subscription>(
					`/plans/checkout`,
					{ method: 'POST' },
					{ priceId, currency: currency.current }
				);

				// Redirect to Checkout.
				const stripe = await getStripe();
				const { error } = await stripe!.redirectToCheckout({
					// Make the id field from the Checkout Session creation API response
					// available to this file, so you can provide it as parameter here
					// instead of the {{CHECKOUT_SESSION_ID}} placeholder.
					sessionId: response.id
				});

				if (error) {
					throw new Error(error.message as string);
				}
			}
		} catch (e) {
			console.error(e);
			// e.g. a 409 asking an unpaid customer to update their payment method
			toast.error(e instanceof Error ? e.message : String(e));
		}
	};
</script>

{#snippet subscriptionInfo(variant: Variant, title: string, description: string)}
	<Alert {variant} {title} class="mb-10 text-pretty" data-testid="personal-subscription-info">
		{description}
		{#if stripePortalUrl}
			<Button class="mt-2 block" variant="link" href={stripePortalUrl} data-sveltekit-reload>
				{m.polite_super_antelope_lock()}
			</Button>
		{/if}
	</Alert>
{/snippet}

{#snippet renderIsActivePlan()}
	<p class="text-success text-sm font-semibold">
		<Check class="mb-2" />{m.shy_clean_frog_belong()}
	</p>
{/snippet}

<div>
	<div class="mb-6 flex justify-center">
		<BigSwitch
			bind:checked={showBusiness}
			left={m.lean_bold_worm_grow()}
			right={orgName ?? m.great_funny_beaver_gleam()}
			truncateRight
		/>
	</div>

	{#if showBusiness}
		<BusinessPlanSelection
			{plans}
			{user}
			{orgId}
			{orgSubscription}
			currency={currency.current}
			{showYearlyPrice}
		/>
	{:else}
		{#if subscription && !isSubscriptionCanceled}
			{@render subscriptionInfo(
				'info',
				m.honest_witty_whale_pout(),
				m.blue_livid_lobster_fulfill()
			)}
		{/if}

		{#if isSubscriptionCanceled}
			{@render subscriptionInfo(
				'destructive',
				m.aware_tangy_giraffe_dial(),
				m.last_jolly_stork_gasp()
			)}
		{/if}
		<div class="grid gap-6 sm:grid-cols-2 sm:gap-4 md:grid-cols-3 md:gap-3">
			<PlanView name="Confidential">
				{#if !user}
					<Button class="w-full" href={localizeHref('/signup')}>{m.lofty_tasty_ray_fond()}</Button>
				{:else if user && !subscription}
					{@render renderIsActivePlan()}
				{/if}
			</PlanView>

			{#each plansSorted as plan (plan.id)}
				{@const prices = plan.prices}
				{@const isActiveProduct = plan.id === activeProduct}
				{@const price = showYearlyPrice ? prices?.yearly : prices?.monthly}
				{@const priceUnitAmount = price?.currency_options[currency.current]?.unit_amount || 0}
				{@const priceId = price.id}

				<PlanView
					name={plan.name}
					{showYearlyPrice}
					{priceUnitAmount}
					currency={currency.current}
					hidePromotion={!!subscription}
					{isActiveProduct}
					billingInfo={price.recurring?.interval === 'year'
						? m.alert_heroic_haddock_dare({
								amount: formatCurrency(priceUnitAmount / 100, currency.current)
							})
						: m.slow_frail_hare_empower({
								amount: formatCurrency(priceUnitAmount / 100, currency.current)
							})}
				>
					{#if !subscription}
						<Button
							class="w-full"
							data-testid="select-plan-{plan.name}"
							onclick={() => handleSubmit(priceId)}
						>
							{m.noisy_safe_moth_mop()}
						</Button>
						<div class="py-1 text-center text-xs">
							{m.early_vexed_slug_mend({ amount: TRIAL_PERIOD_DAYS })}
						</div>
					{:else if isActiveProduct}
						{@render renderIsActivePlan()}
						{#if subscription?.cancel_at}
							<p class="text-destructive text-sm">
								{m.fair_true_moth_commend({
									date: formatDate(new Date(subscription.cancel_at * 1000))
								})}
							</p>
						{/if}
					{:else}
						<Button
							class="w-full"
							data-testid="select-plan-{plan.name}"
							onclick={() => handleSubmit(priceId)}
						>
							Select plan
						</Button>
						<div class="py-1 text-center text-xs">
							{m.civil_formal_firefox_surge({ planName: plan.name })}
						</div>
					{/if}
				</PlanView>
			{/each}
		</div>
	{/if}

	<div class="mt-4 flex flex-col flex-wrap items-center sm:flex-row">
		<div class="xs:flex mr-4 items-center py-4">
			<CurrencySwitcher bind:activeCurrency={currency.current} />
		</div>
		<div class="xs:flex items-center py-4">
			<div class="flex items-center text-sm">
				{m.noisy_late_mouse_amaze()}
				<Switch
					bind:checked={showYearlyPrice}
					class="mx-2"
					aria-label={m.day_even_beaver_cry({ percentage: yearlyPlanSavings || 0 })}
				/>
				{m.day_even_beaver_cry({ percentage: yearlyPlanSavings || 0 })}
			</div>
		</div>
		<div class="flex items-center py-4 sm:ms-auto"><PoweredByStripe class="w-40" /></div>
	</div>
</div>

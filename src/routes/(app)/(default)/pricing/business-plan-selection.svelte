<script lang="ts">
	import Check from '@lucide/svelte/icons/check-circle';
	import type { Stripe } from 'stripe';
	import { toast } from 'svelte-sonner';

	import { api } from '#lib/api.ts';
	import { TRIAL_PERIOD_DAYS } from '#lib/client/constants.ts';
	import getStripe from '#lib/client/stripe.ts';
	import Button from '#lib/components/ui/button/button.svelte';
	import CheckboxUi from '#lib/components/ui/checkbox/checkbox.svelte';
	import { SupportedCurrency, TierOptions } from '#lib/data/enums.ts';
	import { formatCurrency, formatDate } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import { goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';

	import type { Plan } from '../../../api/v1/plans/+server';
	import type { LayoutServerData } from '../../$types';
	import PlanView from './plan.svelte';

	type Props = {
		plans: Plan[];
		user: LayoutServerData['user'];
		orgId: string | null;
		orgSubscription: Stripe.Subscription | null;
		currency: SupportedCurrency;
		showYearlyPrice: boolean;
	};
	let { plans, user, orgId, orgSubscription, currency, showYearlyPrice }: Props = $props();

	const isOrgSubscriptionCanceled = orgSubscription && !!orgSubscription?.cancel_at;
	// The org's plan item. Its interval is the one the SLA bills on, whatever the toggle shows.
	const activeOrgPlan = $derived(
		orgSubscription?.items.data.find((item) => plans.some((p) => p.id === item.plan.product))?.plan
	);

	const activeOrgProduct = $derived(activeOrgPlan?.product);
	const orgPlanNames = [TierOptions.SECRET_SERVICE, TierOptions.TOP_SECRET_SERVICE];
	const businessPlans = $derived(
		plans
			.filter((p) => orgPlanNames.includes(p.name))
			.sort((a, b) => (a.prices.monthly.unit_amount ?? 0) - (b.prices.monthly.unit_amount ?? 0))
	);

	// The SLA add-on (sold with one plan only): whether the org has it, and the box state.
	const slaProductId = $derived(plans.find((p) => p.addons)?.addons?.sla.monthly.product);
	const hasSla = $derived(
		!!slaProductId && !!orgSubscription?.items.data.some((i) => i.plan.product === slaProductId)
	);
	// Starts as the subscription has it; the checkbox overrides it until the data reloads.
	let withSla = $derived(hasSla);

	const amountIn = (price: Plan['prices']['monthly'] | undefined) =>
		price?.currency_options?.[currency]?.unit_amount ?? price?.unit_amount ?? 0;
	const hasLiveSubscription = $derived(
		!!orgSubscription?.status && ['active', 'trialing'].includes(orgSubscription.status)
	);

	/** Starts a checkout, or changes the live subscription. Without a priceId only
	 *  the SLA changes and the plan keeps its current price. */
	const handleSubmit = async (priceId: string | undefined, sla: boolean) => {
		if (!user) {
			await goto(resolve('signup'));
			return;
		}
		if (!orgId) {
			await goto(localizeHref('/account/organization'));
			return;
		}
		try {
			if (hasLiveSubscription && orgSubscription) {
				const response = await api<{ message: string }>(
					`/plans/checkout`,
					{ method: 'PUT' },
					{ priceId, subscriptionId: orgSubscription.id, orgId, sla }
				);
				toast.success(response.message);
				await refreshAll();
			} else {
				const response = await api<Stripe.Checkout.Session>(
					`/plans/checkout`,
					{ method: 'POST' },
					{ priceId, currency, orgId, sla }
				);
				const stripe = await getStripe();
				const { error } = await stripe!.redirectToCheckout({ sessionId: response.id });
				if (error) throw new Error(error.message as string);
			}
		} catch (e) {
			console.error(e);
			// e.g. a 409 asking an unpaid customer to update their payment method
			toast.error(e instanceof Error ? e.message : String(e));
		}
	};
</script>

{#snippet renderIsActivePlan()}
	<p class="text-success text-sm font-semibold">
		<Check class="mb-2" />{m.shy_clean_frog_belong()}
	</p>
{/snippet}

<div class="grid gap-6 sm:grid-cols-2 sm:gap-4 md:grid-cols-3 md:gap-3">
	{#each businessPlans as plan (plan.id)}
		{@const price = showYearlyPrice ? plan.prices.yearly : plan.prices.monthly}
		{@const priceUnitAmount = amountIn(price)}
		{@const isActiveProduct = plan.id === activeOrgProduct}
		{@const sla = plan.addons?.sla}
		{@const slaYearly = isActiveProduct ? activeOrgPlan?.interval === 'year' : showYearlyPrice}
		{@const slaPrice = slaYearly ? sla?.yearly : sla?.monthly}
		{@const planSla = sla ? withSla : false}

		{#snippet slaFooter()}
			{#if slaPrice}
				<label class="flex cursor-pointer items-center gap-2 text-sm font-medium">
					<CheckboxUi bind:checked={withSla} class="h-4 w-4" data-testid="sla-addon-{plan.name}" />
					{m.pricing_sla_checkbox()}
				</label>
				<p class="text-muted-foreground mt-1 ps-6.5 text-xs">
					{(slaYearly ? m.pricing_sla_price_yearly : m.pricing_sla_price_monthly)({
						amount: formatCurrency(amountIn(slaPrice) / 100, currency)
					})}
					·
					<a class="underline" href={localizeHref('/sla')}>{m.pricing_sla_details()}</a>
				</p>
			{/if}
		{/snippet}

		<PlanView
			name={plan.name}
			{showYearlyPrice}
			{priceUnitAmount}
			{currency}
			{isActiveProduct}
			footer={slaPrice ? slaFooter : undefined}
			billingInfo={showYearlyPrice
				? m.alert_heroic_haddock_dare({ amount: formatCurrency(priceUnitAmount / 100, currency) })
				: m.slow_frail_hare_empower({ amount: formatCurrency(priceUnitAmount / 100, currency) })}
		>
			{#if !orgSubscription || isOrgSubscriptionCanceled}
				<Button class="w-full" onclick={() => handleSubmit(price.id, planSla)}>
					{m.noisy_safe_moth_mop()}
				</Button>
				<div class="py-1 text-center text-xs">
					{m.early_vexed_slug_mend({ amount: TRIAL_PERIOD_DAYS })}
				</div>
			{:else if isActiveProduct}
				{@render renderIsActivePlan()}
				{#if sla && withSla !== hasSla}
					<Button class="mt-2 w-full" onclick={() => handleSubmit(undefined, withSla)}>
						{withSla ? m.pricing_sla_add() : m.pricing_sla_remove()}
					</Button>
				{/if}
				{#if orgSubscription?.cancel_at}
					<p class="text-destructive text-sm">
						{m.flat_warm_fox_cancel({
							date: formatDate(new Date(orgSubscription.cancel_at * 1000))
						})}
					</p>
				{/if}
			{:else}
				<Button class="w-full" onclick={() => handleSubmit(price.id, planSla)}
					>{m.slim_bold_plan_pick()}</Button
				>
				<div class="py-1 text-center text-xs">
					{m.civil_formal_firefox_surge({ planName: plan.name })}
				</div>
			{/if}
		</PlanView>
	{/each}

	<PlanView
		name="Secret Enterprise"
		priceLabel={m.soft_tame_moth_ping()}
		priceSublabel={m.wise_bold_fox_deal()}
	>
		<Button class="w-full" variant="outline" href={localizeHref('/contact')}>
			{m.acidic_extra_vulture_enchant()}
		</Button>
	</PlanView>
</div>

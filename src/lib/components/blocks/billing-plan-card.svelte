<script lang="ts">
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import type { Stripe } from 'stripe';

	import Button from '#lib/components/ui/button/button.svelte';
	import Card from '#lib/components/ui/card/index.ts';
	import { formatCurrency, formatDate } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import { getNextRenewal } from '#lib/subscription.ts';

	type Props = {
		subscription: Stripe.Subscription | null;
		planName: string | null;
		stripePortalUrl: string | null;
		pricingHref?: string;
		/** Members plus pending invites, against the plan's member limit. */
		memberCount?: number;
		memberLimit?: number | null;
		hasSla?: boolean;
		monthlyAmountCents?: number;
		currency?: string;
		class?: string;
	};

	let {
		subscription,
		planName,
		stripePortalUrl,
		pricingHref,
		memberCount = 0,
		memberLimit = null,
		hasSla = false,
		monthlyAmountCents = 0,
		currency = 'usd',
		class: className
	}: Props = $props();

	const statusLabel: Record<string, () => string> = {
		active: m.teal_keen_sub_active,
		trialing: m.teal_keen_sub_trial,
		canceled: m.teal_keen_sub_cancel,
		past_due: m.teal_keen_sub_due,
		unpaid: m.teal_keen_sub_unpaid,
		incomplete: m.teal_keen_sub_incomplete
	};

	const statusClass: Record<string, string> = {
		active: 'bg-success/15 text-success',
		trialing: 'bg-success/15 text-success',
		canceled: 'bg-destructive/15 text-destructive',
		past_due: 'bg-destructive/15 text-destructive',
		unpaid: 'bg-destructive/15 text-destructive',
		incomplete: 'bg-destructive/15 text-destructive'
	};

	// past_due/unpaid: the renewal charge was declined and an invoice is open.
	const isPaymentFailed = $derived(
		subscription?.status === 'past_due' || subscription?.status === 'unpaid'
	);

	const renewsAt = $derived(subscription ? getNextRenewal(subscription) : null);
</script>

<Card title={m.flat_warm_plan_current()} class={className}>
	{#if subscription}
		<div class="flex flex-wrap items-start justify-between gap-4">
			<div>
				<div class="mb-1 flex items-center gap-2">
					<div class="font-semibold">
						{planName ?? subscription.items.data[0]?.plan?.nickname ?? m.flat_warm_plan_label()}
					</div>
					<span
						class="rounded-full px-2 py-0.5 text-xs font-medium {statusClass[subscription.status] ??
							'bg-muted text-muted-foreground'}"
					>
						{statusLabel[subscription.status]?.() ?? subscription.status}
					</span>
				</div>
				{#if memberLimit || monthlyAmountCents > 0}
					<div class="text-muted-foreground mb-4 flex gap-6">
						{#if memberLimit}
							<div>
								<span class="text-foreground font-medium">{memberCount} / {memberLimit}</span>
								<span class="ml-1">{m.billing_stat_members()}</span>
							</div>
						{/if}
						{#if monthlyAmountCents > 0}
							<div>
								<span class="text-foreground font-medium"
									>{formatCurrency(monthlyAmountCents / 100, currency)}</span
								>
								<span class="ml-1">{m.flat_warm_stat_monthly()}</span>
							</div>
						{/if}
					</div>
				{/if}
				{#if hasSla}
					<p class="mb-2 flex items-center gap-1.5 text-sm">
						<ShieldCheck class="text-success h-4 w-4" />
						{m.billing_sla_active()}
					</p>
				{/if}
				<p class="text-muted-foreground text-sm">
					{#if isPaymentFailed}
						<span class="text-destructive">{m.teal_keen_sub_payment_failed()}</span>
					{:else if subscription.cancel_at}
						{m.flat_warm_fox_cancel({
							date: formatDate(new Date(subscription.cancel_at * 1000))
						})}
					{:else if renewsAt}
						{m.flat_warm_fox_renew({
							date: formatDate(new Date(renewsAt * 1000))
						})}
					{/if}
				</p>
			</div>
			{#if stripePortalUrl}
				<Button
					href={stripePortalUrl}
					data-sveltekit-reload
					target="_blank"
					variant={isPaymentFailed ? 'default' : 'outline'}
					size="sm"
				>
					<ExternalLink class="mr-1.5 h-3.5 w-3.5" />
					{m.dull_tame_crow_hike()}
				</Button>
			{/if}
		</div>
	{:else}
		<p class="text-muted-foreground mb-4">{m.flat_warm_bear_none()}</p>
		<Button href={pricingHref ?? localizeHref('/pricing')} variant="outline">
			{m.flat_warm_plan_view()}
		</Button>
	{/if}
</Card>

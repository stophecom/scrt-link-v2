<script lang="ts">
	import LockKeyhole from '@lucide/svelte/icons/lock-keyhole';
	import type { SvelteHTMLElements } from 'svelte/elements';

	import Alert from '#lib/components/ui/alert/alert.svelte';
	import Link from '#lib/components/ui/link/index.ts';
	import { TierOptions } from '#lib/data/enums.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	type Props = {
		tier?: TierOptions | null;
		upgradeDescription?: string;
		isWhiteLabel?: boolean;
	};
	let {
		tier,
		upgradeDescription,
		isWhiteLabel = false,
		...rest
	}: Props & SvelteHTMLElements['div'] = $props();

	// Defaults
	let description = $derived(upgradeDescription || m.cool_spicy_gopher_earn());

	let tierInfo = $derived.by(() => {
		switch (tier) {
			case TierOptions.CONFIDENTIAL:
				return {
					title: m.fair_red_warbler_bake(),
					link: m.mild_tangy_elk_scoop()
				};
			case TierOptions.SECRET:
			case TierOptions.TOP_SECRET:
				return {
					title: m.fair_red_warbler_bake(),
					link: m.cute_witty_puffin_grow()
				};
			default:
				return {
					title: m.fair_red_warbler_bake(),
					link: m.loved_legal_clownfish_kiss()
				};
		}
	});
</script>

<div {...rest}>
	<Alert Icon={LockKeyhole} variant="info" title={tierInfo.title}>
		<p>
			{description}
		</p>
		{#if isWhiteLabel}
			<Link href={localizeHref('/login')}>{m.legal_weak_jay_bless()}</Link>
		{:else if tier}
			<Link href={localizeHref('/pricing')}>{tierInfo.link}</Link>
		{:else}
			<Link href={localizeHref('/signup')}>{m.loved_legal_clownfish_kiss()}</Link>
		{/if}
	</Alert>
</div>

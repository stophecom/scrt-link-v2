<script lang="ts">
	import { Palette } from '@lucide/svelte';

	import { FINAL_FRAME } from '$lib/components/blocks/white-label-demo/timeline';
	import WhiteLabelDemo from '$lib/components/blocks/white-label-demo/white-label-demo.svelte';
	import { Button } from '$lib/components/ui/button';
	import { m } from '$lib/paraglide/messages.js';
	import { localizeHref } from '$lib/paraglide/runtime';
</script>

<div class="white-label-teaser border-rainbow relative rounded-lg p-0.5">
	<div
		class="bg-card relative grid grid-cols-1 overflow-hidden rounded-lg md:grid-cols-[minmax(0,1fr)_17rem] lg:grid-cols-[minmax(0,1fr)_19rem]"
	>
		<div class="flex flex-col justify-center px-4 py-8 md:p-10">
			<h2 class="mt-2 mr-8 mb-2 text-2xl font-bold text-pretty md:text-3xl">
				{m.home_white_label_teaser_title()}
			</h2>
			<p class="text-muted-foreground mb-6 text-pretty">
				{m.home_white_label_teaser_lead()}
			</p>
			<div>
				<Button size="lg" href={localizeHref('/business')}>
					<Palette class="me-2 h-5 w-5" />
					{m.home_white_label_teaser_cta()}
				</Button>
			</div>
		</div>

		<div class="relative hidden min-h-56 overflow-hidden md:block">
			<div
				class="pointer-events-none absolute top-1/2 right-6 left-2 -translate-y-[47%] lg:right-10 lg:left-3"
			>
				<WhiteLabelDemo controls={false} tagline={false} frame={FINAL_FRAME} />
			</div>
		</div>
	</div>
</div>

<script lang="ts">
	import { Palette } from '@lucide/svelte';
	import { onMount } from 'svelte';

	import { cn } from '#lib/client/utils.ts';
	import { FINAL_FRAME } from '#lib/components/blocks/white-label-demo/timeline.ts';
	import WhiteLabelDemo from '#lib/components/blocks/white-label-demo/white-label-demo.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Container } from '#lib/components/ui/container/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	let { class: className = '' }: { class?: string } = $props();

	// The business demo's closing shot: one phone, then two more fan out beside it.
	// Played once, when the band scrolls into view; reduced motion shows the end frame.
	const FAN_START = 26.4;
	let frame = $state(FAN_START);
	let sectionEl: HTMLElement | undefined = $state();

	onMount(() => {
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			frame = FINAL_FRAME;
			return;
		}
		let raf = 0;
		const play = () => {
			const start = performance.now();
			const tick = (now: number) => {
				frame = Math.min(FINAL_FRAME, FAN_START + (now - start) / 1000);
				if (frame < FINAL_FRAME) raf = requestAnimationFrame(tick);
			};
			raf = requestAnimationFrame(tick);
		};
		const io = new IntersectionObserver(
			([entry]) => {
				if (!entry.isIntersecting) return;
				io.disconnect();
				play();
			},
			{ threshold: 0.5 }
		);
		if (sectionEl) io.observe(sectionEl);
		return () => {
			io.disconnect();
			cancelAnimationFrame(raf);
		};
	});
</script>

<!-- Full-bleed promo band: rainbow lines along the top and bottom edge, card background in between. -->
<section bind:this={sectionEl} class={cn('white-label-teaser border-rainbow py-0.5', className)}>
	<div class="bg-card">
		<Container
			variant="wide"
			class="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_17rem] lg:grid-cols-[minmax(0,1fr)_19rem]"
		>
			<div class="flex flex-col justify-center py-16 md:py-20 md:pe-10">
				<h2
					class="font-display mb-4 text-3xl leading-tight font-bold tracking-tight text-balance md:text-4xl"
				>
					{m.home_white_label_teaser_title()}
				</h2>
				<p class="text-muted-foreground mb-8 text-lg leading-normal text-pretty md:text-xl">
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
					class="pointer-events-none absolute top-1/2 right-0 left-0 -translate-y-[47%] lg:right-4"
				>
					<WhiteLabelDemo controls={false} tagline={false} {frame} />
				</div>
			</div>
		</Container>
	</div>
</section>

<style>
	/* A straight sweep reads better than the conic gradient on a full-width band. */
	.white-label-teaser {
		background: linear-gradient(
			90deg,
			#10b981,
			#06b6d4,
			#3b82f6,
			#8b5cf6,
			#ec4899,
			#ef4444,
			#f97316
		);
	}
</style>

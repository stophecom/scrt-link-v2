<script lang="ts">
	import { Pause, Play } from '@lucide/svelte';

	import { cn } from '#lib/client/utils.ts';
	import { Container } from '#lib/components/ui/container/index.ts';
	import { sectionVariants, type Variant } from '#lib/components/ui/section/index.ts';
	import { SecretType } from '#lib/data/enums.ts';
	import { m } from '#lib/paraglide/messages.js';

	import CipherBackground from './cipher-background.svelte';
	import { type DemoType, DURATION, posters, REQUEST, type StepId, steps } from './scenes';
	import SecretDemo from './secret-demo.svelte';

	type Props = {
		type: DemoType;
		/** Lead under the heading. Defaults to one written for the secret type. */
		lead?: string;
		variant?: Variant;
		class?: string;
	};
	let { type, lead, variant = 'card', class: className = '' }: Props = $props();

	type Copy = { title: string; description: string };
	const content = $derived.by(() => {
		const share: Copy = {
			title: m.secret_how_share_title(),
			description: m.dark_brief_donkey_pick()
		};
		const byType: Record<
			DemoType,
			{
				page: [string, string];
				lead: string;
				secret: string;
				create: Copy;
				/** Defaults to sharing a secret link. */
				share?: Copy;
				reveal: Copy;
			}
		> = {
			[SecretType.TEXT]: {
				page: [m.secret_page_text_title(), m.secret_page_text_lead()],
				lead: m.secret_how_text_lead(),
				secret: m.secret_demo_text_secret(),
				create: {
					title: m.secret_how_text_create_title(),
					description: m.petty_any_eel_fulfill()
				},
				reveal: {
					title: m.secret_how_burn_title(),
					description: m.main_small_niklas_treasure()
				}
			},
			[SecretType.FILE]: {
				page: [m.secret_page_file_title(), m.secret_page_file_lead()],
				lead: m.secret_how_file_lead(),
				secret: '',
				create: {
					title: m.secret_how_file_create_title(),
					description: m.secret_how_file_create_description()
				},
				reveal: {
					title: m.secret_how_burn_title(),
					description: m.secret_how_file_reveal_description()
				}
			},
			[SecretType.SNAP]: {
				page: [m.secret_page_snap_title(), m.secret_page_snap_lead()],
				lead: m.secret_how_snap_lead(),
				secret: '',
				create: {
					title: m.secret_how_snap_create_title(),
					description: m.secret_how_snap_create_description()
				},
				reveal: {
					title: m.secret_how_burn_title(),
					description: m.secret_how_snap_reveal_description()
				}
			},
			[SecretType.REDIRECT]: {
				page: [m.secret_page_redirect_title(), m.secret_page_redirect_lead()],
				lead: m.secret_how_redirect_lead(),
				secret: '',
				create: {
					title: m.secret_how_redirect_create_title(),
					description: m.secret_how_redirect_create_description()
				},
				reveal: {
					title: m.secret_how_burn_title(),
					description: m.secret_how_redirect_reveal_description()
				}
			},
			[SecretType.NEOGRAM]: {
				page: [m.secret_page_neogram_title(), m.secret_page_neogram_lead()],
				lead: m.secret_how_neogram_lead(),
				secret: m.secret_demo_neogram_secret(),
				create: {
					title: m.secret_how_neogram_create_title(),
					description: m.secret_how_neogram_create_description()
				},
				reveal: {
					title: m.secret_how_neogram_reveal_title(),
					description: m.secret_how_neogram_reveal_description()
				}
			},
			[REQUEST]: {
				page: [m.secret_page_request_title(), m.secret_page_request_lead()],
				lead: m.secret_how_request_lead(),
				secret: m.secret_demo_request_note(),
				create: {
					title: m.secret_how_request_create_title(),
					description: m.secret_how_request_create_description()
				},
				share: {
					title: m.secret_how_request_share_title(),
					description: m.secret_how_request_share_description()
				},
				reveal: {
					title: m.secret_how_request_reply_title(),
					description: m.secret_how_request_reply_description()
				}
			}
		};
		const c = byType[type];
		return {
			...c,
			steps: { create: c.create, share: c.share ?? share, reveal: c.reveal } as Record<StepId, Copy>
		};
	});

	let t = $state(0);
	let playing = $state(true);
	let reducedMotion = $state(false);

	const stepState = $derived(
		steps.map((s, i) => {
			const end = steps[i + 1]?.start ?? DURATION;
			return {
				...s,
				active: t >= s.start && t < end,
				progress: Math.min(1, Math.max(0, (t - s.start) / (end - s.start)))
			};
		})
	);

	// Reduced motion: show a still of the first step until one is picked.
	$effect(() => {
		if (reducedMotion) t = posters[type].create;
	});

	function seek(id: StepId) {
		if (reducedMotion) {
			t = posters[type][id];
			return;
		}
		t = steps.find((s) => s.id === id)!.start;
		playing = true;
	}
</script>

<section class={cn(sectionVariants({ variant }), className)} aria-labelledby="how-it-works-title">
	<Container variant="wide">
		<div
			class="grid gap-x-10 gap-y-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:grid-rows-[1fr_auto_auto_1fr] md:gap-y-5 lg:gap-x-16"
		>
			<!-- Demo -->
			<div
				class="relative order-2 flex items-center justify-center py-4 md:order-none md:col-start-1 md:row-span-4 md:row-start-1"
			>
				<CipherBackground class="absolute -inset-x-4 -inset-y-8" animate={!reducedMotion} />
				<SecretDemo
					{type}
					title={content.page[0]}
					lead={content.page[1]}
					secret={content.secret}
					bind:t
					bind:playing
					bind:reducedMotion
					class="relative w-full max-w-[200px] sm:max-w-[230px]"
				/>
				{#if !reducedMotion}
					<button
						type="button"
						class="border-border bg-background hover:bg-muted absolute bottom-4 left-1/2 ml-[130px] grid h-9 w-9 place-items-center rounded-full border transition-colors"
						aria-label={playing ? m.business_demo_pause() : m.business_demo_play()}
						onclick={() => (playing = !playing)}
					>
						{#if playing}<Pause class="h-4 w-4" />{:else}<Play class="h-4 w-4" />{/if}
					</button>
				{/if}
			</div>

			<!-- Heading: above the demo on small screens, beside it from md. -->
			<div class="order-1 md:order-none md:col-start-2 md:row-start-2">
				<h2
					id="how-it-works-title"
					class="font-display mb-3 text-3xl leading-tight font-bold tracking-tight text-balance md:text-4xl"
				>
					{m.secret_how_title()}
				</h2>
				<p class="text-base leading-normal text-pretty md:text-lg">{lead ?? content.lead}</p>
			</div>

			<!-- Steps -->
			<div class="order-3 md:order-none md:col-start-2 md:row-start-3">
				<ol class="flex flex-col gap-1">
					{#each stepState as step, i (step.id)}
						<li>
							<button
								type="button"
								class="group grid w-full grid-cols-[auto_1fr] gap-x-3 py-2 text-left"
								aria-current={step.active ? 'step' : undefined}
								onclick={() => seek(step.id)}
							>
								<!-- Number with a ring that fills while the step plays. -->
								<span class="relative grid h-9 w-9 place-items-center">
									<svg class="absolute inset-0 -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
										<circle
											cx="18"
											cy="18"
											r="16.5"
											fill="none"
											stroke-width="2"
											class="stroke-border"
										/>
										<!-- Only while playing: a round cap would otherwise show as a dot at zero length. -->
										{#if step.active && !reducedMotion && step.progress > 0}
											<circle
												cx="18"
												cy="18"
												r="16.5"
												fill="none"
												stroke-width="2"
												stroke-linecap="round"
												pathLength="1"
												stroke-dasharray="1"
												stroke-dashoffset={1 - step.progress}
												class="stroke-primary"
											/>
										{/if}
									</svg>
									<span
										class={cn(
											'grid h-7 w-7 place-items-center rounded-full text-sm font-bold transition-colors',
											step.active
												? 'bg-primary text-primary-foreground'
												: 'bg-muted text-muted-foreground group-hover:text-foreground'
										)}
									>
										{i + 1}
									</span>
								</span>
								<span>
									<span class="block leading-9 font-bold">{content.steps[step.id].title}</span>
									<span class="text-muted-foreground block text-sm">
										{content.steps[step.id].description}
									</span>
								</span>
							</button>
						</li>
					{/each}
				</ol>
			</div>
		</div>
	</Container>
</section>

<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Bot from '@lucide/svelte/icons/bot';

	import CreateSecret from '#lib/components/blocks/create-secret.svelte';
	import EncryptionDemo from '#lib/components/blocks/encryption-demo/encryption-demo.svelte';
	import FaqSection from '#lib/components/blocks/faq-section.svelte';
	import SecretHowItWorks from '#lib/components/blocks/secret-demo/secret-how-it-works.svelte';
	import WhiteLabelTeaser from '#lib/components/blocks/white-label-teaser.svelte';
	import Page from '#lib/components/page/default-page.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import Container from '#lib/components/ui/container/container.svelte';
	import { SecretType } from '#lib/data/enums.ts';
	import { homeFaq } from '#lib/data/faq/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<!-- Sections alternate backgrounds (like /business): hero, card, plain, card FAQ, promo band. -->
<!-- pb-0: the promo band runs straight into the footer. -->
<Page title={m.lucky_warm_mayfly_engage()} lead={m.aloof_quaint_snail_pave()} class="pb-0">
	<Container>
		<CreateSecret form={data.secretForm} effectiveTier={data.effectiveTier} />
	</Container>

	<SecretHowItWorks type={SecretType.TEXT} lead={m.secret_how_lead()} class="mt-16" />

	<!-- End-to-end encryption: text beside a short animation (stacked on smaller screens). -->
	<section class="py-16 md:py-20">
		<Container
			variant="wide"
			class="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-16"
		>
			<div>
				<h2 class="font-display mb-4 text-3xl font-bold md:text-4xl">
					{m.flat_zany_baboon_adapt()}
				</h2>
				<p class="mb-4 text-lg leading-normal text-pretty md:text-xl">{m.royal_odd_ox_read()}</p>
				<p class="text-muted-foreground mb-6 text-pretty">{m.equal_elegant_herring_yell()}</p>
				<Button variant="outline" href={localizeHref('/security')}>
					{m.happy_plain_panther_fry()}<ArrowRight class="ms-2 h-4 w-4" />
				</Button>
			</div>
			<EncryptionDemo />
		</Container>

		<!-- AI agents (MCP): a slim callout, so the section keeps its single topic and background. -->
		<Container variant="wide" class="mt-12 md:mt-16">
			<div
				class="bg-card flex flex-col gap-4 rounded border px-5 py-5 sm:flex-row sm:items-center sm:gap-6 md:px-6"
				data-testid="home-agents"
			>
				<Bot class="text-primary h-8 w-8 shrink-0" aria-hidden="true" />
				<div class="min-w-0 flex-1">
					<h2 class="font-display mb-1 text-xl font-bold">{m.home_agents_heading()}</h2>
					<p class="text-muted-foreground text-pretty">{m.home_agents_body()}</p>
				</div>
				<Button
					variant="outline"
					href={localizeHref('/docs/mcp')}
					class="shrink-0 self-start sm:self-auto"
				>
					{m.home_agents_cta()}<ArrowRight class="ms-2 h-4 w-4" />
				</Button>
			</div>
		</Container>
	</section>

	<FaqSection items={homeFaq()} variant="card" />

	<WhiteLabelTeaser />
</Page>

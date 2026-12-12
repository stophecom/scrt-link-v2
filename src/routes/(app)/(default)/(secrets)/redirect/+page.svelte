<script lang="ts">
	import CreateSecret from '#lib/components/blocks/create-secret.svelte';
	import FaqSection from '#lib/components/blocks/faq-section.svelte';
	import SecretHowItWorks from '#lib/components/blocks/secret-demo/secret-how-it-works.svelte';
	import Page from '#lib/components/page/default-page.svelte';
	import Container from '#lib/components/ui/container/container.svelte';
	import { SecretType } from '#lib/data/enums.ts';
	import { secretTypeFaq } from '#lib/data/faq/secretTypes.ts';
	import { m } from '#lib/paraglide/messages.js';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<Page
	title={m.secret_page_redirect_title()}
	lead={`${m.secret_page_redirect_lead()} ${m.secret_page_tagline()}`}
	metaDescription={m.wacky_jumpy_chicken_gaze()}
	metaKeywords={m.tiny_watery_panda_hike()}
>
	<Container>
		<CreateSecret
			form={data.secretForm}
			effectiveTier={data.effectiveTier}
			secretTypes={[SecretType.REDIRECT]}
		/>
	</Container>

	<SecretHowItWorks type={SecretType.REDIRECT} class="mt-16" />

	<FaqSection items={secretTypeFaq(SecretType.REDIRECT)} />
</Page>

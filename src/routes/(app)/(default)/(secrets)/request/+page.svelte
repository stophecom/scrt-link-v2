<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import LockKeyhole from '@lucide/svelte/icons/lock-keyhole';

	import CreateSecretRequest from '#lib/components/blocks/create-secret-request.svelte';
	import EncryptionGate from '#lib/components/blocks/encryption-gate.svelte';
	import FaqSection from '#lib/components/blocks/faq-section.svelte';
	import { REQUEST } from '#lib/components/blocks/secret-demo/scenes.ts';
	import SecretHowItWorks from '#lib/components/blocks/secret-demo/secret-how-it-works.svelte';
	import Page from '#lib/components/page/default-page.svelte';
	import Alert from '#lib/components/ui/alert/alert.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import Card from '#lib/components/ui/card/index.ts';
	import Container from '#lib/components/ui/container/container.svelte';
	import { secretRequestFaq } from '#lib/data/faq/secretTypes.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<Page
	title={m.secret_page_request_title()}
	lead={`${m.secret_page_request_lead()} ${m.secret_page_tagline()}`}
	metaDescription={m.secret_page_request_meta_description()}
	metaKeywords={m.secret_page_request_meta_keywords()}
>
	<Container>
		{#if data.isSignedIn}
			<EncryptionGate>
				<CreateSecretRequest form={data.secretRequestForm} subscriptionTier={data.effectiveTier} />
			</EncryptionGate>
			<div class="mt-2 flex justify-end">
				<Button variant="ghost" size="sm" href={localizeHref('/account/requests')}>
					{m.secret_page_request_view_all()}<ArrowRight class="ml-2 h-4 w-4" />
				</Button>
			</div>
		{:else}
			<!-- Requests are decrypted with the owner's password-derived key, so they need an account. -->
			<Card title={m.fresh_bold_eagle_build()}>
				<Alert Icon={LockKeyhole} variant="info" title={m.secret_page_request_signin_title()}>
					<p>{m.secret_page_request_signin_description()}</p>
				</Alert>
				<div class="mt-6 flex flex-wrap gap-2">
					<Button href={localizeHref('/signup')}>{m.loved_legal_clownfish_kiss()}</Button>
					<Button variant="outline" href={localizeHref('/login')}>
						{m.legal_weak_jay_bless()}
					</Button>
				</div>
			</Card>
		{/if}
	</Container>

	<SecretHowItWorks type={REQUEST} class="mt-16" />

	<FaqSection items={secretRequestFaq()} />
</Page>

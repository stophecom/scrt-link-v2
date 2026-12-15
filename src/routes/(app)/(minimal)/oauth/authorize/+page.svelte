<script lang="ts">
	import SingleFormPage from '#lib/components/page/single-form-page.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let submitting = $state(false);

	// The answer is a redirect to the chat app. The site's CSP (`form-action 'self'`) blocks
	// a native form post from following it, and goto() refuses external URLs, so navigate
	// directly.
	const followRedirect: Parameters<typeof enhance>[1] = () => {
		submitting = true;
		return async ({ result, update }) => {
			if (result.type === 'redirect') {
				window.location.assign(result.location);
				return;
			}
			submitting = false;
			await update();
		};
	};
</script>

{#if data.status === 'consent'}
	{@const client = data.clientName ?? m.oauth_consent_unknown_client()}
	<SingleFormPage
		title={m.oauth_consent_title({ client })}
		description={m.oauth_consent_description({ client })}
	>
		<ul class="mb-6 list-disc space-y-2 pl-5">
			<li>{m.oauth_consent_point_create()}</li>
			<li>{m.oauth_consent_point_private()}</li>
			<li>{m.oauth_consent_point_limits()}</li>
		</ul>
		<p class="text-muted-foreground mb-6 text-sm">
			{m.oauth_consent_signed_in_as({ email: data.email })}
			{m.oauth_consent_redirect({ host: data.redirectHost })}
		</p>
		<form method="POST" class="flex flex-col gap-3" use:enhance={followRedirect}>
			<input type="hidden" name="search" value={data.search} />
			<Button
				type="submit"
				name="decision"
				value="allow"
				size="lg"
				class="w-full"
				disabled={submitting}
			>
				{m.oauth_consent_allow()}
			</Button>
			<Button
				type="submit"
				name="decision"
				value="deny"
				variant="outline"
				size="lg"
				class="w-full"
				disabled={submitting}
			>
				{m.oauth_consent_deny()}
			</Button>
		</form>
	</SingleFormPage>
{:else if data.status === 'agents-off'}
	<SingleFormPage
		title={m.oauth_consent_agents_off_title()}
		description={m.oauth_consent_agents_off_description()}
	>
		<span></span>
	</SingleFormPage>
{:else}
	<SingleFormPage
		title={m.oauth_consent_invalid_title()}
		description={m.oauth_consent_invalid_description()}
	>
		<span></span>
	</SingleFormPage>
{/if}

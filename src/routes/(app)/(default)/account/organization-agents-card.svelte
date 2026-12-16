<script lang="ts">
	import Bot from '@lucide/svelte/icons/bot';
	import { tick } from 'svelte';

	import Alert from '#lib/components/ui/alert/alert.svelte';
	import Card from '#lib/components/ui/card/card.svelte';
	import { Switch } from '#lib/components/ui/switch/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import { enhance } from '$app/forms';

	type Props = {
		/** Whether members may connect AI agents (the scrt.link MCP server). */
		allowAgentAccess: boolean;
	};

	let { allowAgentAccess }: Props = $props();

	// Set while the change is being saved; the switch shows it and stays disabled.
	let pending = $state<boolean | null>(null);
	let error = $state('');
	let formEl = $state<HTMLFormElement>();

	const setAllowAgentAccess = async (value: boolean) => {
		pending = value;
		await tick();
		formEl?.requestSubmit();
	};
</script>

<Card class="mb-6" title={m.org_agents_title()} description={m.org_agents_description()}>
	{#if error}
		<Alert variant="destructive" title={m.sad_arable_canary_mop()} class="mb-4">{error}</Alert>
	{/if}

	<form
		bind:this={formEl}
		method="POST"
		action="?/setOrganizationAllowAgentAccess"
		use:enhance={() => {
			error = '';
			return async ({ result, update }) => {
				if (result.type === 'failure') error = String(result.data?.error ?? '');
				await update({ reset: false });
				pending = null;
			};
		}}
	>
		<input type="hidden" name="allowAgentAccess" value={String(pending ?? allowAgentAccess)} />
		<div class="flex items-center gap-3">
			<Switch
				id="allow-agent-access"
				disabled={pending !== null}
				bind:checked={() => pending ?? allowAgentAccess, setAllowAgentAccess}
				data-testid="switch-allow-agent-access"
			/>
			<label for="allow-agent-access" class="cursor-pointer font-medium">
				{m.org_agents_switch_label()}
			</label>
		</div>
	</form>

	<div class="mt-4 flex items-start gap-3">
		<Bot class="text-primary mt-0.5 h-5 w-5 shrink-0" />
		<div class="text-muted-foreground text-sm leading-normal">
			<p>{allowAgentAccess ? m.org_agents_status_allowed() : m.org_agents_status_blocked()}</p>
			<p class="mt-2">
				<a href={localizeHref('/docs/mcp')} class="underline">{m.org_agents_learn_more()}</a>
			</p>
		</div>
	</div>
</Card>

<script lang="ts">
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import { tick } from 'svelte';

	import Alert from '#lib/components/ui/alert/alert.svelte';
	import Card from '#lib/components/ui/card/card.svelte';
	import { Switch } from '#lib/components/ui/switch/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import { enhance } from '$app/forms';

	type Props = {
		requireMfa: boolean;
		/** Whether the viewer (an owner or admin) has two-factor authentication on. */
		viewerMfaEnabled: boolean;
		members: { userId: string; email: string; name: string | null; mfaEnabled: boolean }[];
	};

	let { requireMfa, viewerMfaEnabled, members }: Props = $props();

	// Set while the change is being saved; the switch shows it and stays disabled.
	let pending = $state<boolean | null>(null);
	let error = $state('');
	let formEl = $state<HTMLFormElement>();

	const withoutMfa = $derived(members.filter((member) => !member.mfaEnabled));
	const enrolledCount = $derived(members.length - withoutMfa.length);

	const setRequireMfa = async (value: boolean) => {
		if (
			value &&
			withoutMfa.length &&
			!confirm(m.org_mfa_enable_confirm({ count: withoutMfa.length }))
		) {
			return;
		}
		pending = value;
		await tick();
		formEl?.requestSubmit();
	};
</script>

<Card class="mb-6" title={m.org_mfa_title()} description={m.org_mfa_description()}>
	{#if error}
		<Alert variant="destructive" title={m.mfa_error_title()} class="mb-4">{error}</Alert>
	{/if}

	<form
		bind:this={formEl}
		method="POST"
		action="?/setOrganizationRequireMfa"
		use:enhance={() => {
			error = '';
			return async ({ result, update }) => {
				if (result.type === 'failure') error = String(result.data?.error ?? '');
				await update({ reset: false });
				pending = null;
			};
		}}
	>
		<input type="hidden" name="requireMfa" value={String(pending ?? requireMfa)} />
		<div class="flex items-center gap-3">
			<Switch
				id="require-mfa"
				disabled={pending !== null || (!requireMfa && !viewerMfaEnabled)}
				bind:checked={() => pending ?? requireMfa, setRequireMfa}
				data-testid="switch-require-mfa"
			/>
			<label for="require-mfa" class="cursor-pointer font-medium">{m.org_mfa_switch_label()}</label>
		</div>
	</form>

	{#if !requireMfa && !viewerMfaEnabled}
		<p class="text-muted-foreground mt-3 text-sm">
			{m.org_mfa_enable_yourself_first()}
			<a href={localizeHref('/account/profile')} class="underline">{m.mfa_setup_button()}</a>
		</p>
	{/if}

	<div class="mt-4 flex items-start gap-3">
		<ShieldCheck class="text-primary mt-0.5 h-5 w-5 shrink-0" />
		<div class="text-muted-foreground text-sm leading-normal">
			<p>
				{requireMfa ? m.org_mfa_status_required() : m.org_mfa_status_optional()}
			</p>
			<p class="mt-2" data-testid="org-mfa-count">
				{m.org_mfa_enrolled_count({ enrolled: enrolledCount, total: members.length })}
			</p>
			{#if withoutMfa.length}
				<p class="mt-2">{m.org_mfa_members_without()}</p>
				<ul class="mt-1 list-disc pl-5">
					{#each withoutMfa as member (member.userId)}
						<li>{member.name ? `${member.name} (${member.email})` : member.email}</li>
					{/each}
				</ul>
			{/if}
		</div>
	</div>
</Card>

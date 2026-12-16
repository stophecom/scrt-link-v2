<script lang="ts" module>
	import type { ApiKeyScope } from '#lib/data/api-keys.ts';

	export type ApiKeyFormOwner = {
		id: string;
		name: string;
		organizationId: string | null;
		grantableScopes: ApiKeyScope[];
		whiteLabelDomain: string | null;
		/** Usable keys the owner has, and the most it may have. */
		usedKeys: number;
		keyLimit: number;
	};
</script>

<script lang="ts">
	import Building2 from '@lucide/svelte/icons/building-2';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import User from '@lucide/svelte/icons/user';
	import { type Infer, superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';

	import { cn } from '#lib/client/utils.ts';
	import Select from '#lib/components/forms/form-fields/select.svelte';
	import Text from '#lib/components/forms/form-fields/text.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import Checkbox from '#lib/components/ui/checkbox/checkbox.svelte';
	import * as Form from '#lib/components/ui/form/index.ts';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.ts';
	import { API_KEY_EXPIRATION_DAYS, DEFAULT_API_KEY_EXPIRATION_DAYS } from '#lib/data/api-keys.ts';
	import { formatDate } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { apiKeyFormSchema, type ApiTokenFormSchema } from '#lib/validators/formSchemas.ts';

	import { apiKeyScopeDescription, apiKeyScopeLabel } from '../blocks/api-key-labels.ts';
	import FormWrapper from './form-wrapper.svelte';

	// Callers pass only owners whose plan includes API access; the preselected one travels
	// with the form data (apiKeyFormValidator).
	type Props = {
		form: SuperValidated<Infer<ApiTokenFormSchema>>;
		owners: ApiKeyFormOwner[];
		/** The new key, the only time its full value exists outside the server. */
		onCreated: (key: { token: string; description: string | null }) => void;
		onCancel: () => void;
	};

	let { form: formProp, owners, onCreated, onCancel }: Props = $props();

	const form = superForm(formProp, {
		validators: zod4Client(apiKeyFormSchema()),

		// We prioritize data returned from the load function
		// https://superforms.rocks/concepts/enhance#optimistic-updates
		invalidateAll: 'force',
		dataType: 'json',
		// Required with dataType 'json' (superforms message updates), and keeps the one-time
		// key out of page.form, where it would outlive the dialog that shows it.
		applyAction: false,
		onUpdate({ result }) {
			if (result.type === 'success' && result.data.createdApiKey) {
				onCreated(result.data.createdApiKey as { token: string; description: string | null });
			}
		},
		onError({ result }) {
			// We use message for unexpected errors
			$message = {
				status: 'error',
				title: 'Unexpected error',
				description: result.error.message || 'No further information available.'
			};
		}
	});

	const { form: formData, message, delayed, constraints, enhance } = form;

	const isAtLimit = (owner: ApiKeyFormOwner) => owner.usedKeys >= owner.keyLimit;

	const selectedOwner = $derived(owners.find((owner) => owner.id === $formData.owner) ?? owners[0]);

	// Start on an owner that can still take a key.
	$effect.pre(() => {
		if (selectedOwner && isAtLimit(selectedOwner)) {
			const available = owners.find((owner) => !isAtLimit(owner));
			if (available) $formData.owner = available.id;
		}
	});

	// Switching owner drops scopes the new owner can't hold, keeping at least one.
	$effect(() => {
		const grantable = selectedOwner?.grantableScopes ?? [];
		const kept = $formData.scopes.filter((scope) => grantable.includes(scope));
		if (kept.length !== $formData.scopes.length) {
			$formData.scopes = kept.length ? kept : grantable.slice(0, 1);
		}
	});

	const toggleScope = (scope: ApiKeyScope, checked: boolean) => {
		$formData.scopes = checked
			? [...$formData.scopes, scope]
			: $formData.scopes.filter((item) => item !== scope);
	};

	const expirationOptions = API_KEY_EXPIRATION_DAYS.map((days) => ({
		value: String(days),
		label:
			days === 0
				? m.api_key_expiration_never()
				: days === DEFAULT_API_KEY_EXPIRATION_DAYS
					? `${m.api_key_expiration_days({ days })} (${m.api_key_expiration_recommended()})`
					: m.api_key_expiration_days({ days })
	}));

	const expiryPreview = $derived.by(() => {
		const days = Number($formData.expiresInDays);
		return days > 0 ? formatDate(new Date(Date.now() + days * 86_400_000)) : null;
	});
</script>

<FormWrapper message={$message}>
	<form method="POST" use:enhance action="?/createAPIToken" class="grid gap-6">
		<Form.Field {form} name="description">
			<Text
				label={m.api_key_name_label()}
				placeholder={m.api_key_name_placeholder()}
				bind:value={$formData.description}
				{...$constraints.description}
				description={m.api_key_name_description()}
			/>
		</Form.Field>

		{#if owners.length > 1}
			<Form.Fieldset {form} name="owner">
				<Form.Legend>{m.api_key_owner_label()}</Form.Legend>
				<RadioGroup.Root bind:value={$formData.owner} class="grid gap-2">
					{#each owners as owner (owner.id)}
						{@const disabled = isAtLimit(owner)}
						<Form.Control>
							{#snippet children({ props })}
								<label
									class={cn(
										'border-border flex cursor-pointer items-start gap-3 rounded-md border p-3 transition-colors',
										$formData.owner === owner.id && 'border-primary bg-muted/50',
										disabled && 'cursor-not-allowed opacity-60'
									)}
								>
									<RadioGroup.Item value={owner.id} {disabled} {...props} class="mt-0.5" />
									<span class="grid min-w-0 flex-1 gap-0.5">
										<span class="flex items-center gap-1.5 text-sm font-medium">
											{#if owner.organizationId}
												<Building2 class="h-3.5 w-3.5" />
											{:else}
												<User class="h-3.5 w-3.5" />
											{/if}
											{owner.name}
											<span class="text-muted-foreground ms-auto text-xs font-normal">
												{m.api_key_owner_usage({ used: owner.usedKeys, limit: owner.keyLimit })}
											</span>
										</span>
										<span class="text-muted-foreground text-xs">
											{#if !owner.organizationId}
												{m.api_key_owner_personal_description()}
											{:else if owner.whiteLabelDomain}
												{m.api_key_owner_organization_description({
													domain: owner.whiteLabelDomain
												})}
											{:else}
												<span class="text-destructive inline-flex items-center gap-1">
													<CircleAlert class="h-3 w-3" />
													{m.api_key_owner_organization_no_domain()}
												</span>
											{/if}
										</span>
									</span>
								</label>
							{/snippet}
						</Form.Control>
					{/each}
				</RadioGroup.Root>
				<Form.FieldErrors />
			</Form.Fieldset>
		{/if}

		<Form.Fieldset {form} name="scopes">
			<Form.Legend>{m.api_key_scopes_label()}</Form.Legend>
			<Form.Description class="mb-2">{m.api_key_scopes_description()}</Form.Description>
			<div class="grid gap-2">
				{#each selectedOwner?.grantableScopes ?? [] as scope (scope)}
					<Form.Control>
						{#snippet children({ props })}
							<label
								class="border-border flex cursor-pointer items-start gap-3 rounded-md border p-3"
							>
								<Checkbox
									{...props}
									value={scope}
									checked={$formData.scopes.includes(scope)}
									onCheckedChange={(checked) => toggleScope(scope, checked)}
									class="mt-0.5 h-4 w-4"
								/>
								<span class="grid gap-0.5">
									<span class="flex flex-wrap items-center gap-2 text-sm font-medium">
										{apiKeyScopeLabel(scope)}
										<code class="text-muted-foreground text-xs font-normal">{scope}</code>
									</span>
									<span class="text-muted-foreground text-xs">
										{apiKeyScopeDescription(scope)}
									</span>
								</span>
							</label>
						{/snippet}
					</Form.Control>
				{/each}
			</div>
			<Form.FieldErrors />
		</Form.Fieldset>

		<Form.Field {form} name="expiresInDays">
			<Select
				label={m.api_key_expiration_label()}
				class="w-full sm:w-72"
				options={expirationOptions}
				bind:value={$formData.expiresInDays}
			/>
			<Form.Description>
				{#if expiryPreview}
					{m.api_key_expiration_preview({ date: expiryPreview })}
				{:else}
					<span class="text-destructive">{m.api_key_expiration_never_description()}</span>
				{/if}
			</Form.Description>
		</Form.Field>

		<div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
			<Button type="button" variant="outline" onclick={onCancel}>
				{m.big_due_warthog_rest()}
			</Button>
			<Form.Button delayed={$delayed} class="sm:w-auto">{m.actual_keen_rooster_find()}</Form.Button>
		</div>
	</form>
</FormWrapper>

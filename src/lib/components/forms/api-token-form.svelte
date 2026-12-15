<script lang="ts">
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { type Infer, superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';

	import Checkboxes from '#lib/components/forms/form-fields/checkboxes.svelte';
	import Select from '#lib/components/forms/form-fields/select.svelte';
	import Text from '#lib/components/forms/form-fields/text.svelte';
	import Alert from '#lib/components/ui/alert/alert.svelte';
	import { buttonVariants } from '#lib/components/ui/button/index.ts';
	import CopyButton from '#lib/components/ui/copy-button/index.ts';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import * as Form from '#lib/components/ui/form/index.ts';
	import Input from '#lib/components/ui/input/input.svelte';
	import {
		API_KEY_EXPIRATION_DAYS,
		ApiKeyScope,
		DEFAULT_API_KEY_EXPIRATION_DAYS
	} from '#lib/data/api-keys.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { apiKeyFormSchema, type ApiTokenFormSchema } from '#lib/validators/formSchemas.ts';

	import { apiKeyScopeLabel } from '../blocks/api-key-labels.ts';
	import FormWrapper from './form-wrapper.svelte';

	type Owner = { id: string; name: string; grantableScopes: ApiKeyScope[] };

	// Callers pass only owners whose plan includes API access; the preselected one travels
	// with the form data (apiKeyFormValidator).
	type Props = {
		form: SuperValidated<Infer<ApiTokenFormSchema>>;
		owners: Owner[];
	};

	let { form: formProp, owners }: Props = $props();

	// Shown once, right after creation: the server stores only the key's hash.
	let createdApiKey = $state<{ token: string; description: string | null } | null>(null);

	const form = superForm(formProp, {
		validators: zod4Client(apiKeyFormSchema()),

		// We prioritize data returned from the load function
		// https://superforms.rocks/concepts/enhance#optimistic-updates
		invalidateAll: 'force',
		dataType: 'json',
		onUpdate({ result }) {
			if (result.type === 'success' && result.data.createdApiKey) {
				createdApiKey = result.data.createdApiKey as typeof createdApiKey;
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

	const selectedOwner = $derived(owners.find((owner) => owner.id === $formData.owner) ?? owners[0]);

	// Switching owner drops scopes the new owner can't hold, keeping at least one.
	$effect(() => {
		const grantable = selectedOwner?.grantableScopes ?? [];
		const kept = $formData.scopes.filter((scope) => grantable.includes(scope));
		if (kept.length !== $formData.scopes.length) {
			$formData.scopes = kept.length ? kept : grantable.slice(0, 1);
		}
	});

	const expirationOptions = API_KEY_EXPIRATION_DAYS.map((days) => ({
		value: String(days),
		label:
			days === 0
				? m.api_key_expiration_never()
				: days === DEFAULT_API_KEY_EXPIRATION_DAYS
					? `${m.api_key_expiration_days({ days })} (${m.api_key_expiration_recommended()})`
					: m.api_key_expiration_days({ days })
	}));
</script>

<FormWrapper message={$message}>
	<form method="POST" use:enhance action="?/createAPIToken" class="grid gap-4">
		<Form.Field {form} name="description">
			<Text
				label={m.light_royal_ladybug_greet()}
				placeholder={m.silly_sharp_skunk_walk()}
				bind:value={$formData.description}
				{...$constraints.description}
				description={m.fluffy_even_fox_greet()}
			/>
		</Form.Field>

		<div class="grid gap-4 sm:grid-cols-2">
			{#if owners.length > 1}
				<Form.Field {form} name="owner">
					<Select
						label={m.api_key_owner_label()}
						class="w-full"
						options={owners.map((owner) => ({ value: owner.id, label: owner.name }))}
						bind:value={$formData.owner}
					/>
					<Form.Description>{m.api_key_owner_description()}</Form.Description>
				</Form.Field>
			{/if}

			<Form.Field {form} name="expiresInDays">
				<Select
					label={m.api_key_expiration_label()}
					class="w-full"
					options={expirationOptions}
					bind:value={$formData.expiresInDays}
				/>
				{#if $formData.expiresInDays === '0'}
					<Form.Description>{m.api_key_expiration_never_description()}</Form.Description>
				{/if}
			</Form.Field>
		</div>

		<Form.Fieldset {form} name="scopes">
			<Checkboxes
				label={m.api_key_scopes_label()}
				description={m.api_key_scopes_description()}
				items={(selectedOwner?.grantableScopes ?? []).map((scope) => ({
					value: scope,
					label: apiKeyScopeLabel(scope)
				}))}
				bind:value={$formData.scopes}
			/>
		</Form.Fieldset>

		<div>
			<Form.Button delayed={$delayed}>{m.actual_keen_rooster_find()}</Form.Button>
		</div>
	</form>
</FormWrapper>

<Dialog.Root
	open={!!createdApiKey}
	onOpenChange={(open) => {
		if (!open) createdApiKey = null;
	}}
>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{m.api_key_created_title()}</Dialog.Title>
			<Dialog.Description>{createdApiKey?.description}</Dialog.Description>
		</Dialog.Header>
		<Alert variant="info" Icon={TriangleAlert} title={m.api_key_created_warning_title()}>
			<p>{m.api_key_created_warning_description()}</p>
		</Alert>
		<div class="flex items-center gap-2">
			<Input
				type="text"
				readonly
				class="font-mono"
				value={createdApiKey?.token ?? ''}
				aria-label={m.api_key_created_title()}
				onfocus={(event) => event.currentTarget.select()}
			/>
			<CopyButton text={createdApiKey?.token ?? ''} />
		</div>
		<Dialog.Footer>
			<Dialog.Close class={buttonVariants({ variant: 'outline' })}>
				{m.big_due_warthog_rest()}
			</Dialog.Close>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

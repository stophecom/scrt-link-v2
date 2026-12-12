<script lang="ts">
	import { type Infer, superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';

	import RadioGroup from '#lib/components/forms/form-fields/radio-group.svelte';
	import Text from '#lib/components/forms/form-fields/text.svelte';
	import * as Form from '#lib/components/ui/form/index.ts';
	import { TierOptions } from '#lib/data/enums.ts';
	import { getUserPlanLimits } from '#lib/data/plans.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { stripPattern } from '#lib/utils.ts';
	import { type SettingsFormSchema, settingsFormSchema } from '#lib/validators/formSchemas.ts';

	import { getReadReceiptOptions } from '../../data/secretSettings';
	import UpgradeNotice from '../blocks/upgrade-notice.svelte';
	import FormWrapper from './form-wrapper.svelte';

	type Props = {
		form: SuperValidated<Infer<SettingsFormSchema>>;
		user: App.Locals['user'];
		effectiveTier?: TierOptions | null;
	};

	let { user, form: formProp, effectiveTier }: Props = $props();

	const planLimits = $derived(
		getUserPlanLimits(effectiveTier ?? user?.subscriptionTier ?? TierOptions.CONFIDENTIAL)
	);

	const form = superForm(formProp, {
		validators: zod4Client(settingsFormSchema()),

		// We prioritize data returned from the load function
		// https://superforms.rocks/concepts/enhance#optimistic-updates
		invalidateAll: 'force',
		dataType: 'json',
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
</script>

<FormWrapper message={$message}>
	<form method="POST" use:enhance action="?/saveSettings">
		<Form.Fieldset {form} name="readReceiptOption">
			<RadioGroup
				options={getReadReceiptOptions()}
				label={m.slimy_broad_dachshund_lock()}
				bind:value={$formData.readReceiptOption}
			/>
		</Form.Fieldset>

		{#if $formData.readReceiptOption !== 'none' && !planLimits.readReceiptsAllowed}
			<UpgradeNotice tier={effectiveTier ?? user?.subscriptionTier} />
		{/if}

		{#if $formData.readReceiptOption === 'email'}
			<Form.Field {form} name="email">
				<Text
					label={m.clear_lost_goose_beam()}
					bind:value={$formData.email}
					{...stripPattern($constraints.email)}
					type="email"
					disabled={!planLimits.readReceiptsAllowed}
				/>
				<Form.Description>{m.hour_royal_moose_kiss()}</Form.Description>
			</Form.Field>
		{/if}

		{#if $formData.readReceiptOption === 'ntfy'}
			<Form.Field {form} name="ntfyEndpoint">
				<Text
					label={m.sea_zippy_piranha_lift()}
					placeholder="unique-endpoint123"
					bind:value={$formData.ntfyEndpoint}
					{...$constraints.ntfyEndpoint}
					description={m.nimble_mushy_felix_drop({ link: '[https://ntfy.sh](https://ntfy.sh)' })}
					disabled={!planLimits.readReceiptsAllowed}
				/>
			</Form.Field>
		{/if}

		<Form.Button delayed={$delayed} class="ml-auto ">{m.caring_light_tiger_taste()}</Form.Button>
	</form>
</FormWrapper>

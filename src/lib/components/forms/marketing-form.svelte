<script lang="ts">
	import { superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';

	import Switch from '#lib/components/forms/form-fields/switch.svelte';
	import * as Form from '#lib/components/ui/form/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { type MarketingFormSchema, marketingFormSchema } from '#lib/validators/formSchemas.ts';

	import FormWrapper from './form-wrapper.svelte';

	type Props = {
		form: SuperValidated<MarketingFormSchema>;
	};

	let { form: formProp }: Props = $props();

	// Saves on toggle.
	const form = superForm(formProp, {
		validators: zod4Client(marketingFormSchema()),
		dataType: 'json',
		applyAction: false,
		invalidateAll: false,
		// Keep the toggled value after saving (superforms resets to the loaded value by default).
		resetForm: false,
		onChange: () => {
			form.submit();
		},
		onError({ result }) {
			$message = {
				status: 'error',
				title: 'Unexpected error',
				description: result.error.message || 'No further information available.'
			};
		}
	});

	const { form: formData, message, enhance, submitting } = form;
</script>

<FormWrapper message={$message}>
	<form method="POST" use:enhance action="?/setMarketingOptIn">
		<Form.Field {form} name="marketingOptIn">
			<Switch
				label={m.marketing_opt_in_label()}
				disabled={$submitting}
				bind:checked={$formData.marketingOptIn}
			/>
		</Form.Field>
	</form>
</FormWrapper>

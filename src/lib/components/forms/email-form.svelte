<script lang="ts">
	import { superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';

	import * as Form from '#lib/components/ui/form/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { stripPattern } from '#lib/utils.ts';
	import { type EmailFormSchema, emailFormSchema } from '#lib/validators/formSchemas.ts';

	import FormWrapper from './form-wrapper.svelte';

	type Props = {
		form: SuperValidated<EmailFormSchema>;
		buttonLabel?: string;
		formAction: string;
	};

	let { formAction, form: formProp, buttonLabel = m.few_blue_wallaby_read() }: Props = $props();

	const form = superForm(formProp, {
		validators: zod4Client(emailFormSchema()),
		validationMethod: 'auto',

		onError({ result }) {
			// We use message for unexpected errors
			$message = {
				status: 'error',
				title: 'Unexpected error',
				description: result.error.message || 'Some error'
			};
		}
	});

	const { form: formData, message, delayed, constraints, enhance } = form;
</script>

<FormWrapper message={$message}>
	<form method="POST" use:enhance action={formAction}>
		<Form.Field {form} name="email" class="py-4">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>{m.clear_lost_goose_beam()}</Form.Label>
					<Input
						{...props}
						bind:value={$formData.email}
						{...stripPattern($constraints.email)}
						type="email"
						data-testid="input-email"
					/>
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>

		<div class="py-4">
			<Form.Button delayed={$delayed} class="w-full" size="lg" data-testid="submit-email"
				>{buttonLabel}</Form.Button
			>
		</div>
	</form>
</FormWrapper>

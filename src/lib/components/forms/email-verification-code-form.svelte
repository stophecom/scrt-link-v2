<script lang="ts">
	import { type Infer, superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';

	import * as Form from '#lib/components/ui/form/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import {
		type EmailFormSchema,
		type EmailVerificationCodeFormSchema,
		emailVerificationCodeFormSchema
	} from '#lib/validators/formSchemas.ts';

	import Button from '../ui/button/button.svelte';
	import FormWrapper from './form-wrapper.svelte';

	export let verificationFormData: SuperValidated<Infer<EmailVerificationCodeFormSchema>>;
	export let resendFormData: SuperValidated<EmailFormSchema>;

	const verificationForm = superForm(verificationFormData, {
		validators: zod4Client(emailVerificationCodeFormSchema()),
		validationMethod: 'auto',
		onError(event) {
			$verificationFormMessage = {
				status: 'error',
				title: `${event.result.status}`,
				description: event.result.error.message
			};
		}
	});

	const {
		form: formData,
		message: verificationFormMessage,
		constraints,
		delayed: verificationFormDelayed,
		enhance
	} = verificationForm;

	const {
		message: resendFormMessage,
		delayed: resendFormDelayed,
		enhance: enhanceResendForm
	} = superForm(resendFormData, {
		onError(event) {
			$resendFormMessage = {
				status: 'error',
				title: `${event.result.status}`,
				description: event.result.error.message
			};
		}
	});
</script>

<FormWrapper message={$verificationFormMessage || $resendFormMessage}>
	<form method="POST" action="?/verifyEmailVerificationCode" use:enhance>
		<Form.Field form={verificationForm} name="code" class="py-4">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>{m.few_lime_kudu_imagine()}</Form.Label>
					<Input {...props} bind:value={$formData.code} {...$constraints.code} />
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>

		<input name="email" type="hidden" bind:value={$formData.email} />

		<div class="py-4">
			<Form.Button delayed={$verificationFormDelayed} class="w-full" size="lg">
				{m.flat_moving_finch_assure()}
			</Form.Button>
		</div>
	</form>

	<form method="POST" action="?/resend" use:enhanceResendForm>
		<input type="hidden" name="email" value={$formData.email} />
		<div class="py-4">
			<Button type="submit" delayed={$resendFormDelayed} variant="outline">
				{m.shy_dizzy_jay_embrace()}
			</Button>
		</div>
	</form>
</FormWrapper>

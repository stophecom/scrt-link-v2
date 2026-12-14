<script lang="ts">
	import { type FormOptions, superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';

	import RoleSelector from '#lib/components/forms/form-fields/role-selector.svelte';
	import * as Form from '#lib/components/ui/form/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { MembershipRole } from '#lib/data/enums.ts'; // needed for cast below
	import { m } from '#lib/paraglide/messages.js';
	import { stripPattern } from '#lib/utils.ts';
	import {
		type InviteOrganizationMemberFormSchema,
		inviteOrganizationMemberFormSchema
	} from '#lib/validators/formSchemas.ts';

	// import Text from './form-fields/text.svelte';
	import FormWrapper from './form-wrapper.svelte';

	type Props = {
		form: SuperValidated<InviteOrganizationMemberFormSchema>;
		onSubmit?: FormOptions['onSubmit'];
		organizationId: string;
		formAction: string;
	};

	let { organizationId, formAction, form: formProp, onSubmit = $bindable() }: Props = $props();

	const form = superForm(formProp, {
		validators: zod4Client(inviteOrganizationMemberFormSchema()),

		onSubmit: onSubmit,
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
		<Form.Field {form} name="name" class="py-4">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>{m.crazy_solid_cow_cuddle()} ({m.busy_brief_beaver_favor()})</Form.Label>
					<Input
						{...props}
						bind:value={$formData.name}
						{...$constraints.name}
						type="text"
						placeholder="Jane Doe"
					/>
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>
		<Form.Field {form} name="email" class="py-4">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>{m.clear_lost_goose_beam()}</Form.Label>
					<Input
						{...props}
						bind:value={$formData.email}
						{...stripPattern($constraints.email)}
						type="email"
					/>
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>

		<Form.Fieldset {form} name="role" class="pb-4">
			<RoleSelector bind:value={$formData.role as MembershipRole | undefined} />
		</Form.Fieldset>
		<input type="hidden" name="organizationId" bind:value={organizationId} />

		<div class="py-4">
			<Form.Button delayed={$delayed} class="w-full" size="lg">
				{m.whole_crazy_gopher_favor()}
			</Form.Button>
		</div>
	</form>
</FormWrapper>

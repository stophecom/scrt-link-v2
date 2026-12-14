<script lang="ts">
	import { superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';

	import RoleSelector from '#lib/components/forms/form-fields/role-selector.svelte';
	import * as Form from '#lib/components/ui/form/index.ts';
	import { Separator } from '#lib/components/ui/separator/index.ts';
	import { MembershipRole } from '#lib/data/enums.ts';
	import { m } from '#lib/paraglide/messages.js';
	import {
		type ManageOrganizationMemberFormSchema,
		manageOrganizationMemberFormSchema
	} from '#lib/validators/formSchemas.ts';

	import Button from '../ui/button/button.svelte';
	// import Text from './form-fields/text.svelte';
	import FormWrapper from './form-wrapper.svelte';

	type Props = {
		form: SuperValidated<ManageOrganizationMemberFormSchema>;
		onSuccess?: () => void;
		inviteId?: string;
		userId?: string;
		organizationId: string;
		isCurrentUser?: boolean;
		isOwner?: boolean;
		initialRole?: MembershipRole | null;
	};

	let {
		userId,
		inviteId,
		organizationId,
		form: formProp,
		isCurrentUser,
		isOwner = false,
		initialRole,
		onSuccess = () => {}
	}: Props = $props();

	const form = superForm(formProp, {
		validators: zod4Client(manageOrganizationMemberFormSchema()),
		validationMethod: 'auto',

		onError({ result }) {
			// We use message for unexpected errors
			$message = {
				status: 'error',
				title: 'Unexpected error',
				description: result.error.message || 'Some error'
			};
		},
		onUpdated: () => {
			onSuccess();
		}
	});

	const { form: formData, message, enhance } = form;

	$effect(() => {
		if (initialRole) {
			$formData.role = initialRole;
		}
	});
</script>

<FormWrapper message={$message}>
	<form method="POST" use:enhance action="?/manageOrganizationMember">
		{#if isOwner}
			<Form.Fieldset {form} name="role" class="pb-4">
				<RoleSelector bind:value={$formData.role} />
			</Form.Fieldset>
			{#if userId || inviteId}
				<Button type="submit" formaction="?/manageOrganizationMember" class="mb-2 w-full">
					{m.caring_light_tiger_taste()}
				</Button>
			{/if}
		{/if}

		<Separator class="my-6" />

		{#if userId}
			<Button
				type="submit"
				formaction="?/removeOrganizationMember"
				variant="destructive"
				class="w-full"
			>
				{#if isCurrentUser}
					{m.weary_any_loris_work()}
				{:else}
					{m.wild_funny_dog_dazzle()}
				{/if}
			</Button>
			<input type="hidden" name="userId" value={userId} />
		{/if}

		{#if inviteId}
			<Button
				type="submit"
				formaction="?/removeOrganizationMember"
				variant="destructive"
				class="w-full"
			>
				{m.main_nice_goldfish_flow()}
			</Button>
			<input type="hidden" name="inviteId" value={inviteId} />
		{/if}

		<input type="hidden" name="organizationId" value={organizationId} />
	</form>
</FormWrapper>

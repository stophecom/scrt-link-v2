<script lang="ts">
	import { deriveAuthVerifier } from '@scrt-link/core';
	import { superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';

	import * as Form from '#lib/components/ui/form/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { stripPattern } from '#lib/utils.ts';
	import {
		type ChangeEmailConfirmFormSchema,
		changeEmailConfirmFormSchema,
		type ChangeEmailRequestFormSchema,
		changeEmailRequestFormSchema
	} from '#lib/validators/formSchemas.ts';
	import { page } from '$app/state';

	import FormWrapper from './form-wrapper.svelte';

	type Props = {
		requestForm: SuperValidated<ChangeEmailRequestFormSchema>;
		confirmForm: SuperValidated<ChangeEmailConfirmFormSchema>;
		onSuccess?: () => void;
	};

	let {
		requestForm: requestFormData,
		confirmForm: confirmFormData,
		onSuccess = () => {}
	}: Props = $props();

	let step = $state<'request' | 'confirm'>('request');
	// The plaintext password is held in memory across the two steps so the client can
	// re-derive the auth verifier with the new email salt at confirmation time.
	let heldPassword = $state('');
	let newEmail = $state('');

	type MessageResult = { data?: { form?: { message?: App.Superforms.Message } } };

	const requestForm = superForm(requestFormData, {
		validators: zod4Client(changeEmailRequestFormSchema()),
		validationMethod: 'auto',
		dataType: 'json',
		applyAction: false,
		resetForm: false,
		// Don't reload page data after step 1 — it would reset the confirm form's store
		// (wiping the email we set below) and cancel step 2's submit on an invisible field.
		invalidateAll: false,
		onSubmit: async ({ jsonData, cancel }) => {
			try {
				const currentEmail = page.data.user?.email ?? '';
				// Capture the plaintext before jsonData() overwrites the store field with the
				// verifier; onUpdated restores it so a failed attempt doesn't show a hash.
				heldPassword = $requestData.currentPassword;
				newEmail = $requestData.email;
				const verifier = await deriveAuthVerifier(heldPassword, currentEmail);
				jsonData({ email: newEmail, currentPassword: verifier });
			} catch (e) {
				console.error('Failed to derive auth verifier:', e);
				$requestMessage = {
					status: 'error',
					title: m.weak_quaint_lamb_fry(),
					description: m.change_email_error_description()
				};
				cancel();
			}
		},
		onResult: async ({ result }) => {
			// superforms applies the server message to $requestMessage itself — don't set it
			// again here or FormWrapper toasts it twice. We only react to success.
			const formResult = (result as MessageResult).data?.form;
			if (formResult?.message?.status === 'success') {
				$confirmData.email = newEmail;
				step = 'confirm';
			}
		},
		onUpdated() {
			// The server echoes the submitted form (currentPassword = verifier). Restore the
			// plaintext so a wrong-password error shows the user's input, not the hash.
			$requestData.currentPassword = heldPassword;
		},
		onError({ result }) {
			$requestData.currentPassword = heldPassword;
			$requestMessage = {
				status: 'error',
				title: `${result.status}`,
				description: result.error.message
			};
		}
	});

	const {
		form: requestData,
		message: requestMessage,
		constraints: requestConstraints,
		delayed: requestDelayed,
		enhance: requestEnhance
	} = requestForm;

	const confirmForm = superForm(confirmFormData, {
		validators: zod4Client(changeEmailConfirmFormSchema()),
		validationMethod: 'auto',
		dataType: 'json',
		applyAction: false,
		resetForm: false,
		// Reload only on success (done manually in onResult) — avoids clearing the code
		// field on a wrong-code error and resetting state mid-flow.
		invalidateAll: false,
		onSubmit: async ({ jsonData, cancel }) => {
			if (!heldPassword) {
				// Password was lost (e.g. page reload) — restart the flow.
				step = 'request';
				$confirmMessage = {
					status: 'error',
					title: m.change_email_restart_title(),
					description: m.change_email_restart_description()
				};
				cancel();
				return;
			}
			try {
				const currentEmail = page.data.user?.email ?? '';
				const currentVerifier = await deriveAuthVerifier(heldPassword, currentEmail);
				const newPasswordVerifier = await deriveAuthVerifier(heldPassword, newEmail);
				jsonData({
					email: newEmail,
					code: $confirmData.code,
					currentPassword: currentVerifier,
					newPasswordVerifier
				});
			} catch (e) {
				console.error('Failed to derive auth verifier:', e);
				$confirmMessage = {
					status: 'error',
					title: m.weak_quaint_lamb_fry(),
					description: m.change_email_error_description()
				};
				cancel();
			}
		},
		onResult: async ({ result }) => {
			// superforms applies the server message to $confirmMessage itself — don't set it
			// again here or FormWrapper toasts it twice. We only react to success. The refresh
			// (to show the new email) is deferred to onSuccess, after the dialog closes.
			const formResult = (result as MessageResult).data?.form;
			if (formResult?.message?.status === 'success') {
				heldPassword = '';
				onSuccess();
			}
		},
		onError({ result }) {
			$confirmMessage = {
				status: 'error',
				title: `${result.status}`,
				description: result.error.message
			};
		}
	});

	const {
		form: confirmData,
		message: confirmMessage,
		constraints: confirmConstraints,
		delayed: confirmDelayed,
		enhance: confirmEnhance
	} = confirmForm;
</script>

{#if step === 'request'}
	<FormWrapper message={$requestMessage}>
		<p class="text-muted-foreground mb-4 text-sm">{m.change_email_request_description()}</p>
		<form method="POST" action="?/requestEmailChange" use:requestEnhance>
			<Form.Field form={requestForm} name="email" class="py-2">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>{m.change_email_new_label()}</Form.Label>
						<Input
							type="email"
							autocomplete="email"
							bind:value={$requestData.email}
							{...stripPattern($requestConstraints.email)}
							{...props}
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field form={requestForm} name="currentPassword" class="py-2">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>{m.yummy_fair_gazelle_link()} {m.neat_proud_crow_label()}</Form.Label>
						<Input
							type="password"
							autocomplete="current-password"
							bind:value={$requestData.currentPassword}
							{...$requestConstraints.currentPassword}
							{...props}
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<div class="py-4">
				<Form.Button delayed={$requestDelayed} class="w-full" size="lg">
					{m.change_email_send_code_button()}
				</Form.Button>
			</div>
		</form>
	</FormWrapper>
{:else}
	<FormWrapper message={$confirmMessage}>
		<p class="text-muted-foreground mb-4 text-sm">
			{m.change_email_confirm_description({ email: newEmail })}
		</p>
		<form method="POST" action="?/confirmEmailChange" use:confirmEnhance>
			<Form.Field form={confirmForm} name="code" class="py-2">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>{m.few_lime_kudu_imagine()}</Form.Label>
						<Input bind:value={$confirmData.code} {...$confirmConstraints.code} {...props} />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<div class="py-4">
				<Form.Button delayed={$confirmDelayed} class="w-full" size="lg">
					{$confirmDelayed ? m.bold_warm_falcon_type() : m.change_email_confirm_button()}
				</Form.Button>
			</div>
		</form>
	</FormWrapper>
{/if}

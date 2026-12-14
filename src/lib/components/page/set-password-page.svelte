<script lang="ts">
	import {
		deriveAuthVerifier,
		derivePDK,
		generatePdkSalt,
		unwrapMasterKey,
		wrapMasterKey
	} from '@scrt-link/core';
	import { type Infer, superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';

	import { getMasterKey, setMasterKey } from '#lib/client/key-manager.ts';
	import { setPendingPassword } from '#lib/client/pending-password.ts';
	import Password from '#lib/components/forms/form-fields/password.svelte';
	import FormWrapper from '#lib/components/forms/form-wrapper.svelte';
	import PasswordForm from '#lib/components/forms/password-form.svelte';
	import SingleFormPage from '#lib/components/page/single-form-page.svelte';
	import Alert from '#lib/components/ui/alert/alert.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import * as Form from '#lib/components/ui/form/index.ts';
	import Input from '#lib/components/ui/input/input.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import {
		passwordChangeWithEncryptionFormSchema,
		type PasswordFormSchema
	} from '#lib/validators/formSchemas.ts';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	type EncPasswordSchema = ReturnType<typeof passwordChangeWithEncryptionFormSchema>;

	interface Props {
		encryptionEnabled: boolean;
		isRecoveryFlow: boolean;
		keyStore: {
			pdkSalt: string;
			pdkIterations: number;
			encryptedMasterKey: string;
		} | null;
		form: SuperValidated<Infer<PasswordFormSchema>>;
		encryptionForm: SuperValidated<Infer<EncPasswordSchema>> | null;
	}

	let {
		encryptionEnabled,
		isRecoveryFlow,
		keyStore,
		form: passwordFormData,
		encryptionForm: encryptionFormData
	}: Props = $props();

	let success = $state(false);

	// Encryption-aware password change form
	const encryptionForm = encryptionFormData
		? superForm(encryptionFormData, {
				validators: zod4Client(passwordChangeWithEncryptionFormSchema()),
				validationMethod: 'auto',
				dataType: 'json',
				applyAction: false,
				resetForm: false,
				onSubmit: async ({ jsonData, cancel }) => {
					if (!keyStore || !encFormData) {
						$encMessage = {
							status: 'error',
							title: m.weak_quaint_lamb_fry(),
							description: m.ago_strong_bird_rise()
						};
						cancel();
						return;
					}

					// Safe: encFormData is checked above
					const formValues = $encFormData!;

					try {
						let masterKey: CryptoKey;
						const { pdkSalt: oldSalt, pdkIterations, encryptedMasterKey: wrappedMk } = keyStore;

						if (isRecoveryFlow) {
							// Recovery flow: MK already in memory from /recover-encryption
							masterKey = getMasterKey();
						} else {
							// Normal flow: derive old PDK and unwrap MK using current password
							const oldPdk = await derivePDK(
								formValues.currentPassword ?? '',
								oldSalt,
								pdkIterations
							);
							masterKey = await unwrapMasterKey(wrappedMk, oldPdk);
							const userId = page.data.user?.id;
							if (!userId) throw new Error('User not loaded');
							setMasterKey(userId, masterKey);
						}

						// Derive new PDK with fresh salt and re-wrap master key
						const newSalt = generatePdkSalt();
						const newPdk = await derivePDK(formValues.password, newSalt, pdkIterations);
						const newWrappedMk = await wrapMasterKey(masterKey, newPdk);

						// Send auth verifiers, never the plaintext passwords (which were used
						// above for PDK derivation and stay client-side).
						const email = page.data.user?.email ?? '';
						const payload: Record<string, string> = {
							password: await deriveAuthVerifier(formValues.password, email),
							pdkSalt: newSalt,
							encryptedMasterKey: newWrappedMk
						};

						// Only include currentPassword when not in recovery flow
						if (!isRecoveryFlow && formValues.currentPassword) {
							payload.currentPassword = await deriveAuthVerifier(formValues.currentPassword, email);
						}

						jsonData(payload);
					} catch (e) {
						console.error('Failed to re-wrap master key:', e);
						$encMessage = {
							status: 'error',
							title: m.mad_such_albatross_cherish(),
							description: m.fancy_raw_rook_win()
						};
						cancel();
					}
				},
				onResult: async ({ result }) => {
					const formResult = (result as { data?: { form?: { message?: App.Superforms.Message } } })
						.data?.form;
					if (formResult?.message) {
						$encMessage = formResult.message;
						if (formResult.message.status === 'success') {
							success = true;
						}
					}
				},
				onError(event) {
					$encMessage = {
						status: 'error',
						title: `${event.result.status}`,
						description: event.result.error.message
					};
				}
			})
		: null;

	// Only used inside the {#if encryptionForm} guard, so they are defined wherever they are read.
	const {
		form: encFormData,
		message: encMessage,
		delayed: encDelayed,
		constraints: encConstraints,
		enhance: encEnhance
	} = encryptionForm ?? ({} as NonNullable<typeof encryptionForm>);
</script>

<SingleFormPage title={m.front_fun_husky_pray()} description={m.male_ornate_mantis_feel()}>
	{#if success}
		<div class="space-y-6">
			<Alert variant="success" title={m.plain_aloof_gopher_pop()}>
				{m.trick_dizzy_bobcat_wish()}
			</Alert>
			<a href={localizeHref('/account/secrets')}>
				<Button class="w-full" size="lg">{m.empty_born_squirrel_jump()}</Button>
			</a>
		</div>
	{:else if encryptionForm}
		<FormWrapper message={$encMessage}>
			<form method="POST" use:encEnhance action="?/setPassword">
				{#if !isRecoveryFlow}
					<Form.Field form={encryptionForm} name="currentPassword" class="py-4">
						<Form.Control>
							{#snippet children({ props })}
								<Form.Label>{m.yummy_fair_gazelle_link()} {m.neat_proud_crow_label()}</Form.Label>
								<Input
									type="password"
									placeholder={m.yummy_fair_gazelle_link()}
									bind:value={$encFormData.currentPassword}
									{...$encConstraints.currentPassword}
									{...props}
									autocomplete="current-password"
								/>
							{/snippet}
						</Form.Control>
						<Form.FieldErrors />
					</Form.Field>
				{/if}

				<Form.Field form={encryptionForm} name="password" class="py-4">
					<Password
						bind:value={$encFormData.password}
						{...$encConstraints.password}
						autocomplete="new-password"
					/>
				</Form.Field>

				<div class="py-4">
					<Form.Button delayed={$encDelayed} class="w-full" size="lg">
						{$encDelayed ? m.bold_warm_falcon_type() : m.flat_moving_finch_assure()}
					</Form.Button>
				</div>
			</form>
		</FormWrapper>
	{:else}
		<PasswordForm
			form={passwordFormData}
			onSuccess={(password) => {
				if (!encryptionEnabled) {
					// First-time password set (e.g. OAuth user) — redirect to encryption setup
					setPendingPassword(password);
					goto(localizeHref('/encryption'));
				} else {
					success = true;
				}
			}}
		/>
	{/if}
</SingleFormPage>

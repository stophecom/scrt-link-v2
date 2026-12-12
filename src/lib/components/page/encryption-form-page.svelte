<script lang="ts">
	import {
		deriveAuthVerifier,
		derivePDK,
		generateEncryptionSetup,
		unwrapMasterKey
	} from '@scrt-link/core';
	import { Checkbox } from 'bits-ui';
	import { type Infer, superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';

	import { setMasterKey, tryRestoreKey } from '#lib/client/key-manager.ts';
	import { getPendingPassword } from '#lib/client/pending-password.ts';
	import Password from '#lib/components/forms/form-fields/password.svelte';
	import FormWrapper from '#lib/components/forms/form-wrapper.svelte';
	import SingleFormPage from '#lib/components/page/single-form-page.svelte';
	import Alert from '#lib/components/ui/alert/alert.svelte';
	import CheckboxUi from '#lib/components/ui/checkbox/checkbox.svelte';
	import CopyButton from '#lib/components/ui/copy-button/index.ts';
	import * as Form from '#lib/components/ui/form/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import { getSafeReturnPath } from '#lib/return-path.ts';
	import { type PasswordFormSchema, passwordFormSchema } from '#lib/validators/formSchemas.ts';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	interface Props {
		passwordForm: SuperValidated<Infer<PasswordFormSchema>>;
		encryptionEnabled: boolean;
		keyStore: {
			pdkSalt: string;
			pdkIterations: number;
			encryptedMasterKey: string;
		} | null;
	}

	let { passwordForm: passwordFormData, encryptionEnabled, keyStore }: Props = $props();

	// Where to go once the keys are unlocked: back to the page that sent the user here,
	// if it passed a same-origin ?return= path (already localized), else the dashboard.
	const destination =
		getSafeReturnPath(page.url.searchParams.get('return')) ?? localizeHref('/account/secrets');

	type Step = 'loading' | 'unlock' | 'password' | 'recovery';
	let step = $state<Step>(encryptionEnabled ? 'loading' : 'password');

	// Resolve initial step after attempting IndexedDB key restore
	if (encryptionEnabled) {
		const userId = page.data.user?.id;
		if (userId) {
			tryRestoreKey(userId).then((restored) => {
				if (step === 'loading') {
					if (restored) {
						goto(destination);
					} else {
						step = 'unlock';
					}
				}
			});
		} else {
			step = 'unlock';
		}
	}
	let recoveryCode = $state('');
	let saved = $state(false);
	let isSubmitting = $state(false);
	let encError = $state<App.Superforms.Message | undefined>(undefined);

	// Crypto values generated during step transition, bound to hidden inputs
	let generatedPdkSalt = $state('');
	let generatedPdkIterations = $state('600000');
	let generatedEncryptedMasterKey = $state('');
	let generatedRecoveryEncryptedMasterKey = $state('');
	let generatedRecoveryKeyHash = $state('');

	let pendingMasterKey: CryptoKey | null = null;

	// Generate all crypto artifacts and populate state for the recovery step
	async function runEncryptionSetup(password: string): Promise<boolean> {
		try {
			const setup = await generateEncryptionSetup(password);

			generatedPdkSalt = setup.pdkSalt;
			generatedPdkIterations = String(setup.pdkIterations);
			generatedEncryptedMasterKey = setup.encryptedMasterKey;
			generatedRecoveryEncryptedMasterKey = setup.recoveryEncryptedMasterKey;
			generatedRecoveryKeyHash = setup.recoveryKeyHash;
			pendingMasterKey = setup.masterKey;
			recoveryCode = setup.recoveryCode;
			step = 'recovery';
			return true;
		} catch (e) {
			console.error('[encryption] Key generation failed:', e);
			return false;
		}
	}

	// --- Step 1: Password verification form ---
	// Plaintext is kept locally (to derive the PDK) while only the verifier is sent.
	let capturedPassword = '';
	const pwForm = superForm(passwordFormData, {
		validators: zod4Client(passwordFormSchema()),
		validationMethod: 'auto',
		applyAction: false,
		// dataType json so we send the auth verifier, not the plaintext. A plain form submits
		// the DOM input value snapshotted before onSubmit runs, so mutating $pwFormData there
		// is too late and the plaintext gets sent; jsonData lets us control the payload.
		dataType: 'json',

		onSubmit: async ({ jsonData }) => {
			// Keep the plaintext locally (to derive the master key) but send only the verifier.
			capturedPassword = $pwFormData.password;
			const verifier = await deriveAuthVerifier(capturedPassword, page.data.user?.email ?? '');
			jsonData({ password: verifier });
		},

		onUpdated: async ({ form }) => {
			if (form.message?.status === 'success' && !form.errors.password) {
				runEncryptionSetup(capturedPassword).then((ok) => {
					if (!ok) {
						$pwMessage = {
							status: 'error',
							title: m.weak_quaint_lamb_fry(),
							description: m.warm_kind_pigeon_dream()
						};
					}
				});
			} else if (form.errors.password) {
				// Wrong password: the field now holds the echoed verifier — restore the plaintext.
				$pwFormData.password = capturedPassword;
				$pwMessage = {
					status: 'error',
					title: m.weak_quaint_lamb_fry(),
					description: m.petty_flaky_lynx_boil()
				};
			}
		},
		onError({ result }) {
			$pwFormData.password = capturedPassword;
			$pwMessage = {
				status: 'error',
				title: `${result.status}`,
				description: result.error.message
			};
		}
	});

	const {
		form: pwFormData,
		message: pwMessage,
		delayed: pwDelayed,
		constraints: pwConstraints,
		enhance: enhancePW
	} = pwForm;

	// Unlock MK with password (for OAuth users or returning sessions)
	let unlockError = $state('');
	let isUnlocking = $state(false);

	async function unlockWithPassword() {
		if (!keyStore) return;
		isUnlocking = true;
		unlockError = '';

		try {
			const userId = page.data.user?.id;
			if (!userId) throw new Error('User not loaded');
			const { pdkSalt, pdkIterations, encryptedMasterKey } = keyStore;
			const pdk = await derivePDK($pwFormData.password, pdkSalt, pdkIterations);
			const masterKey = await unwrapMasterKey(encryptedMasterKey, pdk);
			setMasterKey(userId, masterKey);
			goto(destination);
		} catch {
			unlockError = m.keen_calm_puma_glow();
		} finally {
			isUnlocking = false;
		}
	}

	// If coming from login with a pending password, skip the verify step
	if (!encryptionEnabled) {
		const pw = getPendingPassword();
		if (pw) {
			runEncryptionSetup(pw).then((ok) => {
				if (!ok) step = 'password';
			});
		}
	}

	const stepDescriptions: Record<Step, string> = {
		loading: m.whole_close_lobster_urge(),
		unlock: m.glad_day_larva_stop(),
		password: m.awake_raw_marten_twirl(),
		recovery: m.calm_best_grebe_expand()
	};

	const stepTitles: Record<Step, string> = {
		loading: m.lost_loose_butterfly_foster(),
		unlock: m.safe_shy_gopher_talk(),
		password: m.bold_quick_lobster_thrive(),
		recovery: m.deft_mean_camel_nourish()
	};
</script>

<SingleFormPage title={stepTitles[step]} description={stepDescriptions[step]}>
	{#if step === 'loading'}
		<div class="py-8 text-center">
			<p class="text-muted-foreground text-sm">{m.polite_quiet_termite_dial()}</p>
		</div>
	{:else if step === 'unlock'}
		<form
			onsubmit={(e) => {
				e.preventDefault();
				unlockWithPassword();
			}}
		>
			{#if unlockError}
				<Alert variant="destructive" title={m.weak_quaint_lamb_fry()} class="mb-4">
					{unlockError}
				</Alert>
			{/if}

			<Form.Field form={pwForm} name="password" class="py-4">
				<Password
					bind:value={$pwFormData.password}
					{...$pwConstraints.password}
					autocomplete="current-password"
					data-testid="input-password"
				/>
			</Form.Field>

			<div class="py-4">
				<Form.Button delayed={isUnlocking} class="w-full" size="lg" data-testid="submit-unlock">
					{isUnlocking ? m.ago_agent_sawfish_nurture() : m.patient_minor_anteater_tear()}
				</Form.Button>
			</div>

			<p class="text-muted-foreground text-center text-xs">
				<a
					href={localizeHref('/recover-encryption')}
					class="text-primary hover:text-primary/80 underline"
				>
					{m.fit_orange_snail_snap()}
				</a>
			</p>
		</form>
	{:else if step === 'password'}
		<FormWrapper message={$pwMessage}>
			<form method="POST" use:enhancePW action="?/verifyCurrentPassword">
				<Form.Field form={pwForm} name="password" class="py-4">
					<Password
						bind:value={$pwFormData.password}
						{...$pwConstraints.password}
						autocomplete="current-password"
					/>
				</Form.Field>

				<div class="py-4">
					<Form.Button delayed={$pwDelayed} class="w-full" size="lg">
						{$pwDelayed ? m.aware_tense_pig_vent() : m.few_blue_wallaby_read()}
					</Form.Button>
				</div>
			</form>
		</FormWrapper>
	{:else if step === 'recovery'}
		<FormWrapper message={encError}>
			<form
				method="POST"
				action="?/setupEncryptionKeys"
				use:enhance={() => {
					isSubmitting = true;
					encError = undefined;

					return async ({ result }) => {
						isSubmitting = false;

						if (result.type === 'success') {
							if (pendingMasterKey) {
								const userId = page.data.user?.id;
								if (userId) setMasterKey(userId, pendingMasterKey);
								pendingMasterKey = null;
							}
							goto(destination);
						} else {
							console.error('[encryption] Server result:', result);
							encError = {
								status: 'error',
								title: m.weak_quaint_lamb_fry(),
								description: m.extra_calm_swan_clip()
							};
						}
					};
				}}
			>
				<div class="space-y-4">
					<Alert variant="info" title={m.save_this_recovery_key()}>
						<p class="mb-3">
							{m.flat_pink_weasel_gulp()}
						</p>
						<code
							class="bg-background text-foreground block rounded p-3 text-center font-mono text-sm tracking-wider select-all"
							data-testid="recovery-code"
						>
							{recoveryCode}
						</code>
						<div class="mt-3">
							<CopyButton text={recoveryCode} variant="outline" size="sm" />
						</div>
					</Alert>

					<Checkbox.Root
						checked={saved}
						onCheckedChange={(v) => (saved = v === true)}
						class="flex cursor-pointer items-center gap-3"
						data-testid="checkbox-saved-recovery"
					>
						<CheckboxUi checked={saved} />
						<span class="text-sm">{m.petty_sweet_quail_believe()}</span>
					</Checkbox.Root>

					<input type="hidden" name="pdkSalt" value={generatedPdkSalt} />
					<input type="hidden" name="pdkIterations" value={generatedPdkIterations} />
					<input type="hidden" name="encryptedMasterKey" value={generatedEncryptedMasterKey} />
					<input
						type="hidden"
						name="recoveryEncryptedMasterKey"
						value={generatedRecoveryEncryptedMasterKey}
					/>
					<input type="hidden" name="recoveryKeyHash" value={generatedRecoveryKeyHash} />

					<Form.Button
						delayed={isSubmitting}
						class="w-full"
						size="lg"
						disabled={!saved}
						data-testid="submit-encryption"
					>
						{isSubmitting ? m.zesty_crisp_iguana_tend() : m.key_male_haddock_relish()}
					</Form.Button>
				</div>
			</form>
		</FormWrapper>
	{/if}
</SingleFormPage>

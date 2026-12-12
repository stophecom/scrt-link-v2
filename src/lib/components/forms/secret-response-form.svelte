<script lang="ts">
	import {
		encryptResponseContent,
		exportPublicKey,
		generateAESKey,
		generateKeyPair,
		generateRandomUrlSafeString,
		importPublicKeyJWK,
		MASTER_PASSWORD_LENGTH,
		SecretType,
		wrapAESKeyWithRSA
	} from '@scrt-link/core';
	import { onMount } from 'svelte';
	import { superForm, type SuperValidated } from 'sveltekit-superforms';
	import { zod4 } from 'sveltekit-superforms/adapters';

	import SecretFileUpload from '#lib/components/forms/form-fields/secret-file-upload.svelte';
	import Textarea from '#lib/components/forms/form-fields/textarea.svelte';
	import * as Form from '#lib/components/ui/form/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import {
		type SecretResponseFormSchema,
		secretResponseFormSchema
	} from '#lib/validators/formSchemas.ts';

	import FormWrapper from './form-wrapper.svelte';

	type Props = {
		form: SuperValidated<SecretResponseFormSchema>;
		publicKeyJWK: string;
		requestIdHash: string;
		allowText?: boolean;
		allowAttachment?: boolean;
		maxAttachmentSize?: number;
		successMessage?: string;
	};

	let {
		form: formProp,
		publicKeyJWK,
		requestIdHash,
		allowText = true,
		allowAttachment = false,
		maxAttachmentSize,
		successMessage = $bindable('')
	}: Props = $props();

	let responseText = $state('');

	// Attachment state — a random file password + an ephemeral ECDSA keypair.
	// The password is delivered E2E inside the response envelope; the public key
	// is sent in plaintext so the server can authorize chunk downloads.
	const fileKey = generateRandomUrlSafeString(MASTER_PASSWORD_LENGTH);
	let signingKeyPair: CryptoKeyPair | undefined = $state();
	let fileContent = $state(''); // JSON { bucket, files: [{ id, name, size, mimeType, chunks }] }
	let fileMeta = $state(''); // JSON { fileCount, totalSize }
	let isFileUploading = $state(false);

	const sForm = superForm(formProp, {
		validators: zod4(secretResponseFormSchema()),
		dataType: 'json',
		applyAction: false,

		onSubmit: async ({ jsonData, cancel }) => {
			const hasText = allowText && !!responseText.trim();
			const hasFile = !!fileContent && !!fileMeta;

			if (!hasText && !hasFile) {
				$message = {
					status: 'error',
					title: 'Error',
					description: !allowText
						? 'Please attach a file.'
						: !allowAttachment
							? 'Please enter your response.'
							: 'Please enter your response or attach a file.'
				};
				cancel();
				return;
			}

			try {
				// Import the RSA public key
				const rsaPublicKey = await importPublicKeyJWK(publicKeyJWK);

				// Generate a random AES key for this response
				const aesKey = await generateAESKey();

				// Build the payload as a plain object. We must NOT mutate $formData
				// field-by-field across awaits: superForm re-syncs the proxy on each
				// await boundary, which drops some writes (browser-dependent, e.g. the
				// file/meta fields go missing in Firefox). See secret-form.svelte.
				const payload: SecretResponseFormSchema = {
					requestIdHash,
					// Wrap the AES key with the RSA public key
					wrappedResponseKey: await wrapAESKeyWithRSA(aesKey, rsaPublicKey),
					// Encrypt metadata with the same AES key
					encryptedResponseMeta: await encryptResponseContent(
						JSON.stringify({ type: hasFile ? 'file' : 'text' }),
						aesKey
					)
				};

				if (hasText) {
					payload.encryptedResponseContent = await encryptResponseContent(responseText, aesKey);
				}

				if (hasFile && signingKeyPair) {
					// Pack the file password + reference + meta into the E2E envelope
					payload.encryptedResponseFile = await encryptResponseContent(
						JSON.stringify({
							fileKey,
							fileReference: JSON.parse(fileContent),
							fileMeta: JSON.parse(fileMeta)
						}),
						aesKey
					);
					payload.responseFilePublicKey = await exportPublicKey(signingKeyPair.publicKey);
				}

				// Single synchronous assignment so client-side validation sees the full
				// payload, then post it.
				$formData = payload;
				jsonData(payload);
			} catch {
				$message = {
					status: 'error',
					title: 'Encryption failed',
					description: 'Could not encrypt your response. Please reload and try again.'
				};
				cancel();
			}
		},

		onResult({ result }) {
			if (result.type === 'success' || result.type === 'redirect') {
				successMessage =
					result.type === 'success' ? (result.data?.form?.message?.description ?? '') : '';
			}
			if (result.type === 'failure') {
				const msg = result.data?.form?.message;
				if (msg) {
					$message = msg;
				}
			}
		},

		onError({ result }) {
			$message = {
				status: 'error',
				title: 'Unexpected error',
				description: result.error.message || 'Something went wrong'
			};
		}
	});

	const { form: formData, message, delayed, enhance } = sForm;

	onMount(async () => {
		$formData.requestIdHash = requestIdHash;
		if (allowAttachment) {
			signingKeyPair = await generateKeyPair();
		}
	});
</script>

<FormWrapper message={$message}>
	<form method="POST" use:enhance class="space-y-6">
		{#if allowText}
			<Form.Field form={sForm} name="encryptedResponseContent">
				<Textarea
					bind:value={responseText}
					data-testid="input-response-content"
					label={m.neat_shy_mole_type()}
					placeholder={m.pale_soft_wren_hint()}
					rows={3}
				/>
			</Form.Field>
		{/if}

		{#if allowAttachment && signingKeyPair}
			<div>
				<div class="mb-1 text-sm leading-none font-medium">
					{m.flat_warm_resp_attachments_heading()}
				</div>
				<div class="min-h-32 py-2">
					<SecretFileUpload
						secretType={SecretType.FILE}
						bind:content={fileContent}
						bind:meta={fileMeta}
						masterKey={fileKey}
						privateKey={signingKeyPair.privateKey}
						maxFileSize={maxAttachmentSize}
						bind:loading={isFileUploading}
						multiple
					/>
				</div>
			</div>
		{/if}

		<Form.Button delayed={$delayed} disabled={isFileUploading} data-testid="submit-response"
			>{m.bold_true_ram_send()}</Form.Button
		>
	</form>
</FormWrapper>

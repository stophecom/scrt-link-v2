<script lang="ts">
	import { derivePDK, unwrapMasterKey } from '@scrt-link/core';

	import { setMasterKey } from '#lib/client/key-manager.ts';
	import { getPendingPassword, setPendingPassword } from '#lib/client/pending-password.ts';
	import Alert from '#lib/components/ui/alert/alert.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';

	type KeyStore = { pdkSalt: string; pdkIterations: number; encryptedMasterKey: string };

	// The password from the sign-in page (in memory only), to unlock the master key
	// once the server returns the key store. Gone after a reload: /encryption asks again.
	const password = getPendingPassword();

	let code = $state('');
	let useBackupCode = $state(false);
	let error = $state('');
	let submitting = $state(false);
	let restart = $state(false);

	async function unlock(userId: string, keyStore: KeyStore) {
		if (!password) return false;
		try {
			const pdk = await derivePDK(password, keyStore.pdkSalt, keyStore.pdkIterations);
			setMasterKey(userId, await unwrapMasterKey(keyStore.encryptedMasterKey, pdk));
			return true;
		} catch (e) {
			console.error('Failed to unlock encryption keys:', e);
			return false;
		}
	}
</script>

{#if error}
	<Alert variant="destructive" title={m.mfa_error_title()} class="mb-4" data-testid="mfa-error">
		{error}
		{#if restart}
			<a href={localizeHref('/login')} class="mt-2 block underline">{m.mfa_sign_in_again()}</a>
		{/if}
	</Alert>
{/if}

<form
	method="POST"
	action="?/verifyMfa"
	use:enhance={() => {
		submitting = true;
		error = '';
		return async ({ result, update }) => {
			submitting = false;
			if (result.type === 'failure') {
				error = String(result.data?.error ?? m.mfa_error_invalid_code());
				restart = result.data?.restart === true;
				code = '';
				return;
			}
			if (result.type !== 'success' || !result.data) {
				await update();
				return;
			}

			let next = String(result.data.redirect ?? '/account');
			const keyStore = result.data.keyStore as KeyStore | null | undefined;
			const userId = result.data.userId as string | undefined;
			if (keyStore && userId) {
				// Without the password (page reloaded), /encryption asks for it to unlock.
				if (!(await unlock(userId, keyStore))) next = '/encryption';
			} else if (result.data.passwordVerified && password) {
				// Encryption not set up yet: the setup page takes the password from here.
				setPendingPassword(password);
			}
			await goto(localizeHref(next), { refreshAll: true });
		};
	}}
>
	<div class="py-4">
		<Label for="mfa-code">{useBackupCode ? m.mfa_backup_code_label() : m.mfa_code_label()}</Label>
		{#if useBackupCode}
			<Input
				id="mfa-code"
				name="code"
				bind:value={code}
				autocomplete="off"
				autocapitalize="characters"
				spellcheck="false"
				placeholder="XXXXX-XXXXX"
				required
				class="mt-2 font-mono tracking-wider"
				data-testid="input-mfa-code"
			/>
		{:else}
			<Input
				id="mfa-code"
				name="code"
				bind:value={code}
				inputmode="numeric"
				autocomplete="one-time-code"
				pattern={'[0-9]{6}'}
				maxlength={6}
				placeholder="123456"
				required
				class="mt-2 font-mono text-lg tracking-[0.3em]"
				data-testid="input-mfa-code"
			/>
		{/if}
	</div>

	<div class="py-4">
		<Button type="submit" class="w-full" size="lg" disabled={submitting} data-testid="submit-mfa">
			{m.mfa_verify_button()}
		</Button>
	</div>
</form>

<div class="flex flex-wrap items-center justify-between gap-2 text-sm">
	<button
		type="button"
		class="text-muted-foreground hover:text-foreground underline"
		data-testid="mfa-toggle-backup-code"
		onclick={() => {
			useBackupCode = !useBackupCode;
			code = '';
		}}
	>
		{useBackupCode ? m.mfa_use_authenticator_instead() : m.mfa_use_backup_code_instead()}
	</button>
	<form method="POST" action="?/cancelMfa">
		<button type="submit" class="text-muted-foreground hover:text-foreground underline">
			{m.mfa_cancel_sign_in()}
		</button>
	</form>
</div>

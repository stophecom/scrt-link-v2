<script lang="ts">
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import { deriveAuthVerifier } from '@scrt-link/core';
	import { Checkbox } from 'bits-ui';

	import OtpInput from '#lib/components/forms/otp-input.svelte';
	import Alert from '#lib/components/ui/alert/alert.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import Card from '#lib/components/ui/card/index.ts';
	import CheckboxUi from '#lib/components/ui/checkbox/checkbox.svelte';
	import CopyButton from '#lib/components/ui/copy-button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { formatDate } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';

	type Props = {
		email: string;
		status: { enabled: boolean; enabledAt: Date | null; backupCodesLeft: number };
		/** Organizations of the user that require two-factor authentication. */
		requiredBy: { id: string; name: string }[];
	};

	let { email, status, requiredBy }: Props = $props();

	type Step = 'idle' | 'password' | 'scan' | 'codes' | 'disable' | 'regenerate';
	let step = $state<Step>('idle');
	let error = $state('');
	let submitting = $state(false);

	let setup = $state<{ secret: string; qrCodeSvg: string } | null>(null);
	let backupCodes = $state<string[]>([]);
	let savedCodes = $state(false);

	const requiredByNames = $derived(requiredBy.map((org) => org.name).join(', '));

	const go = (next: Step) => {
		step = next;
		error = '';
	};

	/**
	 * Submits with `use:enhance`; a `password` field is replaced by the auth verifier
	 * first, so the plaintext password never leaves the browser.
	 */
	const submit =
		(onSuccess: (data: Record<string, unknown>) => void | Promise<void>): SubmitFunction =>
		async ({ formData }) => {
			submitting = true;
			error = '';
			const password = formData.get('password');
			if (typeof password === 'string') {
				formData.set('password', await deriveAuthVerifier(password, email));
			}
			return async ({ result }) => {
				submitting = false;
				if (result.type === 'success') {
					await onSuccess(result.data ?? {});
				} else if (result.type === 'failure') {
					error = String(result.data?.error ?? m.mfa_error_generic());
				} else {
					error = m.mfa_error_generic();
				}
			};
		};

	const showBackupCodes = (data: Record<string, unknown>) => {
		backupCodes = (data.backupCodes as string[]) ?? [];
		savedCodes = false;
		go('codes');
	};

	const downloadBackupCodes = () => {
		const text = `${m.mfa_backup_codes_file_heading({ email })}\n\n${backupCodes.join('\n')}\n`;
		const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = 'scrt-link-backup-codes.txt';
		link.click();
		URL.revokeObjectURL(url);
	};

	const finish = async () => {
		backupCodes = [];
		setup = null;
		go('idle');
		await refreshAll();
	};
</script>

<Card class="mb-6" title={m.mfa_card_title()} description={m.mfa_card_description()}>
	{#if requiredBy.length && !status.enabled}
		<Alert variant="destructive" title={m.mfa_required_title()} class="mb-4">
			{m.mfa_required_description({ organizations: requiredByNames })}
		</Alert>
	{/if}

	{#if error}
		<Alert variant="destructive" title={m.mfa_error_title()} class="mb-4" data-testid="mfa-error">
			{error}
		</Alert>
	{/if}

	{#if step === 'codes'}
		<Alert variant="info" title={m.mfa_backup_codes_title()} class="mb-4">
			<p class="mb-3">{m.mfa_backup_codes_description()}</p>
			<ul
				class="bg-background text-foreground grid grid-cols-2 gap-x-6 gap-y-1 rounded p-3 font-mono text-sm tracking-wider select-all"
				data-testid="mfa-backup-codes"
			>
				{#each backupCodes as code (code)}
					<li>{code}</li>
				{/each}
			</ul>
			<div class="mt-3 flex flex-wrap gap-2">
				<CopyButton text={backupCodes.join('\n')} variant="outline" size="sm" />
				<Button variant="outline" size="sm" onclick={downloadBackupCodes}>
					{m.mfa_backup_codes_download()}
				</Button>
			</div>
		</Alert>
		<Checkbox.Root
			checked={savedCodes}
			onCheckedChange={(v) => (savedCodes = v === true)}
			class="mb-4 flex cursor-pointer items-center gap-3"
			data-testid="mfa-codes-saved"
		>
			<CheckboxUi checked={savedCodes} />
			<span class="text-sm">{m.mfa_backup_codes_saved()}</span>
		</Checkbox.Root>
		<Button class="w-full" size="lg" disabled={!savedCodes} onclick={finish} data-testid="mfa-done">
			{m.mfa_done()}
		</Button>
	{:else if status.enabled}
		<div class="mb-4 flex items-start gap-3">
			<ShieldCheck class="text-primary mt-0.5 h-5 w-5 shrink-0" />
			<div class="text-sm">
				<p class="font-medium" data-testid="mfa-status-on">
					{status.enabledAt
						? m.mfa_status_on_since({ date: formatDate(new Date(status.enabledAt)) })
						: m.mfa_status_on()}
				</p>
				<p class={status.backupCodesLeft <= 3 ? 'text-destructive' : 'text-muted-foreground'}>
					{m.mfa_backup_codes_left({ count: status.backupCodesLeft })}
				</p>
			</div>
		</div>

		{#if step === 'regenerate'}
			<form method="POST" action="?/regenerateMfaBackupCodes" use:enhance={submit(showBackupCodes)}>
				<div class="py-2">
					<Label for="mfa-regenerate-code">{m.mfa_code_label()}</Label>
					<Input
						id="mfa-regenerate-code"
						name="code"
						inputmode="numeric"
						autocomplete="one-time-code"
						required
						class="mt-2 font-mono"
					/>
				</div>
				<div class="flex gap-2 py-2">
					<Button type="submit" disabled={submitting}>{m.mfa_regenerate_button()}</Button>
					<Button type="button" variant="ghost" onclick={() => go('idle')}>{m.mfa_cancel()}</Button>
				</div>
			</form>
		{:else if step === 'disable'}
			<form method="POST" action="?/disableMfa" use:enhance={submit(finish)}>
				<div class="py-2">
					<Label for="mfa-disable-password">{m.yummy_fair_gazelle_link()}</Label>
					<Input
						id="mfa-disable-password"
						data-testid="input-mfa-disable-password"
						name="password"
						type="password"
						autocomplete="current-password"
						required
						class="mt-2"
					/>
				</div>
				<div class="py-2">
					<Label for="mfa-disable-code">{m.mfa_code_or_backup_code_label()}</Label>
					<Input
						id="mfa-disable-code"
						data-testid="input-mfa-disable-code"
						name="code"
						autocomplete="one-time-code"
						required
						class="mt-2 font-mono"
					/>
				</div>
				<div class="flex gap-2 py-2">
					<Button
						type="submit"
						variant="destructive"
						disabled={submitting}
						data-testid="submit-mfa-disable"
					>
						{m.mfa_disable_button()}
					</Button>
					<Button type="button" variant="ghost" onclick={() => go('idle')}>{m.mfa_cancel()}</Button>
				</div>
			</form>
		{:else}
			<div class="flex flex-wrap gap-2">
				<Button variant="outline" onclick={() => go('regenerate')}>
					{m.mfa_regenerate_button()}
				</Button>
				<Button
					variant="outline"
					disabled={requiredBy.length > 0}
					onclick={() => go('disable')}
					data-testid="mfa-disable"
				>
					{m.mfa_disable_button()}
				</Button>
			</div>
			{#if requiredBy.length}
				<p class="text-muted-foreground mt-3 text-sm">
					{m.mfa_disable_blocked({ organizations: requiredByNames })}
				</p>
			{/if}
		{/if}
	{:else if step === 'password'}
		<form
			method="POST"
			action="?/startMfaSetup"
			use:enhance={submit((data) => {
				setup = data.setup as { secret: string; qrCodeSvg: string };
				go('scan');
			})}
		>
			<p class="text-muted-foreground mb-2 text-sm">{m.mfa_setup_password_hint()}</p>
			<div class="py-2">
				<Label for="mfa-setup-password">{m.yummy_fair_gazelle_link()}</Label>
				<Input
					id="mfa-setup-password"
					name="password"
					type="password"
					autocomplete="current-password"
					required
					class="mt-2"
					data-testid="input-mfa-password"
				/>
			</div>
			<div class="flex gap-2 py-2">
				<Button type="submit" disabled={submitting} data-testid="submit-mfa-password">
					{m.mfa_continue()}
				</Button>
				<Button type="button" variant="ghost" onclick={() => go('idle')}>{m.mfa_cancel()}</Button>
			</div>
		</form>
	{:else if step === 'scan' && setup}
		<ol class="mb-4 list-decimal space-y-2 pl-5 text-sm">
			<li>{m.mfa_setup_step_install()}</li>
			<li>{m.mfa_setup_step_scan()}</li>
			<li>{m.mfa_setup_step_code()}</li>
		</ol>
		<div class="mb-4 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
			<!-- SVG rendered on the server by uqr from our own otpauth:// URI. The white padding is part of
			     the light margin scanners need, in dark mode too. The theme has no `bg-white`. -->
			<div class="w-44 shrink-0 rounded bg-[white] p-2" data-testid="mfa-qr-code">
				<!-- eslint-disable-next-line svelte/no-at-html-tags -->
				{@html setup.qrCodeSvg}
			</div>
			<div class="min-w-0 text-sm">
				<p class="text-muted-foreground mb-1">{m.mfa_setup_manual_key()}</p>
				<code class="block font-mono break-all select-all" data-testid="mfa-secret">
					{setup.secret}
				</code>
			</div>
		</div>
		<form method="POST" action="?/confirmMfaSetup" use:enhance={submit(showBackupCodes)}>
			<div class="py-2">
				<Label for="mfa-confirm-code">{m.mfa_code_label()}</Label>
				<OtpInput
					id="mfa-confirm-code"
					name="code"
					class="mt-2 text-lg tracking-[0.3em]"
					data-testid="input-mfa-confirm-code"
				/>
			</div>
			<div class="flex gap-2 py-2">
				<Button type="submit" disabled={submitting} data-testid="submit-mfa-confirm">
					{m.mfa_enable_button()}
				</Button>
				<Button type="button" variant="ghost" onclick={() => go('idle')}>{m.mfa_cancel()}</Button>
			</div>
		</form>
	{:else}
		<p class="text-muted-foreground mb-4 text-sm">{m.mfa_status_off()}</p>
		<Button onclick={() => go('password')} data-testid="mfa-start">{m.mfa_setup_button()}</Button>
	{/if}
</Card>

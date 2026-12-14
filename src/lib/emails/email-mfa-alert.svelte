<script lang="ts">
	import EmailLayout from '#lib/components/emails/email-layout.svelte';
	import { getBaseUrl } from '#lib/constants.ts';
	import type { MfaAlertKind } from '#lib/data/mfa.ts';
	import { m } from '#lib/paraglide/messages.js';

	import { styles } from './styles';

	type Props = {
		kind?: MfaAlertKind;
		backupCodesLeft?: number;
	};

	let { kind = 'enabled', backupCodesLeft = 9 }: Props = $props();

	const titles: Record<MfaAlertKind, () => string> = {
		enabled: m.mfa_email_enabled_title,
		disabled: m.mfa_email_disabled_title,
		backup_codes_regenerated: m.mfa_email_backup_codes_regenerated_title,
		backup_code_used: m.mfa_email_backup_code_used_title,
		locked: m.mfa_email_locked_title
	};

	const leads: Record<MfaAlertKind, () => string> = {
		enabled: m.mfa_email_enabled_lead,
		disabled: m.mfa_email_disabled_lead,
		backup_codes_regenerated: m.mfa_email_backup_codes_regenerated_lead,
		backup_code_used: m.mfa_email_backup_code_used_lead,
		locked: m.mfa_email_locked_lead
	};
</script>

<EmailLayout>
	<h1 style={styles.heading}>{titles[kind]()}</h1>

	<p style={styles.lead}>{leads[kind]()}</p>

	{#if kind === 'backup_code_used'}
		<p style={styles.text}>{m.mfa_email_backup_codes_left({ count: backupCodesLeft })}</p>
	{/if}

	<p style={styles.muted}>{m.mfa_email_not_you()}</p>

	<p>
		<a style={styles.buttonOutline} href={`${getBaseUrl()}/account/profile`}>{m.mfa_email_cta()}</a>
	</p>
</EmailLayout>

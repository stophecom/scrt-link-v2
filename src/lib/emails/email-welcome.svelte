<script lang="ts">
	import EmailLayout from '#lib/components/emails/email-layout.svelte';
	import { getBaseUrl } from '#lib/constants.ts';
	import { m } from '#lib/paraglide/messages.js';

	import { styles } from './styles';

	type Props = {
		name?: string;
	};

	let { name = '' }: Props = $props();

	const utm = 'utm_source=email&utm_medium=welcome&utm_campaign=new_signup';
</script>

<EmailLayout>
	<h1 style={styles.heading}>{name ? `Hi ${name}` : 'Hi there'}</h1>

	<p style={styles.lead}>
		{m.royal_watery_lionfish_glow()}
		<strong>{m.stock_round_finch_support()}</strong>
	</p>

	<p style="margin:16px 0 24px;">
		<a style={styles.buttonPrimary} href={`${getBaseUrl()}/?${utm}`}>
			{m.welcome_email_cta()}
		</a>
	</p>

	<p style={styles.muted}>
		<a style={styles.footerLink} href={`${getBaseUrl()}/pricing?${utm}`}>
			{m.welcome_email_plans()}
		</a>
	</p>

	<p style={styles.muted}>{m.welcome_email_reply()}</p>
</EmailLayout>

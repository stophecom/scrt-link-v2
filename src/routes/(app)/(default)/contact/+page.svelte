<script lang="ts">
	import SocialLinks from '#lib/components/blocks/social-links.svelte';
	import ContactForm from '#lib/components/forms/contact-form.svelte';
	import Page from '#lib/components/page/default-page.svelte';
	import Card from '#lib/components/ui/card/index.ts';
	import Container from '#lib/components/ui/container/container.svelte';
	import { emailSupport } from '#lib/data/app.ts';
	import { m } from '#lib/paraglide/messages.js';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<Page title={m.early_bright_salmon_comfort()} lead={m.alert_sound_hornet_adapt()}>
	<Container>
		<Card class="mb-6" title={m.royal_cuddly_kitten_tickle()}>
			<ContactForm data={data.form} />
		</Card>
		<div class="prose">
			<a href="mailto:{emailSupport}">{emailSupport}</a>
		</div>
		<div class="mt-6">
			<h5 class="text-primary mb-1 font-semibold">{m.social_follow_heading()}</h5>
			<SocialLinks class="-ms-2" />
		</div>
	</Container>
</Page>

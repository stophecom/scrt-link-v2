<script lang="ts">
	import WhiteLabelPage from '#lib/components/page/white-label-page.svelte';
	import { SPage } from '#lib/components/pages/index.ts';
	import { m } from '#lib/paraglide/messages.js';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<WhiteLabelPage
	metaTitle={m.fine_aloof_skate_ascend()}
	title={data.title || m.each_light_mare_bump()}
	lead={data.lead || m.warm_clean_horse_seek()}
>
	<SPage form={data.form} enabledSecretTypes={data.enabledSecretTypes} />
</WhiteLabelPage>

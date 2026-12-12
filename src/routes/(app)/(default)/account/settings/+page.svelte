<script lang="ts">
	import MarketingForm from '#lib/components/forms/marketing-form.svelte';
	import SettingsForm from '#lib/components/forms/settings-form.svelte';
	import ThemeForm from '#lib/components/forms/theme-form.svelte';
	import Card from '#lib/components/ui/card/index.ts';
	import { m } from '#lib/paraglide/messages.js';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const { user } = data;
</script>

<Card class="mb-6" title={m.vivid_house_flea_zap()} description={m.wacky_key_vole_roam()}>
	<SettingsForm {user} effectiveTier={data.effectiveTier} form={data.settingsForm} />
</Card>

<Card
	class="mb-6"
	title={m.marketing_opt_in_title()}
	description={m.marketing_opt_in_description()}
>
	<MarketingForm form={data.marketingForm} />
</Card>

<Card class="mb-6" title={m.shy_smug_crow_sing()} description={m.left_patchy_piranha_foster()}>
	<div class="mb-2">
		<ThemeForm form={data.themeForm} />
	</div>
</Card>

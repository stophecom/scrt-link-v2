<script lang="ts">
	import {
		AtSign,
		EyeOff,
		Flame,
		HardDrive,
		Inbox,
		KeyRound,
		Link2,
		Lock,
		MapPin,
		MessagesSquare,
		Paperclip,
		Smartphone,
		UserX
	} from '@lucide/svelte';

	import Page from '#lib/components/page/use-case-page.svelte';
	import { m } from '#lib/paraglide/messages.js';

	const painPoints = [
		{
			icon: MessagesSquare,
			title: m.brave_calm_stoat_back(),
			description: m.fresh_wise_marten_sync()
		},
		{
			icon: AtSign,
			title: m.plain_keen_vole_tag(),
			description: m.tidy_firm_bison_trail()
		},
		{
			icon: HardDrive,
			title: m.sharp_crisp_otter_file(),
			description: m.kind_bright_puma_touch()
		},
		{
			icon: Smartphone,
			title: m.warm_tidy_lynx_seize(),
			description: m.terse_sharp_hare_reveal()
		}
	];

	const workflow = [
		{
			icon: Lock,
			title: m.crisp_bold_raven_lock(),
			description: m.fresh_bold_wren_encode()
		},
		{
			icon: Link2,
			title: m.careful_bald_frog_harbor(),
			description: m.brave_calm_dove_pass()
		},
		{
			icon: Flame,
			title: m.crisp_ready_quail_fade(),
			description: m.steady_keen_ibis_wipe()
		}
	];

	const features = [
		{
			icon: UserX,
			title: m.silent_plain_mink_hide(),
			description: m.bright_calm_gecko_mask()
		},
		{
			icon: MapPin,
			title: m.stout_firm_koala_root(),
			description: m.wide_keen_sparrow_host()
		},
		{
			icon: EyeOff,
			title: m.kind_sharp_swan_dim(),
			description: m.mild_ready_deer_blind()
		},
		{
			icon: KeyRound,
			title: m.bold_warm_elk_dash(),
			description: m.bright_tidy_shark_gate()
		},
		{
			icon: Inbox,
			title: m.calm_proud_ibis_list(),
			description: m.plain_warm_pika_collect()
		},
		{
			icon: Paperclip,
			title: m.brisk_firm_duck_attach(),
			description: m.plain_keen_ibex_upload()
		}
	];
</script>

<Page
	title={m.brave_sharp_falcon_reach()}
	lead={m.proud_keen_eagle_guard()}
	metaTitle={m.grand_firm_puma_scribe()}
	metaDescription={m.terse_bold_hawk_protect()}
	metaKeywords={m.quick_bright_owl_press()}
	problems={{
		title: m.clear_keen_otter_expose(),
		lead: m.ready_firm_fox_whisper(),
		items: painPoints
	}}
	workflow={{
		title: m.clear_swift_hare_relay(),
		lead: m.trim_ready_robin_vanish(),
		steps: workflow
	}}
	features={{ title: m.stout_keen_heron_veil(), items: features }}
	closing={{ title: m.bold_crisp_heron_shelter(), lead: m.brisk_keen_finch_source() }}
/>

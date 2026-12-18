<script lang="ts">
	import {
		Clock,
		Eye,
		Flame,
		FolderArchive,
		KeyRound,
		Link2,
		Lock,
		Mail,
		MessageSquare,
		Scale,
		ShieldCheck,
		UserPlus
	} from '@lucide/svelte';

	import Page from '#lib/components/page/use-case-page.svelte';
	import { m } from '#lib/paraglide/messages.js';

	const painPoints = [
		{
			icon: Mail,
			title: m.tidy_wise_dove_send(),
			description: m.brave_tidy_kiwi_archive()
		},
		{
			icon: FolderArchive,
			title: m.firm_calm_raven_store(),
			description: m.keen_wise_kite_trace()
		},
		{
			icon: KeyRound,
			title: m.plain_sharp_swan_hand(),
			description: m.wide_bright_falcon_leak()
		},
		{
			icon: MessageSquare,
			title: m.tidy_crisp_dove_draft(),
			description: m.brisk_plain_finch_copy()
		}
	];

	const workflow = [
		{
			icon: Lock,
			title: m.crisp_bold_raven_lock(),
			description: m.fresh_firm_dove_wrap()
		},
		{
			icon: Link2,
			title: m.careful_bald_frog_harbor(),
			description: m.brave_keen_stoat_relay()
		},
		{
			icon: Flame,
			title: m.tidy_sharp_quail_burn(),
			description: m.steady_wise_ibis_clear()
		}
	];

	const features = [
		{
			icon: Scale,
			title: m.tight_bold_mink_bind(),
			description: m.bright_keen_gecko_keep()
		},
		{
			icon: ShieldCheck,
			title: m.silent_wide_koala_fold(),
			description: m.wide_plain_sparrow_stand()
		},
		{
			icon: Eye,
			title: m.kind_sharp_owl_record(),
			description: m.mild_sharp_deer_prove()
		},
		{
			icon: Clock,
			title: m.calm_firm_swan_set(),
			description: m.tidy_keen_pika_hold()
		},
		{
			icon: KeyRound,
			title: m.bold_warm_elk_dash(),
			description: m.bright_plain_shark_cover()
		},
		{
			icon: UserPlus,
			title: m.brisk_tidy_duck_open(),
			description: m.plain_bright_ibex_join()
		}
	];
</script>

<Page
	title={m.firm_sharp_owl_serve()}
	lead={m.proud_swift_crane_hold()}
	metaTitle={m.grand_bold_falcon_cite()}
	metaDescription={m.terse_crisp_heron_carry()}
	metaKeywords={m.quick_sharp_swan_track()}
	problems={{ title: m.clear_firm_stork_flag(), lead: m.ready_plain_swan_map(), items: painPoints }}
	workflow={{
		title: m.clear_bold_hare_pass(),
		lead: m.trim_ready_swift_deliver(),
		steps: workflow
	}}
	features={{ title: m.stout_firm_heron_wall(), items: features }}
	closing={{ title: m.bold_keen_heron_stop(), lead: m.brisk_terse_finch_link() }}
/>

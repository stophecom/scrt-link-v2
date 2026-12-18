<script lang="ts">
	import {
		BellRing,
		Clock,
		Code2,
		Flame,
		Inbox,
		KeyRound,
		Link2,
		Lock,
		MessageSquare,
		ShieldCheck,
		Ticket,
		UserPlus
	} from '@lucide/svelte';

	import Page from '#lib/components/page/use-case-page.svelte';
	import { m } from '#lib/paraglide/messages.js';

	const painPoints = [
		{
			icon: MessageSquare,
			title: m.vivid_gentle_mole_warn(),
			description: m.brave_rough_seal_keep()
		},
		{
			icon: Inbox,
			title: m.tidy_wise_dove_send(),
			description: m.keen_smart_wolf_search()
		},
		{
			icon: Ticket,
			title: m.warm_brisk_finch_log(),
			description: m.fresh_keen_bear_linger()
		},
		{
			icon: UserPlus,
			title: m.firm_kind_stork_onboard(),
			description: m.plain_steady_lark_rotate()
		}
	];

	const workflow = [
		{
			icon: Lock,
			title: m.crisp_bold_raven_lock(),
			description: m.fresh_deft_wren_seal()
		},
		{
			icon: Link2,
			title: m.plain_firm_moth_share(),
			description: m.brave_nimble_stoat_send()
		},
		{
			icon: Flame,
			title: m.tidy_brisk_quail_burn(),
			description: m.steady_plain_ibis_vanish()
		}
	];

	const features = [
		{
			icon: KeyRound,
			title: m.tight_keen_mink_lock(),
			description: m.bright_firm_gecko_guard()
		},
		{
			icon: ShieldCheck,
			title: m.silent_stark_koala_blind(),
			description: m.wide_deft_sparrow_trust()
		},
		{
			icon: BellRing,
			title: m.kind_sharp_owl_record(),
			description: m.mild_keen_deer_note()
		},
		{
			icon: ShieldCheck,
			title: m.calm_proud_swan_host(),
			description: m.tidy_warm_pika_protect()
		},
		{
			icon: Code2,
			title: m.crisp_apt_crab_wire(),
			description: m.bright_deft_shark_stitch()
		},
		{
			icon: Clock,
			title: m.brisk_soft_duck_tick(),
			description: m.plain_ready_ibex_expire()
		}
	];
</script>

<Page
	title={m.bold_clean_badger_guard()}
	lead={m.brisk_firm_lynx_defend()}
	metaTitle={m.grand_sharp_puma_rank()}
	metaDescription={m.terse_sharp_hawk_watch()}
	metaKeywords={m.quick_stark_owl_spot()}
	problems={{
		title: m.clear_sharp_otter_notice(),
		lead: m.ready_calm_fox_close(),
		items: painPoints
	}}
	workflow={{
		title: m.clear_steady_hare_hand(),
		lead: m.trim_brisk_swift_reach(),
		steps: workflow
	}}
	features={{ title: m.stout_calm_heron_shield(), items: features }}
	closing={{ title: m.bold_crisp_heron_stop(), lead: m.brisk_terse_finch_link() }}
/>

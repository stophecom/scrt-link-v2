<script lang="ts">
	import {
		BellRing,
		Clock,
		Code2,
		Flame,
		Globe,
		Image,
		Inbox,
		Link2,
		Lock,
		MessageCircle,
		ShieldAlert,
		ShieldCheck,
		Ticket
	} from '@lucide/svelte';

	import Page from '#lib/components/page/use-case-page.svelte';
	import { m } from '#lib/paraglide/messages.js';

	const painPoints = [
		{
			icon: Ticket,
			title: m.warm_firm_beetle_paste(),
			description: m.brave_plain_raccoon_index()
		},
		{
			icon: Image,
			title: m.tidy_crisp_mole_frame(),
			description: m.sharp_keen_stoat_peek()
		},
		{
			icon: MessageCircle,
			title: m.plain_bold_bison_chat(),
			description: m.fresh_warm_beaver_drop()
		},
		{
			icon: ShieldAlert,
			title: m.firm_calm_gopher_audit(),
			description: m.keen_sharp_ferret_flag()
		}
	];

	const workflow = [
		{
			icon: Lock,
			title: m.crisp_tidy_wren_craft(),
			description: m.fresh_firm_marten_sign()
		},
		{
			icon: Link2,
			title: m.plain_brisk_robin_forward(),
			description: m.brave_keen_crane_separate()
		},
		{
			icon: Flame,
			title: m.left_cool_raven_zap(),
			description: m.steady_firm_kite_erase()
		}
	];

	const features = [
		{
			icon: ShieldCheck,
			title: m.tight_warm_badger_certify(),
			description: m.bright_ready_gecko_scope()
		},
		{
			icon: Inbox,
			title: m.calm_proud_ibis_list(),
			description: m.wide_firm_sparrow_accept()
		},
		{
			icon: Globe,
			title: m.kind_sharp_ibis_brand(),
			description: m.mild_crisp_deer_domain()
		},
		{
			icon: Code2,
			title: m.calm_tidy_otter_integrate(),
			description: m.plain_warm_ibex_connect()
		},
		{
			icon: BellRing,
			title: m.kind_sharp_owl_record(),
			description: m.bright_tidy_shark_close()
		},
		{
			icon: Clock,
			title: m.brisk_plain_duck_expire(),
			description: m.plain_ready_kite_limit()
		}
	];
</script>

<Page
	title={m.kind_firm_bear_share()}
	lead={m.proud_warm_seal_assist()}
	metaTitle={m.grand_keen_puma_support()}
	metaDescription={m.terse_bright_hawk_help()}
	metaKeywords={m.quick_tidy_owl_desk()}
	problems={{ title: m.clear_warm_otter_leak(), lead: m.ready_firm_fox_tools(), items: painPoints }}
	workflow={{ title: m.clear_tidy_hare_deliver(), lead: m.trim_keen_swift_ship(), steps: workflow }}
	features={{ title: m.stout_bold_heron_equip(), items: features }}
	closing={{ title: m.bold_firm_heron_solve(), lead: m.brisk_bright_finch_ship() }}
/>

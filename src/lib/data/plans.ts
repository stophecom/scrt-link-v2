import { Building, Building2, Factory, Plane, Rocket, Send } from '@lucide/svelte';

import { SecretType, TierOptions } from '#lib/data/enums.ts';
import { GB, MB } from '#lib/data/units.ts';
import { formatBytes } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';

import { expiresInOptions, expiresInOptionsExtended } from './secretSettings';

export type PlanContentItem = { label: string; tooltip?: string };

/** How many members (pending invites included) an organization on each plan may have.
 *  Larger teams go to Secret Enterprise. */
export const ORG_MEMBER_LIMITS: Partial<Record<TierOptions, number>> = {
	[TierOptions.SECRET_SERVICE]: 10,
	[TierOptions.TOP_SECRET_SERVICE]: 50
};

/** The member limit of an organization's plan, or null when the plan sets none
 *  (no business plan yet: it is checked again at checkout). */
export const getOrgMemberLimit = (tier?: TierOptions | null) =>
	(tier && ORG_MEMBER_LIMITS[tier]) || null;

// Defaults for visitors without account
const defaultLimits = {
	[SecretType.TEXT]: 150,
	[SecretType.FILE]: 1 * MB,
	[SecretType.REDIRECT]: false,
	[SecretType.SNAP]: false,
	[SecretType.NEOGRAM]: true,
	secretRequests: false,
	apiAccess: false,
	passwordAllowed: false,
	readReceiptsAllowed: false,
	expirationOptions: [] as number[],
	whiteLabel: false,
	maxViewLimit: 1,
	auditLogRetentionDays: 0
};

export const plans = () => [
	{
		name: TierOptions.CONFIDENTIAL,
		icon: Send,
		title: m.tasty_awake_cobra_belong(),
		contents: [
			{ label: m.stale_fine_turkey_praise(), tooltip: m.warm_light_eel_glow() },
			{
				label: m.new_still_dingo_create({ limit: formatBytes(10 * MB) }),
				tooltip: m.soft_jade_owl_hoot()
			},
			{ label: m.loose_chunky_duck_intend(), tooltip: m.calm_blue_crow_peek() },
			{ label: m.green_sour_mongoose_burn(), tooltip: m.quick_gold_fox_wink() },
			{ label: m.agent_smart_dragonfly_dream() }
		],
		limits: {
			[SecretType.TEXT]: 150,
			[SecretType.FILE]: 10 * MB,
			[SecretType.REDIRECT]: true,
			[SecretType.SNAP]: false,
			[SecretType.NEOGRAM]: true,
			secretRequests: false,
			apiAccess: false,
			passwordAllowed: false,
			readReceiptsAllowed: false,
			expirationOptions: [],
			whiteLabel: false,
			maxViewLimit: 1,
			auditLogRetentionDays: 0
		}
	},
	{
		name: TierOptions.SECRET,
		icon: Plane,
		subtitle: m.bold_quick_hawk_soar(),
		promotion: m.happy_witty_anteater_soar(),
		title: m.careful_inner_lynx_embrace(),
		contents: [
			{ label: m.long_tired_monkey_rest(), tooltip: m.swift_red_lynx_purr() },
			{ label: m.new_still_dingo_create({ limit: formatBytes(1 * GB) }) },
			{ label: m.kind_sharp_owl_record(), tooltip: m.pure_mint_ram_leap() },
			{ label: m.slimy_livid_pelican_gleam(), tooltip: m.fresh_kind_panda_glow() },
			{ label: m.active_mellow_swan_list({ amount: 7 }) },
			{ label: m.tired_new_mantis_buy() }
		],
		limits: {
			[SecretType.TEXT]: 100_000,
			[SecretType.FILE]: 1 * GB,
			[SecretType.REDIRECT]: true,
			[SecretType.SNAP]: true,
			[SecretType.NEOGRAM]: true,
			secretRequests: false,
			apiAccess: false,
			passwordAllowed: true,
			readReceiptsAllowed: true,
			expirationOptions: expiresInOptions,
			whiteLabel: false,
			maxViewLimit: 1000,
			auditLogRetentionDays: 0
		}
	},
	{
		name: TierOptions.TOP_SECRET,
		icon: Rocket,
		subtitle: m.sharp_keen_wolf_dash(),
		title: m.crisp_fluffy_toucan_vent(),
		contents: [
			{ label: m.calm_proud_ibis_list() },
			{ label: m.new_still_dingo_create({ limit: formatBytes(100 * GB) }) },
			{ label: m.active_mellow_swan_list({ amount: 30 }) },
			{ label: m.blue_jumpy_shell_climb(), tooltip: m.keen_rose_ant_zoom() },
			{ label: m.browser_extension_label(), tooltip: m.browser_extension_tooltip() },
			{ label: m.plan_cli_label(), tooltip: m.plan_cli_tooltip() },
			{ label: m.plan_mcp_label(), tooltip: m.plan_mcp_tooltip() },
			{ label: m.still_busy_starfish_dare() }
		],
		limits: {
			[SecretType.TEXT]: 100_000,
			[SecretType.FILE]: 100 * GB,
			[SecretType.REDIRECT]: true,
			[SecretType.SNAP]: true,
			[SecretType.NEOGRAM]: true,
			secretRequests: true,
			apiAccess: true,
			passwordAllowed: true,
			readReceiptsAllowed: true,
			expirationOptions: expiresInOptionsExtended,
			whiteLabel: false,
			maxViewLimit: 1000,
			auditLogRetentionDays: 0
		}
	},
	{
		name: TierOptions.SECRET_SERVICE,
		icon: Factory,
		isOrgPlan: true,
		subtitle: m.lean_slim_crow_lead(),
		title: m.bold_warm_falcon_soar(),
		contents: [
			{
				label: m.plan_members_up_to({ count: ORG_MEMBER_LIMITS[TierOptions.SECRET_SERVICE]! })
			},
			{ label: m.firm_bold_label_site(), tooltip: m.firm_bold_label_site_info() },
			{ label: m.aloof_zany_cheetah_greet() },
			{ label: m.lucky_plain_deer_race(), tooltip: m.lean_secret_team_note() },
			{ label: m.flat_warm_membership_roles() },
			{ label: m.open_bold_access_pair() },
			{ label: m.audit_plan_feature_service() },
			{ label: m.active_mellow_swan_list({ amount: 7 }) },
			{ label: m.tired_new_mantis_buy() }
		],
		limits: {
			[SecretType.TEXT]: 100_000,
			[SecretType.FILE]: 1 * GB,
			[SecretType.REDIRECT]: true,
			[SecretType.SNAP]: true,
			[SecretType.NEOGRAM]: true,
			secretRequests: false,
			apiAccess: false,
			passwordAllowed: true,
			readReceiptsAllowed: true,
			expirationOptions: expiresInOptions,
			whiteLabel: true,
			maxViewLimit: 1000,
			auditLogRetentionDays: 90
		}
	},
	{
		name: TierOptions.TOP_SECRET_SERVICE,
		icon: Building2,
		isOrgPlan: true,
		subtitle: m.bold_warm_hawk_step(),
		title: m.keen_bold_service_plus(),
		contents: [
			{
				label: m.plan_members_up_to({
					count: ORG_MEMBER_LIMITS[TierOptions.TOP_SECRET_SERVICE]!
				})
			},
			{ label: m.muddy_any_tapir_roar(), tooltip: m.keen_top_team_note() },
			{ label: m.few_away_tadpole_hope(), tooltip: m.plan_org_api_access_info() },
			{ label: m.active_mellow_swan_list({ amount: 30 }) },
			{ label: m.audit_plan_feature_top_service() },
			{ label: m.still_busy_starfish_dare() }
		],
		limits: {
			[SecretType.TEXT]: 100_000,
			[SecretType.FILE]: 100 * GB,
			[SecretType.REDIRECT]: true,
			[SecretType.SNAP]: true,
			[SecretType.NEOGRAM]: true,
			secretRequests: true,
			apiAccess: true,
			passwordAllowed: true,
			readReceiptsAllowed: true,
			expirationOptions: expiresInOptionsExtended,
			whiteLabel: true,
			maxViewLimit: 1000,
			auditLogRetentionDays: 365
		}
	},
	{
		name: 'Secret Enterprise',
		icon: Building,
		isOrgPlan: true,
		subtitle: m.pure_keen_fox_soar(),
		title: m.fine_warm_elk_trust(),
		contents: [
			{ label: m.plan_individual_hosting() },
			{
				label: m.plan_enterprise_members({
					count: ORG_MEMBER_LIMITS[TierOptions.TOP_SECRET_SERVICE]!
				})
			},
			{ label: m.plan_sso_feature() },
			{ label: m.bold_calm_ram_help() },
			{ label: m.bold_custom_sla_dpa() }
		]
	}
];

export const getPlanContents = (name?: string) => {
	const plan = plans().find((el) => el.name === name);

	if (!plan) {
		throw new Error(`No plan contents found with name: ${name} `);
	}
	return plan;
};

export const getUserPlanLimits = (tier?: TierOptions | null) => {
	let limits = defaultLimits;

	if (tier) {
		const plan = plans().find((el) => el.name === tier);

		if (plan?.limits) {
			limits = plan?.limits;
		}
	}
	return limits;
};

/**
 * Tiers vary along two independent axes: the personal feature level and
 * whether white-label ("service") is included. A plain rank can't merge them
 * (Secret Service has white-label but fewer features than Top Secret), so
 * tiers are combined per axis. The result grants everything either input does.
 */
const TIER_AXES: Record<TierOptions, { level: number; service: boolean }> = {
	[TierOptions.CONFIDENTIAL]: { level: 0, service: false },
	[TierOptions.SECRET]: { level: 1, service: false },
	[TierOptions.TOP_SECRET]: { level: 2, service: false },
	[TierOptions.SECRET_SERVICE]: { level: 1, service: true },
	[TierOptions.TOP_SECRET_SERVICE]: { level: 2, service: true }
};

/** The personal feature level a tier grants (0 = Confidential … 2 = Top Secret). */
export const tierLevel = (tier: TierOptions) => TIER_AXES[tier].level;

export const combineTiers = (a: TierOptions, b: TierOptions): TierOptions => {
	const level = Math.max(TIER_AXES[a].level, TIER_AXES[b].level);
	const service = TIER_AXES[a].service || TIER_AXES[b].service;
	const match = (Object.keys(TIER_AXES) as TierOptions[]).find(
		(tier) => TIER_AXES[tier].level === level && TIER_AXES[tier].service === service
	);
	// Every (level, service) pair maps to a tier except (0, true), which no input produces.
	return match ?? (service ? TierOptions.SECRET_SERVICE : TierOptions.CONFIDENTIAL);
};

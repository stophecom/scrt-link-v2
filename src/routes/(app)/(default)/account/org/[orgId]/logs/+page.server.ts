import { error, fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';

import { AuditAction } from '#lib/data/audit.ts';
import { DAY } from '#lib/data/units.ts';
import { redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import { eraseAuditIpData, recordAuditEvent, signedInAudit } from '#lib/server/audit.ts';
import {
	auditLogRetentionForTier,
	getAuditActors,
	getAuditLogAccess,
	getAuditSummary,
	listAuditEvents,
	parseAuditFilters
} from '#lib/server/audit-log.ts';
import { db } from '#lib/server/db/index.ts';
import { organization } from '#lib/server/db/schema.ts';
import { getMembersByOrganizationId } from '#lib/server/organization.ts';
import { getWhiteLabelSiteByOrgId } from '#lib/server/whiteLabelSite.ts';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, parent, url }) => {
	const user = locals.user;
	if (!user) return redirectLocalized(307, '/signup');

	const { org, isOrgOwner } = await parent();

	// Owners only: the log also records what admins do.
	if (!isOrgOwner) {
		return error(403, 'Only org owners can view the activity log.');
	}

	const retentionDays = auditLogRetentionForTier(org.subscriptionTier);
	const base = {
		pageTitle: m.audit_title(),
		retentionDays,
		ipLogging: org.auditIpLogging
	};

	// The plan has no audit log: the page shows what it would include.
	if (!retentionDays) {
		return { ...base, activity: null };
	}

	const { filters, period } = parseAuditFilters(url.searchParams, retentionDays);

	const retentionStart = new Date(Date.now() - retentionDays * DAY);
	const [page, summary, members, actors, whiteLabelSite] = await Promise.all([
		listAuditEvents(org.id, filters, { cursor: url.searchParams.get('cursor') }),
		getAuditSummary(org.id, filters.from),
		getMembersByOrganizationId(org.id),
		getAuditActors(org.id, retentionStart),
		getWhiteLabelSiteByOrgId(org.id)
	]);

	const activityByMember = new Map(summary.byMember.map((row) => [row.userId, row]));

	return {
		...base,
		activity: {
			period,
			filters: {
				category: filters.category ?? '',
				action: filters.action ?? '',
				actor: filters.actor ?? '',
				site: filters.site ?? ''
			},
			// Events record the site they happened on; the page names it.
			whiteLabelSite: whiteLabelSite
				? { id: whiteLabelSite.id, domain: whiteLabelSite.customDomain, name: whiteLabelSite.name }
				: null,
			actors,
			events: page.events,
			nextCursor: page.nextCursor,
			isFirstPage: !url.searchParams.get('cursor'),
			totals: summary.totals,
			members: members.map((member) => ({
				...member,
				secretsCreated: activityByMember.get(member.userId)?.secretsCreated ?? 0,
				requestsCreated: activityByMember.get(member.userId)?.requestsCreated ?? 0,
				lastActiveAt: activityByMember.get(member.userId)?.lastActiveAt ?? null
			}))
		}
	};
};

export const actions: Actions = {
	setIpLogging: async (event) => {
		const access = event.locals.user
			? await getAuditLogAccess(event.locals.user.id, event.params.orgId)
			: null;
		if (!access) {
			return fail(403, { error: 'Only org owners can change IP logging.' });
		}
		const { org } = access;

		const enabled = (await event.request.formData()).get('enabled') === 'true';
		if (enabled === org.auditIpLogging) return { ipLogging: enabled };

		const audit = signedInAudit(event);

		await db.transaction(async (tx) => {
			await tx
				.update(organization)
				.set({ auditIpLogging: enabled })
				.where(eq(organization.id, org.id));

			// Turning it off erases what was collected, not just future collection.
			if (!enabled) await eraseAuditIpData(org.id, tx);

			if (audit) {
				await recordAuditEvent(
					{
						organizationId: org.id,
						action: enabled
							? AuditAction.ORGANIZATION_IP_LOGGING_ENABLED
							: AuditAction.ORGANIZATION_IP_LOGGING_DISABLED,
						...audit,
						target: { type: 'organization', id: org.id, label: org.name }
					},
					tx
				);
			}
		});

		return { ipLogging: enabled };
	}
};

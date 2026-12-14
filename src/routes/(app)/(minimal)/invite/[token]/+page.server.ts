import { sha256Hash } from '@scrt-link/core';
import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';

import { AuditAction } from '#lib/data/audit.ts';
import { InviteStatus } from '#lib/data/enums.js';
import { redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import { auditRequestContext, tryRecordAuditEvent } from '#lib/server/audit.ts';
import * as auth from '#lib/server/auth.ts';
import { syncOrganizationMembers } from '#lib/server/crm.ts';
import { db } from '#lib/server/db/index.js';
import { invite, membership, organization } from '#lib/server/db/schema.js';
import { getOrgMemberUsage } from '#lib/server/organization.js';
import { createOrUpdateUser } from '#lib/server/user.js';

import type { Actions, RequestEvent } from './$types';

async function getValidInvite(token: string) {
	const otpTokenHash = await sha256Hash(token);
	const [existingInvite] = await db.select().from(invite).where(eq(invite.token, otpTokenHash));

	if (!existingInvite) {
		throw error(500, `No invitation found.`);
	}

	if (existingInvite.acceptedAt) {
		throw error(401, `Invitation has been accepted already.`);
	}

	if (existingInvite.expiresAt < new Date() || existingInvite.status !== InviteStatus.PENDING) {
		throw error(401, `Invitation expired. Request new one.`);
	}

	return existingInvite;
}

export const load = async (event) => {
	const otpToken = event.params.token;

	if (!otpToken) {
		throw error(500, `No token found.`);
	}

	const existingInvite = await getValidInvite(otpToken);

	let organizationName = '';
	if (existingInvite.organizationId) {
		const [organizationResult] = await db
			.select()
			.from(organization)
			.where(eq(organization.id, existingInvite.organizationId));

		organizationName = organizationResult?.name ?? '';
	}

	return {
		organizationName,
		email: existingInvite.email
	};
};

export const actions: Actions = {
	acceptInvitation: async (event: RequestEvent) => {
		const otpToken = event.params.token;

		if (!otpToken) {
			throw error(500, `No token found.`);
		}

		const existingInvite = await getValidInvite(otpToken);

		// Invites are only sent within the member limit, but the plan may have
		// changed since: joining must not take the organization over its limit.
		if (existingInvite.organizationId) {
			const { members, limit } = await getOrgMemberUsage(existingInvite.organizationId);
			if (limit !== null && members >= limit) {
				error(403, m.invite_org_full());
			}
		}

		let passwordHash: string | null | undefined;
		let mfaRequired = false;

		try {
			const result = await createOrUpdateUser({
				email: existingInvite.email,
				name: existingInvite.name,
				emailVerified: true,
				// Invited members are onboarded into an existing organization,
				// so they skip the welcome wizard.
				showWelcomeWizard: false
			});

			if (result.userId && existingInvite.organizationId) {
				await db.insert(membership).values({
					userId: result.userId,
					organizationId: existingInvite.organizationId,
					role: existingInvite.membershipRole
				});

				await tryRecordAuditEvent({
					organizationId: existingInvite.organizationId,
					action: AuditAction.MEMBER_JOINED,
					actor: { type: 'user', userId: result.userId, email: existingInvite.email },
					target: { type: 'member', id: result.userId, label: existingInvite.email },
					context: auditRequestContext(event),
					metadata: { role: existingInvite.membershipRole }
				});
				// Member counts changed for everyone; this includes the new member.
				await syncOrganizationMembers(existingInvite.organizationId);
			}

			await db.delete(invite).where(eq(invite.id, existingInvite.id));
			passwordHash = result.passwordHash;

			// An invite link signs in an existing account too: with two-factor
			// authentication on, it is the first factor only.
			({ mfaRequired } = await auth.createSession(event, result.userId, {
				next: passwordHash ? '/account/secrets' : '/set-password'
			}));
		} catch (e) {
			console.error(e);
			error(500, 'Failed to accept invitation.');
		}

		if (mfaRequired) return redirectLocalized(303, '/login/mfa');
		return redirectLocalized(303, passwordHash ? '/account/secrets' : '/set-password');
	}
};

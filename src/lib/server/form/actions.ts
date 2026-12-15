import { type Action, error, fail, isRedirect, type RequestEvent } from '@sveltejs/kit';
import { timingSafeEqual } from 'crypto';
import { and, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { message, setError, superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';

import {
	MAX_API_KEYS_PER_ORGANIZATION,
	MAX_API_KEYS_PER_USER,
	MAX_ORGANIZATIONS_PER_USER
} from '#lib/constants.ts';
import { scryptHash } from '#lib/crypto.ts';
import { ApiKeyScope, scopesForKeyOwner } from '#lib/data/api-keys.ts';
import { AuditAction } from '#lib/data/audit.ts';
import { InviteStatus, MembershipRole, ReadReceiptOptions, SecretType } from '#lib/data/enums.ts';
import { getUserPlanLimits } from '#lib/data/plans.ts';
import { getExpiresInOptions } from '#lib/data/secretSettings.ts';
import {
	addDomainToVercel,
	isReservedDomain,
	normalizeDomain,
	removeDomainFromVercelProject,
	validDomainRegex
} from '#lib/domains.ts';
import { formatDateTime, redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale, locales } from '#lib/paraglide/runtime.js';
import { exceededSecretOptionLimit, isSecretTypeAllowed } from '#lib/secret-policy.ts';
import * as auth from '#lib/server/auth.ts';
import { getPostgresErrorCode, PG_UNIQUE_VIOLATION } from '#lib/server/db/errors.ts';
import { db } from '#lib/server/db/index.ts';
import {
	apiKey,
	invite,
	membership,
	organization,
	secretRequest,
	user as userSchema,
	userEncryptionKey,
	userSettings,
	whiteLabelSite
} from '#lib/server/db/schema.ts';
import { postLoginPath } from '#lib/server/login-return.ts';
import type { LocalizedWhiteLabelMessage, Theme } from '#lib/types.ts';
import { dropUndefinedValuesFromObject } from '#lib/utils.ts';
import {
	apiKeyFormSchema,
	changeEmailConfirmFormSchema,
	changeEmailRequestFormSchema,
	deleteOrganizationSchema,
	emailFormSchema,
	emailVerificationCodeFormSchema,
	encryptionSetupFormSchema,
	inviteOrganizationMemberFormSchema,
	manageOrganizationMemberFormSchema,
	marketingFormSchema,
	organizationFormSchema,
	passwordChangeWithEncryptionFormSchema,
	passwordFormSchema,
	PERSONAL_API_KEY_OWNER,
	recoverySetupFormSchema,
	recoveryVerifyFormSchema,
	resetEncryptionSchema,
	revokeApiKeyFormSchema,
	secretFormSchema,
	secretRequestFormSchema,
	secretResponseFormSchema,
	settingsFormSchema,
	signInFormSchema,
	themeFormSchema,
	updateBillingOwnerSchema,
	userFormSchema,
	welcomeUserFormSchema,
	whiteLabelDomainSchema,
	whiteLabelMetaSchema,
	whiteLabelSiteSchema
} from '#lib/validators/formSchemas.ts';

import {
	countUsableOrganizationApiKeys,
	countUsablePersonalApiKeys,
	createApiKey
} from '../api-keys';
import {
	type AuditEventInput,
	auditRequestContext,
	resolveAuditOrganizationId,
	signedInAudit,
	tryRecordAuditEvent
} from '../audit';
import {
	consumeVerificationCookie,
	deleteEmailVerificationCookie,
	deleteNeedsRecoveryCookie,
	hasNeedsRecoveryCookie,
	PASSWORD_VERIFIED_COOKIE,
	RECOVERY_VERIFIED_COOKIE,
	setEmailVerificationCookie,
	setNeedsRecoveryCookie,
	setSignupTrackingCookie,
	setVerificationCookie
} from '../cookies';
import {
	deleteContact,
	syncContact,
	syncContactOnMilestone,
	syncContacts,
	syncOrganizationMembers,
	syncWhiteLabelContacts
} from '../crm';
import {
	checkEmailVerificationCode,
	createEmailVerificationRequest,
	createEmailVerificationRequestAndRedirect,
	deleteEmailVerificationRequests
} from '../email-verification';
import {
	getOrganizationById,
	getOrganizationsByUserId,
	getOrgMemberUsage,
	inviteUserToOrganization,
	isUserOrgOwnerOrAdmin
} from '../organization';
import { isAssetKeyAllowed } from '../public-files';
import { isRateLimited, rateLimitErrorMessage } from '../rate-limit';
import {
	getSecretRequestByHash,
	saveSecretRequest,
	submitSecretResponse
} from '../secret-requests';
import { saveSecret } from '../secrets';
import { deleteSignupAttributionCookie, getSignupAttribution } from '../signup-attribution';
import stripeInstance from '../stripe';
import { cancelSubscription, getActiveSubscription } from '../stripe';
import { sendSecretRequestResponseReceiptEmail } from '../transactional-email';
import {
	checkIfUserExists,
	checkIsEmailVerified,
	createOrUpdateUser,
	getUserByEmail,
	getUserEncryptionKeyStore,
	verifyUserPassword,
	welcomeNewUser
} from '../user';
import {
	getWhiteLabelSiteByHost,
	getWhiteLabelSiteByOrgId,
	getWhiteLabelSiteByUserId,
	getWhiteLabelSiteOwnerTier,
	isUserAllowedOnWhiteLabelSite
} from '../whiteLabelSite';

type AdminAuditInput = Omit<AuditEventInput, 'actor' | 'context'>;

/** Records an action a signed-in owner/admin took in an organization (best effort). */
const recordAdminEvent = (event: RequestEvent, input: AdminAuditInput) => {
	const audit = signedInAudit(event);
	return audit ? tryRecordAuditEvent({ ...input, ...audit }) : Promise.resolve();
};

const getUserEmail = async (userId: string) =>
	(
		await db.select({ email: userSchema.email }).from(userSchema).where(eq(userSchema.id, userId))
	)[0]?.email ?? null;

export const postSecret: Action = async (event) => {
	const form = await superValidate(event.request, zod4(secretFormSchema()));

	if (await isRateLimited(event)) return message(form, rateLimitErrorMessage(), { status: 429 });

	if (!form.valid) {
		return fail(400, { form });
	}

	const user = event.locals.user;
	const whiteLabelSite = event.locals.whiteLabelSite;
	const whiteLabelSiteId = whiteLabelSite?.id;

	// Private white-label sites: only their own people create secrets. The home
	// page sends anonymous visitors to /login in its `load`, but a POST runs this
	// action first. (The white-label guard has already dropped sessions that don't
	// belong to the site, so any `user` here is the owner or an org member.)
	if (whiteLabelSite?.private && !user) {
		return message(
			form,
			{
				status: 'error',
				title: m.busy_even_hawk_inspire(),
				description: m.stock_neat_carp_pout()
			},
			{ status: 403 }
		);
	}

	// Mirror what the create-secret UI offers. On a white-label site that is the
	// tenant's enabled types, under the owner's plan for members and the default
	// limits for anonymous visitors; on the main app, the visitor's own plan.
	const typeLimits = whiteLabelSite
		? getUserPlanLimits(user ? await getWhiteLabelSiteOwnerTier(whiteLabelSite) : null)
		: getUserPlanLimits(event.locals.effectiveTier);

	if (
		!isSecretTypeAllowed({
			secretType: form.data.secretType ?? SecretType.TEXT,
			limits: typeLimits,
			enabledSecretTypes: whiteLabelSite?.enabledSecretTypes
		})
	) {
		return message(form, { status: 'error', title: m.busy_even_hawk_inspire() }, { status: 403 });
	}

	// The form only offers what the plan includes, but nothing stops a crafted POST.
	if (exceededSecretOptionLimit(typeLimits, form.data)) {
		return message(form, { status: 'error', title: m.busy_even_hawk_inspire() }, { status: 403 });
	}

	try {
		const organizationId = await resolveAuditOrganizationId({
			userId: user?.id,
			personalTier: user?.subscriptionTier,
			whiteLabelSite
		});

		const { receiptId, expiresIn, expiresAt } = await saveSecret({
			userId: user?.id,
			secretRequest: form.data,
			secretType: form.data.secretType,
			whiteLabelSiteId,
			audit: {
				organizationId,
				actor: user ? { type: 'user', userId: user.id, email: user.email } : { type: 'anonymous' },
				context: auditRequestContext(event),
				source: 'web'
			}
		});

		const expirationPeriod =
			getExpiresInOptions().find((item) => item.value === expiresIn)?.label || '';
		const expirationDate = formatDateTime(new Date(expiresAt));

		const expirationMessage = m.real_actual_cockroach_type({
			time: `${expirationPeriod}: ${expirationDate}`
		});

		const readReceiptMessage = m.deft_lucky_quail_pause({ receiptId });

		await syncContactOnMilestone(user?.id);

		return message(form, {
			status: 'success',
			description: [expirationMessage, ...(user ? [readReceiptMessage] : [])].join('\n\n')
		});
	} catch (e) {
		console.error(e);
		error(500, `Couldn't save secret.`);
	}
};

export const saveTheme: Action = async (event) => {
	const form = await superValidate(event.request, zod4(themeFormSchema()));
	if (!form.valid) {
		return fail(400, { form });
	}

	const user = event.locals.user;

	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	const { themeOption } = form.data;

	await db
		.update(userSchema)
		.set({
			// Merge so we don't clobber other preference keys (e.g. showWelcomeWizard).
			preferences: { ...user.preferences, themeColor: themeOption }
		})

		.where(eq(userSchema.id, user.id));

	return { form };
};

// Consumed the first time the account page renders the welcome wizard ("show once").
export const dismissWelcomeWizard: Action = async (event) => {
	const user = event.locals.user;

	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	await db
		.update(userSchema)
		.set({
			preferences: { ...user.preferences, showWelcomeWizard: false },
			// Its first step asks for marketing consent: don't ask again in the prompt.
			marketingPromptedAt: user.marketingPromptedAt ?? new Date()
		})
		.where(eq(userSchema.id, user.id));

	return { success: true };
};

export const saveSettings: Action = async (event) => {
	const form = await superValidate(event.request, zod4(settingsFormSchema()));

	const user = event.locals.user;

	const { email, ntfyEndpoint, readReceiptOption } = form.data;

	if (!form.valid) {
		return fail(400, { form });
	}

	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	if (
		readReceiptOption !== ReadReceiptOptions.NONE &&
		!getUserPlanLimits(event.locals.effectiveTier).readReceiptsAllowed
	) {
		return message(form, { status: 'error', title: m.busy_even_hawk_inspire() }, { status: 403 });
	}

	await db
		.insert(userSettings)
		.values({
			userId: user.id,
			email,
			ntfyEndpoint,
			readReceipt: readReceiptOption
		})
		.onConflictDoUpdate({
			target: userSettings.userId,
			set: { email, ntfyEndpoint, readReceipt: readReceiptOption }
		});

	return message(form, {
		status: 'success',
		title: m.many_seemly_gorilla_jolt()
	});
};

export const saveUser: Action = async (event) => {
	const form = await superValidate(event.request, zod4(userFormSchema()));

	const { name } = form.data;

	const user = event.locals.user;

	if (!form.valid) {
		return fail(400, { form });
	}

	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	await db
		.update(userSchema)
		.set({
			name
		})
		.where(eq(userSchema.id, user.id));

	await syncContact(user.id);

	return message(form, {
		status: 'success',
		title: m.brief_wide_macaw_learn()
	});
};

// The changed-at timestamp records when consent was given or withdrawn. Every answer
// also counts as having been asked, so the in-app prompt won't ask again.
const marketingOptInChange = (user: NonNullable<App.Locals['user']>, marketingOptIn: boolean) => {
	const now = new Date();
	return marketingOptIn === user.marketingOptIn
		? { marketingPromptedAt: now }
		: { marketingOptIn, marketingOptInChangedAt: now, marketingPromptedAt: now };
};

// Welcome wizard, step 1: name and marketing consent.
export const saveWelcomeProfile: Action = async (event) => {
	const form = await superValidate(event.request, zod4(welcomeUserFormSchema()));
	const user = event.locals.user;

	if (!form.valid) {
		return fail(400, { form });
	}

	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	const { name, marketingOptIn } = form.data;

	const change = marketingOptInChange(user, marketingOptIn);
	await db
		.update(userSchema)
		.set({ name, ...change })
		.where(eq(userSchema.id, user.id));

	await syncContact(user.id, { resubscribe: 'marketingOptIn' in change && change.marketingOptIn });

	return message(form, {
		status: 'success',
		title: m.brief_wide_macaw_learn()
	});
};

export const setMarketingOptIn: Action = async (event) => {
	const form = await superValidate(event.request, zod4(marketingFormSchema()));
	const user = event.locals.user;

	if (!form.valid) {
		return fail(400, { form });
	}

	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	const change = marketingOptInChange(user, form.data.marketingOptIn);
	await db.update(userSchema).set(change).where(eq(userSchema.id, user.id));
	if ('marketingOptIn' in change) {
		// Opting in again lifts an unsubscribe made from an email.
		await syncContact(user.id, { resubscribe: change.marketingOptIn });
	}

	return message(form, {
		status: 'success',
		title: form.data.marketingOptIn ? m.marketing_opt_in_on() : m.marketing_opt_in_off()
	});
};

// In-app newsletter prompt, shown once to users never asked (see the account layout).
// `marketingOptIn` is "true" or "false"; without it (dialog closed) only "asked" is recorded.
export const answerMarketingPrompt: Action = async (event) => {
	const user = event.locals.user;
	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	const answer = (await event.request.formData()).get('marketingOptIn');
	const change =
		answer === 'true' || answer === 'false'
			? marketingOptInChange(user, answer === 'true')
			: { marketingPromptedAt: new Date() };

	await db.update(userSchema).set(change).where(eq(userSchema.id, user.id));
	if ('marketingOptIn' in change) {
		// Opting in again lifts an unsubscribe made from an email.
		await syncContact(user.id, { resubscribe: change.marketingOptIn });
	}

	return { marketingOptIn: answer === 'true' };
};

export const createOrganization: Action = async (event) => {
	const form = await superValidate(event.request, zod4(organizationFormSchema()));

	const { name } = form.data;

	const user = event.locals.user;

	if (!form.valid) {
		return fail(400, { form });
	}

	if (!user) {
		return redirectLocalized(307, '/signup');
	}
	const userOrganizations = await getOrganizationsByUserId(user.id);

	// Too many organizations
	if (userOrganizations.length >= MAX_ORGANIZATIONS_PER_USER) {
		return message(
			form,
			{
				status: 'error',
				title: m.plane_solid_shrike_coax(),
				description: m.merry_suave_bullock_race({ amount: MAX_ORGANIZATIONS_PER_USER })
			},
			{
				status: 401
			}
		);
	}

	const [organizationResult] = await db
		.insert(organization)
		.values({
			createdBy: user.id,
			name
		})
		.returning();

	// Add creator as owner
	await db.insert(membership).values({
		userId: user.id,
		organizationId: organizationResult.id,
		role: MembershipRole.OWNER
	});

	await recordAdminEvent(event, {
		organizationId: organizationResult.id,
		action: AuditAction.ORGANIZATION_CREATED,
		target: { type: 'organization', id: organizationResult.id, label: name }
	});

	await syncContact(user.id);

	return message(form, {
		status: 'success',
		title: m.upper_wise_dove_propel()
	});
};

export const editOrganization: Action = async (event) => {
	const form = await superValidate(event.request, zod4(organizationFormSchema()));

	const { name, organizationId } = form.data;

	const user = event.locals.user;

	if (!form.valid) {
		return fail(400, { form });
	}

	if (!user) {
		return redirectLocalized(307, '/signup');
	}
	const userOrganizations = await getOrganizationsByUserId(user.id);

	const isOwner = userOrganizations.some(
		(item) =>
			item.id === organizationId &&
			(item.role === MembershipRole.OWNER || item.role === MembershipRole.ADMIN)
	);

	if (!organizationId || !isOwner) {
		return message(
			form,
			{
				status: 'error',
				title: m.east_ago_hedgehog_pause()
			},
			{
				status: 401
			}
		);
	}

	const [updatedOrg] = await db
		.update(organization)
		.set({ name })
		.where(eq(organization.id, organizationId))
		.returning();

	if (updatedOrg?.stripeCustomerId) {
		await stripeInstance.customers.update(updatedOrg.stripeCustomerId, { name });
	}

	await recordAdminEvent(event, {
		organizationId,
		action: AuditAction.ORGANIZATION_UPDATED,
		target: { type: 'organization', id: organizationId, label: name },
		metadata: { name }
	});

	await syncOrganizationMembers(organizationId);

	return message(form, {
		status: 'success',
		title: m.wild_born_blackbird_peel()
	});
};

export const addMemberToOrganization: Action = async (event) => {
	const form = await superValidate(event.request, zod4(inviteOrganizationMemberFormSchema()));

	const { email, organizationId, role, name } = form.data;

	const user = event.locals.user;

	if (!form.valid) {
		return fail(400, { form });
	}

	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	// Make sure user is owner or admin of the organization
	const userOrganizations = await getOrganizationsByUserId(user.id);
	const userOrganization = userOrganizations.find(
		(item) =>
			item.id === organizationId &&
			(item.role === MembershipRole.OWNER || item.role === MembershipRole.ADMIN)
	);

	if (!organizationId || !userOrganization) {
		return message(
			form,
			{
				status: 'error',
				title: 'Not allowed.'
			},
			{
				status: 401
			}
		);
	}

	// Admins cannot invite new Owners
	if (userOrganization.role === MembershipRole.ADMIN && role === MembershipRole.OWNER) {
		return message(form, { status: 'error', title: 'Not allowed.' }, { status: 403 });
	}

	// Handle existing member
	const existingUser = await getUserByEmail(email);
	if (existingUser) {
		const existingMember = await db.query.membership.findFirst({
			where: (fields, { eq, and }) =>
				and(eq(fields.userId, existingUser.id), eq(fields.organizationId, organizationId))
		});

		if (existingMember) {
			return message(
				form,
				{
					status: 'error',
					title: m.lost_stock_warthog_care(),
					description: m.white_odd_osprey_adapt()
				},
				{
					status: 401
				}
			);
		}
	}

	// Handle existing invitation
	const [existingInvite] = await db
		.select()
		.from(invite)
		.where(and(eq(invite.organizationId, organizationId), eq(invite.email, email)))
		.limit(1);

	if (existingInvite) {
		if (existingInvite.expiresAt < new Date() || existingInvite.status !== InviteStatus.PENDING) {
			// Invite has expired. We delete it.
			await db.delete(invite).where(eq(invite.id, existingInvite.id));
		} else {
			return message(
				form,
				{
					status: 'error',
					title: m.lost_stock_warthog_care(),
					description: m.tidy_this_fly_aid()
				},
				{
					status: 401
				}
			);
		}
	}

	// The plan's member limit counts members and pending invites.
	const { total, limit } = await getOrgMemberUsage(organizationId);
	if (limit !== null && total >= limit) {
		return message(
			form,
			{
				status: 'error',
				title: m.org_member_limit_title(),
				description: m.org_member_limit_description({ limit })
			},
			{ status: 403 }
		);
	}

	// Send invite
	await inviteUserToOrganization({
		userId: user.id,
		email,
		name,
		membershipRole: role,
		organizationId
	});

	await recordAdminEvent(event, {
		organizationId,
		action: AuditAction.INVITE_CREATED,
		target: { type: 'invite', label: email },
		metadata: { role }
	});

	return message(form, {
		status: 'success',
		title: m.weak_stock_elephant_build(),
		description: m.maroon_light_tern_treat()
	});
};

export const manageOrganizationMember: Action = async (event) => {
	const form = await superValidate(event.request, zod4(manageOrganizationMemberFormSchema()));

	const { organizationId, userId, inviteId, role } = form.data;
	const user = event.locals.user;

	if (!form.valid) {
		return fail(400, { form });
	}

	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	// Make sure user is owner or admin of the organization
	const userOrganizations = await getOrganizationsByUserId(user.id);
	const userOrganization = userOrganizations.find((item) => item.id === organizationId);
	const isOwner =
		userOrganization?.role === MembershipRole.OWNER ||
		userOrganization?.role === MembershipRole.ADMIN;

	if (!organizationId || !userOrganization || !isOwner || !role) {
		return message(form, { status: 'error', title: 'Not allowed.' }, { status: 401 });
	}

	// Admins cannot escalate anyone (including themselves) to Owner.
	if (userOrganization.role === MembershipRole.ADMIN && role === MembershipRole.OWNER) {
		return message(form, { status: 'error', title: m.east_ago_hedgehog_pause() }, { status: 403 });
	}

	// Admins cannot downgrade themselves to Member.
	if (
		userOrganization.role === MembershipRole.ADMIN &&
		userId === user.id &&
		role === MembershipRole.MEMBER
	) {
		return message(form, { status: 'error', title: m.east_ago_hedgehog_pause() }, { status: 403 });
	}

	if (userId) {
		// Fetch the target's current role and org billing owner in parallel.
		const [[targetMembership], orgRow] = await Promise.all([
			db
				.select({ role: membership.role })
				.from(membership)
				.where(and(eq(membership.userId, userId), eq(membership.organizationId, organizationId))),
			db.query.organization.findFirst({
				columns: { billingOwnerId: true, stripeCustomerId: true },
				where: (fields, { eq }) => eq(fields.id, organizationId)
			})
		]);

		// Admins cannot change the role of an existing Owner (no demotion either).
		if (
			userOrganization.role === MembershipRole.ADMIN &&
			targetMembership?.role === MembershipRole.OWNER
		) {
			return message(
				form,
				{ status: 'error', title: m.east_ago_hedgehog_pause() },
				{ status: 403 }
			);
		}

		const isBillingOwner = orgRow?.billingOwnerId === userId;
		const isDemotedFromOwner =
			targetMembership?.role === MembershipRole.OWNER && role !== MembershipRole.OWNER;

		if (role !== MembershipRole.OWNER) {
			const owners = await db.query.membership.findMany({
				where: (fields, { eq, and }) =>
					and(eq(fields.organizationId, organizationId), eq(fields.role, MembershipRole.OWNER))
			});

			if (owners.length <= 1 && owners[0].userId === userId) {
				return message(
					form,
					{
						status: 'error',
						title: m.east_major_millipede_support(),
						description: m.front_chunky_shad_zip()
					},
					{ status: 400 }
				);
			}
		}

		const result = await db
			.update(membership)
			.set({ role })
			.where(and(eq(membership.userId, userId), eq(membership.organizationId, organizationId)))
			.returning();

		if (!result.length) {
			return message(form, { status: 'error', title: `Member doesn't exist.` }, { status: 401 });
		}

		if (targetMembership?.role !== role) {
			await recordAdminEvent(event, {
				organizationId,
				action: AuditAction.MEMBER_ROLE_CHANGED,
				target: { type: 'member', id: userId, label: await getUserEmail(userId) },
				metadata: { from: targetMembership?.role ?? null, to: role }
			});
		}

		// Auto-reassign billing contact when the billing owner is demoted from OWNER.
		if (isBillingOwner && isDemotedFromOwner) {
			// Self-demotion: pick first other available owner; otherwise fall back to acting user.
			let newBillingOwnerId: string;
			if (user.id === userId) {
				const otherOwner = await db.query.membership.findFirst({
					where: (fields, { eq, and, ne }) =>
						and(
							eq(fields.organizationId, organizationId),
							eq(fields.role, MembershipRole.OWNER),
							ne(fields.userId, userId)
						)
				});
				newBillingOwnerId = otherOwner?.userId ?? user.id;
			} else {
				newBillingOwnerId = user.id;
			}

			const [newBillingOwner] = await db
				.select({ email: userSchema.email })
				.from(userSchema)
				.where(eq(userSchema.id, newBillingOwnerId));

			await db
				.update(organization)
				.set({ billingOwnerId: newBillingOwnerId })
				.where(eq(organization.id, organizationId));

			if (orgRow?.stripeCustomerId && newBillingOwner?.email) {
				await stripeInstance.customers.update(orgRow.stripeCustomerId, {
					email: newBillingOwner.email
				});
			}

			await recordAdminEvent(event, {
				organizationId,
				action: AuditAction.ORGANIZATION_BILLING_CONTACT_CHANGED,
				target: { type: 'member', id: newBillingOwnerId, label: newBillingOwner?.email ?? null },
				metadata: { automatic: true }
			});
		}

		if (targetMembership?.role !== role) await syncContact(userId);

		return message(form, {
			status: 'success',
			title: m.just_plane_puffin_explore(),
			description: m.bald_great_flea_splash()
		});
	}

	if (inviteId) {
		const result = await db
			.update(invite)
			.set({ membershipRole: role })
			.where(and(eq(invite.id, inviteId), eq(invite.organizationId, organizationId)))
			.returning();

		if (!result.length) {
			return message(
				form,
				{ status: 'error', title: m.main_orange_okapi_cuddle() },
				{ status: 401 }
			);
		}

		await recordAdminEvent(event, {
			organizationId,
			action: AuditAction.INVITE_UPDATED,
			target: { type: 'invite', id: inviteId, label: result[0].email },
			metadata: { to: role }
		});

		return message(form, {
			status: 'success',
			title: m.just_plane_puffin_explore(),
			description: m.mild_orange_racoon_lend()
		});
	}

	return message(form, { status: 'error', title: m.free_smug_hound_boil() }, { status: 400 });
};

export const removeOrganizationMember: Action = async (event) => {
	const form = await superValidate(event.request, zod4(manageOrganizationMemberFormSchema()));

	const { organizationId, inviteId, userId } = form.data;
	const user = event.locals.user;

	if (!form.valid) {
		return fail(400, { form });
	}

	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	// Make sure user is owner/admin of the organization, OR they are removing themselves
	const userOrganizations = await getOrganizationsByUserId(user.id);
	const userOrganization = userOrganizations.find((item) => item.id === organizationId);

	const isOwner =
		userOrganization?.role === MembershipRole.OWNER ||
		userOrganization?.role === MembershipRole.ADMIN;
	const isSelf = userId === user.id;

	if (!organizationId || !userOrganization || (!isOwner && !isSelf)) {
		return message(
			form,
			{
				status: 'error',
				title: m.east_ago_hedgehog_pause()
			},
			{
				status: 401
			}
		);
	}

	if (inviteId) {
		// Revoking an invite is an owner/admin action (the `isSelf` escape hatch
		// above only covers leaving), and only for this organization's invites.
		if (!isOwner) {
			return message(
				form,
				{ status: 'error', title: m.east_ago_hedgehog_pause() },
				{ status: 403 }
			);
		}

		const result = await db
			.delete(invite)
			.where(and(eq(invite.id, inviteId), eq(invite.organizationId, organizationId)))
			.returning();

		if (!result.length) {
			return message(
				form,
				{
					status: 'error',
					title: m.sunny_minor_platypus_ascend(),
					description: m.gross_weary_rook_stir()
				},
				{
					status: 401
				}
			);
		}

		await recordAdminEvent(event, {
			organizationId,
			action: AuditAction.INVITE_REVOKED,
			target: { type: 'invite', id: inviteId, label: result[0].email }
		});

		return message(form, {
			status: 'success',
			title: m.red_loved_grebe_startle(),
			description: m.new_grand_hyena_evoke()
		});
	}

	if (userId) {
		// Fetch the target's current role before removing.
		const [targetMembership] = await db
			.select({ role: membership.role })
			.from(membership)
			.where(and(eq(membership.userId, userId), eq(membership.organizationId, organizationId)));

		// Only Owners can remove other Owners.
		if (
			targetMembership?.role === MembershipRole.OWNER &&
			userOrganization?.role !== MembershipRole.OWNER
		) {
			return message(
				form,
				{ status: 'error', title: m.east_ago_hedgehog_pause() },
				{ status: 403 }
			);
		}

		// Last-owner guard: applies whenever an Owner is being removed (self or by another Owner).
		if (targetMembership?.role === MembershipRole.OWNER) {
			const owners = await db.query.membership.findMany({
				where: (fields, { eq, and }) =>
					and(eq(fields.organizationId, organizationId), eq(fields.role, MembershipRole.OWNER))
			});

			if (owners.length <= 1) {
				return message(
					form,
					{
						status: 'error',
						title: m.cuddly_wide_tiger_yell(),
						description: m.patchy_equal_myna_affirm()
					},
					{ status: 400 }
				);
			}
		}

		const removedEmail = await getUserEmail(userId);
		const result = await db
			.delete(membership)
			.where(and(eq(membership.userId, userId), eq(membership.organizationId, organizationId)))
			.returning();

		if (!result.length) {
			return message(
				form,
				{
					status: 'error',
					title: m.broad_tasty_fox_slide(),
					description: m.this_home_stingray_yell()
				},
				{
					status: 401
				}
			);
		}

		await recordAdminEvent(event, {
			organizationId,
			action: AuditAction.MEMBER_REMOVED,
			target: { type: 'member', id: userId, label: removedEmail },
			metadata: { role: targetMembership?.role ?? null, left: isSelf }
		});

		// The removed user loses the organization; the rest have one member less.
		await syncContact(userId);
		await syncOrganizationMembers(organizationId);

		return message(form, {
			status: 'success',
			title: m.salty_tense_pug_roam(),
			description: m.least_maroon_stork_slide()
		});
	}

	return message(form, { status: 'error', title: m.free_smug_hound_boil() }, { status: 400 });
};

export const deleteOrganization: Action = async (event) => {
	const form = await superValidate(event.request, zod4(deleteOrganizationSchema()));
	const user = event.locals.user;

	if (!form.valid) return fail(400, { form });
	if (!user) return redirectLocalized(307, '/signup');

	const { organizationId } = form.data;

	// Only owners may delete the organization.
	const [memberRow] = await db
		.select({ role: membership.role })
		.from(membership)
		.where(and(eq(membership.userId, user.id), eq(membership.organizationId, organizationId)));

	if (memberRow?.role !== MembershipRole.OWNER) {
		return message(form, { status: 'error', title: m.east_ago_hedgehog_pause() }, { status: 403 });
	}

	const [orgRow] = await db
		.select({ stripeCustomerId: organization.stripeCustomerId })
		.from(organization)
		.where(eq(organization.id, organizationId));

	// Cancel active subscription before deleting.
	if (orgRow?.stripeCustomerId) {
		const subscription = await getActiveSubscription(orgRow.stripeCustomerId);
		if (subscription?.id) {
			await cancelSubscription(subscription.id);
		}
	}

	const members = await db
		.select({ userId: membership.userId })
		.from(membership)
		.where(eq(membership.organizationId, organizationId));

	await db.delete(organization).where(eq(organization.id, organizationId));

	await syncContacts(members.map((member) => member.userId));

	return redirectLocalized(303, '/account/organization');
};

export const updateOrganizationBillingOwner: Action = async (event) => {
	const form = await superValidate(event.request, zod4(updateBillingOwnerSchema()));
	const user = event.locals.user;

	if (!form.valid) return fail(400, { form });
	if (!user) return redirectLocalized(307, '/signup');

	const { organizationId, billingOwnerId: newBillingOwnerId } = form.data;

	// Only org owners may change the billing contact.
	const [memberRow] = await db
		.select({ role: membership.role })
		.from(membership)
		.where(and(eq(membership.userId, user.id), eq(membership.organizationId, organizationId)));

	if (memberRow?.role !== MembershipRole.OWNER) {
		return message(form, { status: 'error', title: m.east_ago_hedgehog_pause() }, { status: 403 });
	}

	// The new billing owner must be an OWNER of the org.
	const [[targetRow], [org]] = await Promise.all([
		db
			.select({ userId: membership.userId, role: membership.role, email: userSchema.email })
			.from(membership)
			.innerJoin(userSchema, eq(userSchema.id, membership.userId))
			.where(
				and(eq(membership.userId, newBillingOwnerId), eq(membership.organizationId, organizationId))
			),
		db
			.select({ stripeCustomerId: organization.stripeCustomerId })
			.from(organization)
			.where(eq(organization.id, organizationId))
	]);

	if (!targetRow) {
		return message(form, { status: 'error', title: m.this_home_stingray_yell() }, { status: 400 });
	}

	if (targetRow.role !== MembershipRole.OWNER) {
		return message(
			form,
			{ status: 'error', title: m.lean_bright_billing_owner_warn() },
			{ status: 400 }
		);
	}

	await db
		.update(organization)
		.set({ billingOwnerId: newBillingOwnerId })
		.where(eq(organization.id, organizationId));

	// Keep Stripe customer email in sync so invoices go to the new billing contact.
	if (org?.stripeCustomerId) {
		await stripeInstance.customers.update(org.stripeCustomerId, { email: targetRow.email });
	}

	await recordAdminEvent(event, {
		organizationId,
		action: AuditAction.ORGANIZATION_BILLING_CONTACT_CHANGED,
		target: { type: 'member', id: newBillingOwnerId, label: targetRow.email }
	});

	return message(form, { status: 'success', title: m.wild_born_blackbird_peel() });
};

// White-label instances are invitation-only: there is no self-registration and
// no public sign-in for people outside the owning user/organization. The UI hides
// the signup form, but the actions below must enforce it server-side too —
// otherwise a direct POST to `?/signupWithEmail` creates an account on the
// branded origin.
const whiteLabelAccessDeniedMessage = () => ({
	status: 'error' as const,
	title: m.busy_even_hawk_inspire(),
	description: m.stock_neat_carp_pout()
});

// True when `email` belongs to an existing user who is allowed on the current
// white-label site. Unknown addresses are rejected: accounts are created by
// invitation, never by an email flow on a branded host.
const isEmailAllowedOnWhiteLabelSite = async (event: Parameters<Action>[0], email: string) => {
	const [existingUser] = await db
		.select({ id: userSchema.id })
		.from(userSchema)
		.where(eq(userSchema.email, email))
		.limit(1);

	if (!existingUser) {
		return false;
	}

	return isUserAllowedOnWhiteLabelSite(event.locals.whiteLabelSite, existingUser.id);
};

export const loginWithEmail: Action = async (event) => {
	const form = await superValidate(event.request, zod4(emailFormSchema()));

	if (await isRateLimited(event)) return message(form, rateLimitErrorMessage(), { status: 429 });

	const { email } = form.data;

	if (!form.valid) {
		return fail(400, { form });
	}

	const [result] = await db.select().from(userSchema).where(eq(userSchema.email, email)).limit(1);
	if (!result) {
		setError(form, 'email', m.funny_mushy_coyote_inspire());
		return { form };
	}

	// Restrict login to white-label. This runs before any verification email is sent,
	// so an outsider can't use the branded instance to start a login flow at all.
	if (
		event.locals.whiteLabelSite &&
		!(await isUserAllowedOnWhiteLabelSite(event.locals.whiteLabelSite, result.id))
	) {
		return message(form, whiteLabelAccessDeniedMessage(), { status: 403 });
	}

	// If user doesn't have a password (e.g. from old version of scrt.link) or email is not verified.
	if (!result.passwordHash || !result.emailVerified) {
		// User needs to verify his/her email
		await createEmailVerificationRequestAndRedirect(event, email);
	}

	setEmailVerificationCookie(event, email);

	return redirectLocalized(303, '/login/password');
};

export const loginWithPassword: Action = async (event) => {
	const form = await superValidate(event.request, zod4(signInFormSchema()));

	if (await isRateLimited(event)) return message(form, rateLimitErrorMessage(), { status: 429 });

	// `password` carries the client-derived auth verifier (not the plaintext).
	// `legacyPassword` is only sent by un-migrated accounts on the one-time migration retry.
	const { email, password: authVerifier, legacyPassword } = form.data;

	if (!form.valid) {
		return fail(400, { form });
	}

	try {
		const [user] = await db.select().from(userSchema).where(eq(userSchema.email, email)).limit(1);

		if (!user) {
			throw Error('No user found.');
		}

		// Restrict login to white-label (owner, or member of the assigned organization)
		if (
			event.locals.whiteLabelSite &&
			!(await isUserAllowedOnWhiteLabelSite(event.locals.whiteLabelSite, user.id))
		) {
			throw Error('Access is restricted.');
		}

		if (!user.emailVerified) {
			throw Error('Email not verified.');
		}

		if (user.authVersion >= 2) {
			// Zero-knowledge scheme: verify the auth verifier against the stored hash.
			if (!(await verifyUserPassword(user.id, authVerifier))) {
				throw Error(`Password doesn't match`);
			}
		} else {
			// Legacy account (hash of the plaintext password). Ask the client to resend
			// the plaintext once so we can verify the old hash and re-key to the new scheme.
			if (!legacyPassword) {
				return { form, needsLegacyMigration: true };
			}

			if (!(await verifyUserPassword(user.id, legacyPassword))) {
				throw Error(`Password doesn't match`);
			}

			// Migrate: store the hash of the verifier and mark the account as v2.
			// The plaintext password is never persisted again.
			await db
				.update(userSchema)
				.set({ passwordHash: await scryptHash(authVerifier), authVersion: 2 })
				.where(eq(userSchema.id, user.id));
		}

		// Where the sign-in continues. With encryption on, the client unlocks the master key first.
		const next = postLoginPath(
			event.cookies,
			user.encryptionEnabled ? '/account/secrets' : '/encryption'
		);

		const { mfaRequired } = await auth.createSession(event, user.id, {
			next,
			passwordVerified: true
		});

		deleteEmailVerificationCookie(event);

		// Two-factor authentication: no session yet, and no key material before the second
		// factor. The client keeps the password in memory for /login/mfa to unlock with.
		if (mfaRequired) {
			return { form, mfaRequired: true, redirect: '/login/mfa' };
		}

		setVerificationCookie(event, PASSWORD_VERIFIED_COOKIE, user.id);

		// If user has encryption enabled, return key store data for client-side key derivation
		if (user.encryptionEnabled) {
			const keyStore = await getUserEncryptionKeyStore(user.id);

			if (keyStore) {
				return {
					form,
					userId: user.id,
					keyStore,
					redirect: next
				};
			}
		}

		// Encryption not set up — redirect to encryption setup (client-side navigation to preserve password)
		return {
			form,
			userId: user.id,
			redirect: next
		};
	} catch (e) {
		console.error(e);

		return message(
			form,
			{
				status: 'error',
				title: m.livid_wild_crab_loop(),
				description: m.petty_flaky_lynx_boil()
			},
			{ status: 401 }
		);
	}
};

export const signupWithEmail: Action = async (event) => {
	const form = await superValidate(event.request, zod4(emailFormSchema()));

	if (await isRateLimited(event)) return message(form, rateLimitErrorMessage(), { status: 429 });

	// No self-registration on white-label hosts; members join via /invite/[token].
	if (event.locals.whiteLabelSite) {
		return message(form, whiteLabelAccessDeniedMessage(), { status: 403 });
	}

	const { email } = form.data;

	if (!form.valid) {
		return fail(400, { form });
	}

	// Check existing email
	if ((await checkIfUserExists(email)) && (await checkIsEmailVerified(email))) {
		// Technically we can use "return setError". For some reason this doesn't work with "use:enhance" enabled.
		setError(form, 'email', m.agent_same_puma_achieve());
		return { form };
	}

	// User needs to verify his/her email
	await createEmailVerificationRequestAndRedirect(event, email);
};

export const verifyEmailVerificationCode: Action = async (event) => {
	const verificationForm = await superValidate(
		event.request,
		zod4(emailVerificationCodeFormSchema())
	);

	if (await isRateLimited(event))
		return message(verificationForm, rateLimitErrorMessage(), { status: 429 });

	const { code, email } = verificationForm.data;

	try {
		const check = await checkEmailVerificationCode(email, code);

		if (check === 'missing') {
			return message(
				verificationForm,
				{
					status: 'error',
					title: m.caring_royal_panther_race(),
					description: m.honest_level_donkey_ask()
				},
				{
					status: 401
				}
			);
		}

		if (check === 'invalid') {
			return message(
				verificationForm,
				{
					status: 'error',
					title: m.every_tired_canary_express(),
					description: m.stout_front_pug_pout()
				},
				{
					status: 401
				}
			);
		}

		if (check === 'expired') {
			return message(
				verificationForm,
				{
					status: 'error',
					title: m.upper_simple_sheep_grip(),
					description: m.flat_plane_frog_tap()
				},
				{
					status: 401
				}
			);
		}

		// All check passed. We create or update user and session.

		// On a white-label host, the OTP alone must never mint a session: the address
		// has to belong to an existing user who is allowed on this site (owner or
		// member of the assigned organization). This covers every route that funnels
		// into email verification (signup, passwordless login, password reset).
		if (event.locals.whiteLabelSite && !(await isEmailAllowedOnWhiteLabelSite(event, email))) {
			return message(verificationForm, whiteLabelAccessDeniedMessage(), { status: 403 });
		}

		// Create or update user
		const { userId, name, isNewUser } = await createOrUpdateUser({
			email: email,
			emailVerified: true,
			signupAttribution: getSignupAttribution(event)
		});

		if (isNewUser) {
			// Signal the client to fire a one-off Plausible "Signup" event after redirect.
			setSignupTrackingCookie(event, 'email');
			deleteSignupAttributionCookie(event);
		}

		// This is only triggered, if new user
		await welcomeNewUser({ email, name, isNewUser });

		// Check if user has encryption enabled — redirect to recovery flow
		const [existingUser] = await db
			.select({ encryptionEnabled: userSchema.encryptionEnabled })
			.from(userSchema)
			.where(eq(userSchema.id, userId))
			.limit(1);
		const next = existingUser?.encryptionEnabled ? '/recover-encryption' : '/set-password';

		// The email code is a first factor only: with two-factor authentication on, it leads
		// to /login/mfa, not into the account.
		const { mfaRequired } = await auth.createSession(event, userId, { next });

		// Cleanup DB and Cookies
		await deleteEmailVerificationRequests(email);
		deleteEmailVerificationCookie(event);

		if (existingUser?.encryptionEnabled) {
			setNeedsRecoveryCookie(event, userId);
		}
		if (mfaRequired) {
			return redirectLocalized(303, '/login/mfa');
		}
		if (existingUser?.encryptionEnabled) {
			return redirectLocalized(303, '/recover-encryption');
		}
	} catch (e) {
		console.error(e);
		if (isRedirect(e)) throw e; // SvelteKit needs to handle redirect
		error(500, 'Failed to register');
	}

	return redirectLocalized(303, '/set-password');
};

export const resendEmailVerificationCode: Action = async (event) => {
	const resendForm = await superValidate(event.request, zod4(emailFormSchema()), {
		id: 'resend-form'
	});

	if (await isRateLimited(event))
		return message(resendForm, rateLimitErrorMessage(), { status: 429 });

	const { email } = resendForm.data;

	// No email from cookie
	if (!email) {
		return redirectLocalized(307, '/signup');
	}

	// Don't let a branded instance send verification codes to outsiders.
	if (event.locals.whiteLabelSite && !(await isEmailAllowedOnWhiteLabelSite(event, email))) {
		return message(resendForm, whiteLabelAccessDeniedMessage(), { status: 403 });
	}

	try {
		await createEmailVerificationRequest(email);
	} catch (e) {
		console.error(e);
		error(500, `Something went wrong. Couldn't send email verification code.`);
	}

	return message(resendForm, {
		status: 'success',
		title: m.warm_male_shark_fade(),
		description: m.mellow_wise_bobcat_hope()
	});
};

export const resetPassword: Action = async (event) => {
	const form = await superValidate(event.request, zod4(emailFormSchema()));

	if (await isRateLimited(event)) return message(form, rateLimitErrorMessage(), { status: 429 });

	const { email } = form.data;

	if (!form.valid) {
		return fail(400, { form });
	}

	// Check existing email
	if (!(await checkIfUserExists(email))) {
		// Technically we can use "return setError". For some reason this doesn't work with "use:enhance" enabled.
		setError(form, 'email', m.funny_mushy_coyote_inspire());
		return { form };
	}

	// A branded instance only resets passwords for its own people.
	if (event.locals.whiteLabelSite && !(await isEmailAllowedOnWhiteLabelSite(event, email))) {
		return message(form, whiteLabelAccessDeniedMessage(), { status: 403 });
	}

	// User needs to verify his/her email
	await createEmailVerificationRequestAndRedirect(event, email);
};

export const setPassword: Action = async (event) => {
	const user = event.locals.user;
	if (!user) {
		return redirectLocalized(307, '/login');
	}

	// If encryption is enabled, use the extended schema with current password + re-wrapped key
	if (user.encryptionEnabled) {
		const form = await superValidate(event.request, zod4(passwordChangeWithEncryptionFormSchema()));

		if (await isRateLimited(event)) return message(form, rateLimitErrorMessage(), { status: 429 });

		if (!form.valid) {
			return fail(400, { form });
		}

		const { currentPassword, password, pdkSalt, encryptedMasterKey } = form.data;

		// The master key is wrapped by a key derived from the password. Changing the
		// password without storing the re-wrapped key would leave it locked behind
		// the old password: the user could sign in but never decrypt again.
		if (!pdkSalt || !encryptedMasterKey) {
			return message(
				form,
				{
					status: 'error',
					title: 'Error',
					description: 'The re-encrypted master key is missing. Please try again.'
				},
				{ status: 400 }
			);
		}

		try {
			// Verify current password, or check recovery-verified cookie for recovery flow
			if (currentPassword) {
				if (!(await verifyUserPassword(user.id, currentPassword))) {
					setError(form, 'currentPassword', m.petty_flaky_lynx_boil());
					return fail(400, { form });
				}
			} else if (!consumeVerificationCookie(event, RECOVERY_VERIFIED_COOKIE, user.id)) {
				return message(
					form,
					{ status: 'error', title: 'Error', description: 'Current password is required.' },
					{ status: 401 }
				);
			}

			const hashedPassword = await scryptHash(password);

			// Update password and re-wrapped encryption key in one transaction
			await db.transaction(async (tx) => {
				await tx
					.update(userSchema)
					.set({ passwordHash: hashedPassword, authVersion: 2 })
					.where(eq(userSchema.id, user.id));

				await tx
					.update(userEncryptionKey)
					.set({ pdkSalt, encryptedMasterKey })
					.where(eq(userEncryptionKey.userId, user.id));
			});
		} catch (e) {
			console.error(e);
			error(500, 'Failed to set password.');
		}

		// Password was just set/changed — grant verification for encryption setup
		setVerificationCookie(event, PASSWORD_VERIFIED_COOKIE, user.id);
		deleteNeedsRecoveryCookie(event);

		return message(form, {
			status: 'success',
			title: m.flat_moving_finch_assure(),
			description: m.male_ornate_mantis_feel()
		});
	}

	// Original flow for users without encryption
	const passwordForm = await superValidate(event.request, zod4(passwordFormSchema()));

	if (await isRateLimited(event))
		return message(passwordForm, rateLimitErrorMessage(), { status: 429 });

	if (!passwordForm.valid) {
		return fail(400, { form: passwordForm });
	}

	const { password } = passwordForm.data;

	try {
		const hashedPassword = await scryptHash(password);

		await db
			.update(userSchema)
			.set({ passwordHash: hashedPassword, authVersion: 2 })
			.where(eq(userSchema.id, user.id));
	} catch (e) {
		console.error(e);
		error(500, 'Failed to set password.');
	}

	// Password was just set — grant verification for encryption setup
	setVerificationCookie(event, PASSWORD_VERIFIED_COOKIE, user.id);

	return message(passwordForm, {
		status: 'success',
		title: m.flat_moving_finch_assure(),
		description: m.male_ornate_mantis_feel()
	});
};

// Only self-serve email changes for accounts that authenticate with a password and
// are not linked to Google. A Google-linked account re-matches on Google's email on
// the next OAuth login, which would fork into a second account — so we block it here
// and the UI keeps the field read-only for those users.
const canChangeEmail = (user: { hasPassword?: boolean; googleId?: string | null }) =>
	Boolean(user.hasPassword) && !user.googleId;

// Step 1: verify the current password and email a verification code to the new address.
export const requestEmailChange: Action = async (event) => {
	const user = event.locals.user;
	if (!user) {
		return redirectLocalized(307, '/login');
	}

	const form = await superValidate(event.request, zod4(changeEmailRequestFormSchema()));

	if (await isRateLimited(event)) return message(form, rateLimitErrorMessage(), { status: 429 });

	if (!form.valid) {
		return fail(400, { form });
	}

	if (!canChangeEmail(user)) {
		return message(
			form,
			{
				status: 'error',
				title: m.change_email_not_available_title(),
				description: m.change_email_not_available_description()
			},
			{ status: 403 }
		);
	}

	const { email, currentPassword } = form.data;

	// Re-authenticate. The client sends the auth verifier derived from the *current* email.
	if (!(await verifyUserPassword(user.id, currentPassword))) {
		return message(form, { status: 'error', title: m.petty_flaky_lynx_boil() }, { status: 400 });
	}

	if (email === user.email) {
		return message(
			form,
			{ status: 'error', title: m.change_email_same_as_current() },
			{ status: 400 }
		);
	}

	if (await checkIfUserExists(email)) {
		return message(form, { status: 'error', title: m.agent_same_puma_achieve() }, { status: 400 });
	}

	try {
		await createEmailVerificationRequest(email);
	} catch (e) {
		console.error(e);
		error(500, `Something went wrong. Couldn't send email verification code.`);
	}

	return message(form, {
		status: 'success',
		title: m.change_email_request_sent_title(),
		description: m.change_email_request_sent_description()
	});
};

// Step 2: verify the OTP for the new address, re-check the password, then commit the
// new email and the re-derived credential (verifier salted with the new email).
export const confirmEmailChange: Action = async (event) => {
	const user = event.locals.user;
	if (!user) {
		return redirectLocalized(307, '/login');
	}

	const form = await superValidate(event.request, zod4(changeEmailConfirmFormSchema()));

	if (await isRateLimited(event)) return message(form, rateLimitErrorMessage(), { status: 429 });

	if (!form.valid) {
		return fail(400, { form });
	}

	if (!canChangeEmail(user)) {
		return message(
			form,
			{
				status: 'error',
				title: m.change_email_not_available_title(),
				description: m.change_email_not_available_description()
			},
			{ status: 403 }
		);
	}

	const { email, code, currentPassword, newPasswordVerifier } = form.data;

	if (!email || !currentPassword || !newPasswordVerifier) {
		return message(
			form,
			{ status: 'error', title: 'Error', description: 'Missing credentials.' },
			{ status: 400 }
		);
	}

	// Re-authenticate to keep step 2 from bypassing the password check in step 1.
	if (!(await verifyUserPassword(user.id, currentPassword))) {
		return message(form, { status: 'error', title: m.petty_flaky_lynx_boil() }, { status: 400 });
	}

	// Verify the OTP for the new email (mirrors verifyEmailVerificationCode).
	const check = await checkEmailVerificationCode(email, code);

	if (check === 'missing' || check === 'invalid') {
		return message(
			form,
			{
				status: 'error',
				title: m.every_tired_canary_express(),
				description: m.stout_front_pug_pout()
			},
			{ status: 401 }
		);
	}

	if (check === 'expired') {
		return message(
			form,
			{ status: 'error', title: m.upper_simple_sheep_grip(), description: m.flat_plane_frog_tap() },
			{ status: 401 }
		);
	}

	// Guard against the address being claimed between step 1 and step 2.
	if (await checkIfUserExists(email)) {
		return message(form, { status: 'error', title: m.agent_same_puma_achieve() }, { status: 409 });
	}

	const oldEmail = user.email;
	const hashedVerifier = await scryptHash(newPasswordVerifier);

	try {
		await db.transaction(async (tx) => {
			await tx
				.update(userSchema)
				.set({ email, emailVerified: true, passwordHash: hashedVerifier, authVersion: 2 })
				.where(eq(userSchema.id, user.id));

			await tx.update(userSettings).set({ email }).where(eq(userSettings.userId, user.id));
		});
	} catch (e) {
		// Safety net for the unique-email constraint (lost race).
		console.error(e);
		return message(form, { status: 'error', title: m.agent_same_puma_achieve() }, { status: 409 });
	}

	await deleteEmailVerificationRequests(email);

	// Best-effort sync of external systems that cache the email at creation time.
	if (user.stripeCustomerId) {
		try {
			await stripeInstance.customers.update(user.stripeCustomerId, { email });
		} catch (e) {
			console.error('Failed to sync Stripe customer email.', e);
		}
	}

	// Also sync any org Stripe customers where this user is the billing owner —
	// otherwise the org customer keeps caching the stale personal email.
	try {
		const billedOrgs = await db
			.select({ stripeCustomerId: organization.stripeCustomerId })
			.from(organization)
			.where(
				and(eq(organization.billingOwnerId, user.id), isNotNull(organization.stripeCustomerId))
			);
		for (const org of billedOrgs) {
			if (!org.stripeCustomerId) continue;
			await stripeInstance.customers.update(org.stripeCustomerId, { email });
		}
	} catch (e) {
		console.error('Failed to sync org Stripe customer emails.', e);
	}

	// The contact is matched by user id, so this moves it to the new address.
	// Then drop any contact still on the old address (one added by email only).
	await syncContact(user.id);
	await deleteContact(oldEmail);

	return message(form, {
		status: 'success',
		title: m.change_email_success_title(),
		description: m.change_email_success_description()
	});
};

export const logout: Action = async (event) => {
	if (!event.locals.session) {
		return fail(401);
	}
	await auth.invalidateSession(event.locals.session.id);
	auth.deleteSessionTokenCookie(event);

	return redirectLocalized(303, '/');
};

export const createAPIToken: Action = async (event) => {
	const form = await superValidate(event.request, zod4(apiKeyFormSchema()));

	const user = event.locals.user;

	if (!form.valid) {
		return fail(400, { form });
	}

	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	const { description, owner, scopes, expiresInDays } = form.data;
	const organizationId = owner === PERSONAL_API_KEY_OWNER ? null : owner;

	if (organizationId) {
		const role = (
			await db.query.membership.findFirst({
				columns: { role: true },
				where: and(eq(membership.userId, user.id), eq(membership.organizationId, organizationId))
			})
		)?.role;
		if (role !== MembershipRole.OWNER && role !== MembershipRole.ADMIN) {
			return fail(403, { form });
		}
		// The activity log is for owners only (see api/v1/events).
		if (scopes.includes(ApiKeyScope.AUDIT_READ) && role !== MembershipRole.OWNER) {
			return fail(403, { form });
		}

		const org = await getOrganizationById({ organizationId });

		if (!getUserPlanLimits(org?.subscriptionTier).apiAccess) {
			return message(
				form,
				{
					status: 'error',
					title: m.org_api_keys_plan_required_title(),
					description: m.org_api_keys_plan_required_description()
				},
				{ status: 403 }
			);
		}

		if ((await countUsableOrganizationApiKeys(organizationId)) >= MAX_API_KEYS_PER_ORGANIZATION) {
			return message(
				form,
				{
					status: 'error',
					title: m.neat_less_jurgen_trip(),
					description: m.org_api_keys_limit_description({ amount: MAX_API_KEYS_PER_ORGANIZATION })
				},
				{ status: 403 }
			);
		}
	} else {
		if (!getUserPlanLimits(event.locals.effectiveTier).apiAccess) {
			return fail(403, { form });
		}

		// Too many API keys
		if ((await countUsablePersonalApiKeys(user.id)) >= MAX_API_KEYS_PER_USER) {
			return message(
				form,
				{
					status: 'error',
					title: m.neat_less_jurgen_trip(),
					description: m.such_safe_leopard_lend({ amount: MAX_API_KEYS_PER_USER })
				},
				{
					status: 401
				}
			);
		}
	}

	const allowedScopes = scopesForKeyOwner(!!organizationId);
	if (!scopes.every((scope) => allowedScopes.includes(scope))) {
		return fail(400, { form });
	}

	const createdKey = await createApiKey({
		userId: user.id,
		organizationId,
		description,
		scopes,
		expiresInDays: Number(expiresInDays)
	});

	if (organizationId) {
		await recordAdminEvent(event, {
			organizationId,
			action: AuditAction.API_KEY_CREATED,
			target: { type: 'api_key', id: createdKey.id, label: createdKey.description },
			metadata: { scopes, expiresAt: createdKey.expiresAt?.toISOString() ?? null }
		});
	}

	await syncContact(user.id);

	form.message = { status: 'success', title: m.sleek_heavy_shad_exhale() };
	// The only time the full key leaves the server: it is stored hashed.
	return { form, createdApiKey: { token: createdKey.token, description: createdKey.description } };
};

export const revokeAPIToken: Action = async (event) => {
	const apiKeyForm = await superValidate(event.request, zod4(revokeApiKeyFormSchema()), {
		id: 'api-token-form'
	});
	const { keyId, organizationId } = apiKeyForm.data;
	const user = event.locals.user;

	if (!user || !apiKeyForm.valid) {
		return fail(401);
	}

	if (organizationId) {
		// Any owner or admin may revoke an organization key, regardless of who created it.
		if (!(await isUserOrgOwnerOrAdmin(user.id, organizationId))) {
			return fail(403, { form: apiKeyForm });
		}

		const [revokedKey] = await db
			.update(apiKey)
			.set({ revoked: true })
			.where(and(eq(apiKey.id, keyId), eq(apiKey.organizationId, organizationId)))
			.returning({ id: apiKey.id, description: apiKey.description, userId: apiKey.userId });

		if (revokedKey) {
			await recordAdminEvent(event, {
				organizationId,
				action: AuditAction.API_KEY_REVOKED,
				target: { type: 'api_key', id: revokedKey.id, label: revokedKey.description }
			});
			// API_KEYS counts the keys a user created.
			if (revokedKey.userId) await syncContact(revokedKey.userId);
		}
	} else {
		await db
			.update(apiKey)
			.set({ revoked: true })
			.where(and(eq(apiKey.id, keyId), eq(apiKey.userId, user.id), isNull(apiKey.organizationId)));
		await syncContact(user.id);
	}

	return message(apiKeyForm, {
		status: 'success',
		title: m.cool_white_frog_scold()
	});
};

/**
 * White-label is a feature of the plan that owns the site: the organization's,
 * or the user's own plan for a personal site (also accepted for an org, for
 * owners who pay for white-label personally). The request's effective tier
 * isn't enough: it is the best plan across *all* the user's organizations, so
 * an admin of one paying org could otherwise white-label any other org.
 */
const canManageWhiteLabel = async (
	user: NonNullable<App.Locals['user']>,
	organizationId: string | null | undefined
) => {
	if (getUserPlanLimits(user.subscriptionTier).whiteLabel) return true;
	if (!organizationId) return false;
	const orgTier = await getWhiteLabelSiteOwnerTier({ userId: null, organizationId });
	return getUserPlanLimits(orgTier).whiteLabel;
};

export const saveWhiteLabelDomain: Action = async (event) => {
	const form = await superValidate(event.request, zod4(whiteLabelDomainSchema()));

	if (!form.valid) {
		return fail(400, { form });
	}

	const user = event.locals.user;

	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	const { name, organizationId } = form.data;
	const customDomain = normalizeDomain(form.data.customDomain);

	if (!(await canManageWhiteLabel(user, organizationId))) {
		return message(form, { status: 'error', title: m.busy_even_hawk_inspire() }, { status: 405 });
	}

	if (!validDomainRegex.test(customDomain) || isReservedDomain(customDomain)) {
		return message(
			form,
			{
				status: 'error',
				title: m.less_dirty_jurgen_kick(),
				description: m.zippy_ornate_pelican_greet()
			},
			{ status: 405 }
		);
	}

	if (organizationId) {
		const allowed = await isUserOrgOwnerOrAdmin(user.id, organizationId);
		if (!allowed) {
			return message(form, { status: 'error', title: m.busy_even_hawk_inspire() }, { status: 403 });
		}
	}

	const existing = organizationId
		? await getWhiteLabelSiteByOrgId(organizationId)
		: await getWhiteLabelSiteByUserId(user.id);
	const previousDomain = existing?.customDomain ?? null;
	const isNewDomain = previousDomain !== customDomain;

	const domainTaken = () =>
		message(
			form,
			{
				status: 'error',
				title: m.dizzy_sour_liger_treasure(),
				description: m.dark_each_pug_value({ customDomain })
			},
			{ status: 409 }
		);

	// Another site holds this domain (in any letter case): refuse before touching Vercel.
	const [holder] = await db
		.select({ id: whiteLabelSite.id })
		.from(whiteLabelSite)
		.where(
			and(
				sql`lower(${whiteLabelSite.customDomain}) = ${customDomain}`,
				existing ? ne(whiteLabelSite.id, existing.id) : undefined
			)
		)
		.limit(1);
	if (holder) return domainTaken();

	// Attach the new domain first. The old one is only detached once the new one is saved.
	let attachedNow: boolean;
	try {
		const response = await addDomainToVercel(customDomain);
		attachedNow = !response?.error;
		if (response?.error) {
			// Re-saving our own domain: already attached is fine. A new domain already in
			// use belongs to someone else (or to this app itself), so it is refused.
			if (response.error.code !== 'domain_already_in_use') {
				console.error(response);
				return message(
					form,
					{ status: 'error', title: m.dizzy_sour_liger_treasure() },
					{ status: 404 }
				);
			}
			if (isNewDomain) return domainTaken();
		}
	} catch (e) {
		console.error(e);
		return message(
			form,
			{ status: 'error', title: m.dizzy_sour_liger_treasure() },
			{ status: 502 }
		);
	}

	try {
		if (organizationId) {
			await db
				.insert(whiteLabelSite)
				.values({ customDomain, name, organizationId, userId: null })
				.onConflictDoUpdate({
					target: whiteLabelSite.organizationId,
					set: { customDomain, name }
				});
		} else {
			await db
				.insert(whiteLabelSite)
				.values({ customDomain, name, userId: user.id })
				.onConflictDoUpdate({
					target: whiteLabelSite.userId,
					set: { customDomain, name }
				});
		}
	} catch (error) {
		console.error(error);

		// Undo the attach above, so a failed save leaves Vercel as it was.
		if (attachedNow && isNewDomain) {
			await removeDomainFromVercelProject(customDomain).catch(console.error);
		}

		if (getPostgresErrorCode(error) === PG_UNIQUE_VIOLATION) {
			setError(form, 'customDomain', m.dark_each_pug_value({ customDomain }));
			return message(
				form,
				{
					status: 'error',
					title: m.dizzy_sour_liger_treasure(),
					description: m.dark_each_pug_value({ customDomain })
				},
				{ status: 404 }
			);
		}

		return message(
			form,
			{ status: 'error', title: m.dizzy_sour_liger_treasure(), description: 'DB error' },
			{ status: 404 }
		);
	}

	// The new domain is saved: detach the one this site used before.
	if (isNewDomain && previousDomain && !isReservedDomain(previousDomain)) {
		await removeDomainFromVercelProject(previousDomain).catch(console.error);
	}

	if (organizationId) {
		await recordAdminEvent(event, {
			organizationId,
			action: AuditAction.WHITE_LABEL_DOMAIN_CHANGED,
			target: { type: 'white_label', label: customDomain },
			metadata: { domain: customDomain, name }
		});
	}

	// Saving a domain creates the site (WHITE_LABEL: draft). Domains change rarely.
	await syncWhiteLabelContacts({ organizationId, userId: user.id });

	return message(form, { status: 'success', title: m.lime_curly_capybara_bend() });
};

export const saveWhiteLabelMeta: Action = async (event) => {
	const form = await superValidate(event.request, zod4(whiteLabelMetaSchema()));

	if (!form.valid) {
		return fail(400, { form });
	}

	const user = event.locals.user;

	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	const { locale, isPrivate, enabledSecretTypes, enableSecretRequests, organizationId } = form.data;

	if (!(await canManageWhiteLabel(user, organizationId))) {
		return message(form, { status: 'error', title: m.busy_even_hawk_inspire() }, { status: 405 });
	}

	if (organizationId) {
		const allowed = await isUserOrgOwnerOrAdmin(user.id, organizationId);
		if (!allowed) {
			return message(form, { status: 'error', title: m.busy_even_hawk_inspire() }, { status: 403 });
		}
	}

	try {
		const metaSet = {
			locale,
			private: isPrivate,
			organizationId,
			enabledSecretTypes,
			enableSecretRequests,
			updatedAt: new Date()
		};

		if (organizationId) {
			await db
				.insert(whiteLabelSite)
				.values({ ...metaSet, userId: null })
				.onConflictDoUpdate({ target: whiteLabelSite.organizationId, set: metaSet });
		} else {
			await db
				.insert(whiteLabelSite)
				.values({ ...metaSet, userId: user.id })
				.onConflictDoUpdate({ target: whiteLabelSite.userId, set: metaSet });
		}
	} catch (error) {
		console.error(error);
		return message(
			form,
			{ status: 'error', title: m.dizzy_sour_liger_treasure(), description: 'DB error' },
			{ status: 404 }
		);
	}

	if (organizationId) {
		await recordAdminEvent(event, {
			organizationId,
			action: AuditAction.WHITE_LABEL_UPDATED,
			target: { type: 'white_label' },
			metadata: { locale, private: isPrivate, enabledSecretTypes, enableSecretRequests }
		});
	}

	return message(form, { status: 'success', title: m.lime_curly_capybara_bend() });
};

export const saveWhiteLabelSite: Action = async (event) => {
	const form = await superValidate(event.request, zod4(whiteLabelSiteSchema()), {
		strict: true // Prevent null coercion - used for logo/appIcon/ogImage
	});

	if (!form.valid) {
		return fail(400, { form });
	}

	const user = event.locals.user;
	const locale = getLocale();

	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	// Reminder: All form data is optional
	const {
		title,
		lead,
		description,
		imprint,
		receptionTitle,
		receptionLead,
		requestTitle,
		requestLead,
		lightBackground,
		lightForeground,
		lightPrimary,
		lightCard,
		lightDestructive,
		lightSuccess,
		lightInfo,
		darkBackground,
		darkForeground,
		darkPrimary,
		darkCard,
		darkDestructive,
		darkSuccess,
		darkInfo,
		logo,
		logoDarkMode,
		appIcon,
		ogImage,
		published
	} = form.data;

	const existingWhiteLabelSite = await getWhiteLabelSiteByHost(event.params.domain as string);

	if (!existingWhiteLabelSite) {
		return message(
			form,
			{ status: 'error', title: m.dizzy_sour_liger_treasure() },
			{ status: 404 }
		);
	}

	// Authorize against the site named in the URL, before reading anything from it.
	// Org sites: owners and admins. Personal sites: only their owner — previously
	// this branch only scoped the *write* to the caller's own row, so editing
	// another user's domain silently copied that site's texts and theme into yours.
	const isAllowedToEdit = existingWhiteLabelSite.organizationId
		? await isUserOrgOwnerOrAdmin(user.id, existingWhiteLabelSite.organizationId)
		: existingWhiteLabelSite.userId === user.id;

	if (!isAllowedToEdit) {
		return message(
			form,
			{ status: 'error', title: m.dizzy_sour_liger_treasure() },
			{ status: 403 }
		);
	}

	if (!(await canManageWhiteLabel(user, existingWhiteLabelSite.organizationId))) {
		return message(
			form,
			{
				status: 'error',
				title: m.busy_even_hawk_inspire(),
				description: `Please upgrade to perform this action.`
			},
			{ status: 405 }
		);
	}

	// Asset keys must point at the caller's own uploads (or stay unchanged), so a
	// site can't be pointed at an object someone else controls.
	const assets = { logo, logoDarkMode, appIcon, ogImage };
	const hasForeignAsset = (Object.keys(assets) as (keyof typeof assets)[]).some(
		(field) =>
			!isAssetKeyAllowed({
				key: assets[field],
				existingKey: existingWhiteLabelSite[field],
				userId: user.id
			})
	);

	if (hasForeignAsset) {
		return message(form, { status: 'error', title: m.busy_even_hawk_inspire() }, { status: 400 });
	}

	// @todo Delete logo/app icon on S3

	// We store page content, such as title, lead, description as JSON.
	// We therefor allow translating user content.
	const messagesJson =
		(existingWhiteLabelSite?.messages as LocalizedWhiteLabelMessage) ??
		locales.reduce((acc, locale) => {
			acc[locale] = {};
			return acc;
		}, {} as LocalizedWhiteLabelMessage);

	// Prepare theme
	const themeJson = (existingWhiteLabelSite?.theme as Theme) ?? {};

	// Legacy: keep top-level primaryColor in sync with lightPrimary
	themeJson.primaryColor = (lightPrimary ??
		themeJson.primaryColor) as typeof themeJson.primaryColor;

	const lightColors = dropUndefinedValuesFromObject({
		background: lightBackground,
		foreground: lightForeground,
		primary: lightPrimary,
		card: lightCard,
		destructive: lightDestructive,
		success: lightSuccess,
		info: lightInfo
	});
	if (Object.keys(lightColors).length) {
		themeJson.light = { ...themeJson.light, ...lightColors } as typeof themeJson.light;
	}

	const darkColors = dropUndefinedValuesFromObject({
		background: darkBackground,
		foreground: darkForeground,
		primary: darkPrimary,
		card: darkCard,
		destructive: darkDestructive,
		success: darkSuccess,
		info: darkInfo
	});
	if (Object.keys(darkColors).length) {
		themeJson.dark = { ...themeJson.dark, ...darkColors } as typeof themeJson.dark;
	}

	// If we add new supported locales, we need to create the entry first
	if (!messagesJson[locale]) {
		messagesJson[locale] = {};
	}

	Object.assign(
		messagesJson[locale],
		dropUndefinedValuesFromObject({ title, lead, description, imprint })
	);

	// Secret reception (/s) and request (/r) page texts are stored as nested objects
	// so they don't collide with the home page's title/lead.
	const receptionMessages = dropUndefinedValuesFromObject({
		title: receptionTitle,
		lead: receptionLead
	});
	if (Object.keys(receptionMessages).length) {
		messagesJson[locale].reception = {
			...messagesJson[locale].reception,
			...receptionMessages
		};
	}

	const requestMessages = dropUndefinedValuesFromObject({
		title: requestTitle,
		lead: requestLead
	});
	if (Object.keys(requestMessages).length) {
		messagesJson[locale].request = {
			...messagesJson[locale].request,
			...requestMessages
		};
	}

	const updateSet = {
		...dropUndefinedValuesFromObject({ logo, logoDarkMode, appIcon, ogImage }),
		published: published,
		theme: themeJson,
		messages: messagesJson
	};

	await db
		.update(whiteLabelSite)
		.set(updateSet)
		.where(eq(whiteLabelSite.id, existingWhiteLabelSite.id));

	if (existingWhiteLabelSite.organizationId) {
		await recordAdminEvent(event, {
			organizationId: existingWhiteLabelSite.organizationId,
			action: AuditAction.WHITE_LABEL_UPDATED,
			target: { type: 'white_label', label: existingWhiteLabelSite.customDomain },
			metadata: { published, logoChanged: Boolean(logo || logoDarkMode || appIcon || ogImage) }
		});
	}

	if (Boolean(existingWhiteLabelSite.published) !== Boolean(published)) {
		await syncWhiteLabelContacts(existingWhiteLabelSite);
	}

	return message(form, {
		status: 'success',
		title: 'Success'
	});
};

export const verifyCurrentPassword: Action = async (event) => {
	if (!event.locals.user) {
		return redirectLocalized(307, '/login');
	}

	const form = await superValidate(event.request, zod4(passwordFormSchema()));

	if (await isRateLimited(event)) return message(form, rateLimitErrorMessage(), { status: 429 });

	if (!form.valid) {
		return fail(400, { form });
	}

	const user = event.locals.user;
	const { password } = form.data;

	if (!(await verifyUserPassword(user.id, password))) {
		setError(form, 'password', m.petty_flaky_lynx_boil());
		return fail(400, { form });
	}

	setVerificationCookie(event, PASSWORD_VERIFIED_COOKIE, user.id);

	return message(form, { status: 'success', title: 'Password verified' });
};

export const setupEncryptionKeys: Action = async (event) => {
	if (!event.locals.user) {
		return redirectLocalized(307, '/login');
	}

	const form = await superValidate(event.request, zod4(encryptionSetupFormSchema()));

	if (await isRateLimited(event)) return message(form, rateLimitErrorMessage(), { status: 429 });

	if (!form.valid) {
		return fail(400, { form });
	}

	const user = event.locals.user;

	if (!consumeVerificationCookie(event, PASSWORD_VERIFIED_COOKIE, user.id)) {
		return message(
			form,
			{ status: 'error', title: 'Error', description: 'Password verification required.' },
			{ status: 401 }
		);
	}

	const {
		pdkSalt,
		pdkIterations,
		encryptedMasterKey,
		recoveryEncryptedMasterKey,
		recoveryKeyHash
	} = form.data;

	try {
		// Check if encryption is already set up
		const existing = await getUserEncryptionKeyStore(user.id);

		if (existing) {
			return message(
				form,
				{ status: 'error', title: 'Error', description: 'Encryption is already set up.' },
				{ status: 400 }
			);
		}

		// Store encryption keys, recovery key, and enable encryption in one transaction
		await db.transaction(async (tx) => {
			await tx.insert(userEncryptionKey).values({
				userId: user.id,
				pdkSalt,
				pdkIterations,
				encryptedMasterKey,
				recoveryEncryptedMasterKey,
				recoveryKeyHash
			});

			await tx
				.update(userSchema)
				.set({ encryptionEnabled: true })
				.where(eq(userSchema.id, user.id));
		});

		return message(form, {
			status: 'success',
			title: 'Success',
			description: 'End-to-end encryption has been set up.'
		});
	} catch (e) {
		console.error(e);
		error(500, 'Failed to set up encryption.');
	}
};

export const setupRecoveryKey: Action = async (event) => {
	if (!event.locals.user) {
		return redirectLocalized(307, '/login');
	}

	const form = await superValidate(event.request, zod4(recoverySetupFormSchema()));

	if (!form.valid) {
		return fail(400, { form });
	}

	const user = event.locals.user;

	if (!consumeVerificationCookie(event, PASSWORD_VERIFIED_COOKIE, user.id)) {
		return message(
			form,
			{ status: 'error', title: 'Error', description: 'Password verification required.' },
			{ status: 401 }
		);
	}

	const { recoveryEncryptedMasterKey, recoveryKeyHash } = form.data;

	try {
		await db
			.update(userEncryptionKey)
			.set({ recoveryEncryptedMasterKey, recoveryKeyHash })
			.where(eq(userEncryptionKey.userId, user.id));

		return message(form, {
			status: 'success',
			title: 'Success',
			description: 'Recovery key has been saved.'
		});
	} catch (e) {
		console.error(e);
		error(500, 'Failed to save recovery key.');
	}
};

export const verifyRecoveryKey: Action = async (event) => {
	if (!event.locals.user) {
		return redirectLocalized(307, '/login');
	}

	const form = await superValidate(event.request, zod4(recoveryVerifyFormSchema()), {
		id: 'recovery-form'
	});

	if (await isRateLimited(event)) return message(form, rateLimitErrorMessage(), { status: 429 });

	if (!form.valid) {
		return fail(400, { form });
	}

	const user = event.locals.user;
	const { recoveryKeyHash } = form.data;

	try {
		const keyStore = await getUserEncryptionKeyStore(user.id);

		if (!keyStore?.recoveryKeyHash || !keyStore?.recoveryEncryptedMasterKey) {
			return message(
				form,
				{
					status: 'error',
					title: 'Error',
					description: 'No recovery key has been set up.'
				},
				{ status: 400 }
			);
		}

		const storedBuf = Buffer.from(keyStore.recoveryKeyHash, 'utf8');
		const suppliedBuf = Buffer.from(recoveryKeyHash, 'utf8');
		const hashMatch =
			storedBuf.length === suppliedBuf.length && timingSafeEqual(storedBuf, suppliedBuf);

		if (!hashMatch) {
			return message(
				form,
				{
					status: 'error',
					title: 'Error',
					description: 'Invalid recovery key.'
				},
				{ status: 401 }
			);
		}

		// Prove recovery was verified server-side (checked by setPassword)
		setVerificationCookie(event, RECOVERY_VERIFIED_COOKIE, user.id);

		return {
			form,
			recoveryEncryptedMasterKey: keyStore.recoveryEncryptedMasterKey
		};
	} catch (e) {
		console.error('[verifyRecoveryKey] Unexpected error:', e);
		error(500, 'Failed to verify recovery key.');
	}
};

/**
 * Escape hatch for a user who reaches the recovery flow with neither their
 * password nor their recovery key. Their Master Key is unrecoverable, so we
 * discard it along with the only data wrapped under it (secret requests) and
 * drop the account back to the un-encrypted state. The mandatory-encryption
 * guard then walks them through /set-password -> /encryption, where a fresh
 * Master Key and a fresh recovery key are generated.
 *
 * Deliberately a server-side transaction: the client has nothing left to
 * contribute here, and letting it drive the write is how an account ends up
 * with a new password hash still pointing at a key store wrapped under the
 * old PDK.
 */
export const resetEncryption: Action = async (event) => {
	const user = event.locals.user;
	if (!user) {
		return redirectLocalized(307, '/login');
	}

	const form = await superValidate(event.request, zod4(resetEncryptionSchema()));

	if (await isRateLimited(event)) return message(form, rateLimitErrorMessage(), { status: 429 });

	if (!form.valid) {
		return fail(400, { form });
	}

	// Only reachable from the password-reset recovery flow. The cookie is set
	// right after the email OTP succeeded, so it proves the caller just
	// demonstrated control of the account's inbox.
	if (!hasNeedsRecoveryCookie(event, user.id)) {
		return message(
			form,
			{
				status: 'error',
				title: m.weak_quaint_lamb_fry(),
				description: m.sad_jolly_marten_fade()
			},
			{ status: 403 }
		);
	}

	try {
		await db.transaction(async (tx) => {
			// Secret requests hold the RSA private key wrapped with the Master Key.
			// Without the MK they are permanently undecryptable, so they go with it.
			await tx.delete(secretRequest).where(eq(secretRequest.userId, user.id));
			await tx.delete(userEncryptionKey).where(eq(userEncryptionKey.userId, user.id));
			await tx
				.update(userSchema)
				.set({ encryptionEnabled: false })
				.where(eq(userSchema.id, user.id));
		});
	} catch (e) {
		console.error('[resetEncryption] Unexpected error:', e);
		error(500, 'Failed to reset encryption.');
	}

	// Release the recovery guard. The user still has no password, but the
	// account is now un-encrypted, so setPassword's no-encryption branch
	// accepts a new one and /encryption re-enrolls them afterwards.
	deleteNeedsRecoveryCookie(event);

	return redirectLocalized(303, '/set-password');
};

// --- Secret Requests ---

export const postSecretRequest: Action = async (event) => {
	const form = await superValidate(event.request, zod4(secretRequestFormSchema()));

	if (!form.valid) {
		return fail(400, { form });
	}

	const user = event.locals.user;
	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	if (await isRateLimited(event)) {
		return message(form, rateLimitErrorMessage(), { status: 429 });
	}

	if (!user.encryptionEnabled) {
		return message(
			form,
			{
				status: 'error',
				title: m.sad_arable_canary_mop(),
				description: m.mild_blue_crab_warn()
			},
			{ status: 403 }
		);
	}

	// Plan gating only applies to the main app. On white-label sites the feature
	// is gated per-site via `enableSecretRequests` (asserted in the route).
	if (!event.locals.whiteLabelSite) {
		const planLimits = getUserPlanLimits(event.locals.effectiveTier);
		if (!planLimits.secretRequests) {
			return message(
				form,
				{
					status: 'error',
					title: m.sad_arable_canary_mop(),
					description: m.bold_neat_otter_gate()
				},
				{ status: 403 }
			);
		}
	}

	try {
		const whiteLabelSite = event.locals.whiteLabelSite;
		const organizationId = await resolveAuditOrganizationId({
			userId: user.id,
			personalTier: user.subscriptionTier,
			whiteLabelSite
		});

		const { expiresIn, expiresAt, receiptId } = await saveSecretRequest({
			userId: user.id,
			data: form.data,
			audit: {
				organizationId,
				whiteLabelSiteId: whiteLabelSite?.id,
				actor: { type: 'user', userId: user.id, email: user.email },
				context: auditRequestContext(event)
			}
		});

		const expirationPeriod =
			getExpiresInOptions().find((item) => item.value === expiresIn)?.label || '';
		const expirationDate = formatDateTime(new Date(expiresAt));

		const expirationMessage = m.real_actual_cockroach_type({
			time: `${expirationPeriod}: ${expirationDate}`
		});
		const readReceiptMessage = m.deft_lucky_quail_pause({ receiptId });

		await syncContactOnMilestone(user?.id);

		return message(form, {
			status: 'success',
			description: [expirationMessage, readReceiptMessage].join('\n\n')
		});
	} catch (e) {
		console.error(e);
		error(500, `Couldn't save secret request.`);
	}
};

export const postSecretResponse: Action = async (event) => {
	const form = await superValidate(event.request, zod4(secretResponseFormSchema()));

	if (!form.valid) {
		return fail(400, { form });
	}

	if (await isRateLimited(event)) {
		return message(form, rateLimitErrorMessage(), { status: 429 });
	}

	const {
		requestIdHash,
		encryptedResponseContent,
		wrappedResponseKey,
		encryptedResponseMeta,
		encryptedResponseFile,
		responseFilePublicKey
	} = form.data;

	// Verify the request exists, is not expired, and has no response yet
	const request = await getSecretRequestByHash(requestIdHash);

	if (!request) {
		return message(
			form,
			{ status: 'error', title: m.sad_arable_canary_mop(), description: m.dark_cool_owl_miss() },
			{ status: 404 }
		);
	}

	if (request.expiresAt < new Date()) {
		return message(
			form,
			{ status: 'error', title: m.sad_arable_canary_mop(), description: m.pale_old_fox_fade() },
			{ status: 410 }
		);
	}

	if (request.respondedAt) {
		return message(
			form,
			{ status: 'error', title: m.sad_arable_canary_mop(), description: m.gray_dim_bat_halt() },
			{ status: 409 }
		);
	}

	if (encryptedResponseFile && !request.allowAttachment) {
		return fail(400, { form });
	}

	if (encryptedResponseContent && !request.allowText) {
		return fail(400, { form });
	}

	try {
		const result = await submitSecretResponse({
			requestIdHash,
			encryptedResponseContent,
			wrappedResponseKey,
			encryptedResponseMeta,
			encryptedResponseFile,
			responseFilePublicKey
		});

		if (!result) {
			// submitSecretResponse returns null when respondedAt is already set (race condition)
			return message(
				form,
				{ status: 'error', title: m.sad_arable_canary_mop(), description: m.gray_dim_bat_halt() },
				{ status: 409 }
			);
		}

		if (result.organizationId) {
			// The responder is anonymous: country only (plus IP where the org opted in).
			await tryRecordAuditEvent({
				organizationId: result.organizationId,
				action: AuditAction.SECRET_REQUEST_ANSWERED,
				actor: { type: 'anonymous' },
				target: { type: 'secret_request', id: result.receiptId },
				whiteLabelSiteId: event.locals.whiteLabelSite?.id,
				context: { ...auditRequestContext(event), client: null },
				metadata: {
					withText: Boolean(encryptedResponseContent),
					withAttachment: Boolean(encryptedResponseFile)
				}
			});
		}

		// Notify requester — fire-and-forget, errors must not fail the submission
		(async () => {
			try {
				const [settings] = await db
					.select()
					.from(userSettings)
					.where(eq(userSettings.userId, request.userId));

				if (!settings) return;

				const { readReceipt, ntfyEndpoint, email } = settings;

				if (readReceipt === 'email' && email && request.receiptId) {
					await sendSecretRequestResponseReceiptEmail(email, request.receiptId);
				}

				if (readReceipt === 'ntfy' && ntfyEndpoint && request.receiptId) {
					await fetch(`https://ntfy.sh/${ntfyEndpoint}`, {
						method: 'POST',
						body: `${m.gold_tidy_crane_body()} ${request.receiptId}`,
						headers: {
							Title: m.gold_tidy_crane_subject(),
							Priority: 'default',
							Tags: 'envelope'
						}
					});
				}
			} catch (e) {
				console.error('[postSecretResponse] notification failed:', e);
			}
		})();

		return message(form, {
			status: 'success',
			description: m.calm_safe_seal_sent()
		});
	} catch (e) {
		console.error(e);
		error(500, `Couldn't save response.`);
	}
};

/**
 * Audit log event names, shared by the server (recording) and the client
 * (filters, labels). Stored as text in `audit_event.action`: add new names here,
 * never rename one that has been recorded.
 */
export const AuditAction = {
	SECRET_CREATED: 'secret.created',
	SECRET_VIEWED: 'secret.viewed',
	SECRET_PASSWORD_FAILED: 'secret.password_failed',
	SECRET_LOCKED: 'secret.locked',
	SECRET_DELETED: 'secret.deleted',
	SECRET_EXPIRED: 'secret.expired',

	SECRET_REQUEST_CREATED: 'secret_request.created',
	SECRET_REQUEST_ANSWERED: 'secret_request.answered',
	SECRET_REQUEST_RESPONSE_VIEWED: 'secret_request.response_viewed',
	SECRET_REQUEST_DELETED: 'secret_request.deleted',
	SECRET_REQUEST_EXPIRED: 'secret_request.expired',

	INVITE_CREATED: 'invite.created',
	INVITE_UPDATED: 'invite.updated',
	INVITE_REVOKED: 'invite.revoked',

	MEMBER_JOINED: 'member.joined',
	MEMBER_ROLE_CHANGED: 'member.role_changed',
	MEMBER_REMOVED: 'member.removed',
	MEMBER_SIGNED_IN: 'member.signed_in',
	MEMBER_MFA_ENABLED: 'member.mfa_enabled',
	MEMBER_MFA_DISABLED: 'member.mfa_disabled',

	API_KEY_CREATED: 'api_key.created',
	API_KEY_REVOKED: 'api_key.revoked',

	WHITE_LABEL_UPDATED: 'white_label.updated',
	WHITE_LABEL_DOMAIN_CHANGED: 'white_label.domain_changed',

	ORGANIZATION_CREATED: 'organization.created',
	ORGANIZATION_UPDATED: 'organization.updated',
	ORGANIZATION_BILLING_CONTACT_CHANGED: 'organization.billing_contact_changed',
	ORGANIZATION_PLAN_CHANGED: 'organization.plan_changed',
	ORGANIZATION_IP_LOGGING_ENABLED: 'organization.ip_logging_enabled',
	ORGANIZATION_IP_LOGGING_DISABLED: 'organization.ip_logging_disabled',
	ORGANIZATION_MFA_REQUIRED: 'organization.mfa_required',
	ORGANIZATION_MFA_NOT_REQUIRED: 'organization.mfa_not_required',
	ORGANIZATION_AGENT_ACCESS_ENABLED: 'organization.agent_access_enabled',
	ORGANIZATION_AGENT_ACCESS_DISABLED: 'organization.agent_access_disabled',

	// Platform admin actions: recorded without an organization, never in org logs.
	ADMIN_USER_ROLE_CHANGED: 'admin.user_role_changed'
} as const;

export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

export const auditActions = Object.values(AuditAction) as AuditAction[];

/** Filter groups: the part of the action name before the dot. */
export const auditCategories = [
	'secret',
	'secret_request',
	'invite',
	'member',
	'api_key',
	'white_label',
	'organization'
] as const;
export type AuditCategory = (typeof auditCategories)[number];

export const isAuditCategory = (value: unknown): value is AuditCategory =>
	auditCategories.includes(value as AuditCategory);

export const auditCategoryOf = (action: string) => action.split('.')[0];

export type AuditActorType = 'user' | 'api_key' | 'anonymous' | 'system';

/** Periods offered for the activity summary, in days. */
export const auditPeriods = [7, 30, 90, 365] as const;

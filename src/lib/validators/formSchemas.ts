import { pemFooter, pemHeader } from '@scrt-link/core';
import { z } from 'zod';

import {
	ALL_API_KEY_SCOPES,
	API_KEY_EXPIRATION_DAYS,
	ApiKeyScope,
	DEFAULT_API_KEY_EXPIRATION_DAYS
} from '#lib/data/api-keys.ts';
import { MembershipRole, ReadReceiptOptions, SecretType, ThemeOptions } from '#lib/data/enums.ts';
import { defaultExpiresIn, getExpiresInOptions } from '#lib/data/secretSettings.ts';
import { getSupportedLocales } from '#lib/data/supportedLocales.ts';
import { m } from '#lib/paraglide/messages.js';

// We return functions in order for translations to work as expected.
export const emailFormSchema = () =>
	z.object({
		email: z.email(m.every_chunky_osprey_zip()).toLowerCase()
	});

export const emailVerificationCodeFormSchema = () =>
	z.object({
		email: z.email(m.every_chunky_osprey_zip()).toLowerCase(),
		code: z.string().length(6, { message: m.arable_such_jay_swim({ number: 6 }) })
	});

export const passwordFormSchema = () =>
	z.object({
		password: z
			.string()
			.min(8, m.aloof_careful_trout_dine({ number: 8 }))
			.max(255)
	});

// Step 1 of changing the account email: prove identity with the current password
// and name the new address. The client swaps `currentPassword` for the
// email-salted auth verifier before submit, so the plaintext never leaves the browser.
export const changeEmailRequestFormSchema = () =>
	z.object({
		email: z.email(m.every_chunky_osprey_zip()).toLowerCase(),
		currentPassword: z
			.string()
			.min(6, m.aloof_careful_trout_dine({ number: 6 }))
			.max(512)
	});

// Step 2: confirm ownership of the new address with the emailed OTP. The client
// sends two auth verifiers (both hex): `currentPassword` re-proves identity, and
// `newPasswordVerifier` (derived with the NEW email salt) becomes the stored credential.
export const changeEmailConfirmFormSchema = () =>
	z.object({
		// The only user-entered field is `code`. `email` and the verifiers are attached by the
		// client in onSubmit (from in-memory state), so they are optional for client-side
		// validation — the server enforces their presence. Keeping `email` required here would
		// let an unrendered, programmatically-set field silently block submission.
		email: z.email(m.every_chunky_osprey_zip()).toLowerCase().optional(),
		code: z.string().length(6, { message: m.arable_such_jay_swim({ number: 6 }) }),
		currentPassword: z.string().max(512).optional(),
		newPasswordVerifier: z.string().max(512).optional()
	});

export const updateBillingOwnerSchema = () =>
	z.object({
		organizationId: z.string(),
		billingOwnerId: z.string()
	});

export const deleteAccountSchema = () =>
	z.object({
		confirm: z.boolean().refine((val) => val === true, {
			message: m.gross_glad_marlin_cure()
		})
	});

export const deleteOrganizationSchema = () =>
	z.object({
		confirm: z.boolean().refine((val) => val === true, {
			message: m.gross_glad_marlin_cure()
		}),
		organizationId: z.string()
	});

export const signInFormSchema = () =>
	z.object({
		email: z.email(m.every_chunky_osprey_zip()).toLowerCase(),
		// During submit the client replaces this field's value with the auth verifier
		// (a 64-char hex string). It is validated client-side as the real password,
		// and sent to the server as the verifier — the plaintext never leaves the browser.
		password: z
			.string()
			.min(6, m.aloof_careful_trout_dine({ number: 6 }))
			.max(512),
		// Plaintext password, sent only by un-migrated (authVersion 1) accounts on the
		// one-time legacy login, so the server can verify the old hash and re-key to v2.
		legacyPassword: z.string().max(512).optional()
	});

// Set default value for expiresIn to the "medium" option.
const expiresInOptionsValues = getExpiresInOptions().map(({ value }) => value);
const defaultExpiresInValue = defaultExpiresIn;
export const secretFormSchema = () =>
	z.object({
		secretIdHash: z.string().length(64), // See sha256Hash() in web-crypto.ts
		publicKey: z.string().length(212).startsWith(pemHeader).endsWith(pemFooter), // See exportPublicKey() in web-crypto.ts
		meta: z.string().max(1_000_000), // Validation is loose by design. Meta is encrypted on client.
		content: z.string().min(1, m.orange_each_goldfish_amuse()).max(1_000_000), // Validation is loose by design. Content is encrypted on client.
		publicNote: z.string().max(150).optional(),
		password: z
			.string()
			.min(6, m.aloof_careful_trout_dine({ number: 6 }))
			.max(512)
			.optional(),
		expiresIn: z
			.union(
				[
					z.literal(expiresInOptionsValues[0]), // Making TS happy
					z.literal(expiresInOptionsValues[1]),
					...expiresInOptionsValues.slice(2).map((item) => z.literal(item))
				],
				{
					error: (error) => {
						if (error.code === 'invalid_union') {
							return `Valid options are: ${expiresInOptionsValues.join(', ')}`;
						}
						return error.message ?? 'Unknown validation error.';
					}
				}
			)
			.default(defaultExpiresInValue),
		secretType: z.nativeEnum(SecretType).optional(),
		viewLimit: z.number().int().min(1).max(1000).default(1)
	});

export const themeFormSchema = () => z.object({ themeOption: z.nativeEnum(ThemeOptions) });

export const userFormSchema = () =>
	z.object({
		name: z
			.string()
			.min(2, m.minor_noble_cowfish_relish({ number: 2 }))
			.max(30)
	});

// Welcome wizard, step 1: the name plus consent to marketing email (unchecked by default).
export const welcomeUserFormSchema = () =>
	userFormSchema().extend({ marketingOptIn: z.boolean().default(false) });

export const marketingFormSchema = () => z.object({ marketingOptIn: z.boolean() });

export const organizationFormSchema = () =>
	z.object({
		name: z
			.string()
			.min(2, m.minor_noble_cowfish_relish({ number: 2 }))
			.max(30),
		organizationId: z.string().optional()
	});

export const inviteOrganizationMemberFormSchema = () =>
	z.object({
		name: z
			.string()
			.min(2, m.minor_noble_cowfish_relish({ number: 2 }))
			.max(30)
			.optional(),
		email: z.email(m.every_chunky_osprey_zip()).toLowerCase(),
		organizationId: z.string(),
		role: z.nativeEnum(MembershipRole).default(MembershipRole.MEMBER)
	});

export const manageOrganizationMemberFormSchema = () =>
	z.object({
		userId: z.string().optional(),
		inviteId: z.string().optional(),
		organizationId: z.string(),
		role: z.nativeEnum(MembershipRole).optional()
	});

export const whiteLabelDomainSchema = () =>
	z.object({
		name: z.string().max(30),
		customDomain: z.string().max(30),
		organizationId: z.string().nullable().optional()
	});

export const whiteLabelMetaSchema = () =>
	z.object({
		organizationId: z.string().nullable(),
		isPrivate: z.boolean(),
		locale: z.enum(getSupportedLocales() as [string, ...string[]]),
		enabledSecretTypes: z
			.array(z.nativeEnum(SecretType))
			.min(1, {
				message: m.slow_mushy_rook_shine()
			})
			.default([]), // Explicitly tell Superforms this is an array
		enableSecretRequests: z.boolean().default(false)
	});

export const whiteLabelSiteSchema = () =>
	z.object({
		title: z.string().max(50).nullable().optional(),
		lead: z.string().max(150).nullable().optional(),
		description: z.string().max(5000).nullable().optional(),
		imprint: z.string().nullable().optional(),
		// Secret reception page (/s) texts
		receptionTitle: z.string().max(50).nullable().optional(),
		receptionLead: z.string().max(150).nullable().optional(),
		// Secret request page (/r) texts
		requestTitle: z.string().max(50).nullable().optional(),
		requestLead: z.string().max(150).nullable().optional(),
		primaryColor: z.string().optional(),
		lightBackground: z
			.string()
			.regex(/^#[0-9a-fA-F]{6}$/)
			.optional(),
		lightForeground: z
			.string()
			.regex(/^#[0-9a-fA-F]{6}$/)
			.optional(),
		lightPrimary: z
			.string()
			.regex(/^#[0-9a-fA-F]{6}$/)
			.optional(),
		lightCard: z
			.string()
			.regex(/^#[0-9a-fA-F]{6}$/)
			.optional(),
		lightDestructive: z
			.string()
			.regex(/^#[0-9a-fA-F]{6}$/)
			.optional(),
		lightSuccess: z
			.string()
			.regex(/^#[0-9a-fA-F]{6}$/)
			.optional(),
		lightInfo: z
			.string()
			.regex(/^#[0-9a-fA-F]{6}$/)
			.optional(),
		darkBackground: z
			.string()
			.regex(/^#[0-9a-fA-F]{6}$/)
			.optional(),
		darkForeground: z
			.string()
			.regex(/^#[0-9a-fA-F]{6}$/)
			.optional(),
		darkPrimary: z
			.string()
			.regex(/^#[0-9a-fA-F]{6}$/)
			.optional(),
		darkCard: z
			.string()
			.regex(/^#[0-9a-fA-F]{6}$/)
			.optional(),
		darkDestructive: z
			.string()
			.regex(/^#[0-9a-fA-F]{6}$/)
			.optional(),
		darkSuccess: z
			.string()
			.regex(/^#[0-9a-fA-F]{6}$/)
			.optional(),
		darkInfo: z
			.string()
			.regex(/^#[0-9a-fA-F]{6}$/)
			.optional(),
		logo: z.string().nullable().optional(),
		logoDarkMode: z.string().nullable().optional(),
		appIcon: z.string().nullable().optional(),
		ogImage: z.string().nullable().optional(),
		published: z.boolean().optional().default(false)
	});

export const settingsFormSchema = () =>
	z
		.object({
			readReceiptOption: z.nativeEnum(ReadReceiptOptions),
			email: z.email(m.every_chunky_osprey_zip()).toLowerCase().optional().or(z.literal('')), // https://github.com/colinhacks/zod/issues/310#issuecomment-794533682
			ntfyEndpoint: z.string().optional()
		})
		.refine(
			(data) => {
				return (
					data.readReceiptOption !== 'email' || (data.readReceiptOption === 'email' && data.email)
				);
			},
			{
				message: m.least_heavy_panda_create(),
				path: ['email'] // Target
			}
		)
		.refine(
			(data) => {
				return (
					data.readReceiptOption !== 'ntfy' ||
					(data.readReceiptOption === 'ntfy' && data.ntfyEndpoint)
				);
			},
			{
				message: m.least_heavy_panda_create(),
				path: ['ntfyEndpoint'] // Target
			}
		);

export const revealSecretFormSchema = () =>
	z.object({
		secretIdHash: z.string(),
		password: z
			.string()
			.min(6, m.aloof_careful_trout_dine({ number: 6 }))
			.max(255)
	});

export const contactFormSchema = () =>
	z.object({
		email: z.email(m.every_chunky_osprey_zip()).toLowerCase(),
		content: z.string().min(30, m.soft_proof_mink_pinch({ number: 30 })),
		recaptchaToken: z.string()
	});

// The value of `owner` for a personal key; otherwise it holds an organization id.
export const PERSONAL_API_KEY_OWNER = 'personal';

export const apiKeyFormSchema = () =>
	z.object({
		// A name to recognize the key by: required, as keys can't be told apart otherwise.
		description: z.string().trim().min(1, m.api_key_name_required()).max(50),
		// "personal" or the organization's id. Anything else would reach a uuid column.
		owner: z.union([z.literal(PERSONAL_API_KEY_OWNER), z.uuid()]).default(PERSONAL_API_KEY_OWNER),
		// Which of them the owner may hold is checked by the action (scopesForKeyOwner).
		scopes: z
			.array(z.enum(ALL_API_KEY_SCOPES as [ApiKeyScope, ...ApiKeyScope[]]))
			.min(1, m.api_key_scopes_required())
			.default([ApiKeyScope.SECRETS_WRITE]),
		// A select's value, hence a string: days, "0" for never.
		expiresInDays: z
			.enum(API_KEY_EXPIRATION_DAYS.map(String) as [string, ...string[]])
			.default(String(DEFAULT_API_KEY_EXPIRATION_DAYS))
	});

export const revokeApiKeyFormSchema = () =>
	z.object({
		keyId: z.string().min(1),
		// When set, the key belongs to the organization rather than the user.
		organizationId: z.string().optional()
	});

export const encryptionSetupFormSchema = () =>
	z.object({
		pdkSalt: z.string().length(32), // 16 bytes hex-encoded
		pdkIterations: z.coerce.number().int().min(100000),
		encryptedMasterKey: z.string().min(1),
		recoveryEncryptedMasterKey: z.string().min(1),
		recoveryKeyHash: z.string().length(64) // SHA-256 hex
	});

export const recoverySetupFormSchema = () =>
	z.object({
		recoveryEncryptedMasterKey: z.string().min(1),
		recoveryKeyHash: z.string().length(64) // SHA-256 hex
	});

export const recoveryVerifyFormSchema = () =>
	z.object({
		recoveryKeyHash: z.string().length(64)
	});

// Last-resort escape hatch from the recovery flow: the user has neither their
// password nor their recovery key, so the master key is gone for good and the
// only way forward is to discard it and start over.
export const resetEncryptionSchema = () =>
	z.object({
		confirm: z.boolean().refine((val) => val === true, {
			message: m.gross_glad_marlin_cure()
		})
	});

export const passwordChangeWithEncryptionFormSchema = () =>
	z.object({
		currentPassword: z
			.string()
			.min(8, m.aloof_careful_trout_dine({ number: 8 }))
			.max(255)
			.optional(), // Optional for recovery flow (MK already in memory)
		password: z
			.string()
			.min(8, m.aloof_careful_trout_dine({ number: 8 }))
			.max(255),
		pdkSalt: z.string().length(32).optional(),
		encryptedMasterKey: z.string().min(1).optional()
	});

export const secretRequestFormSchema = () =>
	z
		.object({
			requestIdHash: z.string().length(64), // SHA-256 hash
			publicKey: z.string().min(100).max(600), // RSA-2048 public JWK JSON is ~426 chars
			encryptedPrivateKey: z.string().min(100).max(2500), // IV + AES-GCM(RSA-2048 private JWK) base64 is ~2256 chars
			encryptedNote: z.string().max(10_000).optional(),
			encryptedNoteForOwner: z.string().max(10_000).optional(),
			allowText: z.boolean().default(true),
			allowAttachment: z.boolean().default(false),
			expiresIn: z
				.union(
					[
						z.literal(expiresInOptionsValues[0]),
						z.literal(expiresInOptionsValues[1]),
						...expiresInOptionsValues.slice(2).map((item) => z.literal(item))
					],
					{
						error: (error) => {
							if (error.code === 'invalid_union') {
								return `Valid options are: ${expiresInOptionsValues.join(', ')}`;
							}
							return error.message ?? 'Unknown validation error.';
						}
					}
				)
				.default(defaultExpiresInValue)
		})
		.refine((data) => data.allowText || data.allowAttachment, {
			message: 'Choose what the recipient is allowed to send.',
			path: ['allowText']
		});

export const secretResponseFormSchema = () =>
	z
		.object({
			requestIdHash: z.string().length(64),
			encryptedResponseContent: z.string().max(1_000_000).optional(),
			wrappedResponseKey: z.string().min(1).max(512), // RSA-2048 OAEP wrapped AES key is ~344 base64 chars
			encryptedResponseMeta: z.string().max(1_000).optional(),
			// AES-GCM(JSON { fileKey, fileReference, fileMeta }) — same AES key as content.
			// fileReference holds a chunk list per attached file, so this grows with
			// both the number and the size of the attachments.
			encryptedResponseFile: z.string().max(1_000_000).optional(),
			// ECDSA public key (PEM) used to authorize attachment chunk downloads
			responseFilePublicKey: z.string().max(500).optional()
		})
		.refine((data) => !!data.encryptedResponseContent || !!data.encryptedResponseFile, {
			message: 'Provide a message or attach a file.',
			path: ['encryptedResponseContent']
		});

// @todo infer types by default
export type SignInFormSchema = ReturnType<typeof signInFormSchema>;
export type EmailFormSchema = z.infer<ReturnType<typeof emailFormSchema>>;
export type EmailVerificationCodeFormSchema = ReturnType<typeof emailVerificationCodeFormSchema>;
export type PasswordFormSchema = ReturnType<typeof passwordFormSchema>;
export type ChangeEmailRequestFormSchema = z.infer<ReturnType<typeof changeEmailRequestFormSchema>>;
export type ChangeEmailConfirmFormSchema = z.infer<ReturnType<typeof changeEmailConfirmFormSchema>>;
export type UpdateBillingOwnerSchema = z.infer<ReturnType<typeof updateBillingOwnerSchema>>;
export type DeleteAccountSchema = ReturnType<typeof deleteAccountSchema>;
export type ResetEncryptionSchema = ReturnType<typeof resetEncryptionSchema>;
export type DeleteOrganizationSchema = ReturnType<typeof deleteOrganizationSchema>;
export type SecretFormSchema = z.infer<ReturnType<typeof secretFormSchema>>;
export type UserFormSchema = z.infer<ReturnType<typeof userFormSchema>>;
export type WelcomeUserFormSchema = z.infer<ReturnType<typeof welcomeUserFormSchema>>;
export type MarketingFormSchema = z.infer<ReturnType<typeof marketingFormSchema>>;
export type OrganizationFormSchema = z.infer<ReturnType<typeof organizationFormSchema>>;
export type InviteOrganizationMemberFormSchema = z.infer<
	ReturnType<typeof inviteOrganizationMemberFormSchema>
>;
export type ManageOrganizationMemberFormSchema = z.infer<
	ReturnType<typeof manageOrganizationMemberFormSchema>
>;
export type SettingsFormSchema = ReturnType<typeof settingsFormSchema>;
export type ThemeFormSchema = ReturnType<typeof themeFormSchema>;
export type RevealSecretFormSchema = z.infer<ReturnType<typeof revealSecretFormSchema>>;
export type ContactFormSchema = ReturnType<typeof contactFormSchema>;
export type ApiTokenFormSchema = ReturnType<typeof apiKeyFormSchema>;
export type WhiteLabelDomainSchema = z.infer<ReturnType<typeof whiteLabelDomainSchema>>;
export type WhiteLabelMetaSchema = z.infer<ReturnType<typeof whiteLabelMetaSchema>>;
export type WhiteLabelSiteSchema = z.infer<ReturnType<typeof whiteLabelSiteSchema>>;
export type EncryptionSetupFormSchema = z.infer<ReturnType<typeof encryptionSetupFormSchema>>;
export type RecoverySetupFormSchema = z.infer<ReturnType<typeof recoverySetupFormSchema>>;
export type RecoveryVerifyFormSchema = z.infer<ReturnType<typeof recoveryVerifyFormSchema>>;
export type PasswordChangeWithEncryptionFormSchema = z.infer<
	ReturnType<typeof passwordChangeWithEncryptionFormSchema>
>;
export type SecretRequestFormSchema = z.infer<ReturnType<typeof secretRequestFormSchema>>;
export type SecretResponseFormSchema = z.infer<ReturnType<typeof secretResponseFormSchema>>;

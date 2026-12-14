import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';

import { billingPortalHref } from '#lib/billing-portal.ts';
import { redirectLocalized } from '#lib/i18n.ts';
import { m } from '#lib/paraglide/messages.js';
import {
	confirmEmailChange,
	requestEmailChange,
	saveUser,
	setupRecoveryKey,
	verifyCurrentPassword
} from '#lib/server/form/actions.ts';
import {
	confirmMfaSetup,
	disableMfa,
	regenerateMfaBackupCodes,
	startMfaSetup
} from '#lib/server/form/mfa-actions.ts';
import { userFormValidator } from '#lib/server/form/validators.ts';
import { getMfaStatus, getOrganizationsRequiringMfa } from '#lib/server/mfa.ts';
import stripeInstance, { getBillingSubscription, getOrgInvoices } from '#lib/server/stripe.ts';
import { getUserEncryptionKeyStore } from '#lib/server/user.ts';
import {
	changeEmailConfirmFormSchema,
	changeEmailRequestFormSchema,
	passwordFormSchema,
	recoverySetupFormSchema
} from '#lib/validators/formSchemas.ts';

import type { Actions, PageServerLoad } from './$types';

async function getProductName(subscription: import('stripe').Stripe.Subscription) {
	const productId = subscription.items.data[0]?.plan?.product;
	if (!productId || typeof productId !== 'string') return null;
	const product = await stripeInstance.products.retrieve(productId);
	return product.name;
}

export const load: PageServerLoad = async ({ locals }) => {
	const user = locals.user;
	if (!user) {
		return redirectLocalized(307, '/signup');
	}

	const [keyStore, mfaStatus, mfaRequiredBy] = await Promise.all([
		user.encryptionEnabled ? getUserEncryptionKeyStore(user.id) : null,
		getMfaStatus(user.id),
		getOrganizationsRequiringMfa(user.id)
	]);

	let subscription: import('stripe').Stripe.Subscription | null = null;
	let invoices: import('stripe').Stripe.Invoice[] = [];
	let stripePortalUrl: string | null = null;
	let planName: string | null = null;

	try {
		if (user.stripeCustomerId) {
			subscription = await getBillingSubscription(user.stripeCustomerId);
			if (subscription) {
				stripePortalUrl = billingPortalHref({ returnTo: 'profile' });
				[invoices, planName] = await Promise.all([
					getOrgInvoices(user.stripeCustomerId),
					getProductName(subscription)
				]);
			}
		}
	} catch (e) {
		console.error(e);
	}

	return {
		user,
		userForm: await userFormValidator(user),
		pageTitle: m.novel_proud_anaconda_zoom(),
		encryptionEnabled: user.encryptionEnabled ?? false,
		hasRecoveryKey: !!keyStore?.recoveryKeyHash,
		keyStore: keyStore
			? {
					pdkSalt: keyStore.pdkSalt,
					pdkIterations: keyStore.pdkIterations,
					encryptedMasterKey: keyStore.encryptedMasterKey
				}
			: null,
		recoveryPasswordForm: await superValidate(zod4(passwordFormSchema()), {
			id: 'recovery-password-form'
		}),
		recoveryForm: await superValidate(zod4(recoverySetupFormSchema()), {
			id: 'recovery-setup-form'
		}),
		changeEmailRequestForm: await superValidate(zod4(changeEmailRequestFormSchema()), {
			id: 'change-email-request-form'
		}),
		changeEmailConfirmForm: await superValidate(zod4(changeEmailConfirmFormSchema()), {
			id: 'change-email-confirm-form'
		}),
		subscription,
		invoices,
		stripePortalUrl,
		planName,
		mfaStatus,
		mfaRequiredBy
	};
};

export const actions: Actions = {
	saveUser,
	verifyCurrentPassword,
	setupRecoveryKey,
	requestEmailChange,
	confirmEmailChange,
	startMfaSetup,
	confirmMfaSetup,
	disableMfa,
	regenerateMfaBackupCodes
};

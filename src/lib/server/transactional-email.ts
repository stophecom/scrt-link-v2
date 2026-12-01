import { render } from 'svelte/server';

import { emailSupport } from '$lib/data/app';
import { wrapEmailDocument } from '$lib/emails/document';
import EmailContact from '$lib/emails/email-contact.svelte';
import EmailOrganizationInvitation from '$lib/emails/email-organization-invitation.svelte';
import EmailOtpVerification from '$lib/emails/email-otp-verification.svelte';
import EmailReadReceipt from '$lib/emails/email-read-receipt.svelte';
import EmailSecretRequestResponse from '$lib/emails/email-secret-request-response.svelte';
import EmailSubscriptionTrialStart from '$lib/emails/email-subscription-trial-start.svelte';
import EmailWelcome from '$lib/emails/email-welcome.svelte';
import { m } from '$lib/paraglide/messages.js';

import sendTransactionalEmail from './email';
import { devLog } from './logger';

export const sendVerificationEmail = async (email: string, code: string) => {
	const { head, body } = render(EmailOtpVerification, { props: { code } });
	await sendTransactionalEmail({
		subject: m.sunny_this_falcon_coax(),
		to: email,
		html: wrapEmailDocument(head, body)
	});
	devLog(`To ${email}: Your verification code is ${code}`);
};

export const sendWelcomeEmail = async (email: string, name?: string) => {
	const { head, body } = render(EmailWelcome, { props: { name } });
	await sendTransactionalEmail({
		subject: m.pink_crisp_snail_flow(),
		to: email,
		html: wrapEmailDocument(head, body)
	});
};

export const sendContactEmail = async (email: string, content: string) => {
	const { head, body } = render(EmailContact, { props: { message: content, email } });
	await sendTransactionalEmail({
		subject: `New message from ${email}`,
		to: emailSupport,
		html: wrapEmailDocument(head, body)
	});
};

export const sendReadReceiptEmail = async (
	email: string,
	receiptId: string,
	viewCount: number,
	viewLimit: number,
	isLastView: boolean
) => {
	const { head, body } = render(EmailReadReceipt, {
		props: { receiptId, viewCount, viewLimit, isLastView }
	});
	await sendTransactionalEmail({
		subject: m.slimy_broad_dachshund_lock(),
		to: email,
		html: wrapEmailDocument(head, body)
	});
	devLog(`Send read receipt to ${email}.`);
};

export const sendSubscriptionTrialStartEmail = async (
	email: string,
	planName: string,
	name?: string
) => {
	const { head, body } = render(EmailSubscriptionTrialStart, { props: { planName, name } });
	await sendTransactionalEmail({
		subject: m.level_every_chicken_fall(),
		to: email,
		html: wrapEmailDocument(head, body)
	});
};

export const sendSecretRequestResponseReceiptEmail = async (email: string, receiptId: string) => {
	const { head, body } = render(EmailSecretRequestResponse, { props: { receiptId } });
	await sendTransactionalEmail({
		subject: m.gold_tidy_crane_subject(),
		to: email,
		html: wrapEmailDocument(head, body)
	});
	devLog(`Send secret request response notification to ${email}.`);
};

export const sendOrganisationInvitationEmail = async (
	email: string,
	token: string,
	organizationName: string
) => {
	const { head, body } = render(EmailOrganizationInvitation, {
		props: { token, name: organizationName }
	});
	await sendTransactionalEmail({
		subject: m.formal_each_zebra_pull({ name: organizationName }),
		to: email,
		html: wrapEmailDocument(head, body)
	});
	devLog(`To ${email}:  Invitation OTP-token is ${token}`);
};

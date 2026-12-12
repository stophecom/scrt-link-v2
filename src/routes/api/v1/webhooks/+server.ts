import { json, type RequestHandler } from '@sveltejs/kit';
import { and, eq, lt, or } from 'drizzle-orm';
import Stripe from 'stripe';

import { AuditAction } from '#lib/data/audit.ts';
import { TierOptions } from '#lib/data/enums.ts';
import { tryRecordAuditEvent } from '#lib/server/audit.ts';
import { syncContact, syncOrganizationMembers } from '#lib/server/crm.ts';
import { db } from '#lib/server/db/index.ts';
import { organization, stripeWebhookEvent, user, whiteLabelSite } from '#lib/server/db/schema.ts';
import stripeInstance, {
	deriveTierFromSubscription,
	getActiveSubscription
} from '#lib/server/stripe.ts';
import { sendSubscriptionTrialStartEmail } from '#lib/server/transactional-email.ts';
import { STRIPE_WEBHOOK_SECRET } from '$app/env/private';

const webhookSecret: string = STRIPE_WEBHOOK_SECRET!;

/** Longer than any function invocation (Vercel max is 300s). */
const IN_FLIGHT_TIMEOUT_MS = 10 * 60 * 1000;

/** Best-effort extraction of the Stripe customer id for logging/filtering. */
const getCustomerId = (event: Stripe.Event): string | null => {
	const object = event.data.object as { customer?: string | Stripe.Customer | null };
	const customer = object?.customer;
	if (typeof customer === 'string') return customer;
	if (customer && typeof customer === 'object') return customer.id;
	return null;
};

/**
 * Resolves the tier a customer should currently have, based on their *live*
 * set of subscriptions in Stripe — NOT the status carried by a single event.
 * This makes handling order-independent and idempotent: a `canceled`/`deleted`
 * event for one subscription can no longer downgrade a customer who still holds
 * another active subscription.
 */
const resolveTargetTier = async (customerId: string): Promise<TierOptions> => {
	const activeSubscription = await getActiveSubscription(customerId);
	return activeSubscription
		? await deriveTierFromSubscription(activeSubscription)
		: TierOptions.CONFIDENTIAL;
};

const handleOrgSubscription = async (customerId: string): Promise<void> => {
	const targetTier = await resolveTargetTier(customerId);

	const [previous] = await db
		.select({ subscriptionTier: organization.subscriptionTier })
		.from(organization)
		.where(eq(organization.stripeCustomerId, customerId));

	const [orgResult] = await db
		.update(organization)
		.set({ subscriptionTier: targetTier })
		.where(eq(organization.stripeCustomerId, customerId))
		.returning();

	if (!orgResult) {
		console.warn(`[webhook] no org found for customerId ${customerId}`);
		return;
	}

	if (previous && previous.subscriptionTier !== targetTier) {
		await tryRecordAuditEvent({
			organizationId: orgResult.id,
			action: AuditAction.ORGANIZATION_PLAN_CHANGED,
			actor: { type: 'system' },
			target: { type: 'organization', id: orgResult.id, label: orgResult.name },
			metadata: { from: previous.subscriptionTier, to: targetTier }
		});
	}

	// No active subscription remains → unpublish the white-label site.
	if (targetTier === TierOptions.CONFIDENTIAL) {
		await db
			.update(whiteLabelSite)
			.set({ published: false })
			.where(eq(whiteLabelSite.organizationId, orgResult.id));
	}

	await syncOrganizationMembers(orgResult.id);

	console.log('✅ Org tier resolved:', customerId, targetTier);
};

const handleUserSubscription = async (event: Stripe.Event, customerId: string): Promise<void> => {
	const activeSubscription = await getActiveSubscription(customerId);
	const targetTier = activeSubscription
		? await deriveTierFromSubscription(activeSubscription)
		: TierOptions.CONFIDENTIAL;

	const [userResult] = await db
		.update(user)
		.set({ subscriptionTier: targetTier })
		.where(eq(user.stripeCustomerId, customerId))
		.returning();

	if (!userResult) {
		// A customer still paying for a plan must map to an account. Throwing marks
		// the event failed so Stripe retries, instead of acknowledging a payment
		// that upgraded nobody. A subscription that is no longer active, or is set
		// to cancel, grants nothing: deleting an account or org cancels at period
		// end, so its events keep arriving while the subscription is still active.
		const isRenewing =
			activeSubscription &&
			!activeSubscription.cancel_at_period_end &&
			!activeSubscription.cancel_at;
		if (isRenewing) {
			throw new Error(`No user or organization for paying customer ${customerId}.`);
		}
		console.warn(`[webhook] no user found for customerId ${customerId}`);
		return;
	}

	if (targetTier === TierOptions.CONFIDENTIAL) {
		// No active subscription remains → unpublish the white-label site.
		await db
			.update(whiteLabelSite)
			.set({ published: false })
			.where(eq(whiteLabelSite.userId, userResult.id));
		await syncContact(userResult.id);
		console.log('✅ User downgraded to Confidential:', customerId);
		return;
	}

	// Customer has an active/trialing subscription.
	// Send the trial email only on the initial `created` event to avoid duplicates.
	if (activeSubscription?.status === 'trialing' && event.type === 'customer.subscription.created') {
		await sendSubscriptionTrialStartEmail(userResult.email, targetTier, userResult.name || '');
	}

	await syncContact(userResult.id);

	console.log('✅ User tier resolved:', customerId, targetTier);
};

/** Dispatches a verified Stripe event. Throws on failure so the caller can
 *  mark the event failed and return a non-2xx, letting Stripe retry. */
const processEvent = async (event: Stripe.Event): Promise<void> => {
	switch (event.type) {
		case 'customer.subscription.created':
		case 'customer.subscription.deleted':
		case 'customer.subscription.updated': {
			const subscription = event.data.object as Stripe.Subscription;
			const customerId = subscription.customer as string;

			// Org billing takes priority over personal billing for a given customer.
			const [orgResult] = await db
				.select()
				.from(organization)
				.where(eq(organization.stripeCustomerId, customerId))
				.limit(1);

			if (orgResult) {
				await handleOrgSubscription(customerId);
			} else {
				await handleUserSubscription(event, customerId);
			}
			break;
		}

		default: {
			console.warn(`Unhandled event type: ${event.type}`);
		}
	}
};

export const POST: RequestHandler = async ({ request }) => {
	const rawBody = await request.text();
	const sig = request.headers.get('stripe-signature')!;

	let event: Stripe.Event;

	try {
		event = stripeInstance.webhooks.constructEvent(rawBody, sig, webhookSecret);
	} catch (e) {
		const errorMessage = e instanceof Error ? e.message : 'Unexpected error';
		console.error('[webhook] signature verification failed:', errorMessage);
		return new Response(errorMessage, { status: 400 });
	}

	// Idempotency + audit trail: record the event keyed on Stripe's event id.
	// `onConflictDoNothing` means a duplicate delivery inserts no new row.
	const [inserted] = await db
		.insert(stripeWebhookEvent)
		.values({
			eventId: event.id,
			type: event.type,
			customerId: getCustomerId(event),
			payload: event as unknown as Record<string, unknown>,
			status: 'received'
		})
		.onConflictDoNothing({ target: stripeWebhookEvent.eventId })
		.returning();

	if (!inserted) {
		// We've seen this event id before. Take it over only if the earlier attempt
		// failed or stalled (stuck longer than a function can run), and claim it in
		// the same statement: two retries arriving together must not both run it,
		// or side effects such as the trial email repeat.
		const [claimed] = await db
			.update(stripeWebhookEvent)
			.set({ status: 'received', error: null, createdAt: new Date() })
			.where(
				and(
					eq(stripeWebhookEvent.eventId, event.id),
					or(
						eq(stripeWebhookEvent.status, 'failed'),
						and(
							eq(stripeWebhookEvent.status, 'received'),
							lt(stripeWebhookEvent.createdAt, new Date(Date.now() - IN_FLIGHT_TIMEOUT_MS))
						)
					)
				)
			)
			.returning({ eventId: stripeWebhookEvent.eventId });

		if (!claimed) {
			const [existing] = await db
				.select({ status: stripeWebhookEvent.status })
				.from(stripeWebhookEvent)
				.where(eq(stripeWebhookEvent.eventId, event.id))
				.limit(1);

			if (existing?.status === 'processed') {
				console.log('[webhook] duplicate already processed, skipping:', event.id);
				return json({ success: true, duplicate: true });
			}

			// Another delivery is processing it: answer non-2xx so Stripe retries later.
			console.log('[webhook] event still being processed, deferring:', event.id);
			return new Response('Event is being processed.', { status: 409 });
		}
		console.log('[webhook] reprocessing failed or stalled event:', event.id);
	}

	try {
		await processEvent(event);

		await db
			.update(stripeWebhookEvent)
			.set({ status: 'processed', error: null, processedAt: new Date() })
			.where(eq(stripeWebhookEvent.eventId, event.id));

		return json({ success: true });
	} catch (e) {
		const errorMessage = e instanceof Error ? e.message : 'Unexpected error';
		console.error('[webhook] processing failed:', event.id, event.type, errorMessage);

		await db
			.update(stripeWebhookEvent)
			.set({ status: 'failed', error: errorMessage })
			.where(eq(stripeWebhookEvent.eventId, event.id));

		// Return 5xx so Stripe retries (with backoff, for ~3 days).
		return new Response(errorMessage, { status: 500 });
	}
};

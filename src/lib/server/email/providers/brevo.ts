import { BrevoClient, BrevoError } from '@getbrevo/brevo';

import { env } from '$env/dynamic/private';
import { BREVO_API, BREVO_MQL_LIST_ID } from '$env/static/private';

import { appName, emailNoReply } from '../../../data/app';
import type { ContactAttributeValue, CrmContact, EmailProvider } from '../types';

const brevo = new BrevoClient({ apiKey: BREVO_API });

// Brevo identifies contact lists by numeric id. Returns undefined when unset or invalid.
const listId = (value: string | undefined) => {
	const id = Number(value);
	return Number.isInteger(id) && id > 0 ? id : undefined;
};

// Every user (the "Users" list; "TEST Environment" outside production).
const usersListId = listId(BREVO_MQL_LIST_ID);
// Only users who consented to marketing email. Optional.
const newsletterListId = listId(env.BREVO_NEWSLETTER_LIST_ID);

const toRecipients = (to: string | string[]) =>
	(Array.isArray(to) ? to : [to]).map((email) => ({ email }));

// Brevo rejects null; an absent attribute is left unchanged.
const definedAttributes = (attributes: Record<string, ContactAttributeValue>) =>
	Object.fromEntries(Object.entries(attributes).filter(([, value]) => value !== null)) as Record<
		string,
		string | number | boolean
	>;

const listsFor = (contact: CrmContact) =>
	[usersListId, contact.newsletter ? newsletterListId : undefined].filter(
		(id): id is number => id !== undefined
	);

const chunk = <T>(items: T[], size: number) =>
	Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
		items.slice(i * size, i * size + size)
	);

const isStatus = (error: unknown, ...statuses: number[]) =>
	error instanceof BrevoError && statuses.includes(error.statusCode ?? 0);

export const brevoProvider: EmailProvider = {
	async send({ to, subject, html, replyTo }) {
		try {
			await brevo.transactionalEmails.sendTransacEmail({
				subject,
				htmlContent: html,
				sender: { name: appName, email: emailNoReply },
				to: toRecipients(to),
				...(replyTo ? { replyTo: { email: replyTo } } : {})
			});
		} catch (error) {
			console.error({ error });
		}
	},

	audiences: {
		async upsert(contact) {
			if (!usersListId) return;
			// updateEnabled updates the contact when it already exists.
			await brevo.contacts.createContact({
				email: contact.email,
				ext_id: contact.externalId,
				attributes: definedAttributes(contact.attributes),
				listIds: listsFor(contact),
				updateEnabled: true
			});
			if (!contact.newsletter && newsletterListId) {
				await brevo.contacts.updateContact({
					identifier: contact.email,
					unlinkListIds: [newsletterListId]
				});
			}
		},

		async delete(email) {
			if (!usersListId) return;
			try {
				await brevo.contacts.deleteContact({ identifier: email });
			} catch (error) {
				if (!isStatus(error, 404)) throw error;
			}
		},

		async import(contacts) {
			if (!usersListId || contacts.length === 0) return;
			const toItem = (contact: CrmContact) => ({
				email: contact.email,
				attributes: { ...definedAttributes(contact.attributes), EXT_ID: contact.externalId }
			});
			for (const newsletter of [true, false]) {
				const group = contacts.filter((contact) => contact.newsletter === newsletter);
				if (group.length === 0) continue;
				await brevo.contacts.importContacts({
					jsonBody: group.map(toItem),
					listIds: listsFor(group[0]),
					updateExistingContacts: true,
					emptyContactsAttributes: false,
					disableNotification: true
				});
			}
			// An import only adds to lists: take contacts without consent off the newsletter list.
			if (!newsletterListId) return;
			const optedOut = contacts.filter((contact) => !contact.newsletter);
			for (const emails of chunk(
				optedOut.map((contact) => contact.email),
				150
			)) {
				try {
					await brevo.contacts.removeContactFromList({
						listId: newsletterListId,
						body: { emails }
					});
				} catch (error) {
					// 400: none of these contacts is on the list.
					if (!isStatus(error, 400)) throw error;
				}
			}
		},

		async defineAttributes(attributes) {
			for (const { name, type } of attributes) {
				try {
					await brevo.contacts.createAttribute({
						attributeCategory: 'normal',
						attributeName: name,
						type
					});
				} catch (error) {
					// 400: the attribute already exists.
					if (!isStatus(error, 400)) throw error;
				}
			}
		}
	}
};

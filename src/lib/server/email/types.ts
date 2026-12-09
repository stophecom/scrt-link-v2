export type SendEmailParams = {
	to: string | string[];
	subject: string;
	html: string;
	replyTo?: string;
};

/** A contact attribute value. `null` means "unknown, leave as is". */
export type ContactAttributeValue = string | number | boolean | null;

export type ContactAttributeType = 'text' | 'float' | 'boolean' | 'date';

export type CrmContact = {
	email: string;
	/** Our user id, so the CRM can match the contact after an email change. */
	externalId: string;
	attributes: Record<string, ContactAttributeValue>;
	/** Consent to marketing email: the contact is on the newsletter list only when true. */
	newsletter: boolean;
	/**
	 * The user just opted in again: lift an earlier unsubscribe in the CRM. Only on an
	 * explicit opt-in, never on routine syncs, which would undo a pending unsubscribe.
	 */
	resubscribe?: boolean;
};

export interface EmailProvider {
	/** Send one transactional email. Failures are logged, not thrown. */
	send(params: SendEmailParams): Promise<void>;

	/**
	 * Marketing contacts (CRM). OPTIONAL — undefined for providers without a CRM
	 * (e.g. raw SMTP). Callers must null-check it. Methods throw on API errors.
	 */
	audiences?: {
		/** False when the CRM is not set up here (e.g. no list id): every method is a no-op. */
		configured: boolean;
		/** The ids of the CRM lists we manage (every user, the newsletter). */
		listIds: number[];
		/** Create or update one contact, its attributes and list membership. */
		upsert(contact: CrmContact): Promise<void>;
		/** Delete a contact. A contact that does not exist is not an error. */
		delete(email: string): Promise<void>;
		/** Create or update many contacts in one asynchronous import (slow: not for request paths). */
		import(contacts: CrmContact[]): Promise<void>;
		/** Create the attributes that do not exist yet. */
		defineAttributes(attributes: { name: string; type: ContactAttributeType }[]): Promise<void>;
		/**
		 * Emails of every contact that unsubscribed from marketing email in the CRM
		 * (the link in an email, a spam complaint, or by an admin), lower-cased.
		 */
		unsubscribed(): Promise<string[]>;
		/** When the contact last unsubscribed, or null if unknown (or no such contact). */
		unsubscribedAt(email: string): Promise<Date | null>;
	};
}

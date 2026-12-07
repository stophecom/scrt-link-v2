import { beforeEach, describe, expect, test, vi } from 'vitest';

import type { CrmContact } from '../types';

const contacts = vi.hoisted(() => ({
	updateContact: vi.fn(),
	createContact: vi.fn(),
	deleteContact: vi.fn(),
	importContacts: vi.fn(),
	removeContactFromList: vi.fn(),
	createAttribute: vi.fn(),
	getAttributes: vi.fn()
}));

vi.mock('@getbrevo/brevo', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@getbrevo/brevo')>();
	return {
		...actual,
		BrevoClient: class {
			contacts = contacts;
			transactionalEmails = { sendTransacEmail: vi.fn() };
		}
	};
});
vi.mock('$env/static/private', () => ({ BREVO_API: 'key', BREVO_MQL_LIST_ID: '2' }));
vi.mock('$env/dynamic/private', () => ({ env: { BREVO_NEWSLETTER_LIST_ID: '7' } }));

const { BrevoError } = await import('@getbrevo/brevo');
const { brevoProvider } = await import('./brevo');
const audiences = brevoProvider.audiences!;

const contact = (overrides: Partial<CrmContact> = {}): CrmContact => ({
	email: 'jane@acme.example',
	externalId: 'user-1',
	attributes: { PLAN: 'Secret', LAST_LOGIN: null },
	newsletter: false,
	...overrides
});

const notFound = () => new BrevoError({ message: 'Contact does not exist', statusCode: 404 });

beforeEach(() => {
	for (const fn of Object.values(contacts)) fn.mockReset();
});

describe('brevo provider: upsert', () => {
	test('updates the contact linked to our user id, with a short timeout', async () => {
		await audiences.upsert(contact());

		expect(contacts.updateContact).toHaveBeenCalledWith(
			{
				identifier: 'user-1',
				identifierType: 'ext_id',
				// null attributes are left out; EMAIL follows an email change.
				attributes: { PLAN: 'Secret', EMAIL: 'jane@acme.example' },
				listIds: [2],
				unlinkListIds: [7]
			},
			{ timeoutInSeconds: 5, maxRetries: 0 }
		);
		expect(contacts.createContact).not.toHaveBeenCalled();
	});

	test('opted-in contacts join the newsletter list', async () => {
		await audiences.upsert(contact({ newsletter: true }));

		const [request] = contacts.updateContact.mock.calls[0];
		expect(request.listIds).toEqual([2, 7]);
		expect(request).not.toHaveProperty('unlinkListIds');
	});

	test('a contact not linked yet is created or matched by email and linked', async () => {
		contacts.updateContact.mockRejectedValueOnce(notFound());

		await audiences.upsert(contact());

		expect(contacts.createContact).toHaveBeenCalledWith(
			{
				email: 'jane@acme.example',
				ext_id: 'user-1',
				attributes: { PLAN: 'Secret' },
				listIds: [2],
				updateEnabled: true
			},
			{ timeoutInSeconds: 5, maxRetries: 0 }
		);
		// Then off the newsletter list, by email.
		expect(contacts.updateContact).toHaveBeenLastCalledWith(
			{ identifier: 'jane@acme.example', unlinkListIds: [7] },
			{ timeoutInSeconds: 5, maxRetries: 0 }
		);
	});

	test('other errors are thrown, not turned into a create', async () => {
		contacts.updateContact.mockRejectedValueOnce(
			new BrevoError({ message: 'Too many requests', statusCode: 429 })
		);

		await expect(audiences.upsert(contact())).rejects.toThrow('Too many requests');
		expect(contacts.createContact).not.toHaveBeenCalled();
	});
});

describe('brevo provider: import', () => {
	test('sends booleans as "Yes"/"No", which is all the import endpoint accepts', async () => {
		await audiences.import([
			contact({ attributes: { PLAN: 'Secret', WORK_EMAIL: true, MARKETING_OPT_IN: false } })
		]);

		const [request] = contacts.importContacts.mock.calls[0];
		expect(request.jsonBody).toEqual([
			{
				email: 'jane@acme.example',
				attributes: { PLAN: 'Secret', WORK_EMAIL: 'Yes', MARKETING_OPT_IN: 'No', EXT_ID: 'user-1' }
			}
		]);
	});

	test('the live upsert keeps real booleans', async () => {
		await audiences.upsert(contact({ attributes: { WORK_EMAIL: false } }));

		const [request] = contacts.updateContact.mock.calls[0];
		expect(request.attributes.WORK_EMAIL).toBe(false);
	});
});

describe('brevo provider: delete', () => {
	test('a contact that does not exist is not an error', async () => {
		contacts.deleteContact.mockRejectedValueOnce(notFound());
		await expect(audiences.delete('gone@acme.example')).resolves.toBeUndefined();
	});
});

describe('brevo provider: defineAttributes', () => {
	test('creates only missing attributes and does not hide failures', async () => {
		contacts.getAttributes.mockResolvedValue({
			attributes: [{ name: 'PLAN', category: 'normal' }]
		});

		await audiences.defineAttributes([
			{ name: 'PLAN', type: 'text' },
			{ name: 'LAST_LOGIN', type: 'date' }
		]);
		expect(contacts.createAttribute).toHaveBeenCalledTimes(1);
		expect(contacts.createAttribute).toHaveBeenCalledWith({
			attributeCategory: 'normal',
			attributeName: 'LAST_LOGIN',
			type: 'date'
		});

		contacts.createAttribute.mockRejectedValueOnce(
			new BrevoError({ message: 'Invalid type', statusCode: 400 })
		);
		await expect(
			audiences.defineAttributes([{ name: 'ORG_SEATS', type: 'float' }])
		).rejects.toThrow('Invalid type');
	});
});

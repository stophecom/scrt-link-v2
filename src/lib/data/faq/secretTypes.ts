import { SecretType } from '#lib/data/enums.ts';
import { m } from '#lib/paraglide/messages.js';

type FaqItem = { heading: string; body: string };

// How encryption works: shared by every secret-type page.
const encryptionFaq = (): FaqItem[] => [
	{ heading: m.faq_encryption_how_heading(), body: m.faq_encryption_how_body() },
	{ heading: m.faq_encryption_password_heading(), body: m.faq_encryption_password_body() },
	{ heading: m.faq_encryption_verify_heading(), body: m.faq_encryption_verify_body() }
];

// FAQ shown on the individual secret pages (/text, /file, …): type-specific, then encryption.
export const secretTypeFaq = (type: SecretType): FaqItem[] => [
	...typeFaq(type),
	...encryptionFaq()
];

const typeFaq = (type: SecretType): FaqItem[] => {
	switch (type) {
		case SecretType.TEXT:
			return [
				{ heading: m.faq_text_how_heading(), body: m.faq_text_how_body() },
				{ heading: m.faq_text_privacy_heading(), body: m.faq_text_privacy_body() },
				{ heading: m.faq_text_after_heading(), body: m.faq_text_after_body() },
				{ heading: m.faq_text_password_heading(), body: m.faq_text_password_body() },
				{ heading: m.faq_text_account_heading(), body: m.faq_text_account_body() }
			];
		case SecretType.FILE:
			return [
				{ heading: m.faq_file_how_heading(), body: m.faq_file_how_body() },
				{ heading: m.faq_file_size_heading(), body: m.faq_file_size_body() },
				{ heading: m.faq_file_privacy_heading(), body: m.faq_file_privacy_body() },
				{ heading: m.faq_file_after_heading(), body: m.faq_file_after_body() },
				{ heading: m.faq_file_types_heading(), body: m.faq_file_types_body() }
			];
		case SecretType.SNAP:
			return [
				{ heading: m.faq_snap_what_heading(), body: m.faq_snap_what_body() },
				{ heading: m.faq_snap_duration_heading(), body: m.faq_snap_duration_body() },
				{ heading: m.faq_snap_screenshot_heading(), body: m.faq_snap_screenshot_body() },
				{ heading: m.faq_snap_privacy_heading(), body: m.faq_snap_privacy_body() },
				{ heading: m.faq_snap_account_heading(), body: m.faq_snap_account_body() }
			];
		case SecretType.REDIRECT:
			return [
				{ heading: m.faq_redirect_what_heading(), body: m.faq_redirect_what_body() },
				{ heading: m.faq_redirect_when_heading(), body: m.faq_redirect_when_body() },
				{ heading: m.faq_redirect_reuse_heading(), body: m.faq_redirect_reuse_body() },
				{ heading: m.faq_redirect_privacy_heading(), body: m.faq_redirect_privacy_body() },
				{ heading: m.faq_redirect_account_heading(), body: m.faq_redirect_account_body() }
			];
		case SecretType.NEOGRAM:
			return [
				{ heading: m.faq_neogram_what_heading(), body: m.faq_neogram_what_body() },
				{ heading: m.faq_neogram_difference_heading(), body: m.faq_neogram_difference_body() },
				{ heading: m.faq_neogram_duration_heading(), body: m.faq_neogram_duration_body() },
				{ heading: m.faq_neogram_privacy_heading(), body: m.faq_neogram_privacy_body() },
				{ heading: m.faq_neogram_account_heading(), body: m.faq_neogram_account_body() }
			];
		default:
			return [];
	}
};

// FAQ shown on /request: request-specific, then encryption.
export const secretRequestFaq = (): FaqItem[] => [
	{ heading: m.faq_request_what_heading(), body: m.faq_request_what_body() },
	{ heading: m.faq_request_responder_heading(), body: m.faq_request_responder_body() },
	{ heading: m.faq_request_plan_heading(), body: m.faq_request_plan_body() },
	{ heading: m.faq_request_after_heading(), body: m.faq_request_after_body() },
	...encryptionFaq()
];

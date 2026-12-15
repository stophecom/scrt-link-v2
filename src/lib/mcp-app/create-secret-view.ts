// Create-secret view of the scrt.link MCP App. Runs in the chat client's sandboxed iframe
// (bundled into create-secret-view.html by vite-plugin.ts). The person types the secret
// here; it's encrypted with a key generated here, only ciphertext goes to the server
// (app-only `store_secret` tool, via the host), and the link is shown here only.
//
// Never pass the secret, password or link to sendMessage, updateModelContext, sendLog or
// openLink: those reach the model or leave the frame.

import {
	App,
	applyDocumentTheme,
	applyHostFonts,
	applyHostStyleVariables,
	type McpUiHostContext
} from '@modelcontextprotocol/ext-apps/app-with-deps';
import messages from 'mcp-app:messages';

import { DAY, MIN } from '#lib/data/units.ts';

import { sealTextSecret } from './seal.ts';

type CreateSecretResult = {
	origin: string;
	publicNote: string | null;
	maxLength: number;
	passwordAllowed: boolean;
	/** Expiration choices in ms; empty when the plan offers none (default only). */
	expirationOptions: number[];
	defaultExpiresIn: number;
};

type Locale = string;

const locales = Object.keys(messages);

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const form = $<HTMLFormElement>('create');
const content = $<HTMLTextAreaElement>('content');
const counter = $('counter');
const submit = $<HTMLButtonElement>('submit');
const errorBox = $('error');
const publicNoteBox = $('public-note');
const options = $('options');
const passwordField = $('password-field');
const password = $<HTMLInputElement>('password');
const expiresField = $('expires-field');
const expires = $<HTMLSelectElement>('expires');
const result = $('result');
const resultInfo = $('result-info');
const linkInput = $<HTMLInputElement>('link');
const copyButton = $<HTMLButtonElement>('copy');
const copyStatus = $('copy-status');
const loading = $('loading');

let settings: CreateSecretResult | undefined;

// --- Language ---

// Only this view's strings, per locale (vite-plugin.ts). English fills any gap.
let locale: Locale = 'en';

/** The message `key` in the current locale, with `{name}` placeholders filled. */
const msg = (key: string, params: Record<string, string | number> = {}) =>
	(messages[locale]?.[key] ?? messages.en[key] ?? key).replace(/\{(\w+)\}/g, (match, name) =>
		name in params ? String(params[name]) : match
	);

/** Maps a BCP 47 tag (the host's locale, e.g. "de-CH") to a supported locale. */
const toLocale = (tag: string | undefined): Locale => {
	if (!tag) return 'en';
	const exact = locales.find((l) => l.toLowerCase() === tag.toLowerCase());
	if (exact) return exact;
	const language = tag.split('-')[0].toLowerCase();
	if (language === 'zh') return 'zh-CN';
	if (language === 'nb' || language === 'nn') return 'no';
	return locales.find((l) => l === language) ?? 'en';
};

const applyTexts = () => {
	document.documentElement.lang = locale;
	$('title').textContent = msg('mcp_app_title');
	$('intro').textContent = msg('mcp_app_intro');
	content.setAttribute('aria-label', msg('mcp_app_secret_label'));
	content.placeholder = msg('mcp_app_secret_placeholder');
	$('password-label').textContent = msg('mcp_app_password_label');
	$('expires-label').textContent = msg('mcp_app_expires_label');
	submit.textContent = msg('mcp_app_create');
	$('result-title').textContent = msg('mcp_app_result_title');
	linkInput.setAttribute('aria-label', msg('mcp_app_link_label'));
	copyButton.textContent = msg('mcp_app_copy');
	if (settings) fillExpirationOptions(settings);
	if (settings?.publicNote) {
		publicNoteBox.textContent = msg('mcp_app_public_note', { note: settings.publicNote });
	}
};

/** The website's labels for the expiration choices (#lib/data/secretSettings.ts). */
const expirationLabel = (ms: number) => {
	if (ms === 10 * MIN) return msg('sleek_away_gull_gaze', { amount: 10 });
	if (ms === 60 * MIN) return msg('close_pink_ant_radiate');
	if (ms === DAY) return msg('secret_expiration_one_day');
	if (ms === 7 * DAY) return msg('secret_expiration_one_week');
	if (ms === 30 * DAY) return msg('secret_expiration_one_month');
	return `${Math.round(ms / MIN)} min`;
};

const fillExpirationOptions = (next: CreateSecretResult) => {
	const selected = Number(expires.value) || next.defaultExpiresIn;
	expires.replaceChildren(
		...next.expirationOptions.map((ms) => {
			const option = new Option(expirationLabel(ms), String(ms));
			option.selected = ms === selected;
			return option;
		})
	);
};

// --- Host context ---

const applyHostContext = (context: McpUiHostContext | undefined) => {
	if (!context) return;
	if (context.theme) applyDocumentTheme(context.theme);
	if (context.styles?.variables) applyHostStyleVariables(context.styles.variables);
	if (context.styles?.css?.fonts) applyHostFonts(context.styles.css.fonts);
	if (context.locale && toLocale(context.locale) !== locale) {
		locale = toLocale(context.locale);
		applyTexts();
	}
};

// --- Form ---

const updateCounter = () => {
	if (!settings) return;
	counter.textContent = `${content.value.length} / ${settings.maxLength}`;
	submit.disabled = content.value.trim().length === 0;
};

const showError = (detail?: string) => {
	errorBox.textContent = detail ? `${msg('mcp_app_error')} ${detail}` : msg('mcp_app_error');
	errorBox.hidden = false;
};

const showForm = (next: CreateSecretResult) => {
	settings = next;
	content.maxLength = next.maxLength;
	if (next.publicNote) {
		publicNoteBox.textContent = msg('mcp_app_public_note', { note: next.publicNote });
		publicNoteBox.hidden = false;
	}
	passwordField.hidden = !next.passwordAllowed;
	expiresField.hidden = next.expirationOptions.length === 0;
	options.hidden = passwordField.hidden && expiresField.hidden;
	fillExpirationOptions(next);
	loading.hidden = true;
	form.hidden = false;
	updateCounter();
	content.focus();
};

const formatExpiry = (iso: string) =>
	new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });

const app = new App({ name: 'scrt.link create secret', version: '0.2.0' }, {});

const create = async (event: SubmitEvent) => {
	event.preventDefault();
	if (!settings) return;
	const secret = content.value;
	if (!secret.trim()) return;
	const secretPassword = settings.passwordAllowed ? password.value : '';
	const expiresIn = settings.expirationOptions.length
		? Number(expires.value)
		: settings.defaultExpiresIn;

	errorBox.hidden = true;
	submit.disabled = true;
	submit.textContent = msg('mcp_app_encrypting');

	try {
		const sealed = await sealTextSecret(secret, {
			origin: settings.origin,
			password: secretPassword || undefined
		});
		const stored = await app.callServerTool({
			name: 'store_secret',
			arguments: {
				...sealed.body,
				expiresIn,
				...(secretPassword ? { password: secretPassword } : {}),
				...(settings.publicNote ? { publicNote: settings.publicNote } : {})
			}
		});
		if (stored.isError) {
			const message = stored.content?.find((item) => item.type === 'text');
			throw new Error(message && 'text' in message ? message.text : undefined);
		}

		const { expiresAt } = (stored.structuredContent ?? {}) as { expiresAt?: string };
		// Drop the plaintext from the page as soon as it's encrypted and stored.
		content.value = '';
		password.value = '';
		form.hidden = true;
		linkInput.value = sealed.link;
		resultInfo.textContent = msg('mcp_app_result_info', {
			date: expiresAt ? formatExpiry(expiresAt) : ''
		});
		result.hidden = false;
		linkInput.select();

		// Metadata only, so the assistant knows it worked. Never the link or the password.
		if (app.getHostCapabilities()?.updateModelContext) {
			await app
				.updateModelContext({
					content: [
						{
							type: 'text',
							text: `The user created a one-time scrt.link secret link${expiresAt ? ` (expires ${expiresAt})` : ''}${secretPassword ? ', protected with a password' : ''}. The link was shown only to them in the form; you can't see it.`
						}
					]
				})
				.catch(() => undefined);
		}
	} catch (e) {
		showError(e instanceof Error && e.message ? e.message : undefined);
		submit.disabled = false;
	} finally {
		submit.textContent = msg('mcp_app_create');
	}
};

// --- Copy ---

const copy = async () => {
	try {
		// Sandboxed frames only get clipboard access when the host grants clipboard-write.
		await navigator.clipboard.writeText(linkInput.value);
		copyStatus.textContent = msg('mcp_app_copied');
	} catch {
		linkInput.select();
		copyStatus.textContent = msg('mcp_app_copy_blocked');
	}
};

// --- Start ---

content.addEventListener('input', updateCounter);
form.addEventListener('submit', create);
copyButton.addEventListener('click', copy);

app.ontoolresult = (params) => {
	const next = params.structuredContent as CreateSecretResult | undefined;
	if (next?.origin) showForm(next);
};
app.onhostcontextchanged = applyHostContext;

locale = toLocale(navigator.language);
applyTexts();
await app.connect();
applyHostContext(app.getHostContext());

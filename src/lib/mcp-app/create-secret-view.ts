// Create-secret view of the scrt.link MCP App. Runs in the chat client's sandboxed iframe
// (bundled into create-secret-view.html by vite-plugin.ts). The person types the secret
// here; it's encrypted with a key generated here, only ciphertext goes to the server
// (app-only `store_secret` tool, via the host), and the link is shown here only.
//
// Never pass the secret, password or link to updateModelContext, openLink or any other
// host request: those reach the model or leave the frame.

import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import messages from 'mcp-app:messages';

import { DAY, MIN } from '#lib/data/units.ts';
import type { StoreSecretErrorCode } from '#lib/server/mcp-app.ts';

import { HostClient, type ToolResult } from './host-client.ts';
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

const locales = Object.keys(messages);

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const loading = $('loading');
const form = $<HTMLFormElement>('create');
const note = $('note');
const content = $<HTMLTextAreaElement>('content');
const plan = $('plan');
const upgrade = $<HTMLAnchorElement>('upgrade');
const count = $('count');
const options = $('options');
const passwordField = $('password-field');
const password = $<HTMLInputElement>('password');
const expiresField = $('expires-field');
const expires = $<HTMLSelectElement>('expires');
const errorBox = $('error');
const submit = $<HTMLButtonElement>('submit');
const spinner = $('spinner');
const result = $('result');
const linkOutput = $<HTMLOutputElement>('link');
const copyButton = $<HTMLButtonElement>('copy');
const copyIcon = $('copy-icon');
const copyStatus = $('copy-status');

let settings: CreateSecretResult | undefined;
let busy = false;

// --- Language ---

// Only this view's strings, per locale (vite-plugin.ts). English fills any gap.
let locale = 'en';
let timeZone: string | undefined;

/** The message `key` in the current locale, with `{name}` placeholders filled. */
const msg = (key: string, params: Record<string, string | number> = {}) =>
	(messages[locale]?.[key] ?? messages.en[key] ?? key).replace(/\{(\w+)\}/g, (match, name) =>
		name in params ? String(params[name]) : match
	);

/** Maps a BCP 47 tag (the host's locale, e.g. "de-CH") to a supported locale. */
const toLocale = (tag: string | undefined) => {
	if (!tag) return 'en';
	const exact = locales.find((l) => l.toLowerCase() === tag.toLowerCase());
	if (exact) return exact;
	const language = tag.split('-')[0].toLowerCase();
	if (language === 'zh') return 'zh-CN';
	if (language === 'nb' || language === 'nn') return 'no';
	return locales.find((l) => l === language) ?? 'en';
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

const formatDate = (iso: string) =>
	new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });

const applyTexts = () => {
	document.documentElement.lang = locale;
	for (const el of document.querySelectorAll<HTMLElement>('[data-text]')) {
		el.textContent = msg(el.dataset.text!);
	}
	for (const el of document.querySelectorAll<HTMLElement>('[data-label]')) {
		el.setAttribute('aria-label', msg(el.dataset.label!));
	}
	content.placeholder = msg('mcp_app_secret_placeholder_here');
	password.placeholder = msg('mcp_app_password_placeholder');
	$('submit-text').textContent = msg(busy ? 'mcp_app_encrypting' : 'mcp_app_create');
	$('copy-text').textContent = msg('mcp_app_copy');
	if (settings) applySettings(settings);
};

// --- Host context ---

const applyHostContext = (context: McpUiHostContext) => {
	const root = document.documentElement;
	if (context.theme) {
		root.dataset.theme = context.theme;
		root.style.colorScheme = context.theme;
	}
	for (const [name, value] of Object.entries(context.styles?.variables ?? {})) {
		if (value) root.style.setProperty(name, value);
	}
	const fonts = context.styles?.css?.fonts;
	if (fonts && !document.getElementById('host-fonts')) {
		const style = document.createElement('style');
		style.id = 'host-fonts';
		style.textContent = fonts;
		document.head.append(style);
	}
	timeZone = context.timeZone;
	const next = toLocale(context.locale ?? navigator.language);
	if (next !== locale) {
		locale = next;
		applyTexts();
	}
};

// --- Form ---

/** Character count: always on the free plan's short limit, near the limit otherwise. */
const updateCount = () => {
	if (!settings) return;
	const { length } = content.value;
	const { maxLength } = settings;
	const showCount = maxLength <= 1000 || length > maxLength * 0.9;
	count.textContent = showCount ? `${length} / ${maxLength}` : '';
	count.classList.toggle('over', length >= maxLength);
	submit.disabled = busy || content.value.trim().length === 0;
};

/** Renders the plan's options (also on a language change). */
const applySettings = (next: CreateSecretResult) => {
	settings = next;
	content.maxLength = next.maxLength;

	note.hidden = !next.publicNote;
	$('note-text').textContent = next.publicNote ?? '';

	const isLimited = !next.passwordAllowed && next.expirationOptions.length === 0;
	plan.hidden = !isLimited;
	$('plan-text').textContent = msg('mcp_app_free_plan', {
		max: next.maxLength,
		expiry: expirationLabel(next.defaultExpiresIn)
	});
	upgrade.hidden = !client.hostCapabilities.openLinks;

	passwordField.hidden = !next.passwordAllowed;
	expiresField.hidden = next.expirationOptions.length === 0;
	options.hidden = passwordField.hidden && expiresField.hidden;
	const selected = Number(expires.value) || next.defaultExpiresIn;
	expires.replaceChildren(
		...next.expirationOptions.map((ms) => {
			const option = new Option(expirationLabel(ms), String(ms));
			option.selected = ms === selected;
			return option;
		})
	);
	updateCount();
};

const showForm = (next: CreateSecretResult) => {
	applySettings(next);
	loading.hidden = true;
	result.hidden = true;
	form.hidden = false;
	content.focus();
};

const setBusy = (next: boolean) => {
	busy = next;
	submit.setAttribute('aria-busy', String(next));
	// An SVG element has no `hidden` property, only the attribute.
	spinner.toggleAttribute('hidden', !next);
	$('submit-text').textContent = msg(next ? 'mcp_app_encrypting' : 'mcp_app_create');
	content.readOnly = next;
	password.disabled = next;
	expires.disabled = next;
	updateCount();
};

// --- Errors ---

type Failure = { title: string; detail?: string };

// A host reports an expired or revoked sign-in in its own words.
const SIGNED_OUT =
	/\b(401|403|unauthori[sz]ed|forbidden|invalid[_ ]token|sign(?:ed)?[ -]?in|log(?:ged)?[ -]?in|re-?auth)/i;

/** What went wrong, from a `store_secret` error result. */
const toolFailure = (stored: ToolResult): Failure => {
	const code = stored.structuredContent?.code as StoreSecretErrorCode | undefined;
	if (code === 'rate_limited') {
		return { title: msg('mcp_app_error_rate_title'), detail: msg('mcp_app_error_rate_detail') };
	}
	if (code === 'plan_option') return { title: msg('mcp_app_error_plan') };
	const text = stored.content?.find((item) => item.type === 'text')?.text;
	if (!code && text && SIGNED_OUT.test(text)) {
		return { title: msg('mcp_app_error_auth_title'), detail: msg('mcp_app_error_auth_detail') };
	}
	return { title: msg('mcp_app_error'), detail: text };
};

/**
 * What went wrong, from a failed host request: no answer, or the host's error (it couldn't
 * reach the server, or the server refused the sign-in).
 */
const requestFailure = (error: unknown): Failure => {
	const text = error instanceof Error ? error.message : '';
	if (SIGNED_OUT.test(text)) {
		return { title: msg('mcp_app_error_auth_title'), detail: msg('mcp_app_error_auth_detail') };
	}
	return {
		title: msg('mcp_app_error_network_title'),
		detail: msg('mcp_app_error_network_detail')
	};
};

const showError = ({ title, detail }: Failure) => {
	$('error-title').textContent = title;
	$('error-detail').textContent = detail ?? '';
	errorBox.hidden = false;
};

// --- Create ---

const client = new HostClient({ name: 'scrt.link create secret', version: '0.3.0' });

const create = async (event: SubmitEvent) => {
	event.preventDefault();
	if (!settings || busy) return;
	const secret = content.value;
	if (!secret.trim()) return;
	const secretPassword = settings.passwordAllowed ? password.value : '';
	const expiresIn = settings.expirationOptions.length
		? Number(expires.value)
		: settings.defaultExpiresIn;

	errorBox.hidden = true;
	setBusy(true);

	let sealed;
	let stored;
	try {
		sealed = await sealTextSecret(secret, {
			origin: settings.origin,
			password: secretPassword || undefined
		});
		stored = await client.callServerTool('store_secret', {
			...sealed.body,
			expiresIn,
			...(secretPassword ? { password: secretPassword } : {}),
			...(settings.publicNote ? { publicNote: settings.publicNote } : {})
		});
	} catch (error) {
		setBusy(false);
		showError(requestFailure(error));
		return;
	}
	setBusy(false);
	if (stored.isError) {
		showError(toolFailure(stored));
		return;
	}

	const { expiresAt } = (stored.structuredContent ?? {}) as { expiresAt?: string };
	// Drop the plaintext from the page as soon as it's encrypted and stored.
	content.value = '';
	password.value = '';
	showResult(sealed.link, expiresAt, Boolean(secretPassword));

	// Metadata only, so the assistant knows it worked. Never the link or the password.
	await client
		.updateModelContext(
			`The user created a one-time scrt.link secret link${expiresAt ? ` (expires ${expiresAt})` : ''}${secretPassword ? ', protected with a password' : ''}. The link was shown only to them in the form; you can't see it.`
		)
		.catch(() => undefined);
};

// --- Result ---

const showResult = (link: string, expiresAt: string | undefined, hasPassword: boolean) => {
	linkOutput.value = link;
	$('fact-expiry').hidden = !expiresAt;
	$('expiry-text').textContent = expiresAt
		? msg('mcp_app_until', { date: formatDate(expiresAt) })
		: '';
	$('fact-password').hidden = !hasPassword;
	copyIcon.setAttribute('href', '#i-copy');
	$('copy-text').textContent = msg('mcp_app_copy');
	copyStatus.textContent = msg('mcp_app_copy_now');
	form.hidden = true;
	result.hidden = false;
	copyButton.focus();
};

const selectLink = () => {
	const range = document.createRange();
	range.selectNodeContents(linkOutput);
	getSelection()?.removeAllRanges();
	getSelection()?.addRange(range);
};

const copy = async () => {
	try {
		// Sandboxed frames only get clipboard access when the host grants clipboard-write.
		await navigator.clipboard.writeText(linkOutput.value);
		copyIcon.setAttribute('href', '#i-check');
		$('copy-text').textContent = msg('mcp_app_copied_short');
	} catch {
		selectLink();
		copyStatus.textContent = msg('mcp_app_copy_blocked');
	}
};

/** Back to an empty form for another secret; the link is gone from the page. */
const again = () => {
	linkOutput.value = '';
	errorBox.hidden = true;
	if (settings) showForm(settings);
};

// --- Start ---

content.addEventListener('input', updateCount);
form.addEventListener('submit', create);
copyButton.addEventListener('click', copy);
$('again').addEventListener('click', again);
upgrade.addEventListener('click', (event) => {
	event.preventDefault();
	if (settings) client.openLink(`${settings.origin}/pricing`).catch(() => undefined);
});

client.ontoolresult = (params) => {
	const next = params.structuredContent as CreateSecretResult | undefined;
	if (next?.origin) showForm(next);
};
client.onhostcontextchanged = applyHostContext;

locale = toLocale(navigator.language);
applyTexts();
await client.connect();
applyHostContext(client.hostContext);

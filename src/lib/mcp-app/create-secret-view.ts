// Create-secret view of the scrt.link MCP App. Runs in the chat client's sandboxed iframe
// (bundled into create-secret-view.html by vite-plugin.ts). The person types the secret
// here; it's encrypted with a key generated here, only ciphertext goes to the server
// (app-only `store_secret` tool, via the host), and the link is shown here only.
//
// Never pass the secret or the link to sendMessage, updateModelContext, sendLog or
// openLink: those reach the model or leave the frame.

import {
	App,
	applyDocumentTheme,
	applyHostFonts,
	applyHostStyleVariables,
	type McpUiHostContext
} from '@modelcontextprotocol/ext-apps/app-with-deps';

import { sealTextSecret } from './seal.ts';

type CreateSecretResult = {
	origin: string;
	publicNote: string | null;
	maxLength: number;
	expiresIn: number;
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const form = $<HTMLFormElement>('create');
const content = $<HTMLTextAreaElement>('content');
const counter = $('counter');
const submit = $<HTMLButtonElement>('submit');
const errorBox = $('error');
const publicNoteBox = $('public-note');
const result = $('result');
const resultInfo = $('result-info');
const linkInput = $<HTMLInputElement>('link');
const copyButton = $<HTMLButtonElement>('copy');
const copyStatus = $('copy-status');
const loading = $('loading');

let settings: CreateSecretResult | undefined;

// --- Host context ---

const applyHostContext = (context: McpUiHostContext | undefined) => {
	if (!context) return;
	if (context.theme) applyDocumentTheme(context.theme);
	if (context.styles?.variables) applyHostStyleVariables(context.styles.variables);
	if (context.styles?.css?.fonts) applyHostFonts(context.styles.css.fonts);
};

// --- Form ---

const updateCounter = () => {
	if (!settings) return;
	counter.textContent = `${content.value.length} / ${settings.maxLength}`;
	submit.disabled = content.value.trim().length === 0;
};

const showError = (message: string) => {
	errorBox.textContent = message;
	errorBox.hidden = false;
};

const showForm = (next: CreateSecretResult) => {
	settings = next;
	content.maxLength = next.maxLength;
	if (next.publicNote) {
		publicNoteBox.textContent = `Note for the recipient: ${next.publicNote}`;
		publicNoteBox.hidden = false;
	}
	loading.hidden = true;
	form.hidden = false;
	updateCounter();
	content.focus();
};

const formatExpiry = (iso: string) =>
	new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const app = new App({ name: 'scrt.link create secret', version: '0.1.0' }, {});

const create = async (event: SubmitEvent) => {
	event.preventDefault();
	if (!settings) return;
	const secret = content.value;
	if (!secret.trim()) return;

	errorBox.hidden = true;
	submit.disabled = true;
	submit.textContent = 'Encrypting…';

	try {
		const sealed = await sealTextSecret(secret, { origin: settings.origin });
		const stored = await app.callServerTool({
			name: 'store_secret',
			arguments: {
				...sealed.body,
				...(settings.publicNote ? { publicNote: settings.publicNote } : {})
			}
		});
		if (stored.isError) {
			const message = stored.content?.find((item) => item.type === 'text');
			throw new Error(message && 'text' in message ? message.text : 'Could not store the secret.');
		}

		const { expiresAt } = (stored.structuredContent ?? {}) as { expiresAt?: string };
		// Drop the plaintext from the page as soon as it's encrypted and stored.
		content.value = '';
		form.hidden = true;
		linkInput.value = sealed.link;
		resultInfo.textContent = `Works once${expiresAt ? `, until ${formatExpiry(expiresAt)}` : ''}. Copy it now: it isn't shown again.`;
		result.hidden = false;
		linkInput.select();

		// Metadata only, so the assistant knows it worked. Never the link.
		if (app.getHostCapabilities()?.updateModelContext) {
			await app
				.updateModelContext({
					content: [
						{
							type: 'text',
							text: `The user created a one-time scrt.link secret link${expiresAt ? ` (expires ${expiresAt})` : ''}. The link was shown only to them in the form; you can't see it.`
						}
					]
				})
				.catch(() => undefined);
		}
	} catch (e) {
		showError(e instanceof Error ? e.message : 'Something went wrong.');
		submit.disabled = false;
	} finally {
		submit.textContent = 'Create link';
	}
};

// --- Copy ---

const copy = async () => {
	try {
		// Sandboxed frames only get clipboard access when the host grants clipboard-write.
		await navigator.clipboard.writeText(linkInput.value);
		copyStatus.textContent = 'Copied.';
	} catch {
		linkInput.select();
		copyStatus.textContent = 'Copying is blocked here. The link is selected: copy it manually.';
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

await app.connect();
applyHostContext(app.getHostContext());

// Copy buttons of docs code blocks (CodeBlock.svelte and the guides' fenced code). Runs in
// the browser. One delegated listener on the docs layout instead of a component per block:
// the guides' blocks are static HTML from the Markdown pipeline.

import type { Attachment } from 'svelte/attachments';

const COPIED_MS = 1600;

/** The code of the panel that is showing: the checked tab's, or the only one. */
const visibleCode = (block: Element) => {
	const panels = [...block.querySelectorAll(':scope > .docs-code-panels > pre')];
	const radios = [...block.querySelectorAll<HTMLInputElement>('.docs-code-tabs input')];
	const index = Math.max(
		0,
		radios.findIndex((radio) => radio.checked)
	);
	return panels[index]?.textContent ?? '';
};

/** Attach to the docs layout's root: handles every `[data-docs-copy]` button inside it. */
export const codeCopy: Attachment<HTMLElement> = (root) => {
	const onClick = async (event: MouseEvent) => {
		const button = (event.target as Element | null)?.closest<HTMLButtonElement>('[data-docs-copy]');
		const block = button?.closest('[data-docs-code]');
		if (!button || !block) return;

		try {
			await navigator.clipboard.writeText(visibleCode(block));
			button.textContent = 'Copied';
			button.dataset.copied = '';
		} catch {
			button.textContent = 'Copy failed';
		}
		setTimeout(() => {
			button.textContent = 'Copy';
			delete button.dataset.copied;
		}, COPIED_MS);
	};

	root.addEventListener('click', onClick);
	return () => root.removeEventListener('click', onClick);
};

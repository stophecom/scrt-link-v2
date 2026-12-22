<script lang="ts">
	import Trash from '@lucide/svelte/icons/trash';
	import { isAxiosError } from 'axios';
	import { onDestroy } from 'svelte';
	import type { SvelteHTMLElements } from 'svelte/elements';
	import { fade } from 'svelte/transition';

	import { api } from '#lib/api.ts';
	import { cn } from '#lib/client/utils.ts';
	import Button from '#lib/components/ui/button/button.svelte';
	import DropZone from '#lib/components/ui/drop-zone/drop-zone.svelte';
	import * as Form from '#lib/components/ui/form/index.ts';
	import Markdown from '#lib/components/ui/markdown/index.ts';
	import { UploadSpinner } from '#lib/components/ui/spinner/index.ts';
	import { MB } from '#lib/data/units.ts';
	import { type PresignedPostResponse, uploadFileToS3 } from '#lib/file-transfer.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { PUBLIC_S3_CDN_BUCKET, PUBLIC_S3_ENDPOINT } from '$app/env/public';

	type Props = {
		label: string;
		description?: string;
		value?: string | null;
		labelButton?: string;
		labelDropzone?: string;
	};
	let {
		value = $bindable(),
		label,
		description,
		labelButton,
		labelDropzone,
		...rest
	}: Props & SvelteHTMLElements['div'] = $props();

	let inputElement: HTMLInputElement;
	let selectedFile: File | undefined = $state(undefined);
	let error = $state('');
	let loading = $state(false);

	let imageSrc = $derived(
		selectedFile && (selectedFile as File)?.type.startsWith('image/')
			? URL.createObjectURL(selectedFile)
			: value
				? `https://${PUBLIC_S3_CDN_BUCKET}.${PUBLIC_S3_ENDPOINT}/${value}`
				: undefined
	);

	// Covers the whole upload, retries included, so a stalled connection ends in an
	// error. Shorter than the 5 minutes the presigned POST is valid for.
	const UPLOAD_TIMEOUT_MS = 2 * 60 * 1000;

	// The upload in progress. Replaced or cleared when the user removes the file,
	// so an outdated upload can tell it no longer owns the component's state.
	let controller: AbortController | undefined;

	const postFile = async (file: File) => {
		const current = new AbortController();
		const { signal } = current;
		const timeout = setTimeout(() => current.abort(), UPLOAD_TIMEOUT_MS);

		controller = current;
		loading = true;
		error = '';

		try {
			// The server chooses the key (see /api/v1/files) and returns it in the
			// presigned fields; we store whatever it picked.
			const { url, fields } = await api<PresignedPostResponse>(
				`/files?type=${encodeURIComponent(file.type)}`,
				{ signal }
			);

			await uploadFileToS3({
				signal,
				url,
				fields,
				blob: file,
				size: file.size,
				progressCallback: () => {}
			});

			if (controller === current) {
				value = fields.key;
			}
		} catch (e) {
			// Removed by the user (or unmounted) mid-upload: nothing to report.
			if (controller !== current) {
				return;
			}

			console.error('[FileUpload] upload failed:', e);
			// Back to the drop zone, so the user can try again.
			selectedFile = undefined;
			// Our API explains what is wrong (e.g. unsupported type); S3 and timeout
			// errors are technical.
			error =
				signal.aborted || isAxiosError(e) || !(e instanceof Error)
					? m.change_email_error_description()
					: e.message;
		} finally {
			clearTimeout(timeout);
			if (controller === current) {
				controller = undefined;
				loading = false;
			}
		}
	};

	const onDrop = async (files: File[]) => {
		selectedFile = files[0]; // We only accept one file
		await postFile(selectedFile);
	};

	const reset = () => {
		const current = controller;
		controller = undefined;
		current?.abort();
		loading = false;
		selectedFile = undefined;
	};

	onDestroy(() => {
		reset();
	});
</script>

<Form.Control>
	{#snippet children({ props })}
		<Form.Label>{label}</Form.Label>
		<div>
			{#if imageSrc}
				<div class="grid grid-cols-[min-content_min-content] gap-2">
					<div class="relative">
						<img
							class={cn('max-h-full max-w-full object-contain', rest.class)}
							src={imageSrc}
							alt="Logo"
						/>

						{#if loading}
							<div
								transition:fade
								class="border-foreground bg-background text-muted-foreground absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border p-2"
							>
								<UploadSpinner />
							</div>
						{/if}
					</div>

					<Button
						size="icon"
						variant="outline"
						class="border-destructive"
						aria-label="Delete"
						onclick={async () => {
							value = null;
							reset();
							// We need to trigger change event.
							inputElement.dispatchEvent(new Event('change', { bubbles: true }));
						}}
					>
						<Trash class="text-destructive h-4 w-4" />
						<span class="sr-only">{m.least_moving_spider_roam()}</span>
					</Button>
				</div>
			{:else}
				<div class="inline-flex">
					<DropZone
						{labelButton}
						{labelDropzone}
						maxFileSize={10 * MB}
						{onDrop}
						accept="image/*"
						onError={(e) => {
							error = e;
						}}
					/>
				</div>
			{/if}

			{#if error}
				<div class="text-destructive p-1 text-sm">
					<Markdown markdown={error} />
				</div>
			{/if}
			<input type="hidden" {...props} bind:this={inputElement} bind:value />
		</div>
		{#if description}
			<Form.Description><Markdown markdown={description} /></Form.Description>
		{/if}
	{/snippet}
</Form.Control>

<Form.FieldErrors />

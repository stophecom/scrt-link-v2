<script lang="ts">
	import ArrowUpFromLine from '@lucide/svelte/icons/arrow-up-from-line';
	import Plus from '@lucide/svelte/icons/plus';

	import { GB } from '#lib/data/units.ts';
	import { formatBytes } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';

	let isOver = $state(false);

	type OnDrop = (files: File[]) => void;
	type OnEnter = () => void;
	type OnLeave = () => void;
	type OnError = (e: string) => void;

	type Props = {
		onEnter?: OnEnter;
		onLeave?: OnLeave;
		onDrop: OnDrop;
		onError: OnError;
		multiple?: boolean;
		maxFileSize?: number;
		disabled?: boolean;
		accept?: string; // image/*, .gif etc.
		labelButton?: string;
		labelDropzone?: string;
		// 'zone' is the full drag-and-drop area shown when nothing is selected yet.
		// 'compact' is the round "add more" button shown alongside a file list —
		// body-level drag and drop keeps working in both.
		variant?: 'zone' | 'compact';
		// Extra check owned by the parent (e.g. the remaining size budget across
		// all already-selected files). Return an error message to reject.
		validate?: (files: File[]) => string | null;
	};
	let {
		onError,
		onDrop,
		onEnter,
		onLeave,
		multiple = false,
		maxFileSize = 1 * GB,
		disabled,
		accept,
		labelButton,
		labelDropzone,
		variant = 'zone',
		validate
	}: Props = $props();

	// Defaults follow `multiple`, so single-file consumers (Snap, white-label
	// logos) keep the singular wording.
	const buttonLabel = $derived(
		labelButton ?? (multiple ? m.flat_warm_file_button_multiple() : m.gray_free_manatee_buy())
	);
	const dropzoneLabel = $derived(
		labelDropzone ??
			(multiple ? m.flat_warm_file_dropzone_multiple() : m.ideal_jumpy_lionfish_scold())
	);
	const inputLabel = $derived(
		multiple ? m.flat_warm_file_input_label_multiple() : m.gross_nice_gecko_compose()
	);

	const inputId = $props.id();

	const validateFiles = (files: File[]) => {
		// Clear any previous error before re-validating, so a stale message
		// (e.g. "Maximum file size…") doesn't persist after a valid selection.
		onError('');

		if (!multiple && files.length > 1) {
			handleError(m.flat_warm_file_single_only());
			return false;
		}

		if (files.some((file) => file.size > maxFileSize)) {
			handleError(m.slimy_royal_lamb_roar({ amount: formatBytes(maxFileSize) }));
			return false;
		}

		const validationError = validate?.(files);
		if (validationError) {
			handleError(validationError);
			return false;
		}

		return true;
	};

	const handleEnter = () => {
		isOver = true;
		if (onEnter) {
			onEnter();
		}
	};
	const handleLeave = () => {
		isOver = false;
		if (onLeave) {
			onLeave();
		}
	};

	const handleError = (e: string) => {
		onError(e);
		isOver = false;

		return;
	};
	const handleDrop = (e: DragEvent) => {
		e.preventDefault();
		if (disabled) {
			return;
		}

		if (!e?.dataTransfer?.items) {
			return;
		}
		const files = Array.from(e.dataTransfer.files);

		if (validateFiles(files)) {
			onDrop(files);
			isOver = false;
		}
	};

	const handleDragOver = (e: DragEvent) => {
		e.preventDefault();
		if (!isOver) {
			isOver = true;
		}
	};

	const handleChange = (e: Event) => {
		e.preventDefault();
		const input = e.currentTarget as HTMLInputElement;
		const fileList = input.files;

		if (!fileList) return;
		const files = Array.from(fileList);

		if (validateFiles(files)) {
			onDrop(files);
		}

		// Allow picking the same file again after it was removed from the list.
		input.value = '';
	};
</script>

<svelte:body
	ondragenter={handleEnter}
	ondragover={handleDragOver}
	ondrop={handleDrop}
	ondragleave={handleLeave}
/>

<div
	class={variant === 'compact'
		? 'bg-primary text-primary-foreground relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition focus-within:outline-hidden hover:opacity-90'
		: 'hover:shadow-black-200/50 border-foreground bg-background/70 text-foreground dz:rounded-lg dz:border-dashed dz:text-foreground dz:shadow-none dz:hover:shadow-lg relative rounded-2xl border transition focus-within:border-solid focus-within:shadow-lg focus-within:outline-hidden hover:border-solid'}
>
	{#if variant === 'compact'}
		<Plus class="h-5 w-5" />
	{:else}
		<div class="flex h-full flex-col items-center justify-center p-2 sm:p-4">
			<div class="mb-1 flex pt-1">
				<ArrowUpFromLine class="h-5 w-5" />
			</div>
			<!-- We show a simple button on smaller screens, and a drag/onDrop area on larger screens. -->
			<span class="dz:inline hidden text-center">{dropzoneLabel}</span>
			<span class="dz:hidden text-center text-lg">{buttonLabel}</span>
		</div>
	{/if}

	<label class="sr-only" for={inputId}>
		{variant === 'compact' ? m.flat_warm_file_add() : inputLabel}
	</label>
	<input
		id={inputId}
		class="absolute top-0 left-0 h-full w-full cursor-pointer opacity-0"
		type="file"
		{multiple}
		{accept}
		{disabled}
		onchange={handleChange}
	/>
</div>

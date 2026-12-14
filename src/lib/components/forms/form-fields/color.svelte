<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';

	import * as Form from '#lib/components/ui/form/index.ts';
	import Markdown from '#lib/components/ui/markdown/index.ts';

	type Props = {
		label: string;
		description?: string;
		isHiddenLabel?: boolean;
	};

	let {
		value = $bindable(),
		label,
		isHiddenLabel,
		description,
		...rest
	}: Props & HTMLInputAttributes = $props();
</script>

<Form.Control>
	{#snippet children({ props })}
		<Form.Label class={isHiddenLabel ? 'sr-only' : ''}>{label}</Form.Label>
		<div
			class="border-border ring-offset-background focus-within:ring-ring relative h-14 w-24 rounded border focus-within:ring-2 focus-within:ring-offset-2"
			style="background-color: {value}"
		>
			<input
				{...props}
				class="absolute top-0 left-0 h-full w-full cursor-pointer opacity-0"
				bind:value
				type="color"
				{...rest}
			/>
		</div>
		{#if description}
			<Form.Description><Markdown markdown={description} /></Form.Description>
		{/if}
	{/snippet}
</Form.Control>
<Form.FieldErrors />

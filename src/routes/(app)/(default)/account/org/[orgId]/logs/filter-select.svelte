<script lang="ts">
	import { Select as SelectBitsUI } from 'bits-ui';

	import * as Select from '#lib/components/ui/select/index.ts';

	// The app's select (as in form-fields/select.svelte), without superforms:
	// filters live in the URL, not in a form.
	type Option = { value: string; label: string };
	type Props = {
		id: string;
		label: string;
		value: string;
		options: Option[];
		onChange: (value: string) => void;
		class?: string;
	};

	let { id, label, value, options, onChange, class: className = 'min-w-44' }: Props = $props();

	const selectedLabel = $derived(options.find((option) => option.value === value)?.label);
</script>

<div class="flex flex-col">
	<label for={id} class="inline-flex py-1 text-sm font-medium">{label}</label>
	<Select.Root type="single" {value} onValueChange={onChange}>
		<Select.Trigger {id} class={className}>
			<span class="truncate">{selectedLabel ?? label}</span>
		</Select.Trigger>
		<Select.Content>
			<SelectBitsUI.Viewport class="p-1">
				{#each options as option (option.value)}
					<Select.Item
						class="data-highlighted:bg-muted flex h-10 w-full cursor-pointer items-center rounded-md px-3 text-sm outline-hidden select-none"
						value={option.value}
						label={option.label}
					></Select.Item>
				{/each}
			</SelectBitsUI.Viewport>
		</Select.Content>
	</Select.Root>
</div>

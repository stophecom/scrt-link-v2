<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';

	import { cn } from '#lib/client/utils.ts';
	import * as Form from '#lib/components/ui/form/index.ts';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.ts';

	type Option = {
		value: string;
		label: string;
		disabled?: boolean;
	};
	type Props = {
		label: string;
		options: Option[];
	};

	let { value = $bindable(), options, label }: Props & HTMLInputAttributes = $props();
</script>

<Form.Legend>{label}</Form.Legend>
<RadioGroup.Root bind:value class="px-1 md:flex">
	{#each options as option (option.value)}
		<div class="flex items-center pe-3 pb-1">
			<Form.Control>
				{#snippet children({ props })}
					<RadioGroup.Item value={option.value} {...props} disabled={!!option.disabled} />
					<Form.Label
						class={cn(
							'ml-0 cursor-pointer pl-2 font-normal',
							option.disabled ? 'text-muted-foreground' : undefined
						)}
					>
						{option.label}
					</Form.Label>
				{/snippet}
			</Form.Control>
		</div>
	{/each}
</RadioGroup.Root>
<Form.FieldErrors />

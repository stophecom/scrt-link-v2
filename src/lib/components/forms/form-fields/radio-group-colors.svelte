<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { RadioGroup as RadioGroupPrimitive } from 'bits-ui';
	import { elasticOut } from 'svelte/easing';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { scale } from 'svelte/transition';

	import { cn } from '#lib/client/utils.js';
	import * as Form from '#lib/components/ui/form/index.ts';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.ts';

	type Option = {
		value: string;
		label: string;
	};
	type Props = {
		label: string;
		options: Option[];
	};

	let { value = $bindable(), options, label }: Props & HTMLInputAttributes = $props();
</script>

<Form.Legend class="sr-only">{label}</Form.Legend>
<RadioGroup.Root bind:value class="flex px-1">
	{#each options as option (option.value)}
		<div class="flex items-center py-1 pe-3">
			<Form.Control>
				{#snippet children({ props })}
					<RadioGroupPrimitive.Item
						value={option.value}
						{...props}
						class={cn(
							'ring-offset-background focus-visible:ring-ring flex aspect-square h-12 w-12 items-center justify-center rounded-full focus:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50'
						)}
						style="background-color: var(--theme-color-{option.value});"
					>
						{#if value === option.value}
							<span in:scale={{ easing: elasticOut, duration: 1000 }}>
								<Check class="text-primary-foreground h-6 w-6" />
							</span>
						{/if}
					</RadioGroupPrimitive.Item>

					<Form.Label class="sr-only">{option.label}</Form.Label>
				{/snippet}
			</Form.Control>
		</div>
	{/each}
</RadioGroup.Root>
<Form.FieldErrors />

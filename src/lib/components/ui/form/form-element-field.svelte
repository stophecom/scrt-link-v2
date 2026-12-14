<script lang="ts" generics="T extends Record<string, unknown>, U extends FormPathLeaves<T>">
	import * as FormPrimitive from 'formsnap';
	import type { HTMLAttributes } from 'svelte/elements';
	import type { FormPathLeaves } from 'sveltekit-superforms';

	import { cn, type WithElementRef } from '#lib/client/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		form,
		name,
		children: childrenProp,
		...restProps
	}: FormPrimitive.ElementFieldProps<T, U> &
		Omit<WithElementRef<HTMLAttributes<HTMLDivElement>>, 'children'> = $props();
</script>

<FormPrimitive.ElementField {form} {name}>
	{#snippet children({ constraints, errors, tainted, value })}
		<div bind:this={ref} class={cn('space-y-2', className)} {...restProps}>
			{@render childrenProp?.({ constraints, errors, tainted, value })}
		</div>
	{/snippet}
</FormPrimitive.ElementField>

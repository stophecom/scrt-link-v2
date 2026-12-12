<script lang="ts" generics="T extends Record<string, unknown>, U extends FormPath<T>">
	import * as FormPrimitive from 'formsnap';
	import type { HTMLAttributes } from 'svelte/elements';
	import type { FormPath } from 'sveltekit-superforms';

	import { cn, type WithElementRef } from '#lib/client/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		form,
		name,
		children: childrenProp,
		...restProps
	}: FormPrimitive.FieldProps<T, U> &
		Omit<WithElementRef<HTMLAttributes<HTMLDivElement>>, 'children'> = $props();
</script>

<FormPrimitive.Field {form} {name}>
	{#snippet children({ constraints, errors, tainted, value })}
		<div bind:this={ref} class={cn('py-2', className)} {...restProps}>
			{@render childrenProp?.({ constraints, errors, tainted, value })}
		</div>
	{/snippet}
</FormPrimitive.Field>

<script lang="ts" generics="T extends Record<string, unknown>, U extends FormPath<T>">
	import * as FormPrimitive from 'formsnap';
	import type { FormPath } from 'sveltekit-superforms';

	import { cn } from '#lib/client/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		form,
		name,
		...restProps
	}: FormPrimitive.FieldsetProps<T, U> = $props();
</script>

<FormPrimitive.Fieldset
	bind:ref
	{form}
	{name}
	class={cn('space-y-1 py-2', className)}
	{...restProps}
/>

<script lang="ts">
	import * as FormPrimitive from 'formsnap';

	import { cn } from '#lib/client/utils.js';
	import { Label } from '#lib/components/ui/label/index.js';

	let {
		ref = $bindable(null),
		children,
		class: className,
		...restProps
	}: Omit<FormPrimitive.LabelProps, 'child'> = $props();
</script>

<!-- formsnap supplies the `for`/id/error attributes; our Label renders the element. -->
<FormPrimitive.Label {...restProps} bind:ref>
	{#snippet child({ props })}
		<Label
			{...props}
			class={cn('data-fs-error:text-destructive inline-flex cursor-pointer py-1', className)}
		>
			{@render children?.()}
		</Label>
	{/snippet}
</FormPrimitive.Label>

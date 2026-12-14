<script lang="ts">
	import * as FormPrimitive from 'formsnap';

	import { cn } from '#lib/client/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: FormPrimitive.LegendProps = $props();
</script>

<FormPrimitive.Legend
	bind:ref
	{...restProps}
	class={cn('data-fs-error:text-destructive pt-2 text-sm font-medium', className)}
/>

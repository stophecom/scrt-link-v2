<script lang="ts">
	import * as FormPrimitive from 'formsnap';

	import { cn } from '#lib/client/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: FormPrimitive.DescriptionProps = $props();
</script>

<FormPrimitive.Description
	bind:ref
	class={cn('text-muted-foreground py-1 text-xs', className)}
	{...restProps}
/>

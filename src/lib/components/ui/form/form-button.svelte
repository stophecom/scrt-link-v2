<script lang="ts">
	import type { Snippet } from 'svelte';

	import * as Button from '#lib/components/ui/button/index.js';

	let { children, ...restProps }: Button.Props & { children?: Snippet } = $props();
</script>

<Button.Root type="submit" {...restProps}>
	{@render children?.()}
</Button.Root>

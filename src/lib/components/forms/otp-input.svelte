<!--
	Input for a 6-digit authenticator (TOTP) code. Runs in the browser.
	The only place that sets the code's format, so the forms that ask for one cannot drift apart.
-->
<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';

	import { cn } from '#lib/client/utils.js';
	import { Input } from '#lib/components/ui/input/index.ts';

	type Props = Omit<
		HTMLInputAttributes,
		'type' | 'inputmode' | 'autocomplete' | 'pattern' | 'maxlength' | 'value'
	> & { value?: string };

	let { value = $bindable(''), class: className, ...rest }: Props = $props();

	// A string literal on purpose: in Svelte markup, pattern="[0-9]{6}" renders as "[0-9]6",
	// because `{6}` is read as an expression.
	const pattern = '[0-9]{6}';
</script>

<Input
	bind:value
	inputmode="numeric"
	autocomplete="one-time-code"
	{pattern}
	maxlength={6}
	required
	class={cn('font-mono', className)}
	{...rest}
/>

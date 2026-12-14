<script lang="ts">
	import { Checkbox as CheckboxPrimitive } from 'bits-ui';

	import { Checkbox } from '#lib/components/ui/checkbox/index.ts';
	import * as Form from '#lib/components/ui/form/index.ts';

	type Props = {
		label: string;
	};
	let { checked = $bindable(), label, ...rest }: Props & CheckboxPrimitive.RootProps = $props();
</script>

<Form.Control>
	{#snippet children({ props })}
		<div class="flex items-center">
			<Checkbox {...props} bind:checked {...rest} />
			<Form.Label class="ms-2 cursor-pointer text-sm leading-none font-medium">{label}</Form.Label>
		</div>
	{/snippet}
</Form.Control>
<Form.FieldErrors />

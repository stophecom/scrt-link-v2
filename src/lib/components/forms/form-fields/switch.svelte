<script lang="ts">
	import { Switch as SwitchPrimitive } from 'bits-ui';

	import * as Form from '#lib/components/ui/form/index.ts';
	import { Switch } from '#lib/components/ui/switch/index.ts';

	type Props = {
		label: string;
	};
	let { checked = $bindable(), label, ...rest }: Props & SwitchPrimitive.RootProps = $props();
</script>

<Form.Control>
	{#snippet children({ props })}
		<div class="flex items-center">
			<Switch {...props} bind:checked {...rest} />
			<Form.Label class="ms-2 cursor-pointer text-sm leading-none font-medium">{label}</Form.Label>
		</div>
	{/snippet}
</Form.Control>
<Form.FieldErrors />

<script lang="ts">
	import { Switch as SwitchPrimitive } from 'bits-ui';

	import * as Form from '#lib/components/ui/form/index.ts';
	import { Switch } from '#lib/components/ui/switch/index.ts';

	type Props = {
		label: string;
	};
	let { checked = $bindable(), label, ...rest }: Props & SwitchPrimitive.RootProps = $props();
</script>

<Form.Control let:attrs>
	<div class="flex items-center">
		<Switch {...attrs} bind:checked {...rest} />
		<Form.Label class="ms-2 cursor-pointer text-sm leading-none font-medium">{label}</Form.Label>
	</div>
</Form.Control>
<Form.FieldErrors />

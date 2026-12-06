<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
	import { Combobox } from 'bits-ui';

	import { cn } from '$lib/client/utils.js';

	// A searchable select for the "Who" filter: fixed entries (everyone, anonymous,
	// API key, system) first, then the people in the log, narrowed by typing.
	// Styled like $lib/components/ui/select so it sits with the other filters.
	type Option = { value: string; label: string; description?: string | null };
	type Props = {
		id: string;
		label: string;
		value: string;
		fixedOptions: Option[];
		people: Option[];
		peopleHeading: string;
		placeholder: string;
		noResults: string;
		onChange: (value: string) => void;
	};

	let {
		id,
		label,
		value,
		fixedOptions,
		people,
		peopleHeading,
		placeholder,
		noResults,
		onChange
	}: Props = $props();

	// The input shows the selected option's label while the list is closed and
	// what the user types while it is open; `search` narrows the list.
	let open = $state(false);
	let search = $state('');
	const items = $derived([...fixedOptions, ...people]);
	const selectedLabel = $derived(items.find((item) => item.value === value)?.label ?? '');

	const matches = (option: Option) => {
		const query = search.trim().toLowerCase();
		return (
			!query ||
			option.label.toLowerCase().includes(query) ||
			Boolean(option.description?.toLowerCase().includes(query))
		);
	};

	const filteredFixed = $derived(fixedOptions.filter(matches));
	const filteredPeople = $derived(people.filter(matches));

	const itemClass =
		'data-highlighted:bg-muted relative flex w-full cursor-pointer items-center gap-2 rounded-md py-2 ps-3 pe-8 text-sm outline-hidden select-none';
</script>

{#snippet option(item: Option)}
	<Combobox.Item value={item.value} label={item.label} class={itemClass}>
		{#snippet children({ selected })}
			<span class="min-w-0">
				<span class="block truncate">{item.label}</span>
				{#if item.description}
					<span class="text-muted-foreground block truncate text-xs">{item.description}</span>
				{/if}
			</span>
			{#if selected}
				<CheckIcon class="absolute end-2 size-4" />
			{/if}
		{/snippet}
	</Combobox.Item>
{/snippet}

<div class="flex flex-col">
	<label for={id} class="inline-flex py-1 text-sm font-medium">{label}</label>
	<Combobox.Root
		type="single"
		{value}
		{items}
		bind:open
		onValueChange={(next) => {
			if (next) onChange(next);
		}}
		onOpenChange={(isOpen) => {
			if (!isOpen) search = '';
		}}
	>
		<div class="relative">
			<Combobox.Input
				{id}
				{placeholder}
				oninput={(event) => (search = event.currentTarget.value)}
				onfocus={(event) => event.currentTarget.select()}
				class="border-input bg-background hover:bg-input/20 placeholder:text-muted-foreground focus-visible:ring-ring h-12 w-64 rounded-lg border py-2 ps-3.5 pe-10 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
			>
				{#snippet child({ props })}
					<input {...props} value={open ? search : selectedLabel} />
				{/snippet}
			</Combobox.Input>
			<Combobox.Trigger
				class="text-muted-foreground absolute end-0 top-0 flex h-12 w-10 cursor-pointer items-center justify-center"
				aria-label={label}
			>
				<ChevronsUpDown class="size-4" />
			</Combobox.Trigger>
		</div>
		<Combobox.Portal>
			<Combobox.Content
				sideOffset={4}
				class={cn(
					'bg-popover text-popover-foreground ring-foreground/10 z-50 w-(--bits-combobox-anchor-width) min-w-64 rounded-lg shadow-md ring-1'
				)}
			>
				<Combobox.Viewport class="max-h-80 overflow-y-auto p-1">
					{#each filteredFixed as item (item.value)}
						{@render option(item)}
					{/each}
					{#if filteredPeople.length}
						<Combobox.Group>
							<Combobox.GroupHeading
								class="text-muted-foreground border-border mt-1 border-t px-3 pt-2 pb-1 text-xs font-medium"
							>
								{peopleHeading}
							</Combobox.GroupHeading>
							{#each filteredPeople as item (item.value)}
								{@render option(item)}
							{/each}
						</Combobox.Group>
					{/if}
					{#if !filteredFixed.length && !filteredPeople.length}
						<p class="text-muted-foreground px-3 py-2 text-sm">{noResults}</p>
					{/if}
				</Combobox.Viewport>
			</Combobox.Content>
		</Combobox.Portal>
	</Combobox.Root>
</div>

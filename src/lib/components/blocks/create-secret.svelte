<script lang="ts">
	import Check from '@lucide/svelte/icons/circle-check-big';
	import Reply from '@lucide/svelte/icons/reply';
	import { fade } from 'svelte/transition';

	import { copyText, originToUnicode } from '#lib/client/utils.ts';
	import SecretForm, { type SecretFormProps } from '#lib/components/forms/secret-form.svelte';
	import ScrambleReveal from '#lib/components/helpers/scramble-reveal.svelte';
	import Card from '#lib/components/ui/card/index.ts';
	import * as Tabs from '#lib/components/ui/tabs/index.ts';
	import { privacyFeatures } from '#lib/data/app.ts';
	import { SecretType, type TierOptions } from '#lib/data/enums.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { onNavigate } from '$app/navigation';
	import { page } from '$app/state';

	import { getSecretTypes } from '../../data/secretSettings';
	import Button from '../ui/button/button.svelte';
	import CopyButton from '../ui/copy-button';
	import Markdown from '../ui/markdown';
	import ShareButton from '../ui/share-button';
	import PrimaryFeatureList from './primary-feature-list.svelte';

	type Props = {
		form: SecretFormProps['form'];
		effectiveTier?: TierOptions | null;
		hidePrimaryFeatureList?: boolean;
		secretTypes?: SecretType[];
		cardTitle?: string;
		class?: string;
	};
	let {
		form,
		effectiveTier,
		hidePrimaryFeatureList = false,
		secretTypes = [SecretType.TEXT, SecretType.FILE, SecretType.REDIRECT, SecretType.SNAP],
		cardTitle,
		class: className = ''
	}: Props = $props();

	let masterKey = $state('');
	let successMessage = $state('');
	let link: string = $derived(`${originToUnicode(page.url.origin)}/s#${masterKey}`);
	let currentTab = $state('text');

	let enabledSecretTypes = $derived(
		getSecretTypes().filter(({ value }) => secretTypes.includes(value))
	);
	onNavigate(({ shallow, type }) => {
		if (shallow && type === 'goto') return;

		// Make sure we force a reset. This causes the SecretForm to mount again which is what we want.
		successMessage = '';
	});

	$effect(() => {
		if (successMessage) {
			copyText(link);
		}
	});
</script>

<div class={className}>
	{#if successMessage}
		<div
			in:fade
			class="border-primary bg-card relative mb-2 flex min-h-[290px] w-full flex-col items-stretch overflow-hidden rounded border px-4 py-6 shadow-lg md:p-8"
		>
			<Check class="text-primary absolute top-6 right-6 h-8 w-8 sm:top-8 sm:right-8" />
			<div>
				<h3 class="text-primary mb-7 text-2xl font-semibold sm:text-3xl">
					{m.fluffy_vivid_mare_flow()}
				</h3>
				<div class="shrink overflow-hidden pe-2">
					<ScrambleReveal
						data-testid="secret-link"
						class="mb-2 truncate text-xl font-normal whitespace-pre"
						text={link}
						delay={250}
					/>
					<div class="text-muted-foreground block text-sm">
						<Markdown markdown={successMessage} />
					</div>
				</div>
			</div>
			<div class="mt-auto flex items-center justify-end pt-6">
				<ShareButton class="mr-2 shrink-0" url={link} text={m.giant_home_dachshund_feast()} />
				<CopyButton class="shrink-0" text={link} />
			</div>
		</div>

		<Button onclick={() => (successMessage = '')} variant="ghost" size="sm">
			<Reply class="mr-2 h-4 w-4" />{m.trite_fun_starfish_ripple()}
		</Button>
	{:else}
		<Card title={cardTitle}>
			{#if secretTypes.length === 1}
				<SecretForm
					{form}
					{effectiveTier}
					secretType={secretTypes[0]}
					bind:masterKey
					bind:successMessage
				/>
			{:else}
				<Tabs.Root bind:value={currentTab}>
					<Tabs.List class="max-w-full scrollbar-none overflow-x-auto">
						{#each enabledSecretTypes as secretTypeItem (secretTypeItem.value)}
							<Tabs.Trigger value={secretTypeItem.value}>{secretTypeItem.label}</Tabs.Trigger>
						{/each}
					</Tabs.List>
					<Tabs.Content value={currentTab}>
						<SecretForm
							{form}
							{effectiveTier}
							secretType={currentTab as SecretType}
							bind:masterKey
							bind:successMessage
						/>
					</Tabs.Content>
				</Tabs.Root>
			{/if}
		</Card>
		{#if !hidePrimaryFeatureList}
			<PrimaryFeatureList items={privacyFeatures()} />
		{/if}
	{/if}
</div>

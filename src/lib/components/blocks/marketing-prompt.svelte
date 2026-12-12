<script lang="ts">
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';

	import MailboxIllustration from '#lib/components/blocks/mailbox-illustration.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import Markdown from '#lib/components/ui/markdown/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';

	// One-time newsletter prompt for users never asked (see the account layout). Any way
	// out counts as an answer: yes, no, or closing the dialog ("asked", nothing changes).
	const ACTION = '/account?/answerMarketingPrompt';

	let open = $state(false);
	let answered = $state(false);
	let submitting = $state(false);
	let flagDown = $state(false);

	// "Not for me" lowers the mailbox flag; the dialog waits for it before closing.
	// The illustration is hidden on small screens, and the motion off for reduced motion.
	const FLAG_LOWER_MS = 700;
	const flagAnimation = () => {
		flagDown = true;
		const visible = matchMedia('(min-width: 640px) and (prefers-reduced-motion: no-preference)');
		return new Promise((resolve) => setTimeout(resolve, visible.matches ? FLAG_LOWER_MS : 0));
	};

	// Let the page settle before asking.
	onMount(() => {
		const timer = setTimeout(() => (open = true), 1500);
		return () => clearTimeout(timer);
	});

	const onOpenChange = (isOpen: boolean) => {
		if (isOpen || answered) return;
		answered = true;
		fetch(ACTION, { method: 'POST', body: new FormData() }).catch(() => {});
	};
</script>

<Dialog.Root bind:open {onOpenChange}>
	<Dialog.Content data-testid="marketing-prompt">
		<div class="flex items-start gap-6">
			<Dialog.Header class="min-w-0 flex-1">
				<Dialog.Title class="text-2xl">{m.marketing_prompt_title()}</Dialog.Title>
				<Dialog.Description>
					<Markdown format markdown={m.marketing_prompt_body()} />
				</Dialog.Description>
			</Dialog.Header>
			<MailboxIllustration class="mt-10 hidden w-28 shrink-0 sm:block" {flagDown} />
		</div>

		<form
			method="POST"
			action={ACTION}
			use:enhance={({ formData }) => {
				answered = true;
				submitting = true;
				// Runs alongside the request; close once both are done.
				const animation =
					formData.get('marketingOptIn') === 'false' ? flagAnimation() : Promise.resolve();
				return async ({ result }) => {
					await animation;
					submitting = false;
					open = false;
					if (result.type !== 'success') {
						toast.error('Unexpected error');
						return;
					}
					if (result.data?.marketingOptIn) {
						toast.success(m.marketing_prompt_yes_toast());
					} else {
						toast(m.marketing_prompt_no_toast());
					}
				};
			}}
		>
			<Dialog.Footer class="gap-2">
				<Button
					type="submit"
					name="marketingOptIn"
					value="false"
					variant="outline"
					disabled={submitting}
				>
					{m.marketing_prompt_no()}
				</Button>
				<Button type="submit" name="marketingOptIn" value="true" disabled={submitting}>
					{m.marketing_prompt_yes()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

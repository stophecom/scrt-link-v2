<script lang="ts">
	import {
		ArrowRight,
		BookOpen,
		Bot,
		Braces,
		type LucideIcon,
		Puzzle,
		ScrollText,
		SquareTerminal,
		Webhook
	} from '@lucide/svelte';

	import { cn } from '#lib/client/utils.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Section, type Variant } from '#lib/components/ui/section/index.ts';
	import { chromeExtensionUrl } from '#lib/data/app.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	type Props = { variant?: Variant };
	let { variant = 'card' }: Props = $props();

	type Integration = {
		Icon: LucideIcon;
		title: string;
		description: string;
		href: string;
		external?: boolean;
	};

	const integrations: Integration[] = [
		{
			Icon: Bot,
			title: m.integrations_ai_title(),
			description: m.integrations_ai_description(),
			href: localizeHref('/docs/mcp')
		},
		{
			Icon: Puzzle,
			title: m.integrations_extension_title(),
			description: m.integrations_extension_description(),
			href: chromeExtensionUrl,
			external: true
		},
		{
			Icon: SquareTerminal,
			title: m.integrations_cli_title(),
			description: m.integrations_cli_description(),
			href: localizeHref('/docs/cli')
		},
		{
			Icon: Braces,
			title: m.integrations_sdk_title(),
			description: m.integrations_sdk_description(),
			href: localizeHref('/docs/client')
		},
		{
			Icon: Webhook,
			title: m.integrations_api_title(),
			description: m.integrations_api_description(),
			href: localizeHref('/docs/api')
		},
		{
			Icon: ScrollText,
			title: m.integrations_audit_title(),
			description: m.integrations_audit_description(),
			href: localizeHref('/docs/audit-log')
		}
	];

	// Cards sit on the section's own background, so they take the opposite one to stand out.
	const cardBackground = $derived(variant === 'card' ? 'bg-background' : 'bg-card');
</script>

<Section wide {variant} title={m.integrations_title()} lead={m.integrations_lead()}>
	<ul class="mb-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
		{#each integrations as { Icon, title, description, href, external } (title)}
			<li>
				<a
					{href}
					target={external ? '_blank' : undefined}
					rel={external ? 'noopener' : undefined}
					class={cn(
						'group border-border hover:border-foreground/40 focus-visible:ring-ring flex h-full flex-col rounded-lg border p-6 transition-colors focus-visible:ring-2 focus-visible:outline-none',
						cardBackground
					)}
				>
					<div class="bg-muted mb-4 inline-flex self-start rounded p-2">
						<Icon class="h-5 w-5" />
					</div>
					<h3 class="mb-2 flex items-center gap-2 text-lg font-semibold">
						{title}
						<ArrowRight
							class="h-4 w-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none"
							aria-hidden="true"
						/>
					</h3>
					<p class="text-muted-foreground text-pretty">{description}</p>
				</a>
			</li>
		{/each}
	</ul>

	<Button variant="outline" size="lg" href={localizeHref('/docs')}>
		<BookOpen class="me-2 h-4 w-4" />
		{m.integrations_docs_link()}
	</Button>
</Section>

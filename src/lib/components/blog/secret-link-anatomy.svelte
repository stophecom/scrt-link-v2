<!--
	Blog illustration: how a secret link splits into the address (sent to the
	server) and the fragment (the key, kept in the browser). Static markup only,
	so it renders inside a server-rendered mdsvex post and follows the theme.
-->
<script lang="ts">
	import { ArrowDown, Globe, Hash, KeyRound, Lock, Server, ShieldCheck } from '@lucide/svelte';
</script>

<figure class="not-prose my-10" aria-label="Anatomy of a secret link">
	<div class="bg-muted/60 border-border rounded-xl border p-4 sm:p-6">
		<!-- Browser address bar -->
		<div class="border-border bg-card overflow-hidden rounded-lg border shadow-sm">
			<div class="flex items-center gap-3 px-3 py-2">
				<span class="flex gap-1.5" aria-hidden="true">
					<i class="bg-border h-2.5 w-2.5 rounded-full"></i>
					<i class="bg-border h-2.5 w-2.5 rounded-full"></i>
					<i class="bg-border h-2.5 w-2.5 rounded-full"></i>
				</span>
				<span
					class="bg-muted flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2.5 py-1.5 font-mono text-xs sm:text-sm"
				>
					<Lock class="text-muted-foreground h-3.5 w-3.5 shrink-0" />
					<span class="truncate">
						https://scrt.link/s<span class="text-accent font-semibold">
							#Xq3v…Tn4k<span
								class="decoration-accent underline decoration-dotted underline-offset-4"
							>
								VpR2Bq9w
							</span>
						</span>
					</span>
				</span>
			</div>
		</div>

		<!-- The two halves -->
		<div class="mt-4 grid gap-4 sm:grid-cols-2">
			<div class="flex flex-col">
				<p class="mb-2 flex items-center justify-center gap-1 font-mono text-xs">
					https://scrt.link/s <ArrowDown class="text-muted-foreground h-3.5 w-3.5" />
				</p>
				<div class="border-border bg-card flex flex-1 gap-3 rounded-lg border p-4 shadow-sm">
					<span class="bg-muted grid h-10 w-10 shrink-0 place-items-center rounded-md">
						<Globe class="text-muted-foreground h-5 w-5" />
					</span>
					<div>
						<p class="text-sm font-semibold">Address</p>
						<p class="text-muted-foreground mt-1 text-sm">
							Sent with every request. Loads the page, nothing more.
						</p>
					</div>
				</div>
			</div>

			<div class="flex flex-col">
				<p class="text-accent mb-2 flex items-center justify-center gap-1 font-mono text-xs">
					#Xq3v…VpR2Bq9w <ArrowDown class="h-3.5 w-3.5" />
				</p>
				<div class="border-accent/40 bg-accent/5 flex flex-1 gap-3 rounded-lg border p-4 shadow-sm">
					<span class="bg-accent/10 grid h-10 w-10 shrink-0 place-items-center rounded-md">
						<KeyRound class="text-accent h-5 w-5" />
					</span>
					<div>
						<p class="text-sm font-semibold">Fragment = the key</p>
						<p class="text-muted-foreground mt-1 text-sm">
							Never sent to the server. Only JavaScript in the browser can read it.
						</p>
					</div>
				</div>
			</div>
		</div>

		<!-- What becomes of it -->
		<div class="mt-4 grid gap-4 sm:grid-cols-2">
			<div class="border-border bg-card rounded-lg border p-4 shadow-sm">
				<div class="flex items-center gap-3">
					<span class="bg-muted grid h-10 w-10 shrink-0 place-items-center rounded-md">
						<Server class="text-muted-foreground h-5 w-5" />
					</span>
					<p class="text-sm font-semibold">What the server sees</p>
				</div>
				<ul class="text-muted-foreground mt-3 space-y-1 text-sm">
					<li>· the page address</li>
					<li>· a hash used as lookup ID</li>
					<li>· the encrypted message</li>
				</ul>
				<p class="text-primary mt-3 flex items-center gap-1.5 text-sm font-semibold">
					<ShieldCheck class="h-4 w-4" /> Never the key.
				</p>
			</div>

			<div class="grid grid-cols-2 gap-4">
				<div class="border-border bg-card rounded-lg border p-4 shadow-sm">
					<Hash class="text-accent h-5 w-5" />
					<p class="mt-2 text-sm font-semibold">Lookup ID</p>
					<p class="text-muted-foreground mt-1 text-sm">
						SHA-256 of the <span
							class="decoration-accent underline decoration-dotted underline-offset-4"
						>
							last 8 characters
						</span>. Only this hash is sent.
					</p>
				</div>
				<div class="border-border bg-card rounded-lg border p-4 shadow-sm">
					<Lock class="text-accent h-5 w-5" />
					<p class="mt-2 text-sm font-semibold">Encryption</p>
					<p class="text-muted-foreground mt-1 text-sm">
						AES-256-GCM. Encrypts and decrypts only in the browser.
					</p>
				</div>
			</div>
		</div>
	</div>
	<figcaption class="text-muted-foreground mt-3 text-center text-sm">
		The part after the # is the key. Browsers never send it to the server.
	</figcaption>
</figure>

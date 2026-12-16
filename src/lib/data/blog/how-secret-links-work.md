---
title: How Secret Links Work
lead: The key is in the link, and the server never sees it
description: 'A look under the hood of a one-time secret link: how scrt.link encrypts your message in the browser, why the key hides in the part of the URL after the #, what the server stores, and where the limits of this design are.'
date: '2026-12-07'
categories:
  - tech
  - privacy
published: true
---

<script>
	import SecretLinkAnatomy from '#lib/components/blog/secret-link-anatomy.svelte';
	import SecretLinkFlow from '#lib/components/blog/secret-link-flow.svelte';
</script>

You paste a password into scrt.link, click a button, and get a link that looks something like `https://scrt.link/s#Xq3vT8…VpR2Bq9w`. You send it to a colleague. They open it once, see the password, and the link stops working.

That much is easy to explain. The interesting question is the one people ask next: **if scrt.link stores my secret, can scrt.link read it?**

No, and this post explains why. The first half is for anyone curious. The second half goes into the cryptography for readers who want to check our work.

## The short version

- Your message is **encrypted in your browser** before it leaves your computer.
- The key that unlocks it lives in the **part of the link after the `#`**. Browsers never send that part to a server.
- Our server only ever holds a **locked box without a key**. It hands the box out once (or as many times as you allowed) and then deletes it.
- The person you send the link to has the key and the box together for the first time, and only **in their browser**.

## An analogy: a locked box and a key on a note

Imagine you want to give someone a document through a courier you don't fully trust. You put the document in a locked box and give the courier the box. The key you write on a note that goes to the recipient directly, never through the courier.

The courier can store the box, deliver it, and even destroy it after delivery. But they can't open it, and neither can anyone who breaks into the courier's warehouse.

A secret link does the same thing with one trick: **the box's address and its key travel together in a single link**, yet the key still never reaches the courier. That trick is the URL fragment.

## Anatomy of a secret link

<SecretLinkAnatomy />

A link has two parts that browsers treat very differently:

- **The address** (`https://scrt.link/s`) is what your browser asks the server for. It's sent with every request and loads the scrt.link page, nothing more.
- **The fragment** (everything after `#`) was designed for jumping to a section of a page. The URL standard, RFC 3986, defines it as something the browser handles itself: the fragment is resolved on the client and is not part of the HTTP request.<sup><a href="#ref-1">[1]</a></sup><sup><a href="#ref-2">[2]</a></sup> It isn't leaked through the `Referer` header either.<sup><a href="#ref-3">[3]</a></sup> You can verify this yourself: open the network tab of your browser's developer tools, open any secret link, and look at the requests. The `#…` part isn't in any of them.

scrt.link puts the encryption key in the fragment. We didn't invent this: Mozilla's Firefox Send used the same approach for file sharing.<sup><a href="#ref-4">[4]</a></sup> The page loads, and its JavaScript reads the key from `location.hash`, entirely inside the recipient's browser.

The server does need _some_ way to find the right secret. For that, the browser takes the last 8 characters of the key, runs them through SHA-256 (a one-way hash), and sends only that hash as a lookup ID. The remaining 28 characters never leave the browser in any form.

## From message to link and back

<SecretLinkFlow />

### Creating a secret (sender)

1. **Generate a key.** Your browser creates a random 36-character string with `crypto.getRandomValues`, the browser's cryptographically secure random number generator.<sup><a href="#ref-5">[5]</a></sup>
2. **Encrypt.** The message (and its metadata, such as the secret type or a file name) is encrypted with **AES-256-GCM** using that key.
3. **Upload the box.** The browser sends the server the **ciphertext**, the **lookup ID hash**, the expiration and the view limit. It never sends the key.
4. **Build the link.** The browser assembles `https://scrt.link/s#<key>` and shows it to you. That's the only copy of the key in existence.

### Opening a secret (recipient)

1. **Read the key.** The recipient's browser loads the page and reads the key from the fragment.
2. **Click "Reveal secret".** Only now does the browser send the lookup ID hash and ask for the secret. Opening the link alone uses up nothing.
3. **The server claims a view.** In a single database statement, it increments the view count _only if_ the limit hasn't been reached and the secret hasn't expired. Two people clicking at the same moment can't both get the last view.
4. **Decrypt locally.** The ciphertext comes back and the browser decrypts it with the key from the fragment. AES-GCM also detects tampering: a modified ciphertext fails to decrypt instead of showing altered content.<sup><a href="#ref-6">[6]</a></sup>

### What happens afterwards

Once the last allowed view is used, the secret is marked as retrieved and is never served again. A daily cleanup job then deletes retrieved and expired secrets from the database for good. Secrets nobody opens are treated the same way once their expiration date passes.

## What the server knows, and what it doesn't

| The server knows                              | The server never sees                   |
| --------------------------------------------- | --------------------------------------- |
| A SHA-256 hash used as lookup ID              | The key                                 |
| The ciphertext                                | Your message, file names, or file types |
| Expiration date, view limit and view count    | The full link                           |
| For signed-in users: which account created it | Who you sent the link to                |

This property is often called **zero-knowledge** or **end-to-end encryption**: the service in the middle stores and moves data it can't read. It also changes what a breach means. Someone who steals our database gets a pile of ciphertexts and hashes, and no keys to open them.

## For the technically inclined

### The cryptography

Everything runs on the **Web Crypto API**, the cryptography built into every modern browser.<sup><a href="#ref-5">[5]</a></sup> We don't ship our own implementations of cryptographic primitives.

| Purpose                   | Algorithm                                                                         |
| ------------------------- | --------------------------------------------------------------------------------- |
| Key                       | 36 characters from a 64-character alphabet (`A–Z a–z 0–9 - _`), 6 bits each       |
| Key derivation            | PBKDF2-HMAC-SHA-256, 100,000 iterations, random 16-byte salt per encryption       |
| Encryption                | AES-256-GCM, random IV per encryption                                             |
| Lookup ID                 | SHA-256 of the last 8 key characters                                              |
| File upload authorization | ECDSA with P-384 / SHA-384                                                        |
| Optional password         | Second AES-GCM layer in the browser; server checks a scrypt hash, max. 5 attempts |

A few notes on these choices:

- **Key strength.** 36 characters × 6 bits = 216 bits. The 8 characters behind the lookup ID could, in principle, be brute-forced from their hash, so we count only the other 28 characters: **168 bits**, comfortably above the 128 bits generally considered out of reach for brute force. The alphabet has 64 characters and a random byte has 256 values, so mapping bytes to characters introduces no bias.
- **Why PBKDF2 for a random key?** A random 168-bit key doesn't need stretching. PBKDF2 matters for the optional password, which is human-chosen and therefore guessable. Using the same derivation for both keeps the code path simple.
- **Authenticated encryption.** GCM provides confidentiality and integrity in one step.<sup><a href="#ref-6">[6]</a></sup> A wrong key or a tampered ciphertext produces an error, never garbage output.

### The optional password

With a password, the message is encrypted twice in the browser: first with the password, then with the link key. The link alone is no longer enough. To limit guessing, the server stores a **scrypt hash** of the password and allows five attempts, after which the secret locks. The password is sent to the server for that check but never stored. Because the outer layer still needs the link key, the server can't decrypt the content even while checking the password.

### Files

Files can be large, so they're split into chunks in the browser. Each chunk is encrypted separately with the link key and uploaded straight to object storage under a random name. The server only learns a hash of that name. Download URLs are issued only for requests signed with an **ECDSA** key created for that secret, so nobody can list or fetch someone else's chunks by guessing.<sup><a href="#ref-7">[7]</a></sup> The recipient's browser downloads, decrypts and reassembles the chunks locally.

### Link previews and scanners

Chat apps and email security tools often open links automatically to generate previews or scan for malware.<sup><a href="#ref-8">[8]</a></sup> With a naive one-time link, that bot "uses up" the secret before the human sees it. Secret links avoid this in two ways:

- **Opening the page consumes nothing.** A view is only claimed when someone clicks _Reveal secret_.
- **Bots don't get the key.** When a preview service fetches the link, the HTTP request doesn't contain the fragment. A scanner that runs JavaScript could read it, but would still have to click the button.

## The limits, honestly

No design is perfect. These are the trade-offs we know about:

- **Whoever has the link has the secret.** The link is the key. If someone intercepts it before the recipient opens it, they can read it, and the recipient will notice because the link no longer works. For sensitive data, add a password and share it over a _different_ channel than the link.
- **You trust the code we serve.** Encryption happens in JavaScript that the scrt.link server delivers. A compromised server could, in theory, deliver code that leaks keys. This is the classic critique of browser-based cryptography.<sup><a href="#ref-9">[9]</a></sup> We reduce the risk with strict security headers and a Content Security Policy, and the [source code is public](https://github.com/stophecom/scrt-link-v2) for anyone to audit. If that isn't enough for your threat model, use the [CLI](/docs/cli) or our [client module](/docs/client), which run the same encryption on your own machine.
- **The link stays in chat histories and browser history.** That's harmless after it's been opened, because the server no longer has anything to give. Before that, it's as sensitive as the secret.
- **The recipient can copy it.** A screenshot or copy-paste is always possible. One-time links protect the transport, not what the recipient does next.

## Why not just send it over chat?

Because chat and email are built to **remember**. Messages are synced to every device, backed up, indexed for search and kept for years, often in places neither you nor the recipient control. Stolen credentials remain one of the most common ways attackers break into organizations.<sup><a href="#ref-10">[10]</a></sup> A password sitting in an old Slack thread or mailbox is exactly the kind of credential that ends up in those breach reports. OWASP's advice is blunt: never send credentials over email or SMS.<sup><a href="#ref-11">[11]</a></sup>

A secret link inverts that default: the secret exists in readable form only twice, briefly, in two browsers. Everything in between is ciphertext, and after the last view, even the ciphertext is gone.

[Create a secret link](/) and check the network tab for yourself.

## References

<ol class="text-sm">
	<li id="ref-1">Berners-Lee, T., Fielding, R., Masinter, L. <a href="https://www.rfc-editor.org/rfc/rfc3986#section-3.5" class="underline underline-offset-2" rel="noopener noreferrer">RFC 3986: Uniform Resource Identifier (URI): Generic Syntax</a>, §3.5 “Fragment”. IETF, 2005. <em>“the identifying information within the fragment itself is dereferenced solely by the user agent, regardless of the URI scheme”</em></li>
	<li id="ref-2">MDN Web Docs. <a href="https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment" class="underline underline-offset-2" rel="noopener noreferrer">URI fragment</a>. <em>“The fragment is not sent to the server when the URI is requested”</em></li>
	<li id="ref-3">MDN Web Docs. <a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Referer" class="underline underline-offset-2" rel="noopener noreferrer">Referer header</a>. <em>“may not contain URL fragments (i.e., #section) or username:password information.”</em></li>
	<li id="ref-4">Mozilla. <a href="https://github.com/mozilla/send/blob/master/docs/encryption.md" class="underline underline-offset-2" rel="noopener noreferrer">Send: encryption documentation</a> (archived 2021). <em>“The secret key is appended to the share url as a #fragment”</em></li>
	<li id="ref-5">MDN Web Docs. <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API" class="underline underline-offset-2" rel="noopener noreferrer">Web Crypto API</a>. <em>“an interface allowing a script to use cryptographic primitives in order to build systems using cryptography.”</em></li>
	<li id="ref-6">Dworkin, M. <a href="https://csrc.nist.gov/pubs/sp/800/38/d/final" class="underline underline-offset-2" rel="noopener noreferrer">NIST SP 800-38D: Recommendation for Block Cipher Modes of Operation: Galois/Counter Mode (GCM) and GMAC</a>. NIST, 2007. <em>“GCM provides assurance of the authenticity of the confidential data”</em></li>
	<li id="ref-7">Sharrr. <a href="https://www.sharrr.com/about" class="underline underline-offset-2" rel="noopener noreferrer">About</a>: the chunked, signed file transfer that scrt.link’s file sharing builds on.</li>
	<li id="ref-8">Slack Developer Docs. <a href="https://docs.slack.dev/messaging/unfurling-links-in-messages/" class="underline underline-offset-2" rel="noopener noreferrer">Unfurling links in messages</a>. <em>“When a link is spotted, Slack crawls it and provides a preview.”</em></li>
	<li id="ref-9">Matasano Security. <a href="https://web.archive.org/web/20111228144542/http://www.matasano.com/articles/javascript-cryptography/" class="underline underline-offset-2" rel="noopener noreferrer">Javascript Cryptography Considered Harmful</a>. 2011 (archived). <em>“Secure delivery of Javascript to browsers is a chicken-egg problem.”</em></li>
	<li id="ref-10">Verizon. <a href="https://www.verizon.com/business/resources/reports/dbir/" class="underline underline-offset-2" rel="noopener noreferrer">2026 Data Breach Investigations Report</a>. <em>Breaches “heavily involve the human element—including social engineering, phishing, and stolen credentials”</em>.</li>
	<li id="ref-11">OWASP. <a href="https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html" class="underline underline-offset-2" rel="noopener noreferrer">Secrets Management Cheat Sheet</a>, §2.7. <em>“Never transmit credentials over unencrypted channels or via messaging systems such as email or SMS.”</em></li>
</ol>

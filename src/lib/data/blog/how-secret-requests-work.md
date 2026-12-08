---
title: How Secret Requests Work
lead: You hand out an open padlock, and only you hold the key
description: 'A look under the hood of a scrt.link Secret Request: how someone without an account can send you a password or a file that only you can read, why the server stores a locked key it can never use, and where the limits of this design are.'
date: '2026-12-08'
categories:
  - tech
  - privacy
published: true
---

<script>
	import SecretRequestFlow from '$lib/components/blog/secret-request-flow.svelte';
	import SecretRequestKeychain from '$lib/components/blog/secret-request-keychain.svelte';
</script>

A [secret link](/blog/how-secret-links-work) solves one direction: you have a password and want to give it to someone. Very often the direction is the other way around. You need a client's VPN credentials, a contractor's API token, or a scan of someone's passport, and the person who has it is not a scrt.link user and doesn't want to become one.

So you ask them by email, and they answer by email. The password now sits in two mailboxes, indefinitely.

A **Secret Request** turns this around. You create a link, send it to the person, and they type their answer (or attach a file) in their browser. The answer is encrypted before it leaves their computer and only **your** browser can decrypt it. The responder needs no account. Our server never sees the content.

The obvious question follows: **if a stranger can encrypt something for me without us ever agreeing on a key, how does that work, and can scrt.link read it?**

No, it can't. This post explains why. As before, the first half is for anyone curious and the second half is for readers who want to check our work.

## The short version

- When you create a request, your browser generates a **key pair**: a public key that can only _lock_, and a private key that can _unlock_.
- The public key goes into the request. The private key is **locked with your password-derived Master Key** before it reaches our server.
- The responder's browser encrypts the answer and locks it with your **public key**. From that moment, not even the responder can read it back.
- Only your browser, unlocked with **your password**, can open the private key and decrypt the answer.

## An analogy: an open padlock

Imagine you need a document from someone you can't meet in person. You send them an empty box and an **open padlock**. They put the document in the box and snap the padlock shut. Snapping a padlock shut needs no key. Opening it does, and that key never left your pocket.

The courier who carries the box back to you can store it, deliver it, or lose it, but can't open it. Neither can anyone who intercepted the open padlock on the way out: a padlock tells you nothing about its key.

That's public-key cryptography in one picture. The public key is the open padlock. It can be handed to anyone, including our server, because all it can do is _lock_.

The secret link post used a different analogy: a locked box and a key written on a note. The difference matters. With a secret link, **the link is the key**, so whoever has the link has the secret. With a secret request, **the link is only a padlock**. Whoever has the link can lock something for you, but can't read anything.

## Anatomy of a request link

A request link looks like `https://scrt.link/r/3f9a…c81e#Lq7x…Rm2Y.Xp4w…Bd9k`. It has two parts:

- **The address** (`/r/3f9a…c81e`) points to the request. The last part is a 64-character lookup ID: a SHA-256 hash of a random value your browser generated. It's long and random so nobody can guess it, and it's all the server needs to find the request.
- **The fragment** (everything after `#`) carries the key for the **note** you wrote for the responder, such as "Please send the staging database password". As explained in the [secret link post](/blog/how-secret-links-work#anatomy-of-a-secret-link), browsers never send the fragment to the server.<sup><a href="#ref-1">[1]</a></sup> So the note is end-to-end encrypted too, even though it travels in the opposite direction from the answer.

The key that unlocks the _answer_ isn't in the link at all. It's waiting, locked, in your account.

## From request to answer and back

<SecretRequestFlow />

### Creating a request (you)

1. **Generate a key pair.** Your browser creates a fresh **RSA-2048** key pair for this request with the browser's built-in Web Crypto API.<sup><a href="#ref-2">[2]</a></sup>
2. **Lock the private key.** The private key is wrapped (encrypted) with your **Master Key**, which is derived from your password and only exists in your browser's memory while you're signed in.
3. **Encrypt the note.** If you wrote a note, it's encrypted with a random AES-256 key. That key goes into the link's fragment. A second copy of the note is encrypted with your Master Key, so you can read it later in your dashboard.
4. **Upload.** The server receives the public key, the locked private key, the encrypted note, the lookup ID, the expiration, and what kind of answer you allow (text, files, or both).
5. **Share the link** with the person you're asking, however you normally reach them.

### Answering a request (responder)

1. **Open the link.** The page shows who's asking (your name and a partially masked email, with a badge if the email is verified) and decrypts your note with the key from the fragment.
2. **Write and attach.** The responder types a message and/or attaches files.
3. **Encrypt.** Their browser generates a fresh **AES-256-GCM** key, encrypts the answer with it, and then wraps that AES key with your **RSA public key**.
4. **Submit.** The server stores the ciphertext and the wrapped key. In a single database statement, it saves the answer _only if_ nobody has answered yet. A request accepts exactly one response.

After submitting, the responder can't read the answer back either. Their browser discards the AES key, and the only copy left is locked with your public key.

### Reading the answer (you)

If you've enabled read receipts, you get a notification by email or [ntfy](https://ntfy.sh). It contains only the request's receipt ID, never content. When you open the response in your dashboard, your browser walks down a chain of keys:

<SecretRequestKeychain />

Every step of that chain runs in your browser. The server hands out only locked keys and ciphertext.

### What happens afterwards

Answered requests are deleted 30 days after the response arrives. Unanswered ones are deleted 30 days after they expire. You can delete a request, and its response, from your dashboard at any time.

## What the server knows, and what it doesn't

| The server knows                                      | The server never sees                         |
| ----------------------------------------------------- | --------------------------------------------- |
| The lookup ID (a SHA-256 hash)                        | Your note                                     |
| Your public key, and your private key in locked form  | Your password, your Master Key or private key |
| The encrypted response and its locked AES key         | The response, file names or file types        |
| Who created the request, when, and when it's answered | The note key in the link                      |
| The responder's IP address at the network level       | Anything that would let it decrypt the above  |

The consequence is the same as for secret links: someone who steals our database gets ciphertexts and locked keys. To read a response, they would also need your password, which never reaches our server. When you sign in, your browser sends a separate value derived from the password with a different salt, and the server hashes that again with scrypt. It's enough to check your login, but useless for unlocking the Master Key.

## For the technically inclined

### The cryptography

Everything runs on the Web Crypto API.<sup><a href="#ref-2">[2]</a></sup> We don't ship our own implementations of cryptographic primitives.

| Purpose                  | Algorithm                                                               |
| ------------------------ | ----------------------------------------------------------------------- |
| Password → key           | PBKDF2-HMAC-SHA-256, 600,000 iterations, random salt                    |
| Master Key               | AES-256-GCM, random, created once per account                           |
| Request key pair         | RSA-OAEP, 2048-bit modulus, SHA-256, new for every request              |
| Private key at rest      | Wrapped with the Master Key (AES-GCM, random 12-byte IV)                |
| Response encryption      | AES-256-GCM, fresh key and random IV per response                       |
| Response key transport   | AES key wrapped with the request's RSA public key (RSA-OAEP)            |
| Note                     | AES-256-GCM, key in the URL fragment (base64url)                        |
| Lookup ID                | SHA-256 of a random 36-character string                                 |
| Attachment authorization | ECDSA with P-384 / SHA-384, key pair created by the responder's browser |

A few notes on these choices:

- **Why hybrid encryption?** RSA can only encrypt a few hundred bytes, and it's slow. The standard approach, which RFC 8017 describes for RSA-OAEP, is to encrypt the data with a fast symmetric cipher and use RSA only to protect that symmetric key.<sup><a href="#ref-3">[3]</a></sup> The response itself is always AES-256-GCM, which also detects tampering.<sup><a href="#ref-4">[4]</a></sup>
- **Why RSA-2048?** RSA-OAEP with key wrapping is supported in every modern browser without extra code. NIST rates a 2048-bit RSA key at 112 bits of security, acceptable through 2030.<sup><a href="#ref-5">[5]</a></sup> Because responses are deleted after 30 days, the window in which ciphertext could be harvested for future attacks is short.
- **One key pair per request.** A leaked request key can only ever unlock one response. Revoking a request (deleting it) removes its keys entirely.
- **600,000 PBKDF2 iterations** matches OWASP's current recommendation for PBKDF2-HMAC-SHA-256.<sup><a href="#ref-6">[6]</a></sup> It makes each password guess expensive, but it can't save a weak password. Your password is the root of the whole chain, so make it a strong one.

### Files

Attachments work like files in a [secret link](/blog/how-secret-links-work#files). The responder's browser splits each file into chunks, encrypts them with a random file key, and uploads them straight to object storage. The file key, the chunk references and the file metadata go into a small envelope that is encrypted with the same AES key as the text response, so it's locked with your public key too.

Chunks can only be downloaded with requests signed by an **ECDSA** key the responder's browser created for that upload. The server checks those signatures against the public key stored with the request before issuing download URLs. The maximum attachment size follows **your** plan, since your account pays for the storage.

### Your password is the root

This design has one consequence worth stating plainly: **if you lose your password and your recovery key, nobody can read your responses**, including us. We can reset your login, but not the Master Key behind it. Changing your password is fine: it re-wraps the Master Key with the new password, and every request key stays valid.

## The limits, honestly

No design is perfect. These are the trade-offs we know about:

- **Anyone with the link can answer.** The link can't be used to read anything, but if it's forwarded or intercepted, someone else could submit the one response before your intended responder does. Your intended responder would then see that the request was already answered and can tell you, but check that an answer makes sense before acting on it, and create a new request if in doubt.
- **The responder has to trust the link.** A request is an invitation to type in a password, which is exactly what a phishing page does. The response page shows the requester's name and masked email, with a badge if the email is verified, but a responder should also know to expect the link from you. A quick "I've just sent you a scrt.link request" in another channel goes a long way. With a white-label plan, requests can come from your own domain and branding (see [pricing](/pricing)).
- **The note is only as private as the link.** The note key is in the fragment, so whoever has the link can read the note. Don't put the secret you're asking for in the note itself.
- **You trust the code we serve.** As with secret links, the encryption runs in JavaScript that our server delivers. A compromised server could, in theory, deliver code that leaks keys. This is the classic critique of browser-based cryptography.<sup><a href="#ref-7">[7]</a></sup> We limit the risk with strict security headers and a Content Security Policy, and the [source code is public](https://github.com/stophecom/scrt-link-v2).
- **It's not an anonymity tool.** The content is end-to-end encrypted, but like any website we see network-level metadata, such as IP addresses, when someone submits a response. If a responder needs to hide _who they are_, tools like SecureDrop and Tor are built for that.<sup><a href="#ref-8">[8]</a></sup>
- **The responder can keep a copy.** They typed the password, so they know it. A request protects the transport, not what either side does with the information afterwards.

## Why not just ask over email?

Because email and chat are built to **remember**. An answer to "can you send me the password?" ends up in two mailboxes, gets synced to phones, backed up, and indexed for search, often for years. Stolen credentials remain one of the most common ways attackers get into organizations,<sup><a href="#ref-9">[9]</a></sup> and OWASP's advice is to never send credentials over email or messaging systems.<sup><a href="#ref-10">[10]</a></sup>

The usual workaround is to ask the other person to use a secret link. That only works if they know what one is and are willing to set it up. A secret request removes that step: you do the setup, and they just fill in a form. Their answer is readable in exactly one place, your browser, and after 30 days it's gone from ours.

Secret Requests are available on the [Top Secret plan](/pricing) and above. You'll find them under **Account → Secret Requests**.

## References

<ol class="text-sm">
	<li id="ref-1">MDN Web Docs. <a href="https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment" class="underline underline-offset-2" rel="noopener noreferrer">URI fragment</a>. <em>“The fragment is not sent to the server when the URI is requested”</em></li>
	<li id="ref-2">MDN Web Docs. <a href="https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/wrapKey" class="underline underline-offset-2" rel="noopener noreferrer">SubtleCrypto: wrapKey() method</a>: the Web Crypto API used to wrap the private key with the Master Key, and the response key with the RSA public key.</li>
	<li id="ref-3">Moriarty, K. et al. <a href="https://www.rfc-editor.org/rfc/rfc8017" class="underline underline-offset-2" rel="noopener noreferrer">RFC 8017: PKCS #1: RSA Cryptography Specifications Version 2.2</a>, §7.1 “RSAES-OAEP”. IETF, 2016.</li>
	<li id="ref-4">Dworkin, M. <a href="https://csrc.nist.gov/pubs/sp/800/38/d/final" class="underline underline-offset-2" rel="noopener noreferrer">NIST SP 800-38D: Recommendation for Block Cipher Modes of Operation: Galois/Counter Mode (GCM) and GMAC</a>. NIST, 2007. <em>“GCM provides assurance of the authenticity of the confidential data”</em></li>
	<li id="ref-5">Barker, E. <a href="https://csrc.nist.gov/pubs/sp/800/57/pt1/r5/final" class="underline underline-offset-2" rel="noopener noreferrer">NIST SP 800-57 Part 1 Rev. 5: Recommendation for Key Management</a>, Tables 2 and 4. NIST, 2020.</li>
	<li id="ref-6">OWASP. <a href="https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html" class="underline underline-offset-2" rel="noopener noreferrer">Password Storage Cheat Sheet</a>, section “PBKDF2”.</li>
	<li id="ref-7">Matasano Security. <a href="https://web.archive.org/web/20111228144542/http://www.matasano.com/articles/javascript-cryptography/" class="underline underline-offset-2" rel="noopener noreferrer">Javascript Cryptography Considered Harmful</a>. 2011 (archived). <em>“Secure delivery of Javascript to browsers is a chicken-egg problem.”</em></li>
	<li id="ref-8">Freedom of the Press Foundation. <a href="https://securedrop.org/" class="underline underline-offset-2" rel="noopener noreferrer">SecureDrop</a>: an open-source whistleblower submission system.</li>
	<li id="ref-9">Verizon. <a href="https://www.verizon.com/business/resources/reports/dbir/" class="underline underline-offset-2" rel="noopener noreferrer">2026 Data Breach Investigations Report</a>. <em>Breaches “heavily involve the human element—including social engineering, phishing, and stolen credentials”</em>.</li>
	<li id="ref-10">OWASP. <a href="https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html" class="underline underline-offset-2" rel="noopener noreferrer">Secrets Management Cheat Sheet</a>, §2.7. <em>“Never transmit credentials over unencrypted channels or via messaging systems such as email or SMS.”</em></li>
</ol>

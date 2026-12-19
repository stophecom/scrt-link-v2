---
title: Secrets for AI Agents, Without the AI Seeing Them
lead: Your coding agent can fetch the API key. It just never gets to read it.
description: "How the scrt.link MCP server lets AI agents like Claude Code or Cursor request and share passwords and API keys, while the values never enter the conversation. What the agent sees, what it doesn't, and where the limits are."
date: '2026-12-14'
categories:
  - product
  - tech
  - privacy
published: true
---

If you work with an AI coding agent, you've had this exchange:

> **Agent:** To finish the Stripe integration, I need your secret key. Please paste it here.

And you paste it. The key is now in the model's context window. It's in the chat transcript on your disk, possibly in the provider's logs, and in every later turn of the conversation. It's also within reach of anything else the agent reads in that session: a web page, a GitHub issue, a README in some dependency.

That last part is the real problem. Simon Willison calls it the **lethal trifecta**: an agent that has access to private data, is exposed to untrusted content, and can communicate externally can be made to leak that data by a well-placed instruction in the untrusted content.<sup><a href="#ref-1">[1]</a></sup> Pasting a secret into the chat delivers the first ingredient yourself.

Today we're releasing the **scrt.link MCP server**. It gives agents a way to handle secrets that doesn't involve the agent reading them. The [documentation](/docs/mcp) covers setup. This post explains how it works. It's a tool for developers: secrets end up where code expects them, in the project's `.env` file (a git-ignored file of `NAME=value` settings the app reads at runtime) or in a key file. To send someone a password without an agent, the [website](/) is still the way.

## The short version

- The agent can **request** a secret from a person. The person types it into a scrt.link page in their browser, and it lands, encrypted, in a git-ignored `.env` file on your machine. The agent is told "stored", nothing more.
- The agent can **share** a secret from a file in your project, or a password it generates. You confirm first. The one-time link goes to your clipboard, not to the agent.
- The agent never receives secret values, secret links or the keys inside them. There isn't even a parameter it could pass a secret in.
- Organizations can switch agent access off, and see what agents create, view and delete in the audit log, labeled with the agent.

## What's an MCP server?

The Model Context Protocol (MCP) is the standard way to give AI agents tools.<sup><a href="#ref-2">[2]</a></sup> Claude Code, Cursor, VS Code, Windsurf and many other clients support it. A server describes a set of tools ("request a secret", "list secrets"). The agent decides when to call them, and the client runs them, usually after asking you.

Our server runs **locally**, next to your agent, as a small Node.js process. That's the point: all the cryptography happens on your machine, between the agent and scrt.link, in a place the model doesn't look into.

## Asking a person for a secret

Say you tell your agent: _"Set up the Stripe integration. Ask Anna for the test key."_

1. The agent calls `request_secret` with a note for Anna and a destination: the variable `STRIPE_SECRET_KEY` in `.env`.
2. The MCP server checks that the destination is inside your project and that git ignores it. Then it generates an **RSA key pair in memory** and creates a [secret request](/blog/how-secret-requests-work) on scrt.link with only the public key.
3. The agent gets back a request link and gives it to you, to pass on to Anna.
4. Anna opens the link and types the key. Her browser encrypts it with the public key. From then on, only the private key can read it, and that key is in the MCP server's memory on your machine.
5. The agent calls `receive_secret`. The MCP server fetches the ciphertext, decrypts it locally, writes `STRIPE_SECRET_KEY='sk_test_…'` to `.env` with owner-only permissions, and deletes the request from scrt.link.
6. The agent is told: `{ "status": "stored", "savedTo": "STRIPE_SECRET_KEY in .env" }`.

The agent then writes `process.env.STRIPE_SECRET_KEY` into the code, which is all it ever needed.

A request link is safe to put in the chat: like a padlock, it can lock something for you, but it can't open anything. That's why the agent may see it. Shared links are different.

## Sharing a secret with a person

Now the other direction: _"Create a password for the staging database and send it to Ben."_

1. The agent calls `share_secret` with the source "generate a 32-character password and save it as `DB_PASSWORD` in `.env`".
2. Your client shows you a confirmation: _"Share a new 32-character password as a one-time scrt.link (expires in 1d), and save it to DB_PASSWORD in .env?"_
3. On **Yes**, the MCP server generates the password, writes it to `.env`, encrypts it exactly as the website does, and uploads only the ciphertext. The decryption key sits in the link's `#` fragment, which never reaches our server.<sup><a href="#ref-3">[3]</a></sup>
4. The link is copied to **your clipboard**. The agent is told the secret was shared and gets a receipt ID, which is enough to check its status or destroy it.

Why not give the link to the agent? Because a secret link _is_ the key: whoever has it can read the secret. If the agent had the link, a prompt injection could make it send the link somewhere. Without it, there's nothing to send.

The source can be a variable in a `.env` file, a file in the project, or a generated password. There is no option to share a text the agent writes itself. Accepting literal text would invite agents to put secrets in their tool calls, which is exactly the habit we want to break.

## What the agent sees

| The agent sees                         | The agent never sees                            |
| -------------------------------------- | ----------------------------------------------- |
| Request links (can only lock)          | Secret values, in either direction              |
| Receipt IDs, status, expiry dates      | Secret links and the keys in them               |
| Where a value was stored (`.env`, key) | What a person typed as an answer                |
| The names of the files it chose        | Private keys, which stay in the server's memory |

Every tool result passes a final check before it's returned: the server compares it with every value the call handled (the plaintext, the link, the key) and refuses to return a result that contains any of them. The tools are written not to include them anyway. The check is there in case of a mistake.

## The less obvious protections

Keeping values out of the conversation is the main idea. Several smaller measures make sure the agent can't get around it, and can't be used against you:

- **Paths stay in the project.** Every path an agent names is resolved against your project folder. `..`, absolute paths elsewhere, `~`, symlinks that lead out and anything inside `.git` are refused. This class of bug has affected well-known MCP servers before.<sup><a href="#ref-4">[4]</a></sup>
- **Secrets don't get committed.** Values are only written to files that git ignores. Tracked files are refused, even if they're ignored now.
- **Answers are data, not code.** What someone types into a request is quoted so it can't add a second line to `.env` (think `NODE_OPTIONS=--require …`). It's never shown to the model, so it can't carry instructions either.
- **Writes are atomic and private.** Files are written to a new temporary file with `0600` permissions and then renamed into place, so a planted symlink can't redirect the write.
- **Nothing is left behind.** Once an answer is stored, the request and its ciphertext are deleted from scrt.link, and the private key is dropped from memory.
- **Configuration stays out of reach.** The API key comes from the environment the client starts the server with, never from a tool argument.

## Controls and logging

Each API request from the MCP server identifies itself as an agent. On scrt.link, that has two effects:

- **Audit log.** For organizations, every secret and request an agent creates, views or deletes appears in the [audit log](/business), attributed to the member's API key and labeled with the agent, such as "MCP (claude-code)".
- **A switch for owners.** Organization owners and admins can turn off AI agent access in the organization settings. From then on, requests from the MCP server are refused for every member's personal key and every organization key. Cleanup still works, so agents can delete what they created. Regular API use isn't affected.

On top of that, agent requests are rate-limited per API key, links are single-view, and they expire after at most seven days.

## Where the limits are

We want to be precise about what this protects against.

The MCP server keeps secrets out of the **conversation**. It doesn't keep them out of your **machine**. An agent that can run shell commands can still type `cat .env`, or read the clipboard. Most agents ask before running a command, and you can make it explicit: deny the agent read access to secret files. In Claude Code, that's a `deny` rule for `Read(./.env*)`. The [documentation](/mcp#what-it-cant-protect-against) shows how.

The agent identifies itself through a header. That's a declaration, not proof. It's reliable for the official MCP server and well-behaved clients, which is what the organization switch is for. Someone writing their own script with an API key can leave the header out. If you need to stop all automation, revoke the API keys.

Finally, if you paste a secret into a chat anyway, it's in the chat. No tool can undo that. What a tool can do is make pasting unnecessary.

## Try it

You need a plan with API access and an API key from your [account](/account/api). Then, for Claude Code:

```bash
claude mcp add scrt-link --env SCRT_LINK_API_KEY=ak_your_key -- npx -y @scrt-link/mcp@0.1.1
```

Setup for other clients, all tools and the full security model are in the [MCP documentation](/docs/mcp). The source is in our [repository](https://github.com/stophecom/scrt-link-v2/tree/main/packages/mcp), as always.

## References

<ol class="text-sm">
	<li id="ref-1">Willison, S. <a href="https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/" class="underline underline-offset-2" rel="noopener noreferrer">The lethal trifecta for AI agents: private data, untrusted content, and external communication</a>. June 2025.</li>
	<li id="ref-2"><a href="https://modelcontextprotocol.io/specification/2026-07-28" class="underline underline-offset-2" rel="noopener noreferrer">Model Context Protocol specification</a>, revision 2026-07-28.</li>
	<li id="ref-3"><a href="/blog/how-secret-links-work" class="underline underline-offset-2">How Secret Links Work</a>: why the key in the <code>#</code> fragment never reaches the server.</li>
	<li id="ref-4">Cymulate. <a href="https://cymulate.com/blog/cve-2025-53109-53110-escaperoute-anthropic/" class="underline underline-offset-2" rel="noopener noreferrer">EscapeRoute: CVE-2025-53109 and CVE-2025-53110</a>: symlink and path-prefix escapes in the reference filesystem MCP server. 2025.</li>
</ol>

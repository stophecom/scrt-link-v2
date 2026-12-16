---
title: Share Secrets From Claude and ChatGPT, Without Telling Them
lead: A scrt.link form, right in the chat. The assistant never sees what you type.
description: 'The scrt.link app for Claude and ChatGPT shows a small form inside the conversation. You type the secret there, it is encrypted on your device, and you get a one-time link. The assistant only learns that a link was created.'
date: '2026-12-16'
ogImage: '/images/blog/mcp-app-claude-form.png'
categories:
  - product
  - privacy
published: true
---

Two days ago we released the [scrt.link MCP server](/blog/secrets-for-ai-agents) for coding agents. It moves API keys and passwords between people and a project's `.env` file. That's useful if you write code. Most people who ask an AI assistant for help with a password don't.

They ask something like this:

> **You:** I need to send Marta the Wi-Fi password for the office. It's _correct-horse-battery-staple_.

The password is now part of the conversation. It's in the chat history, in the provider's logs, and in every later answer the model writes. The assistant can't send it to Marta securely either. The best it can do is repeat it back to you.

Today we're releasing the **scrt.link app for Claude and ChatGPT**. It's a different take on the same idea: let the assistant help, but keep the secret out of the conversation.

## What it looks like

You ask the assistant to share a secret, without giving it the secret. A small scrt.link form appears inside the chat:

![The scrt.link form inside a Claude conversation](/images/blog/mcp-app-claude-form.png)
_The form in Claude (mockup). The secret is typed here, not into the chat._

You type the secret into the form and click **Create link**. The form encrypts it on your device and shows you the one-time link:

![The one-time link shown in the form, in Claude](/images/blog/mcp-app-claude-link.png)
_The link is shown once, in the form only (mockup). Copy it and send it to Marta._

The assistant is told that a link was created and when it expires. That's all. It doesn't see the password, and it doesn't see the link. It works the same way in ChatGPT:

![The scrt.link form inside a ChatGPT conversation](/images/blog/mcp-app-chatgpt-form.png)
_The same form in ChatGPT (mockup)._

Later, you can ask _"Did Marta open it?"_ The assistant can list your recent links with their status ("waiting", "opened", "expired"), again without the secret or the link.

## What's an MCP App?

The [Model Context Protocol](https://modelcontextprotocol.io) (MCP) is how AI assistants get tools. Until recently, a tool could only return text, which the model reads. **MCP Apps** are an extension of the protocol that lets a tool return a small interface instead: an HTML page that the chat app shows in a sandboxed frame.<sup><a href="#ref-1">[1]</a></sup> Claude and ChatGPT both support it.

For most apps, that's about convenience: a chart, a booking form, a map. For us it's about something else. **The frame is a part of the chat the model can't read.** What you type there stays there, unless the app decides to tell the model. Ours tells it as little as possible.

## How it works

1. You ask for a secret link. The assistant calls `create_secret`, with at most a public note for the recipient. There is no parameter for the secret itself.
2. The chat app loads the scrt.link form into a sandboxed frame. The form knows your plan's options: how long a secret can be, whether you can add a password and choose the expiration.
3. You type the secret. When you click **Create link**, the form generates a random key in your browser and encrypts the secret with it (AES-256-GCM), exactly like the website does.
4. The form sends only the ciphertext to scrt.link, through the chat app, using a tool the model can't call or see (`store_secret`).
5. The form shows you the link. The key is in the part after the `#`, which never reaches our server.<sup><a href="#ref-2">[2]</a></sup>
6. The form tells the assistant: _"The user created a one-time scrt.link secret link (expires …). The link was shown only to them in the form; you can't see it."_

The plaintext is removed from the form as soon as it's stored. The link stays on screen until you leave the form or click **New secret**. Copy it right away: it isn't shown again.

## Why the assistant doesn't get the link

It would be convenient to let the assistant write the link into a message for you. We decided against it. A scrt.link link _is_ the key: whoever has it can open the secret. If the model has the link, it's in the conversation, with all the problems a pasted password has. And an assistant that reads web pages or emails can be talked into sending what it knows somewhere else.<sup><a href="#ref-3">[3]</a></sup> If it never had the link, there's nothing to send.

So the link exists in exactly one place: the form, in front of you.

## The details

A form inside someone else's chat app is an unusual place for encryption. A few details matter:

- **No network access of its own.** The form declares that it doesn't connect anywhere. Every request goes through the chat app, as a tool call, to scrt.link. There's no third-party script and no tracking.
- **It only talks to its host.** The form sends messages only to the chat app that loaded it. If the surrounding page changes, the messages don't follow it. A few extra lines in our code, and one fewer way to lose a ciphertext.
- **Passwords work as on the website.** If your plan includes them, you can add a password. The secret is encrypted with it as well, and scrt.link stores only a hash. The link alone then isn't enough to read it. Send the password through a different channel.
- **It speaks your language.** The form follows the chat app's language and theme, light or dark.
- **Your account, your plan.** You sign in to scrt.link once when you connect the app. The links appear under [Secrets](/account/secrets) in your account. Free accounts get text secrets of up to 150 characters that expire after a day. Paid plans add passwords, longer secrets and the choice of expiration.
- **Organizations stay in control.** If you use an organization's plan, links created this way appear in its [audit log](/business). Owners can turn off AI agent access, which blocks this app as well as the MCP server for coding agents. Organizations that require two-factor authentication require it here too.
- **Rate limits.** An assistant stuck in a loop can't create links without end: each account has a limit per minute.

## Where the limits are

The app keeps the secret out of the **conversation**. Your device still matters: the secret is typed and encrypted in your browser, so malware there can read it, as it could on the website.

The chat app runs the frame, so you trust it to run our form as written. We send it nothing it could use: only ciphertext passes through it, and the key never leaves your browser.

And if you've already typed the secret into the chat, it's in the chat. The app can't undo that. What it can do is give the assistant a better answer than "paste it here". The app tells the assistant to never ask you to paste a secret into the conversation.

## Connect it

You need a scrt.link account. Any plan works, the free one included.

Add scrt.link as a custom connector with this URL:

```
https://scrt.link/api/mcp
```

- **Claude** (claude.ai and the desktop app): Settings → Connectors → Add custom connector.
- **ChatGPT**: Settings → Apps & Connectors → Create (developer mode).

Then sign in to scrt.link and allow the connection. Ask the assistant to share a secret, and the form appears. Details are in the [documentation](/docs/mcp), and the source is in our [repository](https://github.com/stophecom/scrt-link-v2), as always.

If you work in a code editor with an agent, have a look at the [MCP server for coding agents](/blog/secrets-for-ai-agents) too.

## References

<ol class="text-sm">
	<li id="ref-1"><a href="https://modelcontextprotocol.io/extensions/apps" class="underline underline-offset-2" rel="noopener noreferrer">MCP Apps</a>, Model Context Protocol extension.</li>
	<li id="ref-2"><a href="/blog/how-secret-links-work" class="underline underline-offset-2">How Secret Links Work</a>: why the key in the <code>#</code> fragment never reaches the server.</li>
	<li id="ref-3">Willison, S. <a href="https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/" class="underline underline-offset-2" rel="noopener noreferrer">The lethal trifecta for AI agents: private data, untrusted content, and external communication</a>. June 2025.</li>
</ol>

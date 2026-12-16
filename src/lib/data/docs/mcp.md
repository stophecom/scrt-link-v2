AI assistants are where people now ask for help with logins, keys and passwords. The usual way to share one is to paste it into the chat, where it ends up in the model's context, in transcripts and logs, and with the model provider.

scrt.link connects to AI assistants so that **secrets never enter the conversation**. There are two ways, depending on where you work:

|                       | **In Claude or ChatGPT**                     | **In a code project**                                        |
| --------------------- | -------------------------------------------- | ------------------------------------------------------------ |
| For                   | Anyone who chats with an AI assistant        | Developers using a coding agent (Claude Code, Cursor, …)     |
| What it does          | Creates one-time secret links from the chat  | Requests and shares secrets for `.env` files and keys        |
| Where the secret goes | Typed into a form in the chat, out as a link | Straight into (or out of) a git-ignored file on your machine |
| Setup                 | Add a connector, sign in                     | Install a local MCP server, add an API key                   |
| Plan                  | Any account, free included                   | A plan with API access                                       |

Not sure? If you don't work in a code editor, use the first one.

## In Claude and ChatGPT

Ask the assistant to share a secret, and a small **scrt.link form appears in the chat**. You type the secret there, not in the chat. The form encrypts it on your device and shows you the one-time link. The assistant only learns that a link was created: it never sees the secret or the link.

> **You:** I need to send Marta the Wi-Fi password for the office.
>
> **Assistant:** Here's a secure form. Type the password there and send Marta the link it gives you.
>
> _A scrt.link form appears in the chat. You type the password, click **Create link**, and copy the link._

### Connect

Add scrt.link as a connector named **scrt.link MCP**, with this URL:

```
https://scrt.link/api/mcp
```

- **Claude** (claude.ai and the desktop app): Settings → Connectors → Add custom connector.
- **ChatGPT**: Settings → Apps & Connectors → Create (developer mode).

You're then asked to sign in to scrt.link and allow the connection. You can disconnect it at any time in the chat app. If the form says you're signed out, reconnect scrt.link in the same settings, then try again.

### What it can do

- **`create_secret`**: shows the form. The assistant may suggest a public note (shown to the recipient before they open the secret), never the secret itself.
- **`list_secrets`**: lists your recent links with their status ("waiting", "opened", "expired"), so you can ask "did Marta open it?". Never the secret or the link.

The form offers what your plan includes: free accounts create text secrets of up to 150 characters that expire after a day; paid plans add passwords, longer secrets and the expiration choice. Every link works once, and the form shows it only until you leave it: copy it right away. **New secret** clears the form for another one.

### How it works

The form runs in a sandboxed frame of the chat app, separate from the conversation. It generates a key, encrypts the secret (AES-256-GCM, exactly like the website) and sends only the ciphertext to scrt.link, through the chat app. The key is part of the link, which only the form shows. The secret and the link are never passed to the assistant. If you set a password, the secret is encrypted with it too, and the password goes to scrt.link with the ciphertext, through the chat app (scrt.link stores only a hash). The link alone is never enough to open a password-protected secret.

Links you create this way are listed under [Secrets](/account/secrets) in your account.

## In a code project

AI coding agents constantly need credentials: an API key for a new integration, a database password for a migration, a token for a deploy.

The **scrt.link MCP server** lets an agent move secrets between people and your project **without the values ever entering the conversation**. The agent handles the logistics. The secret goes from a person's browser, end-to-end encrypted, straight into a git-ignored file on your machine, or from a file on your machine straight to a person.

**Who it's for:** developers who use an AI coding agent (Claude Code, Cursor, VS Code, …) inside a code project. Secrets end up in that project's `.env` file (a plain-text file of `NAME=value` settings that the app reads at runtime and git never commits) or in a key file next to it. To create a link from a chat, use the connector above.

To use it, you need an active [subscription](/pricing) with API access and an API key from your [account page](/account/api).

### What it can do

- **`request_secret`**: creates a one-time [secret request](/blog/how-secret-requests-work) link for a person to type a secret into, and picks where it will be stored (a `.env` entry or a file). _The agent sees:_ the request link and a receipt id.
- **`receive_secret`**: fetches the answer, decrypts it **locally** and writes it to the chosen destination. _The agent sees:_ `stored`, `pending` or `expired`.

  **Receive in the same session.** The key that decrypts the answer exists only in the MCP server's memory, and the server stops when the agent session ends. Keep the session open until the person has answered. If it was closed, the answer can't be read: cancel the request and create a new one.

- **`share_secret`**: encrypts a value from a `.env` entry or a file in your project (or a newly generated password) into a one-time link, after you confirm. The link goes to your clipboard. _The agent sees:_ a receipt id, never the link.
- **`list_secrets`**: lists your secrets and agent requests with their status. _The agent sees:_ receipt ids, status, expiry.
- **`delete_secret`**: destroys a secret so its link stops working.
- **`cancel_secret_request`**: deletes a request and any answer not yet received.

There is deliberately **no tool to open a secret link**. If you paste a link into a chat, the model has already seen its key, and opening it would destroy the secret.

### Install

The server runs locally, next to your agent, over stdio. It needs Node.js 22 or newer.

#### Claude Code

```bash
claude mcp add scrt-link --env SCRT_LINK_API_KEY=ak_your_key -- npx -y @scrt-link/mcp@0.1.0
```

#### Cursor, Windsurf, VS Code and other clients

Add the server to the client's MCP configuration (for Cursor: `~/.cursor/mcp.json`):

```json
{
	"mcpServers": {
		"scrt-link": {
			"command": "npx",
			"args": ["-y", "@scrt-link/mcp@0.1.0"],
			"env": { "SCRT_LINK_API_KEY": "ak_your_key" }
		}
	}
}
```

Pin the version (as above) and update deliberately: an MCP server that changes under you can change what its tools do.

#### Configuration

- **`SCRT_LINK_API_KEY`** (required): a personal API key with all four permissions (`secrets:read`, `secrets:write`, `requests:read`, `requests:write`). Give it an expiration and replace it before it runs out.
- **`SCRT_LINK_HOST`**: API host, for white-label instances. Default: `scrt.link`.
- **`SCRT_LINK_MCP_ROOT`**: the project folder the tools may read from and write to. Default: the folder the server starts in. The server refuses to start if that is `/` or your home folder (desktop apps often start servers there), so set this when your client doesn't start servers in the project.
- **`SCRT_LINK_MCP_REQUIRE_CONFIRMATION`**: by default, `share_secret` is refused in clients that can't show a confirmation dialog (MCP elicitation). `false` allows it there, relying on the client's own tool approval instead. Default: `true`.

### Examples

> **You:** Set up the Stripe integration. Ask Anna for the test secret key.
>
> **Agent:** _calls `request_secret` with `saveTo: { type: "env", path: ".env", key: "STRIPE_SECRET_KEY" }`_
> Here's a one-time link for Anna: `https://scrt.link/r/…`. I'll continue once she has entered the key.
>
> **Agent:** _calls `receive_secret` with `waitSeconds: 60`_ → `stored`
> The key is in `.env` as `STRIPE_SECRET_KEY`. I'll read it from `process.env` in the integration.

> **You:** Create a password for the new staging database and share it with Ben.
>
> **Agent:** _calls `share_secret` with `source: { type: "generate", length: 32, saveTo: { type: "env", path: ".env", key: "DB_PASSWORD" } }`_
> _Your client asks:_ "Share a new 32-character password as a one-time scrt.link (expires in 1d), and save it to DB_PASSWORD in .env?" → **Yes**
> The link is on your clipboard. Send it to Ben; it works once.

### How it works

**Requesting a secret.** The MCP server generates an RSA key pair in memory and sends only the public key to scrt.link. The person who opens the request link types the secret in their browser, which encrypts it with that public key. Only the private key, which never leaves the MCP server's memory, can decrypt it. `receive_secret` fetches the ciphertext, decrypts it on your machine, writes it to the destination with owner-only permissions (`0600`), and deletes the request from scrt.link. The tool result says `stored`, nothing more. A request can be received only by the session that created it: if the MCP server restarts, the key is gone and you create a new request.

**Sharing a secret.** The MCP server reads the value from the file you named, encrypts it locally exactly like the website does, and uploads only the ciphertext. The key is in the link's `#` fragment, which never reaches our server. The link is copied to your clipboard and never returned to the agent.

**What the MCP server never gives the agent:** secret values, secret links, the keys inside them, or anything a person typed as an answer. The server checks every tool result for these values before returning it and refuses to return a result that contains one.

### Security

An AI agent that reads untrusted content (web pages, issues, emails) can be manipulated by it ("prompt injection"). If that agent also has access to secrets and a way to send data out, an attacker can make it leak them. The MCP server is built so that the agent has nothing worth leaking:

- **Values never enter the conversation.** Not as tool arguments (there is no "share this text" option), not as results. An injected agent can't leak what these tools never gave it.
- **People approve what leaves the machine.** `share_secret` shows you what will be shared and asks for confirmation (MCP elicitation, supported by Claude Code and others). In clients that can't ask, sharing is refused unless you opt out.
- **The link goes to you, not the agent.** Shared links go to your clipboard and are never part of a tool result. (An agent that can run commands could still read the clipboard or your files: see the limits below.)
- **Files stay in the project.** Paths are confined to the workspace: no `..`, no absolute paths elsewhere, no symlinks out of it, nothing inside `.git`. Secrets are only written to secret files (`.env*`, key and certificate files such as `.pem` or `.key`, or files in a `secrets/` folder), never into code or `node_modules`, only if git ignores them, atomically and with `0600` permissions. Values are single-quoted so that an answer can't add a second variable to a `.env` file or run a command when a script sources it.
- **Answers are data.** What a person types is written to disk as-is and never shown to the model, so it can't carry instructions.
- **Logged for organizations.** For organization members, every secret and request an agent creates, views or deletes appears in the [audit log](/business), attributed to the member's API key and labeled with the agent (e.g. "MCP (claude-code)").
- **Organizations can turn agents off.** Owners and admins can switch off AI agent access in the organization settings. Requests from the scrt.link MCP server are then refused for every member and organization key. Agents can still delete what they created. The MCP server identifies itself with a header: this stops the official server and well-behaved clients, not someone scripting the API with a key. To stop all automation, revoke the API keys.
- **Limits.** Agent requests are rate-limited per API key, links are always single-view and expire after at most 7 days.

#### What it can't protect against

The MCP server keeps secrets out of the **conversation**, not out of your **machine**. An agent that can run shell commands could still `cat .env` or read the clipboard. Most agents ask before running commands. To be safe, deny the agent read access to your secret files. In Claude Code, add this to `.claude/settings.json`:

```json
{
	"permissions": {
		"deny": ["Read(./.env)", "Read(./.env.*)"]
	}
}
```

Your code reads the values at runtime (`process.env.STRIPE_SECRET_KEY`), so the agent doesn't need to see them.

### API

The MCP server uses the public API with your key. Other clients can use the same endpoints. Each request identifies as an agent with the `X-Scrt-Client: mcp/<version>` header.

| Endpoint                                     | Description                                               |
| -------------------------------------------- | --------------------------------------------------------- |
| `POST /api/v1/secrets`                       | Create a secret (ciphertext only).                        |
| `GET /api/v1/secrets`                        | List your secrets (metadata).                             |
| `DELETE /api/v1/secrets/{receiptId}`         | Destroy a secret.                                         |
| `POST /api/v1/secret-requests`               | Create a text request whose private key the client keeps. |
| `GET /api/v1/secret-requests`                | List your agent requests (metadata).                      |
| `GET /api/v1/secret-requests/{receiptId}`    | Status, and the encrypted answer once there is one.       |
| `DELETE /api/v1/secret-requests/{receiptId}` | Delete a request and its answer.                          |

### Source

The MCP server is open source, like the rest of scrt.link: [packages/mcp](https://github.com/stophecom/scrt-link-v2/tree/main/packages/mcp).

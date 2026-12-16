# @scrt-link/mcp

MCP server for [scrt.link](https://scrt.link): lets AI agents (Claude Code, Cursor, VS Code, Windsurf, …) **request and share secrets without the values ever entering the model's context**.

- `request_secret` / `receive_secret`: ask a person for an API key or password. They enter it in their browser; it's end-to-end encrypted to a key held in this server's memory, decrypted locally and written to a git-ignored `.env` entry or secret file (`.pem`, `.key`, `secrets/…`). The agent only learns that it was stored.
  Receive the answer in the same agent session: the decryption key is lost when the server stops (for example when you close Claude Code), and the request can then only be cancelled.
- `share_secret`: turn a `.env` entry, a project file or a generated password into a one-time link, after you confirm. The link goes to your clipboard and is never part of a tool result.
- `list_secrets`, `delete_secret`, `cancel_secret_request`: metadata and cleanup.

Full documentation and the security model: **[scrt.link/mcp](https://scrt.link/mcp)**.

## How it works, and where secrets go

It's built for developers working with a coding agent in a project folder.

1. The agent needs a credential and calls `request_secret`. You (or a colleague) get a link and type the secret into a scrt.link page in the browser, not into the chat.
2. The answer is end-to-end encrypted to this server, decrypted on your machine and saved in the project: usually a `.env` entry (`STRIPE_SECRET_KEY='…'`), which your code reads at runtime. The file must be git-ignored and is written readable only by your user account.
3. The agent is told "stored in `STRIPE_SECRET_KEY` in `.env`", never the value.

Sharing goes the other way: after you confirm, the server reads a `.env` entry or file, encrypts it into a one-time link and puts the link on your clipboard.

The agent is instructed to explain this in a sentence the first time it uses the tools. No agent involved? Use the [website](https://scrt.link).

## Install

Requires Node.js 22+, a scrt.link plan with API access and an API key ([Account → API Keys](https://scrt.link/account/api)).

Claude Code:

```bash
claude mcp add scrt-link --env SCRT_LINK_API_KEY=ak_your_key -- npx -y @scrt-link/mcp@0.1.0
```

Other clients:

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

## Configuration

| Variable                             | Description                                                                        | Default        |
| ------------------------------------ | ---------------------------------------------------------------------------------- | -------------- |
| `SCRT_LINK_API_KEY`                  | Personal API key with the `secrets:*` and `requests:*` scopes. Required.           | —              |
| `SCRT_LINK_HOST`                     | API host (white-label instances).                                                  | `scrt.link`    |
| `SCRT_LINK_MCP_ROOT`                 | Project folder the tools may read and write. `/` and your home folder are refused. | working folder |
| `SCRT_LINK_MCP_REQUIRE_CONFIRMATION` | `false`: allow `share_secret` in clients without elicitation (dialogs).            | `true`         |

## Keep secrets away from the agent's shell too

This server keeps secrets out of the conversation, not out of your machine. An agent that can run shell commands could still read `.env`, a secret file or the clipboard. Deny file reads, e.g. in Claude Code's `.claude/settings.json`:

```json
{ "permissions": { "deny": ["Read(./.env)", "Read(./.env.*)"] } }
```

## License

MIT

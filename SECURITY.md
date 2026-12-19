# Security policy

scrt.link exists to keep secrets safe, so we take reports about its security seriously. Thank you for helping.

## Reporting a vulnerability

Please report vulnerabilities privately, not in a public issue, pull request or discussion:

- **GitHub:** [report a vulnerability](https://github.com/stophecom/scrt-link-v2/security/advisories/new) (private vulnerability reporting)
- **Email:** [security@scrt.link](mailto:security@scrt.link)

Include what you found, how to reproduce it and what an attacker could do with it. A proof of concept helps.

We'll confirm that we received your report, keep you informed while we work on a fix, and credit you in the advisory unless you'd rather stay anonymous.

## Scope

- The web app at [scrt.link](https://scrt.link) and its API (`/api/v1`)
- The hosted MCP server at `https://scrt.link/api/mcp`
- The packages in this repository: `@scrt-link/core`, `@scrt-link/client`, `@scrt-link/cli` and `@scrt-link/mcp`
- White-label deployments served by scrt.link

The most valuable reports break the encryption model: anything that lets the server, an operator or a third party read a secret's plaintext, open a secret more than once, or bypass a password, expiry or view limit. The design is described at [scrt.link/security](https://scrt.link/security).

## Supported versions

Fixes go into the live service and the latest release of each npm package. Please test against those.

## Please don't

- Access, change or delete other people's data. Use your own accounts and secrets.
- Run denial-of-service or load tests, or send spam.
- Use social engineering or physical attacks against people or infrastructure.

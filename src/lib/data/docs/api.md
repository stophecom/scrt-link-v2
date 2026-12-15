This documentation is intended for developers who want to interact with the service programmatically via the API. Since the product uses client-side encryption, it is strongly recommended to use the provided client module, as outlined below.

To use the API, you’ll need an active [subscription](/pricing) that unlocks this feature and allows you to generate an access (bearer) token from your [account page](/account).

## 💡 API Limitations

Due to the complexity of handling end-to-end encrypted files, **only text-based secrets** (Text, Redirect, Neogram) **are supported** via the API.

For convenience, the client module is available as an ESM module at `https://scrt.link/api/v1/client-module`. Or use the [NPM package](https://www.npmjs.com/package/@scrt-link/client).

## ⚒️ Client Module

The client module provides a simple and convenient way to interact with the scrt.link API.

👉 [Demo implementation](https://github.com/stophecom/scrt-link-demo)

### Installation

```bash
npm install @scrt-link/client
// or
pnpm add @scrt-link/client
```

### Basic Usage (Typescript)

```ts
import { scrtLink, SecretType } from '@scrt-link/client';

const client = scrtLink(API_KEY);

const response = await client.createSecret('Your secret text...', {
	secretType: SecretType.TEXT
});
```

### Via ESM Module

```html
<script type="module">
	import { scrtLink } from 'https://scrt.link/api/v1/client-module';

	// Instantiate client with API key.
	const client = scrtLink('<your-api-key>');

	// Basic usage
	client.createSecret('Some confidential information…').then(console.log);
</script>
```

### Example response:

```json
{
	"secretLink": "https://scrt.link/s#gOOei~kEkcYAAX-YJQnGooSXdSJg8MXkzk~2",
	"receiptId": "D0waygL3",
	"expiresIn": 86400000,
	"expiresAt": "2025-04-24T16:15:52.172Z",
	"viewLimit": 1
}
```

### Advanced Options

```html
<script type="module">
	import { scrtLink } from 'https://scrt.link/api/v1/client-module';

	// Instantiate client with API key.
	const client = scrtLink('<your-api-key>');

	// Example with all options
	client
		.createSecret('https://example.com', {
			secretType: 'redirect', // text | redirect | neogram
			password: 'foobar123',
			expiresIn: 86400000,
			viewLimit: 3, // How many times the secret can be viewed before it self-destructs (default: 1)
			publicNote: 'Bitcoin wallet address',
			host: 'br3f.com' // White-label
		})
		.then(console.log);
</script>
```

## 🤖 AI Agents (MCP)

AI agents can use scrt.link through the [MCP server](/mcp), which keeps secret values out of the model's context. It uses these endpoints, which other clients can use too (bearer API key; agents send `X-Scrt-Client: mcp/<version>` so organizations can control and audit them):

| Endpoint                                     | Description                                                       |
| -------------------------------------------- | ----------------------------------------------------------------- |
| `GET /api/v1/secrets`                        | Your secrets on the main site: receipt id, status, expiry.        |
| `DELETE /api/v1/secrets/{receiptId}`         | Destroy one of your secrets.                                      |
| `POST /api/v1/secret-requests`               | Create a text-only request whose RSA private key you keep.        |
| `GET /api/v1/secret-requests`                | Your API-created requests (metadata).                             |
| `GET /api/v1/secret-requests/{receiptId}`    | Status, and the encrypted answer (RSA-wrapped AES key + AES-GCM). |
| `DELETE /api/v1/secret-requests/{receiptId}` | Delete a request and its answer.                                  |

These need a personal API key. Requests made in the browser are not reachable through the API: only your browser can decrypt their answers.

## Contribute

Do you need help or want to contribute?  
The code is open-source on [Github](https://github.com/stophecom/scrt-link-v2).

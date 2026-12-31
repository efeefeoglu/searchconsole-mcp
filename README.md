# Search Console MCP

A read-only Google Search Console middleware for MCP clients that support
Streamable HTTP and a static API-key header.

| Tool | What it does |
| --- | --- |
| `inspect_url` | Gets Google's indexed status for a URL in a Search Console property. |
| `list_sites` | Lists properties and permission levels for the server’s Google identity. |
| `list_sitemaps` | Lists submitted sitemaps for a property, or entries in an optional sitemap index. |
| `query_search_analytics` | Queries clicks, impressions, CTR, and average position by date range, with optional dimensions, filters, and pagination. |

## Set up Google access

1. Enable the **Google Search Console API** in your Google Cloud project.
2. Add the Google identity that will run the server to each required property in
   **Search Console → Settings → Users and permissions**. Use a dedicated service
   account so you can limit the server to the intended properties.
3. Provide [Application Default Credentials](https://cloud.google.com/docs/authentication/application-default-credentials)
   to the Node.js server. On Google Cloud, attach the service account to the workload.
   On other hosts, configure ADC or mount a service account credential file
   through the host's secret manager and set `GOOGLE_APPLICATION_CREDENTIALS` to
   its path. For Cloudflare Workers, use the Worker secret described below.
   Keep credential files out of the repository.

The server uses Google's `webmasters.readonly` OAuth scope. Every client with the
middleware API key can query any Search Console property accessible to the
server's Google identity.

## Deploy to Cloudflare Workers

Use Node.js 22 or newer and run `npm ci`. Authenticate Wrangler with
`npx wrangler login`, or configure a Cloudflare API token and account ID in CI.
The Worker entry point and name are defined in [wrangler.jsonc](wrangler.jsonc).

The deployed Worker uses Cloudflare Secrets Store. In the store identified by
`store_id` in `wrangler.jsonc`, set these entries with Workers access.

| Secrets Store name | Worker binding | Value |
| --- | --- | --- |
| `MCP_API_KEY` | `MCP_API_KEY` | A high-entropy client key, for example from `openssl rand -hex 32`. |
| `SEARCHCONSOLE_MCP_GOOGLE_SERVICE_ACCOUNT_JSON` | `GOOGLE_SERVICE_ACCOUNT_JSON` | The complete contents of the Google service account JSON file, including the braces. |

Paste the JSON directly into Secrets Store without extra surrounding quotes or
a wrapper object. Preserve the escaped newlines in the private key. Grant the
service account access to the required Search Console properties.

Deploy with `npm run deploy:worker`.

Use the HTTPS hostname printed by Wrangler. The MCP endpoint is `/mcp` and the
health endpoint is `/healthz`. The Worker runs without a separate Node.js server
or a persistent session store.

For local development, run `npm run dev:worker`. Put local values in the ignored
`.dev.vars` file using dotenv syntax. Wrap the one-line service account JSON in
single quotes to preserve the escaped newlines in its private key.

## Run on a Node.js host

Use Node.js 22 or newer. Set `MCP_API_KEY` in your host's secret settings to a
high-entropy key, for example one generated with `openssl rand -hex 32`.
For local development, set the same variable in your shell.

```sh
npm ci
npm test
npm start
```

The server listens on `PORT` (default `3000`). Configure your host to terminate
HTTPS and forward requests to that port. Use `GET /healthz` for a process health
check. Google access is checked when tools make requests.

## Connect an online MCP client

Use these settings in the client's custom MCP configuration.

| Setting | Value |
| --- | --- |
| Transport | Streamable HTTP |
| URL | `https://your-host.example/mcp` |
| Authorization header | `Authorization: Bearer YOUR_MCP_API_KEY` |
| Alternative API-key header | `X-API-Key: YOUR_MCP_API_KEY` |

Send one authentication header. The key authenticates your client to this
middleware. The server uses its own Google credentials for Search Console.
Configure a client that can attach a static header to each request. The endpoint
is intended for server-to-server connections.

To check access, send this request to `/mcp` with the same authentication headers.

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": { "name": "list_sites", "arguments": {} }
}
```

Check `result.structuredContent.siteEntry` for each `siteUrl` and `permissionLevel`.
Anyone with the MCP key can list the properties returned by Google.

For `siteUrl`, use the exact property ID from Search Console, such as
`sc-domain:example.com` or `https://example.com/`. For example, call
`query_search_analytics` with these arguments.

```json
{
  "siteUrl": "sc-domain:example.com",
  "startDate": "2025-03-01",
  "endDate": "2025-03-31",
  "dimensions": ["query"],
  "rowLimit": 25
}
```

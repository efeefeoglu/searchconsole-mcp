# Search Console MCP

A read-only Google Search Console middleware for MCP clients that support
Streamable HTTP and a static API-key header.

| Tool | What it does |
| --- | --- |
| `inspect_url` | Gets Google's indexed status for a URL in a Search Console property. |
| `list_sitemaps` | Lists submitted sitemaps for a property, or entries in an optional sitemap index. |
| `query_search_analytics` | Queries clicks, impressions, CTR, and average position by date range, with optional dimensions, filters, and pagination. |

## Set up Google access

1. Enable the **Google Search Console API** in your Google Cloud project.
2. Add the Google identity that will run the server to each required property in
   **Search Console → Settings → Users and permissions**. Use a dedicated service
   account so you can limit the server to the intended properties.
3. Provide [Application Default Credentials](https://cloud.google.com/docs/authentication/application-default-credentials)
   to the server. On Google Cloud, attach the service account to the workload.
   On other hosts, configure ADC or mount a service account credential file
   through the host's secret manager and set `GOOGLE_APPLICATION_CREDENTIALS` to
   its path. Keep credential files out of the repository.

The server uses Google's `webmasters.readonly` OAuth scope. Every client with the
middleware API key can query any Search Console property accessible to the
server's Google identity.

## Run or deploy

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

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

const webUrl = z.url({ protocol: /^https?$/ });
const property = z.union([webUrl, z.string().regex(/^sc-domain:[^\s/:]+$/)])
  .describe('Search Console property ID, such as sc-domain:example.com or https://example.com/.');
const dimension = z.enum(['country', 'device', 'page', 'query', 'searchAppearance', 'date', 'hour']);
const filter = z.object({
  dimension,
  operator: z.enum(['contains', 'equals', 'notContains', 'notEquals', 'includingRegex', 'excludingRegex']).optional(),
  expression: z.string().min(1).max(4096),
});
const readOnly = { readOnlyHint: true, openWorldHint: true };

function toolHandler(call) {
  return async (args) => {
    try {
      const result = await call(args);
      return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
    } catch (error) {
      const status = error?.status ?? error?.response?.status;
      const messages = {
        credentialsMissing: 'The Worker has no Google service account secret. Check the Secrets Store binding.',
        credentialsJson: 'The Google service account secret is invalid JSON.',
        credentialsWrapped: 'The Google secret is a JSON string. Paste the service account JSON without extra quotes.',
        credentialsFields: 'The Google secret must contain type service_account, client_email and private_key.',
        signing: 'Google JWT signing failed. Check the PKCS#8 private key and its line breaks.',
        oauthNetwork: 'The Worker could not reach Google OAuth. Check connectivity and timeouts.',
        oauthRejected: 'Google OAuth rejected the token request. Check the service account and key status.',
        invalidGrant: 'Google OAuth returned invalid_grant. Check the signing key, service account email and JWT timestamps.',
        oauthResponse: 'Google OAuth did not return a usable access token.',
        apiNetwork: 'The Worker could not reach the Search Console API. Check connectivity and timeouts.',
        apiResponse: 'Search Console returned an unexpected response.',
        400: 'Google rejected the Search Console request. Check the property ID and arguments.',
        401: 'Google rejected the server credentials.',
        403: 'Check that the Search Console API is enabled and the Google identity has access to this property.',
        404: 'Google could not find the requested Search Console resource.',
        429: 'Google Search Console quota was exceeded. Retry later.',
      };
      return {
        isError: true,
        content: [{
          type: 'text',
          text: messages[status] ?? 'Search Console request failed. Check the server credentials and try again.',
        }],
      };
    }
  };
}

export function createMcp(searchConsole) {
  const server = new McpServer({ name: 'searchconsole-mcp', version: '1.0.0' });

  server.registerTool('inspect_url', {
    description: 'Get Google’s indexed status and inspection details for a URL in a Search Console property.',
    inputSchema: {
      siteUrl: property,
      inspectionUrl: webUrl.describe('Fully qualified URL within the property.'),
      languageCode: z.string().min(1).optional().describe('Optional BCP-47 language code, such as en-US.'),
    },
    annotations: readOnly,
  }, toolHandler((args) => searchConsole.inspectUrl(args)));

  server.registerTool('list_sites', {
    description: 'List Search Console property IDs and permission levels for the server’s Google identity.',
    inputSchema: {},
    annotations: readOnly,
  }, toolHandler(() => searchConsole.listSites()));

  server.registerTool('list_sitemaps', {
    description: 'List submitted sitemaps for a Search Console property or entries in a sitemap index.',
    inputSchema: { siteUrl: property, sitemapIndex: webUrl.optional() },
    annotations: readOnly,
  }, toolHandler((args) => searchConsole.listSitemaps(args)));

  server.registerTool('query_search_analytics', {
    description: 'Query clicks, impressions, click-through rate, and average position for a Search Console property.',
    inputSchema: z.object({
      siteUrl: property,
      startDate: z.iso.date().describe('Inclusive start date in Pacific Time (YYYY-MM-DD).'),
      endDate: z.iso.date().describe('Inclusive end date in Pacific Time (YYYY-MM-DD).'),
      dimensions: z.array(dimension).optional(),
      type: z.enum(['web', 'image', 'video', 'news', 'discover', 'googleNews']).optional(),
      dimensionFilterGroups: z.array(z.object({
        groupType: z.literal('and').optional(),
        filters: z.array(filter).min(1),
      })).optional(),
      aggregationType: z.enum(['auto', 'byPage', 'byProperty', 'byNewsShowcasePanel']).optional(),
      rowLimit: z.number().int().min(1).max(25_000).optional(),
      startRow: z.number().int().min(0).optional(),
      dataState: z.enum(['final', 'all', 'hourly_all']).optional(),
    }).refine(({ startDate, endDate }) => startDate <= endDate, {
      message: 'endDate must be on or after startDate.',
      path: ['endDate'],
    }),
    annotations: readOnly,
  }, toolHandler((args) => searchConsole.querySearchAnalytics(args)));

  return server;
}

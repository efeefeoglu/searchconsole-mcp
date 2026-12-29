import { createHash, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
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
      const status = error?.response?.status;
      const messages = {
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

function createMcp(searchConsole) {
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

const hash = (value) => createHash('sha256').update(value).digest();

export function createApp({ apiKey, searchConsole }) {
  if (!apiKey || /\s/.test(apiKey)) {
    throw new Error('Set MCP_API_KEY to a nonempty key without whitespace.');
  }

  const expectedKey = hash(apiKey);
  const app = express();
  app.disable('x-powered-by');
  app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));

  app.use('/mcp', (req, res, next) => {
    const authorization = req.get('authorization');
    const key = authorization === undefined
      ? req.get('x-api-key')
      : /^Bearer ([^\s]+)$/i.exec(authorization)?.[1];

    if (!key || !timingSafeEqual(hash(key), expectedKey)) {
      res.set('WWW-Authenticate', 'Bearer').status(401).json({ error: 'Invalid or missing API key.' });
      return;
    }
    res.set('Cache-Control', 'no-store');
    next();
  });

  // This API supports machine-to-machine requests and has no browser origins.
  app.use('/mcp', (req, res, next) => {
    if (req.get('origin')) {
      res.status(403).json({ error: 'Browser origins are not supported.' });
      return;
    }
    next();
  });

  app.post('/mcp', express.json({ limit: '1mb' }), async (req, res) => {
    const server = createMcp(searchConsole);
    const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
    res.on('close', () => {
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
      }
    }
  });

  app.all('/mcp', (_req, res) => {
    res.set('Allow', 'POST').status(405).json({
      jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null,
    });
  });

  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status === 413 ? 413 : error.status === 400 ? 400 : 500;
    res.status(status).json({
      jsonrpc: '2.0',
      error: { code: status === 400 ? -32700 : -32603, message: status === 413 ? 'Request too large' : status === 400 ? 'Invalid JSON' : 'Internal error' },
      id: null,
    });
  });
  return app;
}

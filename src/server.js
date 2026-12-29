import express from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcp } from './mcp.js';
import { createApiKeyCheck, isValidApiKey } from './api-key.js';

export function createApp({ apiKey, searchConsole }) {
  if (!isValidApiKey(apiKey)) {
    throw new Error('Set MCP_API_KEY to a nonempty key without whitespace.');
  }

  const checkKey = createApiKeyCheck(apiKey);
  const app = express();
  app.disable('x-powered-by');
  app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));

  app.use('/mcp', (req, res, next) => {
    if (!checkKey(req.get('authorization'), req.get('x-api-key'))) {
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

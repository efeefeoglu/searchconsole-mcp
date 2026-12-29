import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createApiKeyCheck, isValidApiKey } from './api-key.js';
import { createMcp } from './mcp.js';
import { createWorkerSearchConsole } from './worker-google.js';

let cachedCredentials;
let searchConsole;

function rpcError(status, code, message, headers) {
  return Response.json({ jsonrpc: '2.0', error: { code, message }, id: null }, { status, headers });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/healthz' && request.method === 'GET') {
      return Response.json({ status: 'ok' });
    }
    if (pathname !== '/mcp') return new Response(null, { status: 404 });

    const headers = { 'Cache-Control': 'no-store' };
    if (!isValidApiKey(env.MCP_API_KEY)) {
      return rpcError(503, -32603, 'MCP API key is not configured.', headers);
    }
    const checkKey = createApiKeyCheck(env.MCP_API_KEY);
    if (!checkKey(request.headers.get('authorization'), request.headers.get('x-api-key'))) {
      return rpcError(401, -32000, 'Invalid or missing API key.', { ...headers, 'WWW-Authenticate': 'Bearer' });
    }
    if (request.headers.has('origin')) {
      return rpcError(403, -32000, 'Browser origins are not supported.', headers);
    }
    if (request.method !== 'POST') {
      return rpcError(405, -32000, 'Method not allowed.', { ...headers, Allow: 'POST' });
    }

    if (!searchConsole || cachedCredentials !== env.GOOGLE_SERVICE_ACCOUNT_JSON) {
      cachedCredentials = env.GOOGLE_SERVICE_ACCOUNT_JSON;
      searchConsole = createWorkerSearchConsole(cachedCredentials);
    }
    const server = createMcp(searchConsole);
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    try {
      await server.connect(transport);
      const response = await transport.handleRequest(request);
      const result = new Response(response.body, response);
      result.headers.set('Cache-Control', 'no-store');
      return result;
    } catch {
      return rpcError(500, -32603, 'Internal error.', headers);
    } finally {
      await server.close();
    }
  },
};

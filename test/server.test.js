import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from '../src/server.js';

const siteUrl = 'sc-domain:example.com';
const apiKey = 'test-key';
const calls = [];
const app = createApp({
  apiKey,
  searchConsole: {
    async inspectUrl(args) {
      calls.push(['inspect', args]);
      return { inspectionResult: { indexStatusResult: { verdict: 'PASS' } } };
    },
    async listSites() {
      calls.push(['sites']);
      return { siteEntry: [{ siteUrl, permissionLevel: 'siteFullUser' }] };
    },
    async listSitemaps(args) {
      calls.push(['sitemaps', args]);
      return { sitemap: [] };
    },
    async querySearchAnalytics(args) {
      calls.push(['analytics', args]);
      if (args.siteUrl === 'sc-domain:restricted.example') {
        throw Object.assign(new Error('upstream private diagnostic'), { response: { status: 403 } });
      }
      return { rows: [{ keys: ['example'], clicks: 4 }] };
    },
  },
});

test('authenticates MCP clients, lists tools, and dispatches all four requests', async (t) => {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, 'listening');
  const url = new URL(`http://127.0.0.1:${server.address().port}/mcp`);
  const initialize = {
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
  };

  await t.test('rejects missing and invalid keys and accepts x-api-key', async () => {
    async function post(headers) {
      return fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
        body: JSON.stringify(initialize),
      });
    }
    const missing = await post({});
    assert.equal(missing.status, 401);
    assert.equal(missing.headers.get('www-authenticate'), 'Bearer');
    assert.equal((await post({ authorization: 'Bearer wrong' })).status, 401);
    assert.equal((await post({ 'x-api-key': apiKey, origin: 'https://example.com' })).status, 403);
    const valid = await post({ 'x-api-key': apiKey });
    assert.equal(valid.status, 200);
    assert.equal((await valid.json()).result.serverInfo.name, 'searchconsole-mcp');
  });

  const client = new Client({ name: 'integration-test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { authorization: `Bearer ${apiKey}` } },
  });
  await client.connect(transport);

  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(({ name }) => name).sort(), [
      'inspect_url', 'list_sitemaps', 'list_sites', 'query_search_analytics',
    ]);

    const inspectionArgs = { siteUrl, inspectionUrl: 'https://example.com/article' };
    const sitemapsArgs = { siteUrl, sitemapIndex: 'https://example.com/sitemap.xml' };
    const analyticsArgs = { siteUrl, startDate: '2025-03-01', endDate: '2025-03-31', dimensions: ['query'] };

    const sites = await client.callTool({ name: 'list_sites', arguments: {} });
    assert.deepEqual(sites.structuredContent.siteEntry, [{ siteUrl, permissionLevel: 'siteFullUser' }]);
    const inspection = await client.callTool({ name: 'inspect_url', arguments: inspectionArgs });
    assert.equal(inspection.structuredContent.inspectionResult.indexStatusResult.verdict, 'PASS');
    const sitemaps = await client.callTool({ name: 'list_sitemaps', arguments: sitemapsArgs });
    assert.deepEqual(sitemaps.structuredContent, { sitemap: [] });
    const analytics = await client.callTool({ name: 'query_search_analytics', arguments: analyticsArgs });
    assert.equal(analytics.structuredContent.rows[0].clicks, 4);
    assert.deepEqual(calls, [['sites'], ['inspect', inspectionArgs], ['sitemaps', sitemapsArgs], ['analytics', analyticsArgs]]);

    const invalid = await client.callTool({
      name: 'query_search_analytics',
      arguments: { ...analyticsArgs, endDate: '2025-02-28' },
    });
    assert.equal(invalid.isError, true);
    assert.equal(calls.length, 4);

    const denied = await client.callTool({
      name: 'query_search_analytics',
      arguments: { ...analyticsArgs, siteUrl: 'sc-domain:restricted.example' },
    });
    assert.equal(denied.isError, true);
    assert.match(denied.content[0].text, /has access to this property/);
    assert.doesNotMatch(denied.content[0].text, /upstream private diagnostic/);
  } finally {
    await client.close();
  }
});

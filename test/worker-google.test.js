import assert from 'node:assert/strict';
import test from 'node:test';
import { exportPKCS8, generateKeyPair, jwtVerify } from 'jose';
import { createWorkerSearchConsole } from '../src/worker-google.js';

test('Worker signs the Google token request and calls Search Console with the returned token', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const account = 'test@example.iam.gserviceaccount.com';
  const scope = 'https://www.googleapis.com/auth/webmasters.readonly';
  const tokenEndpoint = 'https://oauth2.googleapis.com/token';
  const siteUrl = 'https://example.com/';
  const sitemapIndex = 'https://example.com/sitemap.xml';
  const inspection = { siteUrl, inspectionUrl: 'https://example.com/page' };
  const analytics = { startDate: '2025-03-01', endDate: '2025-03-31', dimensions: ['query'] };
  const sites = 'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent(siteUrl);
  const calls = [];

  const google = createWorkerSearchConsole(JSON.stringify({
    type: 'service_account',
    client_email: account,
    private_key_id: 'test-key-id',
    private_key: await exportPKCS8(privateKey),
  }), async (url, options) => {
    if (url === tokenEndpoint) {
      assert.equal(options.method, 'POST');
      assert.equal(options.redirect, 'error');
      assert.equal(options.body.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
      const { payload, protectedHeader } = await jwtVerify(options.body.get('assertion'), publicKey, {
        issuer: account,
        audience: tokenEndpoint,
        algorithms: ['RS256'],
        requiredClaims: ['iat', 'exp'],
      });
      assert.equal(protectedHeader.kid, 'test-key-id');
      assert.equal(payload.scope, scope);
      calls.push(['token']);
      return Response.json({ access_token: 'fake-google-access-token', expires_in: 3600 });
    }
    assert.equal(options.headers.authorization, 'Bearer fake-google-access-token');
    assert.equal(options.redirect, 'error');
    calls.push([options.method, String(url), options.body && JSON.parse(options.body)]);
    return Response.json({ success: true });
  });

  assert.deepEqual(await google.inspectUrl(inspection), { success: true });
  await google.listSites();
  await google.listSitemaps({ siteUrl, sitemapIndex });
  await google.querySearchAnalytics({ siteUrl, ...analytics });
  assert.deepEqual(calls, [
    ['token'],
    ['POST', 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', inspection],
    ['GET', 'https://www.googleapis.com/webmasters/v3/sites', undefined],
    ['GET', sites + '/sitemaps?' + new URLSearchParams({ sitemapIndex }), undefined],
    ['POST', sites + '/searchAnalytics/query', analytics],
  ]);
});

test('Worker distinguishes secret and OAuth failures without echoing secrets', async () => {
  const { privateKey } = await generateKeyPair('RS256', { extractable: true });
  const account = { type: 'service_account', client_email: 'test@example.com', private_key: await exportPKCS8(privateKey) };
  const rejectToken = async () => Response.json({ error: 'invalid_grant', error_description: 'sensitive' }, { status: 400 });
  for (const [secret, status] of [
    [undefined, 'credentialsMissing'],
    ['sensitive', 'credentialsJson'],
    [JSON.stringify(JSON.stringify(account)), 'credentialsWrapped'],
    ['{}', 'credentialsFields'],
    [JSON.stringify({ ...account, private_key: 'sensitive' }), 'signing'],
    [JSON.stringify(account), 'invalidGrant'],
  ]) {
    const google = createWorkerSearchConsole(secret, rejectToken);
    await assert.rejects(google.listSitemaps({ siteUrl: 'sc-domain:efeefeoglu.com' }),
      { status, message: 'Google request failed.' });
  }
});

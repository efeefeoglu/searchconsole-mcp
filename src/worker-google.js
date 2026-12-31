import { importPKCS8, SignJWT } from 'jose';
import { searchConsoleOperations } from './search-console-operations.js';

const tokenEndpoint = 'https://oauth2.googleapis.com/token';
const scope = 'https://www.googleapis.com/auth/webmasters.readonly';

function failure(status) {
  return Object.assign(new Error('Google request failed.'), { status });
}

async function attempt(stage, operation) {
  try {
    return await operation();
  } catch {
    throw failure(stage);
  }
}

export function createWorkerSearchConsole(credentialsJson, fetchGoogle = fetch) {
  let token;
  let expiresAt = 0;

  async function accessToken() {
    if (token && Date.now() < expiresAt) return token;

    if (!credentialsJson) throw failure('credentialsMissing');
    const credentials = await attempt('credentialsJson', () => JSON.parse(credentialsJson));
    if (typeof credentials === 'string') throw failure('credentialsWrapped');
    if (credentials?.type !== 'service_account' || !credentials.client_email || !credentials.private_key) {
      throw failure('credentialsFields');
    }

    const assertion = await attempt('signing', async () => {
      const key = await importPKCS8(credentials.private_key, 'RS256');
      return new SignJWT({ scope })
        .setProtectedHeader({ alg: 'RS256', kid: credentials.private_key_id })
        .setIssuer(credentials.client_email)
        .setAudience(tokenEndpoint)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(key);
    });

    const response = await attempt('oauthNetwork', () => fetchGoogle(tokenEndpoint, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    }));
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw failure(body?.error === 'invalid_grant' ? 'invalidGrant' : 'oauthRejected');
    }

    const result = await attempt('oauthResponse', () => response.json());
    if (typeof result?.access_token !== 'string' || !result.access_token) {
      throw failure('oauthResponse');
    }
    token = result.access_token;
    expiresAt = Date.now() + Math.max(0, (Number(result.expires_in) - 60) * 1000);
    return token;
  }

  return searchConsoleOperations(async ({ method, url, data, params }) => {
    const destination = new URL(url);
    for (const [name, value] of Object.entries(params ?? {})) {
      destination.searchParams.set(name, value);
    }

    const authorization = `Bearer ${await accessToken()}`;
    const headers = { authorization };
    if (data !== undefined) headers['content-type'] = 'application/json';
    const response = await attempt('apiNetwork', () => fetchGoogle(destination, {
      method,
      headers,
      body: data === undefined ? undefined : JSON.stringify(data),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    }));
    if (!response.ok) {
      if (response.status === 401 && authorization === `Bearer ${token}`) expiresAt = 0;
      // The shared MCP handler uses the status to return a safe message.
      throw failure(response.status >= 500 ? 'apiResponse' : response.status);
    }
    return attempt('apiResponse', () => response.json());
  });
}

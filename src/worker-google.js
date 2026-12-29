import { importPKCS8, SignJWT } from 'jose';
import { searchConsoleOperations } from './search-console-operations.js';

const tokenEndpoint = 'https://oauth2.googleapis.com/token';
const scope = 'https://www.googleapis.com/auth/webmasters.readonly';

export function createWorkerSearchConsole(credentialsJson, fetchGoogle = fetch) {
  let token;
  let expiresAt = 0;

  async function accessToken() {
    if (token && Date.now() < expiresAt) return token;

    const credentials = JSON.parse(credentialsJson ?? 'null');
    if (credentials?.type !== 'service_account' || !credentials.client_email || !credentials.private_key) {
      throw new Error('Missing or invalid Google service account credentials.');
    }

    const key = await importPKCS8(credentials.private_key, 'RS256');
    const assertion = await new SignJWT({ scope })
      .setProtectedHeader({ alg: 'RS256', kid: credentials.private_key_id })
      .setIssuer(credentials.client_email)
      .setAudience(tokenEndpoint)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(key);

    const response = await fetchGoogle(tokenEndpoint, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error('Google OAuth token exchange failed.');

    const result = await response.json();
    if (typeof result.access_token !== 'string' || !result.access_token) {
      throw new Error('Google OAuth response contained no access token.');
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
    const response = await fetchGoogle(destination, {
      method,
      headers,
      body: data === undefined ? undefined : JSON.stringify(data),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      if (response.status === 401 && authorization === `Bearer ${token}`) expiresAt = 0;
      // The shared MCP handler uses the status to return a safe message.
      throw Object.assign(new Error('Google Search Console request failed.'), { status: response.status });
    }
    return response.json();
  });
}

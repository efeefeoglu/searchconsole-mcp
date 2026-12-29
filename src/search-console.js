import { GoogleAuth } from 'google-auth-library';

import { searchConsoleOperations } from './search-console-operations.js';

export function createSearchConsole() {
  const auth = new GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/webmasters.readonly'],
  });

  async function request(options) {
    const client = await auth.getClient();
    const response = await client.request({ timeout: 20_000, ...options });
    return response.data;
  }

  return searchConsoleOperations(request);
}

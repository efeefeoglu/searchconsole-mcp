import { GoogleAuth } from 'google-auth-library';

const webmasters = 'https://www.googleapis.com/webmasters/v3';
const inspection = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';

export function createSearchConsole() {
  const auth = new GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/webmasters.readonly'],
  });

  async function request(options) {
    const client = await auth.getClient();
    const response = await client.request({ timeout: 20_000, ...options });
    return response.data;
  }

  return {
    inspectUrl(data) {
      return request({ method: 'POST', url: inspection, data });
    },
    listSitemaps({ siteUrl, sitemapIndex }) {
      return request({
        method: 'GET',
        url: `${webmasters}/sites/${encodeURIComponent(siteUrl)}/sitemaps`,
        params: sitemapIndex ? { sitemapIndex } : undefined,
      });
    },
    querySearchAnalytics({ siteUrl, ...data }) {
      return request({
        method: 'POST',
        url: `${webmasters}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
        data,
      });
    },
  };
}

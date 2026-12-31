const webmasters = 'https://www.googleapis.com/webmasters/v3';
const inspection = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';

export function searchConsoleOperations(request) {
  return {
    inspectUrl(data) {
      return request({ method: 'POST', url: inspection, data });
    },
    listSites() {
      return request({ method: 'GET', url: `${webmasters}/sites` });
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

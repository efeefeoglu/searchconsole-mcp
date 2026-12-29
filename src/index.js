import { createSearchConsole } from './search-console.js';
import { createApp } from './server.js';

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}

const app = createApp({
  apiKey: process.env.MCP_API_KEY,
  searchConsole: createSearchConsole(),
});
app.listen(port, '0.0.0.0', () => {
  console.log(`Search Console MCP listening on port ${port}`);
});

import { createHash, timingSafeEqual } from 'node:crypto';

export function isValidApiKey(value) {
  return typeof value === 'string' && value.length > 0 && !/\s/.test(value);
}

const hash = (value) => createHash('sha256').update(value).digest();

export function createApiKeyCheck(apiKey) {
  const expected = hash(apiKey);
  return (authorization, apiKeyHeader) => {
    const key = authorization == null ? apiKeyHeader : /^Bearer ([^\s]+)$/i.exec(authorization)?.[1];
    return Boolean(key && timingSafeEqual(hash(key), expected));
  };
}

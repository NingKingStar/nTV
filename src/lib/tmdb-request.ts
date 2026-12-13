import 'server-only';

import { safeFetch } from './safe-http';

// Keep the v3 query string away from Next fetch instrumentation and redirects.
// Only return the status and decoded data, never the response URL or an upstream error.
export async function tmdbRequest(
  path: string,
  key: string,
  proxy?: string,
  reverseProxy?: string
): Promise<{ ok: boolean; status: number; data: unknown }> {
  try {
    const managed =
      process.env.TMDB_API_KEY_FILE?.trim() || process.env.TMDB_API_KEY?.trim();
    // Web settings must not be able to redirect a mounted credential.
    const origin = managed ? process.env.TMDB_REVERSE_PROXY : reverseProxy;
    const base = (origin || 'https://api.themoviedb.org').replace(/\/+$/, '');
    const url = new URL(base + path);
    if (
      !key ||
      !path.startsWith('/3/') ||
      url.username ||
      url.password ||
      (url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && url.hostname === '127.0.0.1'))
    )
      throw Error();
    url.searchParams.set('api_key', key);
    const forward = managed ? process.env.TMDB_PROXY : proxy;
    const options = {
      redirect: 'error' as const,
      signal: AbortSignal.timeout(forward ? 30000 : 15000),
    };
    const response =
      process.env.CF_PAGES === '1' || process.env.BUILD_TARGET === 'cloudflare'
        ? await fetch(url, { ...options, cache: 'no-store' })
        : await safeFetch(url.href, options, forward);
    if (!response.ok) {
      const status = response.status;
      return {
        ok: false,
        status: status >= 400 && status < 600 ? status : 502,
        data: null,
      };
    }
    const data: unknown = await response.json();
    const serialized = JSON.stringify(data);
    if (
      serialized.includes(key) ||
      serialized.includes(encodeURIComponent(key))
    )
      throw Error();
    return { ok: true, status: response.status, data };
  } catch {
    return { ok: false, status: 502, data: null };
  }
}

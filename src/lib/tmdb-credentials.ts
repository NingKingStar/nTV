import { readFileSync, statSync } from 'fs';
import { isAbsolute } from 'path';
import 'server-only';

import type { AdminConfig } from './admin.types';

type Site = AdminConfig['SiteConfig'];

function nonEmpty(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

// Runtime overrides must never enter the shared configuration or Redis.
// A configured but unavailable mount disables TMDB instead of selecting a stale key.
export function getTmdbKey(site?: Site): string {
  const filename = process.env.TMDB_API_KEY_FILE?.trim();
  if (filename) {
    try {
      if (!isAbsolute(filename)) return '';
      const file = statSync(filename);
      if (!file.isFile() || file.size > 4096) return '';
      return readFileSync(filename, 'utf8').trim();
    } catch {
      return '';
    }
  }
  return nonEmpty(process.env.TMDB_API_KEY) || nonEmpty(site?.TMDBApiKey);
}

// Browser, older native clients and migration uploads may omit write-only fields.
export function preserveTmdbKey(next: Site, previous?: Site) {
  delete next.TMDBConfigured;
  const stored = nonEmpty(next.TMDBApiKey) || nonEmpty(previous?.TMDBApiKey);
  if (stored) next.TMDBApiKey = stored;
  else delete next.TMDBApiKey;
}

export function clientAdminConfig(config: AdminConfig): AdminConfig {
  const site = { ...config.SiteConfig };
  delete site.TMDBApiKey;
  site.TMDBConfigured = !!getTmdbKey(config.SiteConfig);
  return { ...config, SiteConfig: site };
}

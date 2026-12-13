import { get } from 'https';

// Keep v3 query credentials out of Next fetch tracing and cache keys.
function metadata(
  path: string,
  params: Record<string, string>,
  apiKey: string
) {
  const url = new URL('https://api.themoviedb.org/3/' + path);
  url.search = new URLSearchParams({ ...params, api_key: apiKey }).toString();
  return new Promise<unknown>((resolve, reject) => {
    const request = get(url, { signal: AbortSignal.timeout(3500) }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('error', () => reject(Error()));
      if (res.statusCode !== 200) {
        res.destroy();
        reject(Error());
        return;
      }
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 2 * 1024 * 1024) res.destroy(Error());
        else chunks.push(chunk);
      });
      res.on('end', () => {
        try {
          const data: unknown = JSON.parse(Buffer.concat(chunks).toString());
          const body = JSON.stringify(data);
          if (
            body.includes(apiKey) ||
            body.includes(encodeURIComponent(apiKey))
          )
            throw Error();
          resolve(data);
        } catch {
          reject(Error());
        }
      });
    });
    request.on('error', () => reject(Error()));
  });
}

type Match = {
  id: number;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  backdrop_path?: string;
  poster_path?: string;
};
type Image = { file_path: string; iso_639_1: string | null; width: number };
export function artwork(
  row: Match,
  images: { backdrops?: Image[]; posters?: Image[] }
) {
  const pick = (rows: Image[] = [], zh = false) =>
    rows
      .filter((r) => /^\/[\w-]+\.(jpg|png|webp)$/i.test(r.file_path))
      .filter((r) => (zh ? r.iso_639_1 === 'zh' : !r.iso_639_1))
      .sort((a, b) => b.width - a.width)[0]?.file_path;
  const choices = [
    [pick(images.backdrops, true), false],
    [pick(images.posters, true), true],
    [pick(images.backdrops), false],
    [row.backdrop_path, false],
    [row.poster_path, true],
  ] as const;
  for (const [file, poster] of choices)
    if (file && /^\/[\w-]+\.(jpg|png|webp)$/i.test(file))
      return {
        href:
          'https://image.tmdb.org/t/p/' + (poster ? 'w780' : 'w1280') + file,
        poster,
      };
}

export async function tmdbCover(
  rank: { kind: 'tv' | 'movie'; title: string },
  year: string,
  apiKey: string
) {
  const normalize = (s: string) =>
    s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  const { results } = (await metadata(
    'search/' + rank.kind,
    {
      query: rank.title,
      language: 'zh-CN',
      [rank.kind === 'tv' ? 'first_air_date_year' : 'year']: year,
    },
    apiKey
  )) as { results: Match[] };
  const hits = results.filter(
    (r) =>
      normalize(r.title || r.name || '') === normalize(rank.title) &&
      (r.release_date || r.first_air_date || '').slice(0, 4) === year
  );
  if (hits.length !== 1 || !Number.isSafeInteger(hits[0].id)) return;
  const images = (await metadata(
    rank.kind + '/' + hits[0].id + '/images',
    { include_image_language: 'zh,null' },
    apiKey
  ).catch(() => ({}))) as Parameters<typeof artwork>[1];
  return artwork(hits[0], images);
}

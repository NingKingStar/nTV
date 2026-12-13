/** @jest-environment node */
import { artwork } from '../hero-tmdb';

const file = (name: string, language: string | null, width = 1200) => ({
  file_path: name,
  iso_639_1: language,
  width,
});
const row = {
  id: 12,
  backdrop_path: '/generic.jpg',
  poster_path: '/poster.png',
};
it('prefers a high-resolution Chinese landscape, then a Chinese poster', () => {
  const posters = [file('/cn.jpg', 'zh')];
  const backdrops = [
    file('/wide.jpg', null, 3000),
    file('/small.jpg', 'zh'),
    file('/large.jpg', 'zh', 1920),
  ];
  expect(artwork(row, { posters, backdrops })).toEqual({
    href: 'https://image.tmdb.org/t/p/w1280/large.jpg',
    poster: false,
  });
  expect(artwork(row, { posters, backdrops: backdrops.slice(0, 1) })).toEqual({
    href: 'https://image.tmdb.org/t/p/w780/cn.jpg',
    poster: true,
  });
});
it('does not turn a metadata URL or token-bearing path into a poster', () => {
  expect(
    artwork(
      {
        id: 1,
        backdrop_path: 'https://unapproved.invalid/a.jpg',
        poster_path: '/image.jpg?q=1',
      },
      {}
    )
  ).toBeUndefined();
  expect(
    artwork(row, { backdrops: [file('/neutral.jpg', null)] })?.href
  ).toContain('/neutral.jpg');
});

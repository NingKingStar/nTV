import { digest } from './home-hero';
import type { HeroItem } from './home-hero.types';
import { storeHeroImage } from './home-hero-image';

const palettes = [
  ['#081c30', '#16546b', '#82e0cc', '#ffda9a'],
  ['#230f30', '#813452', '#ffae88', '#ffda9a'],
  ['#101731', '#373c80', '#b0b3ff', '#a1ece1'],
  ['#062124', '#176356', '#b4df89', '#f5da93'],
];

const escape = (s: string) =>
  Array.from(s, (c) => (c.charCodeAt(0) < 32 ? ' ' : c))
    .join('')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export async function letteredCover(item: HeroItem) {
  const { default: sharp } = await import('sharp');
  const seed = parseInt(
    digest(Buffer.from(item.title + item.year)).slice(0, 8),
    16
  );
  const [ink, sky, light, sun] = palettes[seed % palettes.length];
  const title = Array.from(item.title);
  const length = Math.min(
    12,
    Math.ceil(title.length / (title.length > 11 ? 2 : 1))
  );
  const lines = [
    title.slice(0, length).join(''),
    title.slice(length, 2 * length).join(''),
  ].filter(Boolean);
  if (title.length > 24) lines[1] = title.slice(12, 23).join('') + '…';
  const size = Math.min(100, Math.floor(800 / Math.max(1, length)));
  const label =
    item.kind === 'anime' ? '动漫' : item.kind === 'tv' ? '剧集' : '电影';
  const x = 850 + (seed % 220);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720">
    <defs>
      <linearGradient id="d" x2="1" y2="0.75"><stop stop-color="${ink}"/><stop offset="1" stop-color="${sky}"/></linearGradient>
      <linearGradient id="s" x2="0" y2="1"><stop stop-color="${sun}"/><stop offset="1" stop-color="${light}" stop-opacity=".08"/></linearGradient>
    </defs>
    <rect width="1280" height="720" fill="url(#d)"/>
    <circle cx="${x}" cy="270" r="190" fill="url(#s)"/>
    ${[210, 238, 305, 380]
      .map(
        (r) =>
          `<circle cx="${x}" cy="270" r="${r}" fill="none" stroke="${light}" opacity=".22"/>`
      )
      .join('')}
    ${Array.from(
      { length: 54 },
      (_, i) =>
        `<circle cx="${(i * 179 + seed) % 1280}" cy="${
          (i * i * 37 + seed) % 460
        }" r="${1 + (i % 3) / 2}" fill="white" opacity=".55"/>`
    ).join('')}
    <path d="M0 545 Q350 310 710 475 T1280 255 V720 H0Z" fill="${light}" opacity=".21"/>
    <path d="M0 560 Q420 480 720 535 T1280 380 V720 H0Z" fill="${ink}" opacity=".82"/>
    <path d="M0 590 Q650 720 1280 458 V720 H0Z" fill="${ink}"/>
    <g font-family="Microsoft YaHei, Noto Sans CJK SC, WenQuanYi Zen Hei, sans-serif">
      <path d="M96 148 H150" stroke="${light}" stroke-width="4"/>
      <text x="172" y="158" font-size="30" letter-spacing="5" fill="${light}">${escape(
    item.year || ''
  )}  /  ${label}</text>
      ${lines
        .map(
          (line, i) =>
            `<text x="90" y="${
              lines.length === 1 ? 344 : 283 + i * (size + 22)
            }" fill="#fffaf1" font-size="${size}" font-weight="700">${escape(
              line
            )}</text>`
        )
        .join('')}
    </g>
  </svg>`;
  return storeHeroImage(await sharp(Buffer.from(svg)).webp().toBuffer());
}

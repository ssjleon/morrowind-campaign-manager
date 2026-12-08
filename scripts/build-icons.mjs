// Builds the app icons and the web app manifest from the two master SVGs in design/icon/:
//   icon-small.svg  simplified, for 16-48px (favicon, header)
//   icon-large.svg  detailed, for 64px and up (home screen, install)
// The masters colour their shapes with ill-* classes; this script fills in the real colours
// from src/styles/_tokens.scss, so the icons always match the SCSS tokens.
// Run with: npm run icons
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const MASTER_DIR = 'design/icon';
const OUT = 'public';
const APP_NAME = 'Unofficial Morrowind Campaign Manager';
const SHORT_NAME = 'MW Campaigns';

/** Reads `$color-name: #hex;` lines from the tokens file. */
async function readTokens() {
  const scss = await readFile('src/styles/_tokens.scss', 'utf8');
  const tokens = {};
  for (const [, name, value] of scss.matchAll(/^\$(color-[a-z-]+):\s*(#[0-9a-fA-F]{3,8})\s*;/gm)) {
    tokens[name] = value;
  }
  const needed = ['page', 'panel-raised', 'highlight', 'brass-dark', 'brass', 'brass-light'];
  for (const name of needed) {
    if (!tokens[`color-${name}`]) throw new Error(`Token $color-${name} not found in _tokens.scss`);
  }
  return tokens;
}

/** The ill-* classes the masters use, mapped to token colours. */
function iconStyle(t) {
  return [
    `.ill-silhouette{fill:${t['color-page']}}`,
    `.ill-bronze{fill:${t['color-brass-dark']}}`,
    `.ill-light-fill{fill:${t['color-brass-light']}}`,
    `.ill-line,.ill-line-dark,.ill-highlight{fill:none;stroke-linecap:round;stroke-linejoin:round}`,
    `.ill-line{stroke:${t['color-brass']}}`,
    `.ill-line-dark{stroke:${t['color-brass-dark']}}`,
    `.ill-highlight{stroke:${t['color-brass-light']}}`,
    `.ill-faint{opacity:.4}`,
    `.ill-stop-page{stop-color:${t['color-page']}}`,
    `.ill-stop-raised{stop-color:${t['color-panel-raised']}}`,
    `.ill-stop-highlight{stop-color:${t['color-highlight']}}`,
    `.ill-stop-bronze{stop-color:${t['color-brass-dark']}}`,
    `.ill-stop-brass{stop-color:${t['color-brass']}}`,
    `.ill-stop-light{stop-color:${t['color-brass-light']}}`,
  ].join('');
}

/** A master SVG with its colours filled in and comments removed. */
async function coloured(file, tokens) {
  const svg = await readFile(join(MASTER_DIR, file), 'utf8');
  return Buffer.from(
    svg
      .replace(/<!--[\s\S]*?-->\s*/g, '')
      .replace(/(<svg[^>]*>)/, `$1<style>${iconStyle(tokens)}</style>`),
  );
}

/** Renders an SVG to a square PNG (transparent outside the emblem). */
function png(svg, size) {
  // Render at a density that gives at least `size` pixels, then downscale for smooth edges.
  return sharp(svg, { density: Math.max(72, (72 * size) / 32) })
    .resize(size, size)
    .png()
    .toBuffer();
}

/** The emblem scaled to `scale` of the canvas, centred on a solid background. */
async function onBackground(svg, size, scale, background) {
  const inner = Math.round(size * scale);
  return sharp({ create: { width: size, height: size, channels: 4, background } })
    .composite([{ input: await png(svg, inner), gravity: 'centre' }])
    .png()
    .toBuffer();
}

/** An .ico file holding PNG images (supported by every current browser). */
function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + 16 * images.length;
  for (const { size, data } of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0); // width
    entry.writeUInt8(size >= 256 ? 0 : size, 1); // height
    entry.writeUInt8(0, 2); // palette colours
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += data.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((image) => image.data)]);
}

const tokens = await readTokens();
const small = await coloured('icon-small.svg', tokens);
const large = await coloured('icon-large.svg', tokens);
const page = tokens['color-page'];

const outputs = {
  // Browser tab: browsers draw the SVG at tab size, so it is the small drawing.
  'favicon.svg': small,
  'favicon.ico': ico(
    await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(small, size) }))),
  ),
  // iOS fills transparency with black and rounds the corners itself: solid background.
  'apple-touch-icon.png': await onBackground(large, 180, 0.9, page),
  'icon-192.png': await png(large, 192),
  'icon-512.png': await png(large, 512),
  // Maskable: the platform may crop to a circle or squircle, so keep the emblem inside the
  // central 80% safe zone on a full-bleed background.
  'icon-maskable-512.png': await onBackground(large, 512, 0.8, page),
  'manifest.webmanifest':
    JSON.stringify(
      {
        name: APP_NAME,
        short_name: SHORT_NAME,
        start_url: '/',
        display: 'standalone',
        theme_color: page,
        background_color: page,
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      null,
      2,
    ) + '\n',
};

for (const [name, data] of Object.entries(outputs)) {
  await writeFile(join(OUT, name), data);
  console.log(`${name.padEnd(24)} ${(data.length / 1024).toFixed(1)} kB`);
}

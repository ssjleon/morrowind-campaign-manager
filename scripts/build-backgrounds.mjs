// Converts the original screenshots in design/backgrounds/ (PNG, not deployed) into WebP
// background images in public/backgrounds/ and writes public/backgrounds/manifest.json.
// Run with: npm run backgrounds
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, parse } from 'node:path';
import sharp from 'sharp';

const SOURCE_DIR = 'design/backgrounds';
const OUTPUT_DIR = 'public/backgrounds';
const WIDTHS = { small: 1280, large: 1920 };
const QUALITY = 70;

// Overlay: each image gets its own dark overlay (alpha of $color-page on top of it), just
// strong enough that $color-text-muted, the dimmest text placed straight on the background,
// keeps MIN_CONTRAST against the image's brightness at PERCENTILE. Using a percentile rather
// than the brightest pixel stops a few lamp highlights from darkening the whole image.
const PAGE_RGB = [7, 6, 5]; // $color-page
const MUTED_TEXT_RGB = [0xc2, 0xb0, 0x8a]; // $color-text-muted
// 4.5:1 is the WCAG AA minimum; the extra margin covers brighter regions (like the sky at
// the top of the screen, where the home page heading sits) that the whole-image percentile
// averages out.
const MIN_CONTRAST = 4.8;
const PERCENTILE = 0.995;
const MIN_OVERLAY = 0.3; // keeps some mood even on night shots
const MAX_OVERLAY = 0.75;

function linear(channel) {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function luminance([r, g, b]) {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}
function contrast(a, b) {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Lowest overlay alpha that keeps muted text readable on this image, clamped and rounded. */
async function overlayFor(file) {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  const pixels = [];
  for (let i = 0; i < data.length; i += info.channels) {
    const rgb = [data[i], data[i + 1], data[i + 2]];
    pixels.push({ rgb, lum: luminance(rgb) });
  }
  pixels.sort((a, b) => a.lum - b.lum);
  const { rgb } = pixels[Math.min(pixels.length - 1, Math.floor(pixels.length * PERCENTILE))];

  const text = luminance(MUTED_TEXT_RGB);
  const readable = (alpha) =>
    contrast(text, luminance(rgb.map((c, k) => c * (1 - alpha) + PAGE_RGB[k] * alpha))) >=
    MIN_CONTRAST;
  let low = 0;
  let high = 1;
  if (!readable(low)) {
    for (let step = 0; step < 20; step++) {
      const mid = (low + high) / 2;
      if (readable(mid)) high = mid;
      else low = mid;
    }
    low = high;
  }
  const alpha = Math.min(MAX_OVERLAY, Math.max(MIN_OVERLAY, low));
  return Math.ceil(alpha * 100) / 100;
}

/** "Vivec City" -> "vivec-city" */
function toId(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const sources = (await readdir(SOURCE_DIR)).filter((file) => /\.png$/i.test(file)).sort();
if (sources.length === 0) {
  console.error(`No PNG files found in ${SOURCE_DIR}.`);
  process.exit(1);
}

await mkdir(OUTPUT_DIR, { recursive: true });
// Remove WebPs from earlier runs so deleted or renamed screenshots don't linger.
for (const file of await readdir(OUTPUT_DIR)) {
  if (file.endsWith('.webp')) await rm(join(OUTPUT_DIR, file));
}

const images = [];
const seen = new Set();
for (const file of sources) {
  const id = toId(parse(file).name);
  if (seen.has(id)) {
    console.error(`Two files map to the same id "${id}". Rename one of them.`);
    process.exit(1);
  }
  seen.add(id);

  const input = join(SOURCE_DIR, file);
  const entry = { id };
  const sizes = [];
  for (const [key, width] of Object.entries(WIDTHS)) {
    const name = `${id}-${width}.webp`;
    const output = join(OUTPUT_DIR, name);
    await sharp(input)
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: QUALITY })
      .toFile(output);
    entry[key] = `/backgrounds/${name}`;
    sizes.push(`${width}px ${Math.round((await stat(output)).size / 1024)} kB`);
  }

  entry.overlay = await overlayFor(join(OUTPUT_DIR, `${id}-${WIDTHS.small}.webp`));

  images.push(entry);
  console.log(`${id.padEnd(16)} ${sizes.join(', ').padEnd(28)} overlay ${entry.overlay}`);
}

await writeFile(join(OUTPUT_DIR, 'manifest.json'), JSON.stringify({ images }, null, 2) + '\n');
console.log(`\nWrote ${images.length} images and ${OUTPUT_DIR}/manifest.json`);

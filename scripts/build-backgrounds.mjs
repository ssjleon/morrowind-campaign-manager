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

  // Mean brightness (0-255, Rec. 709 weights) to find the brightest image for contrast checks.
  const { channels } = await sharp(input).stats();
  const [r, g, b] = channels.map((channel) => channel.mean);
  const brightness = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);

  images.push(entry);
  console.log(`${id.padEnd(16)} ${sizes.join(', ').padEnd(28)} brightness ${brightness}`);
}

await writeFile(join(OUTPUT_DIR, 'manifest.json'), JSON.stringify({ images }, null, 2) + '\n');
console.log(`\nWrote ${images.length} images and ${OUTPUT_DIR}/manifest.json`);

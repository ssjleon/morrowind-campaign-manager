// Builds public/images/ from the original SVGs in design/images/: the same files, with the
// book colours that are too dark for the near-black pages swapped for their lighter -art
// tokens (src/styles/_tokens.scss). Only colour values change, never shapes. The originals
// are never edited, and nothing is deleted: files left over in public/images/ are listed.
// Run with: npm run art
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readTokens } from './tokens.mjs';

const SOURCE = 'design/images';
const OUT = 'public/images';

/** The token holding a file's book colour. */
function tokenName(folder, file) {
  const id = file
    .replace(/\.svg$/, '')
    .toLowerCase()
    .replaceAll('_', '-');
  switch (folder) {
    case 'races':
      return `color-race-${id.replace(/-(male|female)$/, '')}`;
    case 'attributes':
      return 'color-attribute';
    case 'birthsigns':
      return 'color-birthsign';
    case 'resources':
      return `color-resource-${id}`;
    default:
      throw new Error(`Unknown art folder: ${folder}`);
  }
}

const tokens = await readTokens();
const eyes = tokens['color-race-dark-elf-eyes'];
const outputs = [];

for (const folder of await readdir(SOURCE)) {
  for (const file of await readdir(join(SOURCE, folder))) {
    if (!file.endsWith('.svg')) continue;
    const path = join(folder, file);
    const name = tokenName(folder, file);
    const book = tokens[name];
    if (!book) throw new Error(`${path}: token $${name} not found in _tokens.scss`);
    const svg = await readFile(join(SOURCE, path), 'utf8');
    const recoloured = svg.replace(new RegExp(`${book}\\b`, 'gi'), tokens[`${name}-art`] ?? book);
    if (!svg.toLowerCase().includes(book)) {
      throw new Error(`${path}: its book colour ${book} is not in the file`);
    }
    if (file.startsWith('Dark_Elf') && !recoloured.toLowerCase().includes(`fill="${eyes}"`)) {
      throw new Error(`${path}: the red eyes (${eyes}) are missing`);
    }
    outputs.push({ folder, file, svg: recoloured });
  }
}

for (const { folder, file, svg } of outputs) {
  await mkdir(join(OUT, folder), { recursive: true });
  await writeFile(join(OUT, folder, file), svg);
}
console.log(`${outputs.length} files written to ${OUT}`);

for (const folder of await readdir(OUT)) {
  for (const file of await readdir(join(OUT, folder))) {
    if (!existsSync(join(SOURCE, folder, file))) {
      console.warn(`No original for ${join(OUT, folder, file)}: delete it if it isn't used`);
    }
  }
}

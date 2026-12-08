// Fails when the production build contains the dev-only tools (the "Add test item"
// picker, src/app/dev/). Run after `ng build`: `npm run check:dev-tools`.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIST = 'dist/morrowind-campaign-manager/browser';
const MARKERS = ['Add test item', 'Bearer owner', 'app-dev-item-picker'];

let files;
try {
  files = readdirSync(DIST, { recursive: true }).filter((f) => /\.(js|html)$/.test(f));
} catch {
  console.error(`No build in ${DIST}. Run \`ng build\` first.`);
  process.exit(1);
}

const found = files.flatMap((file) => {
  const text = readFileSync(join(DIST, file), 'utf8');
  return MARKERS.filter((m) => text.includes(m)).map((m) => `${file}: "${m}"`);
});

if (found.length) {
  console.error('Dev-only code found in the production build:\n  ' + found.join('\n  '));
  process.exit(1);
}
console.log(`No dev tools in the production build (${files.length} files checked).`);

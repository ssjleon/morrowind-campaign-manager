// Reads the colour tokens for the build scripts, so generated files match the SCSS.
import { readFile } from 'node:fs/promises';

/** Every `$color-name: #hex;` line of the tokens file, as { 'color-name': '#hex' }. */
export async function readTokens() {
  const scss = await readFile('src/styles/_tokens.scss', 'utf8');
  const tokens = {};
  for (const [, name, value] of scss.matchAll(/^\$(color-[a-z-]+):\s*(#[0-9a-fA-F]{3,8})\s*;/gm)) {
    tokens[name] = value;
  }
  return tokens;
}

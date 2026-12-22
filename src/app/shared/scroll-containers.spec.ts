/// <reference types="node" />
// Hidden screen-reader text (.visually-hidden) is position: absolute. Inside a scrolling box
// that isn't positioned it ignores the box's scrolling and stretches the page instead, so the
// page scrolls past the footer (the DM screen did). Every scrolling box must be positioned.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SCROLLS = /^\s*overflow(-[xy])?:\s*(auto|scroll)\b/;

function styleFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return styleFiles(path);
    return /\.(scss|ts)$/.test(entry.name) && !entry.name.endsWith('.spec.ts') ? [path] : [];
  });
}

/** The line numbers of scrolling blocks without a `position` of their own. */
function unpositioned(text: string): number[] {
  const lines = text.split(/\r?\n/);
  return lines.flatMap((line, i) => {
    if (!SCROLLS.test(line)) return [];
    let start = i;
    while (start > 0 && !/\{\s*$/.test(lines[start])) start--;
    let end = i;
    while (end < lines.length && !/^\s*\}|\{\s*$/.test(lines[end])) end++;
    const positioned = lines
      .slice(start, end)
      .some((l) => /^\s*position:\s*(relative|absolute|fixed|sticky)/.test(l));
    return positioned ? [] : [i + 1];
  });
}

describe('scrolling containers', () => {
  it('finds a scrolling block without a position', () => {
    expect(unpositioned('.a {\n  overflow-y: auto;\n}')).toEqual([2]);
    expect(unpositioned('.a {\n  position: relative;\n  overflow-y: auto;\n}')).toEqual([]);
  });

  it('are all positioned, so hidden text inside them never stretches the page', () => {
    const files = [...styleFiles('src/app'), ...styleFiles('src/styles'), 'src/styles.scss'];
    const texts = files.map((file) => ({ file, text: readFileSync(file, 'utf8') }));
    expect(
      texts.filter(({ text }) => SCROLLS.test(text) || /overflow-y: auto/.test(text)).length,
    ).toBeGreaterThan(20);
    expect(
      texts.flatMap(({ file, text }) => unpositioned(text).map((n) => `${file}:${n}`)),
    ).toEqual([]);
  });
});

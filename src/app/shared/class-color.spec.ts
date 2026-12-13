/// <reference types="node" />
// The class and art colours are read from the real tokens file, so a token that is too dark
// to read fails here.
import { readFileSync } from 'node:fs';
import classes from '../../../public/data/classes.json';
import { classColor, featureColor, SHOUT_COLOR } from './class-color';

const scss = readFileSync('src/styles/_tokens.scss', 'utf8');
const tokens = new Map(
  [...scss.matchAll(/^\$(color-[a-z-]+):\s*(#[0-9a-f]{6});/gim)].map((m) => [m[1], m[2]]),
);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two tokens. */
function contrast(a: string, b: string): number {
  const [x, y] = [a, b].map((name) => luminance(tokens.get(name)!)).sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe('class colours', () => {
  const ids = [...classes.classes.map((c) => c.id), 'dragon-shouts'];

  it('gives every class its exact book colour and a readable one', () => {
    expect(ids).toHaveLength(10);
    for (const id of ids) {
      expect(tokens.has(`color-class-${id}`), id).toBe(true);
      const text = `color-class-${id}-text`;
      expect(contrast(text, 'color-panel'), id).toBeGreaterThanOrEqual(4.8);
      expect(contrast(text, 'color-panel-raised'), id).toBeGreaterThanOrEqual(4.5);
      expect(scss, id).toContain(`  ${id}: $${text},`);
    }
  });

  it('keeps the Thief well clear of the disabled text colour', () => {
    const gap =
      contrast('color-class-thief-text', 'color-panel') -
      contrast('color-text-disabled', 'color-panel');
    expect(gap).toBeGreaterThan(2);
  });

  it('keeps the art at 3:1 or more', () => {
    const art = [...tokens.keys()].filter(
      (name) =>
        /^color-(race|birthsign|attribute|resource)/.test(name) && !tokens.has(`${name}-art`),
    );
    expect(art).toHaveLength(16);
    for (const name of art) {
      expect(contrast(name, 'color-panel'), name).toBeGreaterThanOrEqual(3);
    }
    // The birthsign discs also sit on selected rows.
    expect(contrast('color-birthsign-art', 'color-highlight')).toBeGreaterThanOrEqual(3);
  });

  it('colours class, specialty and tale features, not race or birthsign ones', () => {
    expect(classColor('mage')).toBe('class-mage');
    expect(classColor(null)).toBe('');
    expect(SHOUT_COLOR).toBe('class-dragon-shouts');
    expect(featureColor({ origin: 'subclass' }, 'bard')).toBe('class-bard');
    expect(featureColor({ origin: 'tale' }, 'bard')).toBe('class-bard');
    expect(featureColor({ origin: 'race' }, 'bard')).toBe('');
    expect(featureColor({ origin: 'birthsign' }, 'bard')).toBe('');
  });
});

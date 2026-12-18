/// <reference types="node" />
// The plate behind text over a background image ($color-plate: $color-panel at $plate-opacity).
// Read from the real tokens file. The worst case is pure white behind the plate; the image's own
// dark overlay only makes it darker, so every text colour used on it must reach 4.5:1 here.
import { readFileSync } from 'node:fs';

const scss = readFileSync('src/styles/_tokens.scss', 'utf8');
const tokens = new Map(
  [...scss.matchAll(/^\$(color-[a-z-]+):\s*(#[0-9a-f]{6});/gim)].map((m) => [m[1], m[2]]),
);
const opacity = Number(/^\$plate-opacity:\s*([\d.]+);/m.exec(scss)?.[1]);

function channels(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb
    .map((v) => v / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: number[], b: number[]): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe('backdrop plate', () => {
  it('uses $color-panel and an opacity between 0 and 1', () => {
    expect(scss).toMatch(/^\$color-plate: rgba\(\$color-panel, \$plate-opacity\);/m);
    expect(opacity).toBeGreaterThan(0);
    expect(opacity).toBeLessThanOrEqual(1);
  });

  it('keeps every text colour at 4.5:1 or more, even over pure white', () => {
    const panel = channels(tokens.get('color-panel')!);
    const plateOverWhite = panel.map((c) => Math.round(c * opacity + 255 * (1 - opacity)));
    for (const name of [
      'color-text',
      'color-text-muted',
      'color-heading',
      'color-link',
      'color-error-text',
      'color-success-text',
    ]) {
      expect(contrast(channels(tokens.get(name)!), plateOverWhite), name).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });
});

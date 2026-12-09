import {
  Box,
  boxInPixels,
  boxInside,
  innerCentroid,
  innerOutline,
  Point,
  pointInside,
  SHIELD_VIEWBOX,
  shieldTextLayout,
  textBox,
} from './ac-shield-geometry';

/**
 * The rendered shield width at each screen width checked: $ac-shield-size-phone (3.75rem)
 * below $breakpoint-tablet, $ac-shield-size (4.5rem) from it, at 16 px per rem.
 */
const SHIELD_WIDTH_AT: Record<number, number> = { 375: 60, 768: 72, 1280: 72 };

const scale = (points: Point[], widthPx: number): Point[] => {
  const k = widthPx / SHIELD_VIEWBOX.width;
  return points.map(([x, y]) => [x * k, y * k] as Point);
};

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

describe('AC shield geometry', () => {
  it('puts the number at the centre of the inner face, AC right under it', () => {
    const [cx, cy] = innerCentroid();
    const { number, caption } = shieldTextLayout();
    expect(cx).toBeCloseTo(60, 5);
    // The middle of the number's digits is the centroid.
    const digits = textBox(number, 2);
    expect((digits.top + digits.bottom) / 2).toBeCloseTo(cy, 5);
    expect(caption.x).toBeCloseTo(cx, 5);
    const ac = textBox(caption, 2);
    expect(ac.top).toBeGreaterThan(digits.bottom);
    expect(ac.top - digits.bottom).toBeLessThan(number.size * 0.25);
  });

  it('knows inside from outside', () => {
    const outline = innerOutline();
    expect(pointInside([60, 60], outline)).toBe(true);
    expect(pointInside([60, 10], outline)).toBe(false);
    expect(pointInside([60, 126], outline)).toBe(false);
    expect(pointInside([15, 60], outline)).toBe(false);
  });

  for (const [screen, widthPx] of Object.entries(SHIELD_WIDTH_AT)) {
    for (const ac of [5, 18, 25]) {
      it(`keeps AC ${ac} and its label inside the shield at ${screen} px (${widthPx} px shield)`, () => {
        const outline = scale(innerOutline(), widthPx);
        const { number, caption } = shieldTextLayout();
        const digits = boxInPixels(textBox(number, String(ac).length), widthPx);
        const label = boxInPixels(textBox(caption, 2), widthPx);
        expect(boxInside(digits, outline)).toBe(true);
        expect(boxInside(label, outline)).toBe(true);
        expect(overlaps(digits, label)).toBe(false);
      });
    }
  }
});

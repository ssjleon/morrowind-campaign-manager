/**
 * The AC shield's drawing and where its text goes, all in viewBox units, so the number and
 * "AC" scale with the shield at every size. Pure (tested without Angular).
 */

export type Point = readonly [x: number, y: number];

export const SHIELD_VIEWBOX = { width: 120, height: 140 } as const;

/** The inner face of the shield: a top edge from the centre point, then two curves. */
export const SHIELD_INNER = {
  top: [60, 14] as Point,
  rightCorner: [103, 25] as Point,
  rightControl: [104, 79] as Point,
  bottom: [60, 124] as Point,
  leftControl: [16, 79] as Point,
  leftCorner: [17, 25] as Point,
} as const;

const I = SHIELD_INNER;
const pathOf = (...parts: (string | Point)[]) =>
  parts.map((p) => (typeof p === 'string' ? p : p.join(' '))).join(' ');

/** The SVG paths: body (outer brass), inner face, top rivet. */
export const SHIELD_PATHS = {
  body: 'M60 4 L112 18 Q114 82 60 136 Q6 82 8 18 Z',
  inner: pathOf(
    'M',
    I.top,
    'L',
    I.rightCorner,
    'Q',
    I.rightControl,
    I.bottom,
    'Q',
    I.leftControl,
    I.leftCorner,
    'Z',
  ),
  rivet: 'M60 9 m-2.5 0 a2.5 2.5 0 1 0 5 0 a2.5 2.5 0 1 0 -5 0',
} as const;

function quad(p0: Point, p1: Point, p2: Point, t: number): Point {
  const u = 1 - t;
  return [
    u * u * p0[0] + 2 * t * u * p1[0] + t * t * p2[0],
    u * u * p0[1] + 2 * t * u * p1[1] + t * t * p2[1],
  ];
}

/** The inner outline as a polygon (the curves sampled), clockwise from the top point. */
export function innerOutline(samples = 64): Point[] {
  const points: Point[] = [I.top, I.rightCorner];
  for (let i = 1; i <= samples; i++) {
    points.push(quad(I.rightCorner, I.rightControl, I.bottom, i / samples));
  }
  for (let i = 1; i < samples; i++) {
    points.push(quad(I.bottom, I.leftControl, I.leftCorner, i / samples));
  }
  points.push(I.leftCorner);
  return points;
}

/** The centre of the inner face's area: the middle of the shield's main area. */
export function innerCentroid(outline = innerOutline()): Point {
  let area = 0;
  let cx = 0;
  let cy = 0;
  outline.forEach(([x0, y0], i) => {
    const [x1, y1] = outline[(i + 1) % outline.length];
    const cross = x0 * y1 - x1 * y0;
    area += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  });
  area /= 2;
  return [cx / (6 * area), cy / (6 * area)];
}

/** Ray casting: is the point inside the polygon? */
export function pointInside([x, y]: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Every corner of the box is inside the shield's inner face. */
export function boxInside(box: Box, outline = innerOutline()): boolean {
  const corners: Point[] = [
    [box.left, box.top],
    [box.right, box.top],
    [box.right, box.bottom],
    [box.left, box.bottom],
  ];
  return corners.every((c) => pointInside(c, outline));
}

/** Font sizes in viewBox units, and the glyph proportions the layout assumes. */
export const SHIELD_TEXT = {
  numberSize: 46,
  captionSize: 17,
  /** Gap between the number and "AC" (before the number is lifted). */
  gap: 5,
  /** How far the number sits above the centre of the inner face; "AC" doesn't move. */
  numberLift: 4,
  /** Height of digits and capitals, as a share of the font size. */
  capHeight: 0.7,
  /** Width of one digit or capital, as a share of the font size (generous). */
  glyphWidth: 0.62,
} as const;

export interface TextSpot {
  /** Centre x, with text-anchor="middle". */
  x: number;
  /** The alphabetic baseline. */
  y: number;
  size: number;
}

export interface ShieldTextLayout {
  number: TextSpot;
  caption: TextSpot;
}

/**
 * The number a little above the inner face's centre (`numberLift`), "AC" below where a
 * centred number would end. Baselines, so the position doesn't depend on the browser's
 * support for dominant-baseline.
 */
export function shieldTextLayout(): ShieldTextLayout {
  const { numberSize, captionSize, gap, capHeight, numberLift } = SHIELD_TEXT;
  const [cx, cy] = innerCentroid();
  const centredBaseline = cy + (numberSize * capHeight) / 2;
  const captionBaseline = centredBaseline + gap + captionSize * capHeight;
  return {
    number: { x: cx, y: centredBaseline - numberLift, size: numberSize },
    caption: { x: cx, y: captionBaseline, size: captionSize },
  };
}

/** The box a text with `chars` digits or capitals covers at a spot. */
export function textBox(spot: TextSpot, chars: number): Box {
  const half = (chars * SHIELD_TEXT.glyphWidth * spot.size) / 2;
  return {
    left: spot.x - half,
    right: spot.x + half,
    top: spot.y - spot.size * SHIELD_TEXT.capHeight,
    bottom: spot.y,
  };
}

/** A box in viewBox units scaled to a rendered shield `widthPx` wide. */
export function boxInPixels(box: Box, widthPx: number): Box {
  const scale = widthPx / SHIELD_VIEWBOX.width;
  return {
    left: box.left * scale,
    top: box.top * scale,
    right: box.right * scale,
    bottom: box.bottom * scale,
  };
}

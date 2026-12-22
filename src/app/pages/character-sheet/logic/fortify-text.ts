import { RollPart } from '../../../models';

/** "+5 fortified", "+15 Keening", "−3 Slave's Bracer": what changes a maximum or a score. */
export function fortifyText({ fortify, items }: { fortify: number; items: RollPart[] }): string[] {
  const own = fortify - items.reduce((sum, p) => sum + p.value, 0);
  const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);
  return [
    ...(own ? [`${signed(own)} fortified`] : []),
    ...items.map((p) => `${signed(p.value)} ${p.label}`),
  ];
}

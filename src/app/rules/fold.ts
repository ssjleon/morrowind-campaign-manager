/** Lower case without accents, so "dres" finds "Drés" and "dunmer" finds "Dúnmer" (search). */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

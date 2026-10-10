import fs from 'node:fs';
import path from 'node:path';

// Clarity (spec section 2): the retired-word lists, shared by the id test and the sentence-builder test.
const root = path.resolve(__dirname, '../..');
type Lang = 'en' | 'nl' | 'ar';
const read = <T>(f: string) => JSON.parse(fs.readFileSync(path.join(root, 'tools/clarity', f), 'utf8')) as T;
const ban = read<Record<Lang, { id: string; re: string; hint: string }[]>>('names-ban.json');
const allow = read<{ re: string }[]>('names-allow.json');

/** The ban rules `text` breaks. A hit is skipped only when an allow match covers the span the ban rule matched (ruling F22). */
export function banHits(text: string, lang: Lang): { id: string; hint: string }[] {
  const spans = allow.flatMap((a) => [...text.matchAll(new RegExp(a.re, 'gi'))].map((m) => [m.index!, m.index! + m[0].length]));
  const out: { id: string; hint: string }[] = [];
  for (const rule of ban[lang]) {
    const hit = [...text.matchAll(new RegExp(rule.re, 'gi'))].some((m) => !spans.some(([s, e]) => s <= m.index! && m.index! + m[0].length <= e));
    if (hit) out.push({ id: rule.id, hint: rule.hint });
  }
  return out;
}

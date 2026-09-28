// Which strings lack a Dutch or an Arabic entry (gen-strings.mjs --check fails on them).
// A string with both entries is complete, whatever they say. A string missing one is exempt only when its English is on the
// prototype's explicit BRANDS list (prototype/parts/9-i18n.html: a name that reads the same in every language) and every
// entry it does have reads as the English (review M3: "every present entry equals the English" alone let a string with no
// entry at all, or with one copied entry, pass).
export function missingTranslations(strings, brands = []) {
  const brand = new Set(brands);
  return Object.entries(strings)
    .filter(([, v]) => (v.nl == null || v.ar == null) && !(brand.has(v.en) && [v.nl, v.ar].every((x) => x == null || x === v.en)))
    .map(([id]) => id);
}

import { Brand } from './Brand';

// prototype/parts/1-head.html:108,112-116 `.brand-mini .mark-sm`: every sub-screen header (back button,
// no BrandBar) gets this 24px mark at its trailing edge (kompas-ui-spec.md §2 "BrandBar" row —
// "Sub-screens get BrandMini (24 px mark)"), appended after any other header content
// (prototype/parts/7-js.html's "Brand in every header": `h.insertAdjacentHTML('beforeend', ...)`).
// No shadow (`.brand-mini .mark-sm{box-shadow:none}`), unlike BrandBar's 30px tile.
export function BrandMini() {
  return <Brand size={24} shadow={false} />;
}

import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { brand } from './brand';
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { aggregatorFromStore } from '@/integrations/bank/credentials';
import { listBanksCached } from '@/integrations/bank/connect';
import { useSettingsSnapshot } from '../useSettingsData';
import { useClock } from '@/lib/clock';
import { categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { qk } from '../queryKeys';


// ---------------------------------------------------------------------------------------------
// Add bank / AspspPicker (prototype/parts/4c-extra-screens.html:146-153, Screen/SettingsBankAdd).
// Fix-round-1 (controller review): moved out of BankAdd.tsx so every settings view-model value
// comes from this one place (D3 ruling 8) — same convention as Banks' own hardcoded CAMT row
// above: the seven demo ASPSPs and their tile colours are the task-4 brief's own fixed list, no
// real aggregator/ASPSP list exists yet.
// ---------------------------------------------------------------------------------------------
export interface AspspListing { id: string; name: string; tileColor: string; linked?: boolean; country?: string }
// `linked` ids: the demo links ABN AMRO; a real database marks the banks with a live session.
export function aspspList(linkedIds: string[] = ['abnamro']): AspspListing[] {
  return [
    { id: 'abnamro', name: 'ABN AMRO', tileColor: brand() },
    { id: 'ing', name: 'ING', tileColor: categoryColor(CATEGORY_KEY.eatingOut) },
    { id: 'rabobank', name: 'Rabobank', tileColor: categoryColor(CATEGORY_KEY.transport) },
    { id: 'bunq', name: 'bunq', tileColor: categoryColor('vers') },
    { id: 'revolut', name: 'Revolut', tileColor: categoryColor(CATEGORY_KEY.clothing) },
    { id: 'triodos', name: 'Triodos', tileColor: categoryColor(CATEGORY_KEY.income) },
    { id: 'asn', name: 'ASN Bank', tileColor: categoryColor(CATEGORY_KEY.housing) },
  ].map((a) => (linkedIds.includes(a.id) ? { ...a, linked: true } : a));
}
const ASPSP_COLORS = [CATEGORY_KEY.eatingOut, CATEGORY_KEY.transport, 'vers', CATEGORY_KEY.clothing, CATEGORY_KEY.income, CATEGORY_KEY.housing] as const;
// Outside demo (Phase 5): the aggregator's live list once an Enable Banking application is set up on this
// phone (ids are the bank names), else the fixed list; the banks already connected carry "al gekoppeld".
export function useAspsps(): AspspListing[] {
  const demo = useSession((s) => s.demo);
  const snap = useSettingsSnapshot();
  const now = useClock();
  const live = useQuery({
    queryKey: [qk.aspsps],
    queryFn: async () => {
      const agg = await aggregatorFromStore({ fetch: (...a) => fetch(...a), now: () => now });
      return agg ? listBanksCached(getDb(), agg, now) : null;
    },
    enabled: !demo,
    staleTime: 3_600_000,
  });
  if (demo) return aspspList();
  const connected = (snap?.connections ?? []).map((c) => c.aspspName);
  if (!live.data) return aspspList((snap?.connections ?? []).flatMap((c) => (c.bankKey ? [c.bankKey] : [])));
  return live.data.map((a, i) => ({ id: a.name, name: a.name, country: a.country, tileColor: i === 0 && /^abn\s*amro/i.test(a.name) ? brand() : categoryColor(ASPSP_COLORS[i % ASPSP_COLORS.length]), ...(connected.includes(a.name) && { linked: true }) }));
}

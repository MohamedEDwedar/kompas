import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { t } from '@/i18n';
import { activeCount, moreItems, tabBadge } from '@/i18n/compose';
import { MAIL_SENDERS, SENDERS, type MailSenderRaw } from '@/data/demo/senders';
import { useSession, type Lang } from '@/state/session';

// ---------------------------------------------------------------------------------------------
// Mail (prototype/parts/4c-extra-screens.html:159-182, Screen/SettingsMail)
// ---------------------------------------------------------------------------------------------
export interface MailModel {
  // id/expired: a real mailbox (Phase 6c); the demo's has neither.
  mailboxes: { label: string; sub: string; id?: number; expired?: boolean }[];
  // Afzenders section (closeout #54): every figure is counted from the sender rows, not a literal id.
  activeMeta: string;
  chips: { active: string; proposed: string; blocked: string };
  senders: { name: string; initials: string; categoryKey: string; sub: string }[];
  more: string | null;
  // Inbox → E-mail → Blocked (Oct 2026): every blocked sender.
  blocked: { name: string; initials: string; categoryKey: string; sub: string }[];
}
export interface MailData { mailboxes: MailModel['mailboxes']; senders: MailSenderRaw[]; proposed: number }
// The list shows the first five active senders and folds the rest into "… N meer" (the prototype's split).
const MAIL_SHOWN = 5;
export function mailModel(lang: Lang, data: MailData): MailModel {
  const active = data.senders.filter((s) => s.status === 'active');
  const blockedRows = data.senders.filter((s) => s.status === 'blocked');
  const blocked = blockedRows.length;
  const row = (s: MailSenderRaw) => ({ name: s.name, initials: s.initials ?? s.name.slice(0, 2).toUpperCase(), categoryKey: s.categoryKey ?? CATEGORY_KEY.other, sub: s.subId ? t(s.subId, lang) : s.sub ?? '' });
  const shown = active.slice(0, MAIL_SHOWN);
  const more = active.length - shown.length;
  return {
    mailboxes: data.mailboxes,
    activeMeta: activeCount(active.length, lang),
    chips: {
      active: tabBadge('Active', active.length, lang),
      proposed: tabBadge('Proposed', data.proposed, lang),
      blocked: tabBadge('Blocked', blocked, lang),
    },
    senders: shown.map(row),
    more: more > 0 ? moreItems(more, lang) : null,
    blocked: blockedRows.map(row),
  };
}
// Demo: the prototype's mailbox and sender rows. Outside demo the mailboxes and senders come from useMailSettings.
export function mailData(demo: boolean, lang: Lang): MailData {
  return demo
    ? { mailboxes: [{ label: 'Gmail · m•••••@gmail.com', sub: t('read-only-last-sync-13-58-4-new', lang) }], senders: MAIL_SENDERS, proposed: SENDERS.length }
    : { mailboxes: [], senders: [], proposed: 0 };
}
import type { AgendaPayment, AgendaTask } from '@/engine/agenda';
import { t, trStored } from '@/i18n';
import type { AgendaTexts } from '@/services/translate/agendaText';
import type { ShownText } from '@/services/translate/read';
import type { AgendaSection, ComingUpItem } from '@/hooks/agendaRows';
import type { Lang } from '@/state/session';
import type { Marker } from '@/sharing/markers';
import { DEMO_SHARED_TASKS } from './shared';

// The prototype's Agenda frames (`areas/agenda-screens.html`: s-agenda, s-agenda-past, s-agenda-shared). The frames' "Today" is Mon 5 Oct 2026,
// not the demo clock's day, so the demo Agenda is dated on its own fixed day and the screens build their groups for it.
export const DEMO_AGENDA_DAY = '2026-10-05';

const task = (o: Partial<AgendaTask> & Pick<AgendaTask, 'id' | 'title'>): AgendaTask => ({
  source: 'mail', kind: 'appointment', startsAt: null, endsAt: null, dueAt: null, dueTime: null, place: null, notes: null, alertMode: null, status: 'open', urgency: 0, sender: '', ...o,
});

export interface DemoAgenda { tasks: AgendaTask[]; payments: AgendaPayment[]; past: AgendaTask[]; pastCount: number; marks?: Map<number, Marker>; sharing: boolean; /** The shared frame lists its rows in one group, whatever their dates. */ oneGroup?: boolean }

export const DEMO_PAST: AgendaTask[] = [
  task({ id: 11, title: 'Oudergesprek', sender: 'info@school.nl', startsAt: '2026-09-10T19:00', status: 'done' }),
  task({ id: 12, kind: 'action', title: 'Rijbewijs ophalen', sender: 'noreply@utrecht.nl', status: 'done' }),
  task({ id: 13, source: 'manual', kind: 'action', title: 'Tandartsrekening betalen', status: 'done' }),
];

/** `state`: the screen's `?state=` ('empty', 'shared'); null is the full Agenda. */
export function DEMO_AGENDA(state: string | null): DemoAgenda {
  if (state === 'empty') return { tasks: [], payments: [], past: [], pastCount: 0, sharing: false }; // the frame has no Past link
  if (state === 'shared') {
    const [mine, mail] = DEMO_SHARED_TASKS.open;
    return {
      tasks: [
        task({ id: 1, source: 'manual', kind: 'action', title: mine.title, dueAt: '2026-09-20' }),
        task({ id: 2, title: mail.title, sender: mail.sender, startsAt: `${DEMO_AGENDA_DAY}T10:30`, alertMode: 'none' }),
      ],
      payments: [], past: DEMO_PAST, pastCount: DEMO_PAST.length, marks: new Map(mine.marker ? [[1, mine.marker]] : []), sharing: true, oneGroup: true,
    };
  }
  return {
    tasks: [
      task({ id: 1, kind: 'action', title: 'Formulier school terugsturen', sender: 'info@school.nl', dueAt: '2026-09-17', needsCheck: true }),
      task({ id: 2, title: 'Tandarts — controle', sender: 'praktijk@tandarts.nl', startsAt: '2026-10-06T10:30', place: 'Tandartspraktijk Centrum', summary: 'Halfjaarlijkse controle; neem je zorgpas mee.', notes: 'Halfjaarlijkse controle; neem je zorgpas mee.', alertMode: '1h' }),
      task({ id: 3, source: 'manual', kind: 'action', title: 'Huurverhoging bekijken', dueAt: '2026-10-06' }),
      task({ id: 4, title: 'Informatieavond', sender: 'info@school.nl', startsAt: '2026-10-08T19:30', change: 'cancelled', alertMode: 'none' }),
      task({ id: 5, title: 'Keuring auto', sender: 'garage@garage.nl', startsAt: '2026-10-12T09:00', change: 'changed', alertMode: 'none' }),
      task({ id: 6, kind: 'action', title: 'Paspoort verlengen — afspraak maken', sender: 'noreply@gemeente-utrecht.nl', urgency: 3 }),
    ],
    payments: [
      { key: 'pay:fixed_cost:1', source: 'fixed_cost', label: 'Rent', amountCents: 115000, day: DEMO_AGENDA_DAY, target: { type: 'commitment', id: 1 }, category: 'wonen' },
      { key: 'pay:outstanding:1', source: 'outstanding', label: 'Klarna', amountCents: 4750, day: '2026-10-06', target: { type: 'liability', id: 1 }, category: 'bezorgd' },
      { key: 'pay:contract_notice:2', source: 'contract_notice', label: 'Energie', amountCents: null, day: '2026-10-08', target: { type: 'commitment', id: 2 }, category: 'abonnementen' },
    ],
    past: DEMO_PAST, pastCount: DEMO_PAST.length, sharing: false,
  };
}

/** Today's Coming up: the three rows of every Today frame (the payday one too). They are dated on the demo clock's own days, not on DEMO_AGENDA_DAY; the payments are fixed costs 3 and 1 of the fixture, the appointment the Agenda's item 2. */
export const DEMO_COMING_UP: ComingUpItem[] = [
  { key: 'pay:fixed_cost:3:2026-09-15', title: 'Odido', day: '2026-09-15', time: null, amountCents: 2700, certain: true, target: { type: 'commitment', id: 3 } },
  { key: 'task:2', title: 'Tandarts — controle', day: '2026-09-16', time: '10:30', amountCents: null, taskId: 2 },
  { key: 'pay:fixed_cost:1:2026-09-24', title: 'Rent', day: '2026-09-24', time: null, amountCents: 115000, certain: true, target: { type: 'commitment', id: 1 } },
];

/** The shared frame's single "This week" group. */
export const oneWeekGroup = (sections: AgendaSection[], lang: Lang): AgendaSection[] => [{ key: 'week', title: t('this-week', lang), rows: sections.flatMap((s) => s.rows) }];

const shown = (raw: string, lang: Lang): ShownText => { const text = trStored(raw, lang); return text === raw ? { text, original: null, by: null } : { text, original: raw, by: 'model' }; };
/** The demo's mails in the language of the app, as the frames draw them: the owner's own model is the one that translates them. */
export const demoTexts = (k: AgendaTask, lang: Lang): AgendaTexts | undefined => (k.source === 'mail' ? { title: shown(k.title, lang), summary: k.summary ? shown(k.summary, lang) : null } : undefined);

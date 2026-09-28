import type { TaskSource } from '@/hooks/useTasks';

// "Te doen" demo items (prototype/parts/4b-extra-screens.html Screen/Todo, 5b-extra-sheets.html Sheet/Task; spec
// 2026-09-27 §5): four made-up open items — an urgent action, an appointment tomorrow, an action this week that
// Kompas is not sure of, one without a date — and two done. Dates are relative to the demo day, Sun 13 Sep 2026
// (DEMO_NOW); titles, summaries, places and senders are as a mail would give them (shown untranslated).
const item = (s: Partial<TaskSource> & Pick<TaskSource, 'id' | 'kind' | 'title' | 'sender'>): TaskSource => ({
  summary: null, startsAt: null, endsAt: null, dueAt: null, place: null, urgency: 0, needsCheck: 0, change: null,
  mail: { provider: 'gmail_api', messageId: `demo-${s.id}`, address: null, kind: null }, ...s,
});

export const DEMO_TASKS: { open: TaskSource[]; done: TaskSource[] } = {
  open: [
    item({ id: 1, kind: 'action', title: 'Paspoort verlengen — afspraak maken', sender: 'noreply@utrecht.nl', urgency: 3, summary: 'Je paspoort verloopt op 2 okt; maak een afspraak bij de gemeente.' }),
    item({ id: 2, kind: 'appointment', title: 'Tandarts — controle', sender: 'info@tandarts.nl', startsAt: '2026-09-14T10:30', endsAt: '2026-09-14T11:00', place: 'Tandartspraktijk Centrum', summary: 'Halfjaarlijkse controle; neem je zorgpas mee.' }),
    item({ id: 3, kind: 'action', title: 'Formulier school terugsturen', sender: 'info@school.nl', dueAt: '2026-09-17', urgency: 2, needsCheck: 1, summary: 'Toestemmingsformulier voor de schoolreis, getekend terug.' }),
    item({ id: 4, kind: 'action', title: 'Huurverhoging bekijken', sender: 'huur@woonstad.nl', urgency: 1, summary: 'De huur gaat per 1 jan omhoog; bezwaar kan tot 31 okt.' }),
  ],
  done: [
    item({ id: 5, kind: 'action', title: 'Rijbewijs ophalen', sender: 'noreply@utrecht.nl' }),
    item({ id: 6, kind: 'appointment', title: 'Oudergesprek', sender: 'info@school.nl', startsAt: '2026-09-10T19:00' }),
  ],
};

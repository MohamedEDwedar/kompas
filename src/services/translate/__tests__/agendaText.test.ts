import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import { setUserTranslation, translationStore } from '@/data/repos/textTranslations';
import { prepare } from '@/integrations/translate';
import { agendaItems, readAgendaTexts, type AgendaSource } from '../agendaText';

// What an item of the Agenda shows of a mail's words. Reading asks nobody anything. Every name is made up.
const NOW = new Date('2026-10-10T09:00:00Z');
const mail = (over: Partial<AgendaSource> = {}): AgendaSource => ({ id: 1, source: 'mail', status: 'open', ownerEdited: false, title: 'Gesprek met juf Marieke over Sam', summary: 'Neem het rapport mee.', ...over });
/** The model's translation: an agenda text never goes to Google, so nobody knows the language it was in. */
const ai = (source: string, text: string, lang: 'en' | 'ar' = 'en') => ({ kind: 'agenda_text' as const, source, sourceLang: null, lang, text, origin: 'ai' as const, checked: 'ok' as const, leftBy: null });
async function world() {
  const made = makeTestDb();
  await setSetting(made.db, 'translate.mode', 'mine'); // the owner turned it on
  await translationStore(made.db).add([ai(prepare('agenda_text', mail().title).source, 'Meeting with teacher ⟦1⟧ about ⟦2⟧'), ai('Neem het rapport mee.', 'Bring the report.')], NOW);
  return made;
}

test('title and line show translated, each with what the mail said, and it is the model’s work', async () => {
  const { db } = await world();
  const r = await readAgendaTexts(db, [mail()], 'en', { summary: true });
  expect(r.missing).toEqual([]);
  expect(r.texts.get(1)).toEqual({
    title: { text: 'Meeting with teacher Marieke about Sam', original: 'Gesprek met juf Marieke over Sam', by: 'model' },
    summary: { text: 'Bring the report.', original: 'Neem het rapport mee.', by: 'model' },
  });
});
test('a list reads the titles only, in two statements for all of them', async () => {
  const { raw, db } = await world();
  const spy = jest.spyOn(raw, 'prepare');
  const many = Array.from({ length: 40 }, (_v, i) => mail({ id: i + 1, title: i ? `Afspraak ${'abcdefghijklmnopqrstuvwxyzäöüéèëïñçáíóúàìò'[i]}` : mail().title }));
  const r = await readAgendaTexts(db, many, 'en', { summary: false });
  expect([r.texts.size, r.texts.get(1)!.summary, spy.mock.calls.length]).toEqual([40, null, 2]);
});
test('what somebody typed is nobody’s to translate: no text for it, and nothing is asked', async () => {
  const { raw, db } = await world();
  const spy = jest.spyOn(raw, 'prepare');
  expect(await readAgendaTexts(db, [mail({ source: 'manual' })], 'en', { summary: true })).toEqual({ texts: new Map(), missing: [] });
  expect(spy).not.toHaveBeenCalled();
});
test('only an open item, as the mail said it, may be asked for; the step after a sync asks the same function', async () => {
  const { db } = makeTestDb();
  await setSetting(db, 'translate.mode', 'mine');
  const CASES: [string, Partial<AgendaSource>, number][] = [['open', {}, 2], ['done', { status: 'done' }, 0], ['dismissed', { status: 'dismissed' }, 0], ['edited by the owner', { ownerEdited: true }, 0], ['typed', { source: 'manual' }, 0], ['without a title', { title: '' }, 0]];
  for (const [what, over, n] of CASES) {
    const r = await readAgendaTexts(db, [mail({ summary: 'Neem het rapport mee naar school.', ...over })], 'en', { summary: true });
    expect([what, r.missing.length, agendaItems(mail(over)).length]).toEqual([what, n, n]);
  }
});
test('a done item keeps the translation it had', async () => {
  const { db } = await world();
  expect((await readAgendaTexts(db, [mail({ status: 'done' })], 'en', { summary: false })).texts.get(1)!.title.text).toBe('Meeting with teacher Marieke about Sam');
});
test('an item the owner edited: what is still the mail’s keeps its translation, a new title is the owner’s own and has no second line', async () => {
  const { db } = await world();
  const moved = (await readAgendaTexts(db, [mail({ ownerEdited: true })], 'en', { summary: false })).texts.get(1)!;
  expect(moved.title.original).toBe('Gesprek met juf Marieke over Sam');
  const renamed = (await readAgendaTexts(db, [mail({ ownerEdited: true, title: 'Boodschappen' })], 'en', { summary: false })).texts.get(1)!;
  expect(renamed.title).toEqual({ text: 'Groceries', original: null, by: null }); // the word list, as for any typed title
});
test('the owner’s own words win, and are named as such', async () => {
  const { db } = await world();
  await setUserTranslation(db, { kind: 'agenda_text', source: 'Neem het rapport mee.', lang: 'en', text: 'Take the report card.' }, NOW);
  expect((await readAgendaTexts(db, [mail()], 'en', { summary: true })).texts.get(1)!.summary).toEqual({ text: 'Take the report card.', original: 'Neem het rapport mee.', by: 'owner' });
});
test('with the switch off: the mail’s words alone, and nothing is asked', async () => {
  const { db } = await world();
  await setSetting(db, 'translate.mode', 'original');
  expect((await readAgendaTexts(db, [mail()], 'en', { summary: true }))).toEqual({ missing: [], texts: new Map([[1, { title: { text: mail().title, original: null, by: null }, summary: { text: mail().summary, original: null, by: null } }]]) });
});

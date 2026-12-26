import { monthlyOn } from '@/lib/dateMath';
import { formatDay, monthName } from '@/lib/dates';
import { mentionsMore, mentionsSharing, mentionsWhen, parseWhen } from '../affordText';

const MONDAY = '2026-10-05', SATURDAY = '2026-10-10', SUNDAY = '2026-10-11';
const on = (text: string, today = MONDAY) => { const r = parseWhen(text, today); return r.understood ? r.on : 'not understood'; };
const NOTHING = { understood: false };
/** Every text of the list gives that day. */
const all = (day: string, texts: string[], today = MONDAY) => expect(texts.map((t) => [t, parseWhen(t, today)])).toEqual(texts.map((t) => [t, { on: day, understood: true }]));
const none = (texts: string[], today = MONDAY) => expect(texts.map((t) => [t, parseWhen(t, today)])).toEqual(texts.map((t) => [t, NOTHING]));

test('an empty field is understood and has no date', () => {
  for (const s of ['', '   ', '\u200f', '\u00a0']) expect(parseWhen(s, MONDAY)).toEqual({ on: null, understood: true });
});

// No day means this period, so a text that was not understood must not look like an empty field: there is no day to read (npm run typecheck fails on an unused directive).
test('the day is only there once it was understood', () => {
  const r = parseWhen('blah', MONDAY);
  // @ts-expect-error look at `understood` first
  expect(r.on).toBeUndefined();
  expect(Object.keys(r)).toEqual(['understood']);
  expect(Object.keys(parseWhen('6-10-2027', MONDAY)).sort()).toEqual(['tooFar', 'understood']);
});

describe('a full date', () => {
  test('in every notation the other date fields read, and in words, in three languages', () => {
    all('2026-12-12', ['12-12-2026', '12/12/2026', '12.12.2026', '2026-12-12', ' 12-12-2026 ', '12 dec 2026', '12 Dec. 2026', '12 december 2026', 'December 12, 2026', '12-dec-2026']);
    all('2026-12-12', ['١٢-١٢-٢٠٢٦', '١٢/١٢/٢٠٢٦', '۱۲-۱۲-۲۰۲۶', '\u200f١٢/١٢/٢٠٢٦\u200f', '١٢ ديسمبر ٢٠٢٦', '12 ديسمبر 2026', '١٢ ديسمبر، ٢٠٢٦']);
  });
  test('the day comes before the month', () => {
    expect(on('3-4-2027')).toBe('2027-04-03');
    none(['12/25/2026']);
  });
  test('a past day is read as it stands: it is the answer for this period that starts today', () => {
    all('2026-09-01', ['1-9-2026', '1 sep 2026', '1 september 2026', '2026-09-01', '١ سبتمبر ٢٠٢٦']);
    expect(on('4-10-2026')).toBe('2026-10-04');
  });
});

describe('a day and a month without a year', () => {
  test('in digits and in words, either order, in three languages', () => {
    all('2026-12-12', ['12-12', '12/12', '12.12', 'op 12-12', 'on 12/12', '12 dec', '12 Dec.', '12 december', 'December 12', 'the 12th of December', 'op 12 december', 'de 12e december', '12de december', '١٢/١٢', '١٢-١٢', '12 ديسمبر', '١٢ ديسمبر', 'في ١٢ ديسمبر', '١٢ من ديسمبر']);
  });
  test('the next time it comes: today still counts, a day that has passed is next year', () => {
    all('2026-12-01', ['1ste december', '1st December', '2026-12-1']);
    all(MONDAY, ['5-10', '5 october', '5 okt', '٥ أكتوبر']);
    all('2027-10-04', ['4-10', '4 October', '4 okt', '٤ أكتوبر']);
    all('2027-01-03', ['3-1', '3 januari', '3 Jan', '٣ يناير']);
  });
});

test('today and tomorrow, in three languages', () => {
  all(MONDAY, ['today', 'Vandaag', 'اليوم']);
  all('2026-10-06', ['tomorrow', 'morgen', 'غدا', 'غدًا']);
});

describe('a day of the week', () => {
  const names = [['Monday', 'maandag', 'الاثنين'], ['Tuesday', 'dinsdag', 'الثلاثاء'], ['Wednesday', 'woensdag', 'الأربعاء'], ['Thursday', 'donderdag', 'الخميس'], ['Friday', 'vrijdag', 'الجمعة'], ['Saturday', 'zaterdag', 'السبت'], ['Sunday', 'zondag', 'الأحد']];
  test('all seven: the first one from today on', () => {
    names.forEach((row, i) => all(`2026-10-${String(5 + i).padStart(2, '0')}`, row)); // Monday 5 to Sunday 11 October
    all('2026-10-10', ['this Saturday', 'on saturday', 'deze zaterdag', 'هذا السبت', 'يوم السبت']);
  });

  // Every weekday word on every day of one week, Monday 12 to Sunday 18 October 2026: the day of October it is, written out by hand.
  // The columns are the words, Monday to Sunday; the rows are the day it is typed.
  const table = (rows: Record<number, string>, texts: (names: string[]) => string[]) => {
    for (const [today, days] of Object.entries(rows)) {
      const expected = days.split(' ').map((d, i) => texts(names[i]).map((t) => [today, t, `2026-10-${d}`]));
      expect(names.map((row) => texts(row).map((t) => [today, t, on(t, `2026-10-${today}`)]))).toEqual(expected);
    }
  };
  test('the word alone and this: the first one from today on', () => {
    table({
      12: '12 13 14 15 16 17 18',
      13: '19 13 14 15 16 17 18',
      14: '19 20 14 15 16 17 18',
      15: '19 20 21 15 16 17 18',
      16: '19 20 21 22 16 17 18',
      17: '19 20 21 22 23 17 18',
      18: '19 20 21 22 23 24 18',
    }, ([en, nl, ar]) => [en, nl, ar, `this ${en}`, `deze ${nl}`, `هذا ${ar}`]);
  });
  test('next and volgende: that day in next week, and a week starts on Monday', () => {
    table({
      12: '19 20 21 22 23 24 25',
      13: '19 20 21 22 23 24 25',
      14: '19 20 21 22 23 24 25',
      15: '19 20 21 22 23 24 25',
      16: '19 20 21 22 23 24 25',
      17: '19 20 21 22 23 24 25',
      18: '19 20 21 22 23 24 25',
    }, ([en, nl]) => [`next ${en}`, `volgende ${nl}`]);
  });
  test('coming, komende, القادم and المقبل: the first one after today, so on that day itself a week later (C-10)', () => {
    table({
      12: '19 13 14 15 16 17 18',
      13: '19 20 14 15 16 17 18',
      14: '19 20 21 15 16 17 18',
      15: '19 20 21 22 16 17 18',
      16: '19 20 21 22 23 17 18',
      17: '19 20 21 22 23 24 18',
      18: '19 20 21 22 23 24 25',
    }, ([en, nl, ar]) => [`coming ${en}`, `komende ${nl}`, `aankomende ${nl}`, `aanstaande ${nl}`, `${ar} القادم`, `${ar} المقبل`, `يوم ${ar} القادم`]);
  });
  test('next to the end of a month and a year', () => {
    all('2026-10-17', ['next Saturday', 'volgende zaterdag'], SUNDAY); // the same day as "next weekend"
    all('2026-10-12', ['next monday', 'volgende maandag', 'الاثنين القادم'], SUNDAY);
    all('2027-01-06', ['next Wednesday', 'volgende woensdag', 'الأربعاء القادم'], '2026-12-31');
    all('2027-03-01', ['next monday', 'maandag', 'الاثنين المقبل'], '2027-02-28');
    all('2028-03-06', ['next monday', 'monday', 'الاثنين القادم'], '2028-02-29');
  });
});

describe('a weekend is its Saturday', () => {
  const THIS = ['this weekend', 'weekend', 'at the weekend', 'in the weekend', 'dit weekend', 'in het weekend', 'het weekend', 'نهاية الأسبوع', 'نهاية هذا الأسبوع', 'عطلة نهاية الأسبوع'];
  const NEXT = ['next weekend', 'volgend weekend', 'نهاية الأسبوع القادم', 'عطلة نهاية الأسبوع القادمة'];
  const COMING = ['komend weekend', 'aankomend weekend', 'coming weekend'];
  test('from a Monday: this one is the 10th, the next one is never this one', () => {
    all('2026-10-10', THIS); all('2026-10-17', NEXT); all('2026-10-10', COMING);
  });
  test('on Saturday this weekend is today, and so it is on Sunday', () => {
    all(SATURDAY, THIS, SATURDAY); all('2026-10-17', NEXT, SATURDAY); all('2026-10-17', COMING, SATURDAY);
    all(SUNDAY, THIS, SUNDAY); all('2026-10-17', NEXT, SUNDAY); all('2026-10-17', COMING, SUNDAY);
  });
});

// M-d: the usual way to say what "next Friday" means here (C-5).
test('a weekday of next week, with the week said', () => {
  all('2026-10-23', ['next week Friday', 'Friday next week', 'volgende week vrijdag', 'vrijdag volgende week', 'الجمعة الأسبوع القادم', 'الجمعة من الأسبوع المقبل', 'next friday'], '2026-10-14');
  all('2026-10-12', ['next week monday', 'volgende week maandag'], '2026-10-11'); // Sunday: tomorrow
  none(['week friday', 'komende week vrijdag', 'next week weekend', 'next week 12 december', 'next week friday monday'], '2026-10-14');
});
test('next week is seven days on, next month is its first day', () => {
  all('2026-10-12', ['next week', 'volgende week', 'komende week', 'الأسبوع القادم']);
  all('2026-11-01', ['next month', 'volgende maand', 'komende maand', 'aankomende maand', 'الشهر القادم']);
});

describe('a month without a day', () => {
  test('its first day, the next time it comes; this month is today', () => {
    all('2027-03-01', ['in March', 'maart', 'mrt', 'in maart', 'mar', 'مارس', 'في مارس', 'next March']);
    all('2026-12-01', ['december', 'dec', 'ديسمبر']);
    all(MONDAY, ['in October', 'okt', 'oct', 'أكتوبر', 'اكتوبر', 'october 2026']);
    all('2027-10-01', ['next October', 'volgende oktober', 'أكتوبر القادم', 'October 2027']); // never the month that is running
  });
  test('with a year', () => {
    all('2027-03-01', ['March 2027', 'maart 2027', 'mrt 2027', 'مارس ٢٠٢٧']);
    expect(on('September 2026')).toBe('2026-09-01');
  });
});

test('every month and day the app writes is read back, in its three languages', () => {
  for (const lang of ['en', 'nl', 'ar'] as const) {
    for (let m = 1; m <= 12; m++) {
      const y = m > 10 ? 2026 : 2027;
      expect([lang, on(monthName(m, lang))]).toEqual([lang, m === 10 ? MONDAY : monthlyOn(y, m, 1)]);
      const day = monthlyOn(m >= 10 ? 2026 : 2027, m, 28);
      expect([lang, on(formatDay(day, lang)), on(formatDay(day, lang, { year: true }))]).toEqual([lang, day, day]);
      expect(on(formatDay(day, lang, { digits: 'latn' }))).toBe(day);
    }
  }
});

test('29 February: only in a year that has one', () => {
  none(['29 feb', '29-2', '٢٩ فبراير', '29-2-2027', '29 februari 2027']); // 2026 and 2027 have none, 2028 is further than a year
  all('2028-02-29', ['29 feb', '29-2', '٢٩ فبراير', '29-2-2028'], '2027-10-05');
  all('2028-02-29', ['29 feb', 'today'], '2028-02-29');
  none(['29 feb', '29-2'], '2028-03-05'); // not 28 Feb 2029
  expect(on('28 feb', '2028-03-05')).toBe('2029-02-28');
});

test('over the change of the year', () => {
  const WEDNESDAY = '2026-12-30';
  all('2027-01-01', ['next month', 'volgende maand', 'الشهر القادم', 'january', 'vrijdag', '1-1'], WEDNESDAY);
  all('2027-01-02', ['this weekend', 'zaterdag', '2 jan'], WEDNESDAY);
  all('2027-01-06', ['next week', 'volgende woensdag'], WEDNESDAY);
  all('2027-01-08', ['next friday', 'volgende vrijdag'], WEDNESDAY);
  all(WEDNESDAY, ['december', 'today', '30-12'], WEDNESDAY);
  all('2027-12-01', ['1 dec', 'next december'], WEDNESDAY);
  all('2027-01-01', ['tomorrow', 'morgen', 'غدا'], '2026-12-31');
});

describe('further than a year', () => {
  const far = (day: string) => ({ understood: false, tooFar: day });
  test('a year to the day is read; a day more is no date to answer for, and says which day it was', () => {
    expect(on('5-10-2027')).toBe('2027-10-05');
    for (const s of ['6-10-2027', '6 oktober 2027', '2027-10-06', '٦ أكتوبر ٢٠٢٧']) expect([s, parseWhen(s, MONDAY)]).toEqual([s, far('2027-10-06')]);
    expect(parseWhen('March 2028', MONDAY)).toEqual(far('2028-03-01'));
    expect(parseWhen('12-12-9999', MONDAY)).toEqual(far('9999-12-12'));
  });
  test('from 29 February the year ends on the 28th', () => {
    expect(on('28-2-2029', '2028-02-29')).toBe('2029-02-28');
    expect(parseWhen('1-3-2029', '2028-02-29')).toEqual(far('2029-03-01'));
  });
});

describe('what cannot be read gives nothing', () => {
  test('a day that does not exist', () => {
    none(['31 february', '31 februari', '٣١ فبراير', '31-4', '31-4-2027', '0-12', '32-12', '12-0', '12-13', '0 december', '12-12-0001']);
  });
  test('a day without a month, a year alone', () => {
    none(['12', '١٢', 'the 12th', 'de 12e', 'in 12', 'saturday 12', 'zaterdag 12', '2027', 'in 2027']);
  });
  test('too little, too much, or two dates at once', () => {
    none(['week', 'this week', 'الأسبوع', 'month', 'الشهر', 'next', 'volgende', 'القادم', 'this', 'في', 'today tomorrow', 'next today', 'next next monday', 'next coming monday', 'next 12 december', 'next march 2027', '12 december 13', '10-12 december', 'december january', '12-12-26', '12 dec 26']);
  });
  test('nonsense, an amount, and words that change the meaning', () => {
    none(['blah', '?', '-', '...', '€ 120', '12,50', '١٢٫٥٠', 'not next week', 'before 12 december', 'overmorgen', 'بعد غد', 'next year', '12 decoration 2026', '5 maandag 2027', 'marvellous', 'constructor', '__proto__', 'toString 2027']);
  });
  test('whatever is typed: a day of the coming year or before, or nothing understood; only an empty field is no date', () => {
    const words = ['', 'next', 'komende', 'this', 'week', 'weekend', 'month', 'monday', 'zaterdag', 'السبت', 'القادم', 'march', 'okt', 'ديسمبر', '2027', '2028', '12', '31', '3-4', 'today', 'x', ',', '-'];
    const wrong: unknown[] = [];
    let read = 0;
    for (const a of words) for (const b of words) for (const c of words) {
      const text = `${a} ${b} ${c}`;
      const r = parseWhen(text, MONDAY);
      const day = r.understood && r.on != null && /^\d{4}-\d\d-\d\d$/.test(r.on) && r.on <= '2027-10-05';
      if (day) read++;
      const ok = !r.understood || day || text.trim() === '';
      if (!ok) wrong.push([text, r]);
    }
    expect(wrong).toEqual([]);
    expect(read).toBeGreaterThan(100); // it does read something
  });
});

// The Assistant looks these up before it answers for today: a question about another day must not start from today's answer.
describe('a question that names a day, or somebody to share with', () => {
  const says = (f: (s: string) => boolean, texts: string[]) => texts.map((s) => [s, f(s)]);
  const yes = (texts: string[]) => texts.map((s) => [s, true]);
  const no = (texts: string[]) => texts.map((s) => [s, false]);

  test('a day, a month, a while from now, in three languages', () => {
    const en = ['Can I afford € 350 in March?', '€ 350 next Saturday?', 'Is € 80 ok on 12 December?', 'Can I spend € 20 tomorrow?', '€ 90 after payday?', '€ 90 after my salary?', 'Can I buy it for € 300 in 3 weeks?', '€ 300 in two months?', '€ 300 next month?',
      '€ 300 in May?', '€ 300 on May 3?', '€ 300 on the 3rd of May?', '€ 300 on 12-12?', '€ 300 on 2026-12-12?', '€ 60 this weekend?', '€ 200 for Christmas?', '€ 2.000 in 2027?', '€ 40 on Jan 12?', '€ 800 this summer?',
      '€ 90 from my next salary?', '€ 40 on the 24th?', '€ 90 when I get paid?', "€ 90 once I'm paid?"];
    const nl = ['Kan ik € 350 betalen in maart?', 'Past € 40 volgende week?', 'Past € 40 zaterdag?', 'Past € 40 morgen?', 'Past € 40 overmorgen?', 'Past € 40 over twee weken?', 'Past € 40 na mijn salaris?', 'Past € 2.000 volgend jaar?', 'Past € 40 op 3 mei?', 'Past € 200 met kerst?', 'Past € 40 komende maand?', 'Past € 40 eind jan?', 'Past € 40 over een maand?',
      'Past € 90 als mijn salaris binnen is?', 'Past € 40 op de 24e?', 'Past € 90 van mijn volgende salaris?'];
    const ar = ['هل أقدر على ٣٥٠ يورو في مارس؟', '٤٠ يورو السبت القادم؟', '٤٠ يورو غدًا؟', '٤٠ يورو بعد غد؟', '٤٠ يورو الشهر القادم؟', '٤٠ يورو بعد الراتب؟', '٤٠ يورو يوم ١٢ ديسمبر؟', '٤٠ يورو بعد أسبوعين؟', '٤٠ يورو نهاية الأسبوع؟', '٤٠ يورو من الراتب القادم؟'];
    for (const list of [en, nl, ar]) expect(says(mentionsWhen, list)).toEqual(yes(list));
  });
  test('not the words that only look like it', () => {
    const list = ['May I spend € 50?', 'A present for Jan of € 20?', 'Een cadeau voor Jan van € 20?', 'Goedemorgen, past € 30?', 'Goede morgen, past € 30?', 'Can I buy this in the shop for € 20?', 'Past een aankoop van € 249 nog deze maand? Mail me op jan@example.com',
      'Is € 12.12 ok today?', 'Is € 12,12 ok?', 'Past een maandkaart van € 60?', 'Is my salary enough for € 50?', 'Past € 2027?', 'هل أقدر على ٥٠ يورو اليوم؟', 'Can we march on with € 20?', ''];
    expect(says(mentionsWhen, list)).toEqual(no(list));
  });
  // C-21: a price that is not one payment, or an amount that is only a part of the number that was typed.
  test('more than one payment, or an amount that goes on behind the digits', () => {
    const list = ['A lease of € 350 a month?', '€ 15 per month?', 'A gym for € 30, monthly?', '€ 350 p/m?', '€ 350 p.m.?', 'Can we rent it for € 900?', 'A mortgage of € 1.200?', 'Two tickets of € 80?', '2 tickets of € 80?', '3 x € 20?', '€ 20 each for the kids?', 'A holiday of € 2k?', 'A car of 12k euro?', 'A car of € 12 thousand?',
      'Past een abonnement van € 12 per maand?', 'Past een abonnement van € 12?', 'Past de huur van € 900?', 'Een hypotheek van € 1.200?', '€ 350 p.m.?', 'Twee kaartjes van € 80?', 'Past € 40 per stuk?', 'Een reis van € 2 duizend?', 'Past € 40, vier keer?', 'Een paar kaartjes van € 80?', 'Past € 12 elke week?',
      'هل أقدر على ٣٥٠ يورو شهريا؟', '٨٠ يورو لكل تذكرة؟', 'ثلاث تذاكر بسعر ٨٠ يورو؟', '٣ تذاكر بسعر ٨٠ يورو؟', 'سيارة بسعر ١٢ ألف يورو؟'];
    expect(says(mentionsMore, list)).toEqual(yes(list));
    const one = ['Can I afford € 80?', 'Past een aankoop van € 249 nog deze maand? Mail me op jan@example.com', 'Can I buy a coat for € 120?', 'Past een jas van € 1.249,50?', 'Is 80 euro ok?', 'هل أقدر على ٨٠ يورو؟', '€ 80 for one ticket?', ''];
    expect(says(mentionsMore, one)).toEqual(no(one));
  });
  test('somebody to share with', () => {
    const list = ['Can we split € 80?', '€ 80, shared with Sara?', '€ 80 with my partner?', '€ 80, half each?', '€ 80 50/50?', 'Past € 80 als we het delen?', 'Past € 80 samen met Sara?', 'Past € 80, ieder de helft?', '٨٠ يورو مع زوجتي؟', '٨٠ يورو، النصف علي؟', '٨٠ يورو معًا؟'];
    expect(says(mentionsSharing, list)).toEqual(yes(list));
    const none = ['Can I afford € 80?', 'Past € 80?', 'هل أقدر على ٨٠ يورو؟', 'A coat of € 80 for work?', ''];
    expect(says(mentionsSharing, none)).toEqual(no(none));
  });
});

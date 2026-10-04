import { autoListName, autoNameLang, listTitle, periodLabel } from '../listName';

const week = { rhythm: 'week' as const, startsOn: '2026-09-29', endsOn: '2026-10-05' };

describe('autoListName', () => {
  test('English: the rhythm word and the period', () => {
    expect(autoListName('day', '2026-10-04', '2026-10-04', 'en')).toBe('Daily 4 Oct');
    expect(autoListName('week', '2026-09-29', '2026-10-05', 'en')).toBe('Weekly 29 Sep – 5 Oct');
    expect(autoListName('week', '2026-09-14', '2026-09-20', 'en')).toBe('Weekly 14–20 Sep');
    expect(autoListName('month', '2026-10-01', '2026-10-31', 'en')).toBe('Monthly Oct');
    expect(autoListName('once', '2026-10-04', '2026-10-04', 'en')).toBe('Shopping 4 Oct');
  });
  test('Dutch', () => {
    expect(autoListName('day', '2026-10-04', '2026-10-04', 'nl')).toBe('Dagelijks 4 okt');
    expect(autoListName('week', '2026-09-14', '2026-09-20', 'nl')).toBe('Wekelijks 14–20 sep');
    expect(autoListName('week', '2026-09-29', '2026-10-05', 'nl')).toBe('Wekelijks 29 sep – 5 okt');
    expect(autoListName('month', '2026-10-01', '2026-10-31', 'nl')).toBe('Maandelijks okt');
    expect(autoListName('once', '2026-10-04', '2026-10-04', 'nl')).toBe('Boodschappen 4 okt');
  });
  test('Arabic, always Latin digits so the name is the same whichever digits the owner picked', () => {
    expect(autoListName('day', '2026-10-04', '2026-10-04', 'ar')).toMatch(/^يومي 4 /);
    expect(autoListName('week', '2026-09-14', '2026-09-20', 'ar')).toMatch(/^أسبوعي 14.20 /);
    expect(autoListName('month', '2026-10-01', '2026-10-31', 'ar')).toMatch(/^شهري /);
    expect(autoListName('once', '2026-10-04', '2026-10-04', 'ar')).toMatch(/^تسوق 4 /);
    expect(autoListName('week', '2026-09-14', '2026-09-20', 'ar')).not.toMatch(/[٠-٩]/);
  });
});

describe('autoNameLang / listTitle', () => {
  test('recognises an auto name in its own language, not a typed one', () => {
    for (const lang of ['en', 'nl', 'ar'] as const) expect(autoNameLang({ ...week, name: autoListName('week', week.startsOn, week.endsOn, lang) })).toBe(lang);
    expect(autoNameLang({ ...week, name: 'Weekboodschappen' })).toBeNull();
    expect(autoNameLang({ ...week, name: 'Weekly 14–20 Sep' })).toBeNull(); // another period's name
  });
  test('an auto-named list shows in the app language, a typed name as written', () => {
    expect(listTitle({ ...week, name: 'Weekly 29 Sep – 5 Oct' }, 'nl')).toBe('Wekelijks 29 sep – 5 okt');
    expect(listTitle({ ...week, name: 'Bakker en markt' }, 'en')).toBe('Bakker en markt');
  });
});

test('periodLabel keeps "today" for a one-day period', () => {
  expect(periodLabel({ rhythm: 'day', startsOn: '2026-10-04', endsOn: '2026-10-04' }, '2026-10-04', 'en')).toBe('today');
  expect(periodLabel(week, '2026-10-04', 'en')).toBe('29 Sep – 5 Oct');
});

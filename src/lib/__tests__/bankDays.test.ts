import { bookedOn, easterOf } from '../bankDays';

test('Easter', () => expect([2024, 2025, 2026, 2027, 2038].map(easterOf)).toEqual(['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2038-04-25']));

test.each([
  ['a working day', '2026-10-26', '2026-10-26'], ['Saturday', '2026-10-24', '2026-10-26'], ['Sunday', '2026-10-25', '2026-10-26'], ['Christmas on a Friday', '2026-12-25', '2026-12-28'],
  ['New Year on a Friday', '2027-01-01', '2027-01-04'], ['Good Friday', '2027-03-26', '2027-03-30'], ['Easter Monday', '2027-03-29', '2027-03-30'], ['1 May', '2026-05-01', '2026-05-04'], ['the Dutch King\'s Day is an ordinary one', '2026-04-27', '2026-04-27'],
])('what is due on %s', (_name, due, booked) => expect(bookedOn(due)).toBe(booked));

import { assertShareable, onlyShareable } from '../shareable';

test('a typed to-do shares its time and notes, never its alert or the owner-edited flag', () => {
  const kept = onlyShareable('task', { title: 'a', dueTime: '10:30', notes: 'bring the card', alertMode: '1h', ownerEdited: 1 });
  expect(kept).toEqual({ title: 'a', dueTime: '10:30', notes: 'bring the card' });
  expect(() => assertShareable('task', { alertMode: '1h', ownerEdited: 1, dueTime: '10:30' })).not.toThrow();
});

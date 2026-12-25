import { useOverlay, sheetIdFromPrototype, sheetPropsFromPrototype } from '../overlay';

test('opening a sheet replaces the previous one; toast auto-hides after 2500 ms', () => {
  jest.useFakeTimers();
  useOverlay.getState().openSheet('check'); useOverlay.getState().openSheet('cash');
  expect(useOverlay.getState().sheet?.id).toBe('cash');
  useOverlay.getState().showToast('x'); expect(useOverlay.getState().toast?.text).toBe('x');
  jest.advanceTimersByTime(2500); expect(useOverlay.getState().toast).toBeNull();
});

test('a second showToast before the first hides replaces the text and restarts the timer', () => {
  jest.useFakeTimers();
  useOverlay.getState().showToast('x');
  jest.advanceTimersByTime(2000);
  useOverlay.getState().showToast('y');
  jest.advanceTimersByTime(2000);
  expect(useOverlay.getState().toast?.text).toBe('y');
  jest.advanceTimersByTime(500);
  expect(useOverlay.getState().toast).toBeNull();
});

test('openSheet carries an instant flag for the visual gate (?sheet=), defaulting to undefined', () => {
  useOverlay.getState().openSheet('check');
  expect(useOverlay.getState().sheet?.instant).toBeUndefined();
  useOverlay.getState().openSheet('explain', undefined, true);
  expect(useOverlay.getState().sheet).toEqual({ id: 'explain', props: undefined, instant: true });
});

test('sheetIdFromPrototype maps "sh-<id>" (and bare ids) to a real SheetId, rejecting unknown ones', () => {
  expect(sheetIdFromPrototype('sh-explain')).toBe('explain');
  expect([sheetIdFromPrototype('sh-explain-money'), sheetPropsFromPrototype('sh-explain-money')]).toEqual(['explain', { kind: 'kept' }]);
  expect(sheetIdFromPrototype('sh-link-receipt')).toBe('link-receipt');
  expect(sheetIdFromPrototype('check')).toBe('check');
  expect(sheetIdFromPrototype('sh-nope')).toBeNull();
});

test("Plan's three explanations are states of the explain sheet", () => {
  for (const kind of ['due', 'outstanding', 'health']) {
    expect([sheetIdFromPrototype(`sh-explain-${kind}`), sheetPropsFromPrototype(`sh-explain-${kind}`)]).toEqual(['explain', { kind }]);
  }
});

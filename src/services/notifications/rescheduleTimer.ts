// The one pending notification reschedule (Scheduler.requestReschedule debounces into it). Kept free of imports so the test
// setup can cancel it after every test without loading the scheduler's modules ahead of a test file's mocks.
let timer: ReturnType<typeof setTimeout> | null = null;

/** Run `fn` once, `ms` after the last call. */
export function debounceReschedule(fn: () => void, ms: number): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; fn(); }, ms);
}

/** Drop a pending reschedule (tests: none may fire after the test's environment is gone). */
export function cancelReschedule(): void {
  if (timer) clearTimeout(timer);
  timer = null;
}

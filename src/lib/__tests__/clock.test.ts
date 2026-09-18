import { DEMO_NOW } from '../clock';
test('demo clock is 13 Sep 2026', () => { expect(DEMO_NOW.toISOString().slice(0, 10)).toBe('2026-09-13'); });

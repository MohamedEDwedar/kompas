import type { BankAggregator } from '../types';

// One suite, run against every BankAggregator.
export function bankAggregatorContract(name: string, make: () => Promise<{ agg: BankAggregator; script: (s: 'ok' | '401' | '429' | '500' | 'offline') => void }>) {
  describe(`BankAggregator contract: ${name}`, () => {
    test('transactions are neutral: signed cents, booked flag, yyyy-MM-dd', async () => {
      const { agg, script } = await make(); script('ok');
      const page = await agg.transactions('acct-1', '2026-04-01');
      expect(page.items.length).toBeGreaterThan(0);
      for (const t of page.items) {
        expect(Number.isInteger(t.amountCents)).toBe(true);
        expect(typeof t.booked).toBe('boolean');
        if (t.bookingDate) expect(t.bookingDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(Array.isArray(t.remittance)).toBe(true);
      }
    });
    test('balances: closing booked in signed cents', async () => {
      const { agg, script } = await make(); script('ok');
      const b = await agg.balances('acct-1');
      expect(b.length).toBeGreaterThan(0);
      expect(b.every((x) => Number.isInteger(x.cents))).toBe(true);
    });
    test.each([['401', 'BankAuthError'], ['429', 'BankRateLimited'], ['500', 'BankHttpError'], ['offline', 'BankNetworkError']] as const)('%s → %s', async (s, cls) => {
      const { agg, script } = await make(); script(s);
      await expect(agg.balances('acct-1')).rejects.toMatchObject({ name: cls });
    });
  });
}

/**
 * MIC-069: mintPrintCodes (supabase/functions/_shared/printCodes.ts), driven with a fake Stripe and
 * a fake Supabase client. Two mints racing on one row: the loser's update matches zero rows, and
 * its Stripe promotion code must be turned off, not counted (bug hunt 2026-11-29).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

// Loaded by a non-literal path so the app's tsc (which excludes supabase/functions) does not follow
// it into the Deno-only `npm:` type imports. Node runs it as is.
const PRINT_CODES = '../../supabase/functions/_shared/printCodes.ts';
type Mint = (stripe: unknown, service: unknown, userId?: string) => Promise<number>;
async function mintPrintCodes(stripe: unknown, service: unknown): Promise<number> {
  const mod = (await import(PRINT_CODES)) as { mintPrintCodes: Mint };
  return mod.mintPrintCodes(stripe, service);
}

/** A chainable PostgREST stand-in: every call returns itself; awaiting it gives `result`. */
function chain(result: unknown, calls: string[]) {
  const c: Record<string, unknown> = {};
  for (const m of ['select', 'is', 'eq', 'order', 'limit', 'update', 'maybeSingle']) {
    c[m] = (..._args: unknown[]) => {
      calls.push(m);
      return c;
    };
  }
  c.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad);
  return c;
}

function fakes(updateResult: { data: unknown; error: unknown }) {
  const updateCalls: string[] = [];
  const deactivated: string[] = [];
  let reads = 0;
  const service = {
    from: () => {
      reads += 1;
      // First call: the read of rows without a code. Later calls: the update.
      return reads === 1
        ? chain({ data: [{ id: 'pc1', expires_at: null }], error: null }, [])
        : chain(updateResult, updateCalls);
    },
  };
  const stripe = {
    coupons: { retrieve: async () => ({ id: 'michi_free_print', valid: true }) },
    promotionCodes: {
      create: async () => ({ id: 'promo_1' }),
      update: async (id: string, p: { active: boolean }) => {
        if (p.active === false) deactivated.push(id);
        return {};
      },
    },
  };
  return { service, stripe, updateCalls, deactivated };
}

test('a mint that fills the row counts, and its code stays live', async () => {
  const f = fakes({ data: { id: 'pc1' }, error: null });
  const n = await mintPrintCodes(f.stripe, f.service);
  assert.equal(n, 1);
  assert.deepEqual(f.deactivated, []);
  assert.ok(f.updateCalls.includes('select'), 'the update asks for the row back');
});

test('a mint that loses the race (zero rows updated, no error) retires its promotion code', async () => {
  const f = fakes({ data: null, error: null });
  const n = await mintPrintCodes(f.stripe, f.service);
  assert.equal(n, 0);
  assert.deepEqual(f.deactivated, ['promo_1']);
});

test('an update error also retires the code', async () => {
  const f = fakes({ data: null, error: { message: 'boom' } });
  const n = await mintPrintCodes(f.stripe, f.service);
  assert.equal(n, 0);
  assert.deepEqual(f.deactivated, ['promo_1']);
});

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool, tx } from './db.js';

const YEAR = 2099; // reserved for tests

describe('next_doc_number (gap-free yearly numbering)', () => {
  beforeEach(async () => {
    await pool.query('DELETE FROM doc_counters WHERE year = $1', [YEAR]);
  });
  afterAll(async () => {
    await pool.query('DELETE FROM doc_counters WHERE year = $1', [YEAR]);
  });

  it('formats numbers as KIND-YEAR-0001 and counts per kind', async () => {
    const one = await pool.query("SELECT next_doc_number('BC', $1) AS n", [YEAR]);
    const two = await pool.query("SELECT next_doc_number('BC', $1) AS n", [YEAR]);
    const da = await pool.query("SELECT next_doc_number('DA', $1) AS n", [YEAR]);
    expect([one.rows[0].n, two.rows[0].n, da.rows[0].n]).toEqual(['BC-2099-0001', 'BC-2099-0002', 'DA-2099-0001']);
  });

  it('leaves no gap when a transaction rolls back', async () => {
    await pool.query("SELECT next_doc_number('BC', $1)", [YEAR]); // 0001
    await expect(
      tx(async (c) => {
        await c.query("SELECT next_doc_number('BC', $1)", [YEAR]); // would be 0002
        throw new Error('simulated failure after taking a number');
      }),
    ).rejects.toThrow('simulated failure');
    const { rows } = await pool.query("SELECT next_doc_number('BC', $1) AS n", [YEAR]);
    expect(rows[0].n).toBe('BC-2099-0002');
  });

  it('gives 25 concurrent transactions 25 distinct, consecutive numbers', async () => {
    const results = await Promise.all(
      Array.from({ length: 25 }, () =>
        tx(async (c) => {
          const { rows } = await c.query("SELECT next_doc_number('BC', $1) AS n", [YEAR]);
          await c.query('SELECT pg_sleep(0.01)'); // hold the lock a little, like a real approval
          return rows[0].n;
        }),
      ),
    );
    const sorted = [...results].sort();
    expect(new Set(results).size).toBe(25);
    expect(sorted).toEqual(Array.from({ length: 25 }, (_, i) => `BC-2099-${String(i + 1).padStart(4, '0')}`));
  });
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("test-credit ledger isolates accounts, limits permissions and retries safely", async () => {
  const db = new PGlite();
  const migration = await readFile(new URL("../supabase/migrations/202612040001_foundation.sql", import.meta.url), "utf8");
  const alice = "10000000-0000-4000-8000-000000000001";
  const bob = "10000000-0000-4000-8000-000000000002";
  const first = "20000000-0000-4000-8000-000000000001";
  const credit = (user, id, bucket, amount) => db.query(
    "select equra_private.append_test_credit($1,$2,$3,$4) as seq",
    [user, id, bucket, amount]
  );
  const wallet = async (user) => {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
    return (await db.query("select public.my_test_wallet() as wallet")).rows[0].wallet;
  };
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    `);
    await db.exec(migration);
    await db.query("insert into auth.users(id) values ($1), ($2)", [alice, bob]);
    await db.exec("set role service_role");
    const applied = await credit(alice, first, "promo", 2000);
    const retried = await credit(alice, first, "promo", 2000);
    assert.deepEqual(applied.rows, retried.rows);
    await assert.rejects(credit(alice, first, "promo", 2100), /different input/);
    await credit(alice, "20000000-0000-4000-8000-000000000002", "earned", 3050);
    await credit(alice, "20000000-0000-4000-8000-000000000003", "purchased", 500);
    await db.exec("reset role");
    await assert.rejects(db.exec("truncate equra_private.test_credit_event"), /append-only/);
    const chain = await db.query(`
      select count(*)::int as links from equra_private.test_credit_event prev
      join equra_private.test_credit_event next
        on next.user_id = prev.user_id and next.sequence = prev.sequence + 1
        and next.previous_hash = prev.entry_hash
    `);
    assert.equal(chain.rows[0].links, 2);

    await db.exec("set role authenticated");
    const own = await wallet(alice);
    assert.deepEqual(own.totals, { promo: "2000", earned: "3050", purchased: "500", withdrawable: "0" });
    assert.equal(own.events.length, 3);
    assert.equal((await wallet(bob)).events.length, 0);
    await assert.rejects(credit(bob, first, "promo", 1), /permission denied/);
    await db.exec("reset role; set role anon");
    await assert.rejects(db.query("select public.my_test_wallet()"), /permission denied/);
  } finally {
    await db.close();
  }
});

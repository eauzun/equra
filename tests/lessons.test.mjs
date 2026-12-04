import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("approved lessons reserve credits, refund source lots and pay the tutor once", async () => {
  const db = new PGlite();
  const student = "10000000-0000-4000-8000-000000000001";
  const tutor = "10000000-0000-4000-8000-000000000002";
  const outsider = "10000000-0000-4000-8000-000000000003";
  const starts = new Date(Date.now() + 86400000).toISOString();
  const scope = "Build a Python function";
  const sql = async (query, params = []) => (await db.query(query, params)).rows[0]?.value;
  const as = async (actor) => {
    await db.exec("reset role; set role authenticated");
    await sql("select set_config('request.jwt.claim.sub', $1, false)", [actor]);
  };
  const wallet = () => sql("select public.my_test_wallet() as value");
  const confirm = (booking, brief = scope) => sql("select public.confirm_test_lesson($1,$2,$3)", [booking, brief, starts]);
  const request = (offer) => sql("select public.request_test_lesson($1,$2,$3) as value", [offer, scope, starts]);
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    `);
    for (const name of ["202612040001_foundation.sql", "202612040002_test_lessons.sql", "202612040003_test_ratings.sql"]) {
      await db.exec(await readFile(new URL("../supabase/migrations/" + name, import.meta.url), "utf8"));
    }
    await sql("insert into auth.users (id) values ($1), ($2), ($3)", [student, tutor, outsider]);
    await sql("select equra_private.append_test_credit($1,gen_random_uuid(),'promo',1200)", [student]);
    await sql("select equra_private.append_test_credit($1,gen_random_uuid(),'purchased',1000)", [student]);
    await as(tutor);
    const offer = await sql("select public.create_test_lesson_offer('Python',2000,45) as value");
    await as(student);
    const booking = await request(offer);
    await sql("select public.post_test_lesson_message($1,'Bring exercise files')", [booking]);
    await assert.rejects(confirm(booking, "Stale terms"), /changed/);
    await confirm(booking);
    assert.equal((await wallet()).totals.promo, "1200");
    await as(outsider);
    assert.deepEqual(await sql("select public.my_test_lessons() as value"), []);
    await assert.rejects(confirm(booking), /unavailable/);
    await as(tutor);
    assert.equal((await sql("select public.my_test_lessons() as value"))[0].messages[0].body, "Bring exercise files");
    await confirm(booking);
    await as(student);
    assert.equal((await wallet()).totals.promo, "0");
    assert.equal((await wallet()).totals.purchased, "200");
    const competing = await request(offer);
    await confirm(competing);
    await as(tutor);
    await assert.rejects(confirm(competing), /insufficient/);
    await sql("select public.cancel_test_lesson($1)", [booking]);
    await as(student);
    assert.equal((await wallet()).totals.promo, "1200");
    assert.equal((await wallet()).totals.purchased, "1000");

    await as(tutor);
    await confirm(competing);
    await assert.rejects(sql("select public.complete_test_lesson($1)", [competing]), /only the student/);
    await as(student);
    await assert.rejects(sql("select public.complete_test_lesson($1)", [competing]), /not be released yet/);
    await db.exec("reset role");
    await sql("update equra_private.lesson_booking set starts_at = now() - interval '2 hours' where id=$1", [competing]);
    await as(student);
    await sql("select public.complete_test_lesson($1)", [competing]);
    await sql("select public.complete_test_lesson($1)", [competing]);
    await as(tutor);
    assert.equal((await wallet()).totals.earned, "2000");
    assert.equal((await wallet()).totals.withdrawable, "0");
    const rate = (stars) => sql("select public.rate_test_lesson($1,$2)", [competing, stars]);
    const ratings = async () => (await sql("select public.my_test_lesson_ratings() as value"))[competing];
    await rate(4);
    await assert.rejects(rate(5), /duplicate/);
    await as(student);
    assert.deepEqual(await ratings(), { own: null, other: null, closed: false });
    await rate(5);
    assert.deepEqual(await ratings(), { own: 5, other: 4, closed: false });
    await as(outsider);
    assert.equal(await ratings(), undefined);
  } finally {
    await db.close();
  }
});

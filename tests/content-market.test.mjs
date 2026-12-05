import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("media purchases are atomic, idempotent and restrict file access", async () => {
  const db = new PGlite();
  const seller = "10000000-0000-4000-8000-000000000001";
  const buyer = "10000000-0000-4000-8000-000000000002";
  const visitor = "10000000-0000-4000-8000-000000000003";
  const object = seller + "/12345678-1234-1234-1234-123456789abc.pdf";
  const value = async (sql, args = []) => (await db.query(sql, args)).rows[0]?.value;
  const logIn = async (id, metadata = {}) => {
    await db.exec("reset role; set role authenticated");
    await value("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await value("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ app_metadata: metadata })]);
  };
  const purchase = listing => value("select public.buy_content($1) as value", [listing]);
  const files = () => value("select count(*)::int as value from storage.objects");
  const wallet = () => value("select public.my_test_wallet() as value");

  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as
        $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
      create schema storage;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects(bucket_id text references storage.buckets(id), name text, metadata jsonb);
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated;
      grant select, insert on storage.objects to authenticated;
    `);
    const dir = new URL("../supabase/migrations/", import.meta.url);
    for (const name of ["202612040001_foundation.sql", "202612040002_test_lessons.sql", "202612040003_test_ratings.sql"]) {
      await db.exec(await readFile(new URL(name, dir), "utf8"));
    }
    await db.exec(await readFile(new URL("20261205213011_equra_content_market.sql", dir), "utf8"));
    await value("insert into auth.users values ($1),($2),($3)", [seller, buyer, visitor]);
    await value("select equra_private.append_test_credit($1, gen_random_uuid(), 'promo', 1050)", [buyer]);
    await value("select equra_private.append_test_credit($1, gen_random_uuid(), 'purchased', 1150)", [buyer]);
    await logIn(seller, {equra_market_selling: true});
    await value("insert into storage.objects values ('equra-content',$1,'{\"mimetype\":\"application/pdf\"}')", [object]);
    const listing = await value("select public.publish_content('cheatsheet','Python','Python exercise notes',$1,2000) as value", [object]);
    assert.equal(await files(), 1);
    await logIn(visitor, {equra_market_spending: true});
    assert.equal(await files(), 0);
    assert.equal((await value("select public.content_market() as value"))[0].object_name, null);
    await assert.rejects(purchase(listing), /insufficient/);
    await assert.rejects(value("select public.rate_content($1,5)", [listing]), /purchase required/);
    await logIn(buyer);
    await assert.rejects(purchase(listing), /permission required/);
    await logIn(buyer, {equra_market_spending: true});
    const id = await purchase(listing);
    assert.equal(await purchase(listing), id);
    assert.equal(await files(), 1);
    assert.equal((await value("select public.content_market('price',true) as value"))[0].object_name, object);
    const balance = await wallet();
    assert.deepEqual(balance.totals, {promo:"0",purchased:"200",earned:"0",withdrawable:"0"});
    assert.equal(balance.events.filter(event => event.sequence.startsWith("content:")).length, 2);
    await value("select public.rate_content($1,5)", [listing]);
    await assert.rejects(value("select public.rate_content($1,3)", [listing]), /duplicate/);
    await logIn(seller);
    assert.equal((await wallet()).totals.earned, "2000");
    assert.equal((await value("select public.content_market('rating',false) as value"))[0].rating, 5);
  } finally {
    await db.close();
  }
});

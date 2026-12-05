begin;

create table equra_private.content_listing (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references auth.users(id),
  kind text not null check (kind in ('video','cheatsheet')),
  title text not null check (char_length(title) between 3 and 100),
  description text not null check (char_length(description) between 10 and 2000),
  object_name text not null unique,
  price bigint not null check (price between 100 and 10000000),
  published_at timestamptz not null default now()
);

create table equra_private.content_purchase (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references auth.users(id),
  listing_id uuid not null references equra_private.content_listing(id),
  price bigint not null,
  purchased_at timestamptz not null default now(),
  unique (buyer_id, listing_id)
);

create table equra_private.content_allocation (
  purchase_id uuid not null references equra_private.content_purchase(id),
  user_id uuid not null,
  lot_sequence bigint not null,
  units bigint not null check (units > 0),
  primary key (purchase_id, user_id, lot_sequence),
  foreign key (user_id, lot_sequence) references equra_private.test_credit_event(user_id, sequence)
);

create table equra_private.content_rating (
  purchase_id uuid primary key references equra_private.content_purchase(id),
  stars integer not null check (stars between 1 and 5)
);

create index content_purchase_listing_id on equra_private.content_purchase(listing_id);
create index content_allocation_credit on equra_private.content_allocation(user_id, lot_sequence);

alter table equra_private.content_listing enable row level security;
alter table equra_private.content_purchase enable row level security;
alter table equra_private.content_allocation enable row level security;
alter table equra_private.content_rating enable row level security;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('equra-content', 'equra-content', false, 26214400, array['application/pdf','video/mp4']);

create function equra_private.can_read_content_object(object_path text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select (auth.uid()::text = split_part(object_path, '/', 1))
    or exists (
      select 1 from equra_private.content_listing l join equra_private.content_purchase p on p.listing_id = l.id
      where l.object_name = object_path and p.buyer_id = auth.uid()
    );
$$;

revoke all on function equra_private.can_read_content_object(text) from public, anon;
grant usage on schema equra_private to authenticated;
grant execute on function equra_private.can_read_content_object(text) to authenticated;

create policy equra_content_read on storage.objects for select to authenticated
using (bucket_id = 'equra-content' and equra_private.can_read_content_object(name));

create policy equra_content_upload on storage.objects for insert to authenticated
with check (
  bucket_id = 'equra-content'
  and (select auth.jwt()->'app_metadata'->>'equra_market_selling') = 'true'
  and name ~ ('^' || (select auth.uid())::text || '/[a-f0-9-]{36}[.](pdf|mp4)$')
);

create or replace view equra_private.test_credit_remaining as
select c.*, c.amount::numeric
  - coalesce((
    select sum(a.units) from equra_private.lesson_allocation a
    join equra_private.lesson_booking b on b.id = a.booking_id and b.phase <> 'cancelled'
    where a.user_id = c.user_id and a.lot_sequence = c.sequence
  ), 0)
  - coalesce((
    select sum(a.units) from equra_private.content_allocation a
    where a.user_id = c.user_id and a.lot_sequence = c.sequence
  ), 0) remaining
from equra_private.test_credit_event c;

create function public.publish_content(kind text, title text, description text, object_path text, price_units bigint)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid(); result uuid; mime text; expected_suffix text;
begin
  if actor is null or (auth.jwt()->'app_metadata'->>'equra_market_selling') is distinct from 'true' then
    raise exception 'seller permission required';
  end if;
  expected_suffix := case kind when 'video' then 'mp4' when 'cheatsheet' then 'pdf' end;
  mime := case kind when 'video' then 'video/mp4' when 'cheatsheet' then 'application/pdf' end;
  if expected_suffix is null or object_path !~ ('^' || actor::text || '/[a-f0-9-]{36}[.]' || expected_suffix || '$') then
    raise exception 'invalid object';
  end if;
  perform 1 from storage.objects where bucket_id = 'equra-content' and name = object_path
    and metadata->>'mimetype' = mime for update;
  if not found then raise exception 'content upload not found'; end if;
  insert into equra_private.content_listing(seller_id, kind, title, description, object_name, price)
    values (actor, kind, btrim(title), btrim(description), object_path, price_units) returning id into result;
  return result;
end;
$$;

create function public.buy_content(listing uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid(); offer equra_private.content_listing; purchase uuid;
  needed bigint; reserved bigint; lot record;
begin
  if actor is null or (auth.jwt()->'app_metadata'->>'equra_market_spending') is distinct from 'true' then
    raise exception 'purchase permission required';
  end if;
  select * into strict offer from equra_private.content_listing where id = listing;
  if actor = offer.seller_id then raise exception 'cannot purchase your own listing'; end if;

  -- Wallet ordering serializes mixed-source spending and avoids reverse purchase locks.
  insert into equra_private.wallet(user_id)
    select id from unnest(array[actor,offer.seller_id]) as ids(id) order by id
    on conflict do nothing;
  perform 1 from equra_private.wallet where user_id in (actor,offer.seller_id) order by user_id for update;
  select id into purchase from equra_private.content_purchase where buyer_id = actor and listing_id = listing;
  if found then return purchase; end if;

  insert into equra_private.content_purchase(buyer_id, listing_id, price)
    values (actor, listing, offer.price) returning id into purchase;
  needed := offer.price;
  for lot in select sequence, remaining from equra_private.test_credit_remaining
    where user_id = actor and remaining > 0
    order by case bucket when 'promo' then 1 when 'purchased' then 2 else 3 end, sequence
  loop
    reserved := least(needed, lot.remaining)::bigint;
    insert into equra_private.content_allocation values (purchase, actor, lot.sequence, reserved);
    needed := needed - reserved;
    exit when needed = 0;
  end loop;
  if needed > 0 then raise exception 'insufficient test EQ'; end if;
  perform equra_private.append_test_credit(offer.seller_id, purchase, 'earned', offer.price);
  return purchase;
end;
$$;

create function public.rate_content(listing uuid, stars integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare purchase uuid;
begin
  select id into purchase from equra_private.content_purchase where buyer_id = auth.uid() and listing_id = listing;
  if not found then raise exception 'purchase required'; end if;
  insert into equra_private.content_rating(purchase_id, stars) values (purchase, stars);
end;
$$;

create function public.content_market(sort_by text default 'latest', library boolean default false) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(o) - 'published_at' order by
    case when sort_by = 'price' then o.price end asc,
    case when sort_by = 'rating' then o.rating end desc nulls last,
    o.published_at desc, o.id), '[]'::jsonb)
  from (
    select l.id, l.kind, l.title, l.description, l.price, l.published_at,
      l.seller_id = auth.uid() as own,
      (mine.id is not null) as bought,
      case when mine.id is not null or l.seller_id = auth.uid() then l.object_name end as object_name,
      (select stars from equra_private.content_rating where purchase_id = mine.id) as own_rating,
      ratings.rating, ratings.rating_count
    from equra_private.content_listing l
    left join equra_private.content_purchase mine on mine.listing_id = l.id and mine.buyer_id = auth.uid()
    cross join lateral (
      select round(avg(r.stars), 1) as rating, count(*) as rating_count
      from equra_private.content_purchase p join equra_private.content_rating r on r.purchase_id = p.id
      where p.listing_id = l.id
    ) ratings
    where not library or mine.id is not null
    order by case when sort_by = 'price' then l.price end,
      case when sort_by = 'rating' then ratings.rating end desc nulls last, l.published_at desc, l.id
    limit 100
  ) o;
$$;

revoke all on function public.publish_content(text,text,text,text,bigint), public.buy_content(uuid),
  public.rate_content(uuid,integer), public.content_market(text,boolean) from public, anon;
grant execute on function public.publish_content(text,text,text,text,bigint), public.buy_content(uuid),
  public.rate_content(uuid,integer) to authenticated;
grant execute on function public.content_market(text,boolean) to anon, authenticated;

create or replace function public.my_test_wallet() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'purchased', coalesce(sum(remaining) filter (where bucket = 'purchased'), 0)::text,
        'earned', coalesce(sum(remaining) filter (where bucket = 'earned'), 0)::text,
        'promo', coalesce(sum(remaining) filter (where bucket = 'promo'), 0)::text,
        'withdrawable', coalesce(sum(remaining) filter (where withdrawable_at <= now()), 0)::text
      )
      from equra_private.test_credit_remaining where user_id = auth.uid()
    ),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sequence', recent.event_key, 'bucket', recent.bucket,
        'amount', recent.amount::text, 'occurred_at', recent.occurred_at
      ) order by recent.occurred_at desc, recent.event_key)
      from (
        select * from (
          select 'credit:' || sequence as event_key, bucket, amount, occurred_at
          from equra_private.test_credit_event where user_id = auth.uid()
          union all
          select b.id::text || ':' || c.sequence, c.bucket, -a.units, a.held_at
          from equra_private.lesson_allocation a
          join equra_private.test_credit_event c on c.user_id = a.user_id and c.sequence = a.lot_sequence
          join equra_private.lesson_booking b on b.id = a.booking_id
          where a.user_id = auth.uid() and b.phase <> 'cancelled'
          union all
          select 'content:' || p.id::text || ':' || c.sequence, c.bucket, -a.units, p.purchased_at
          from equra_private.content_allocation a
          join equra_private.test_credit_event c on c.user_id = a.user_id and c.sequence = a.lot_sequence
          join equra_private.content_purchase p on p.id = a.purchase_id
          where a.user_id = auth.uid()
        ) events order by occurred_at desc, event_key limit 20
      ) recent
    ), '[]'::jsonb)
  );
$$;

commit;
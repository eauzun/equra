begin;

-- Closed-beta bookings and immutable allocations against the original test credit lots.
create table equra_private.lesson_offer (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references auth.users(id),
  title text not null check (char_length(btrim(title)) between 3 and 100),
  price bigint not null check (price between 100 and 10000000),
  duration_minutes integer not null check (duration_minutes between 15 and 180),
  created_at timestamptz not null default now()
);

create table equra_private.lesson_booking (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references equra_private.lesson_offer(id),
  student_id uuid not null references auth.users(id),
  tutor_id uuid not null references auth.users(id),
  scope text not null check (char_length(btrim(scope)) between 3 and 1000),
  starts_at timestamptz not null,
  price bigint not null check (price > 0),
  duration_minutes integer not null,
  student_confirmed boolean not null default false,
  tutor_confirmed boolean not null default false,
  settled_at timestamptz,
  phase text not null default 'brief' check (phase in ('brief','reserved','settled','cancelled')),
  check (student_id <> tutor_id)
);

create table equra_private.lesson_message (
  id bigint generated always as identity primary key,
  booking_id uuid not null references equra_private.lesson_booking(id),
  author_id uuid not null references auth.users(id),
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  sent_at timestamptz not null default now()
);

create table equra_private.lesson_allocation (
  booking_id uuid not null references equra_private.lesson_booking(id),
  user_id uuid not null,
  lot_sequence bigint not null,
  units bigint not null check (units > 0),
  held_at timestamptz not null default clock_timestamp(),
  primary key (booking_id, user_id, lot_sequence),
  foreign key (user_id, lot_sequence)
    references equra_private.test_credit_event(user_id, sequence)
);

-- Cancellation releases the original lot. The lot keeps its original unlock date.
create view equra_private.test_credit_remaining as
select c.*, c.amount::numeric - coalesce((
  select sum(a.units) from equra_private.lesson_allocation a
  join equra_private.lesson_booking b on b.id = a.booking_id and b.phase <> 'cancelled'
  where a.user_id = c.user_id and a.lot_sequence = c.sequence
), 0) remaining
from equra_private.test_credit_event c;

alter table equra_private.lesson_offer enable row level security;
alter table equra_private.lesson_booking enable row level security;
alter table equra_private.lesson_message enable row level security;
alter table equra_private.lesson_allocation enable row level security;

create function public.test_lesson_offers() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(o) order by o.created_at desc), '[]'::jsonb)
  from (select * from equra_private.lesson_offer order by created_at desc limit 100) o;
$$;

create function public.create_test_lesson_offer(title text, price_units bigint, minutes integer) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare offer uuid;
begin
  insert into equra_private.lesson_offer(tutor_id, title, price, duration_minutes)
  values (auth.uid(), btrim(title), price_units, minutes) returning id into offer;
  return offer;
end;
$$;

create function public.request_test_lesson(offer uuid, brief text, lesson_start timestamptz) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare o equra_private.lesson_offer; booking uuid; actor uuid := auth.uid();
begin
  select * into strict o from equra_private.lesson_offer where id = offer;
  if actor is null or actor = o.tutor_id or lesson_start <= now() then raise exception 'invalid lesson request'; end if;
  insert into equra_private.lesson_booking(offer_id, student_id, tutor_id, scope, starts_at, price, duration_minutes)
  values (o.id, actor, o.tutor_id, btrim(brief), lesson_start, o.price, o.duration_minutes)
  returning id into booking;
  return booking;
end;
$$;

create function equra_private.own_booking(booking uuid) returns equra_private.lesson_booking
language plpgsql set search_path = ''
as $$
declare b equra_private.lesson_booking;
begin
  select * into b from equra_private.lesson_booking
  where id = booking and auth.uid() in (student_id, tutor_id) for update;
  if not found then raise exception 'booking unavailable'; end if;
  return b;
end;
$$;
revoke all on function equra_private.own_booking(uuid) from public;

create function public.my_test_lessons() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(b) || jsonb_build_object(
    'title', o.title,
    'messages', coalesce((
      select jsonb_agg(to_jsonb(m) order by m.id)
      from (select * from equra_private.lesson_message where booking_id = b.id order by id desc limit 60) m
    ), '[]'::jsonb)
  ) order by b.starts_at), '[]'::jsonb)
  from (
    select * from equra_private.lesson_booking
    where auth.uid() in (student_id, tutor_id) order by starts_at desc limit 50
  ) b join equra_private.lesson_offer o on o.id = b.offer_id;
$$;

create function public.post_test_lesson_message(booking uuid, message text) returns void
language plpgsql security definer set search_path = ''
as $$
declare b equra_private.lesson_booking;
begin
  b := equra_private.own_booking(booking);
  if b.phase <> 'brief' then raise exception 'brief closed'; end if;
  insert into equra_private.lesson_message(booking_id, author_id, body)
  values (booking, auth.uid(), btrim(message));
end;
$$;

create function public.update_test_lesson_brief(booking uuid, brief text, lesson_start timestamptz) returns void
language plpgsql security definer set search_path = ''
as $$
declare b equra_private.lesson_booking;
begin
  b := equra_private.own_booking(booking);
  if b.phase <> 'brief' or lesson_start <= now() then raise exception 'brief cannot be edited'; end if;
  update equra_private.lesson_booking set scope = btrim(brief), starts_at = lesson_start,
    student_confirmed = false, tutor_confirmed = false where id = booking;
end;
$$;

create function public.confirm_test_lesson(booking uuid, expected_scope text, expected_start timestamptz) returns void
language plpgsql security definer set search_path = ''
as $$
declare b equra_private.lesson_booking; needed bigint; take bigint; lot record;
begin
  b := equra_private.own_booking(booking);
  if b.phase = 'reserved' then return; end if;
  if b.phase <> 'brief' or b.starts_at <= now()
    or b.scope is distinct from expected_scope or b.starts_at is distinct from expected_start then
    raise exception 'brief unavailable or changed';
  end if;
  update equra_private.lesson_booking set
    student_confirmed = student_confirmed or auth.uid() = student_id,
    tutor_confirmed = tutor_confirmed or auth.uid() = tutor_id
  where id = booking returning * into b;
  if not (b.student_confirmed and b.tutor_confirmed) then return; end if;

  perform 1 from equra_private.wallet where user_id = b.student_id for update;
  if not found then raise exception 'insufficient test EQ'; end if;
  needed := b.price;
  for lot in
    select sequence, remaining from equra_private.test_credit_remaining
    where user_id = b.student_id and remaining > 0
    order by case bucket when 'promo' then 1 when 'purchased' then 2 else 3 end, sequence
  loop
    take := least(needed, lot.remaining)::bigint;
    insert into equra_private.lesson_allocation(booking_id, user_id, lot_sequence, units)
    values (booking, b.student_id, lot.sequence, take);
    needed := needed - take;
    exit when needed = 0;
  end loop;
  if needed <> 0 then raise exception 'insufficient test EQ'; end if;
  update equra_private.lesson_booking set phase = 'reserved' where id = booking;
end;
$$;

create function public.complete_test_lesson(booking uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare b equra_private.lesson_booking;
begin
  b := equra_private.own_booking(booking);
  if auth.uid() <> b.student_id then raise exception 'only the student can release credits'; end if;
  if b.phase = 'settled' then return; end if;
  if b.phase <> 'reserved' or now() < b.starts_at + make_interval(mins => b.duration_minutes) then
    raise exception 'lesson cannot be released yet';
  end if;
  perform equra_private.append_test_credit(b.tutor_id, b.id, 'earned', b.price);
  update equra_private.lesson_booking set phase = 'settled', settled_at = clock_timestamp() where id = booking;
end;
$$;

-- Beta supports full cancellation through the tutor, and either party before escrow.
create function public.cancel_test_lesson(booking uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare b equra_private.lesson_booking;
begin
  b := equra_private.own_booking(booking);
  if b.phase = 'cancelled' then return; end if;
  if b.phase <> 'brief' and (b.phase <> 'reserved' or auth.uid() <> b.tutor_id) then
    raise exception 'lesson cannot be cancelled';
  end if;
  if b.phase = 'reserved' then
    perform 1 from equra_private.wallet where user_id = b.student_id for update;
  end if;
  update equra_private.lesson_booking set phase = 'cancelled' where id = booking;
end;
$$;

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
        ) events order by occurred_at desc, event_key limit 20
      ) recent
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.test_lesson_offers(), public.create_test_lesson_offer(text,bigint,integer),
  public.request_test_lesson(uuid,text,timestamptz), public.my_test_lessons(),
  public.post_test_lesson_message(uuid,text), public.update_test_lesson_brief(uuid,text,timestamptz),
  public.confirm_test_lesson(uuid,text,timestamptz), public.complete_test_lesson(uuid),
  public.cancel_test_lesson(uuid) from public, anon;
grant execute on function public.test_lesson_offers(), public.create_test_lesson_offer(text,bigint,integer),
  public.request_test_lesson(uuid,text,timestamptz), public.my_test_lessons(),
  public.post_test_lesson_message(uuid,text), public.update_test_lesson_brief(uuid,text,timestamptz),
  public.confirm_test_lesson(uuid,text,timestamptz), public.complete_test_lesson(uuid),
  public.cancel_test_lesson(uuid) to authenticated;
commit;

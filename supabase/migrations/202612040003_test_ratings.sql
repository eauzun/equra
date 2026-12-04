begin;

create table equra_private.lesson_rating (
  booking_id uuid not null references equra_private.lesson_booking(id),
  reviewer_id uuid not null references auth.users(id),
  stars integer not null check (stars between 1 and 5),
  submitted_at timestamptz not null default now(),
  primary key (booking_id, reviewer_id)
);
alter table equra_private.lesson_rating enable row level security;

create function public.rate_test_lesson(booking uuid, stars integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare b equra_private.lesson_booking;
begin
  b := equra_private.own_booking(booking);
  if b.phase <> 'settled' then raise exception 'lesson not completed'; end if;
  if clock_timestamp() >= b.settled_at + interval '168 hours' then raise exception 'rating period closed'; end if;
  insert into equra_private.lesson_rating(booking_id, reviewer_id, stars)
  values (booking, auth.uid(), stars);
end;
$$;

create function public.my_test_lesson_ratings() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_object_agg(b.id, jsonb_build_object(
    'own', (select stars from equra_private.lesson_rating where booking_id = b.id and reviewer_id = auth.uid()),
    'other', case when submitted.total = 2 or b.settled_at + interval '168 hours' <= now() then
      (select stars from equra_private.lesson_rating where booking_id = b.id and reviewer_id <> auth.uid())
    end,
    'closed', b.settled_at + interval '168 hours' <= now()
  )), '{}'::jsonb)
  from (
    select id, settled_at from equra_private.lesson_booking
    where phase = 'settled' and auth.uid() in (student_id, tutor_id)
    order by starts_at desc limit 50
  ) b
  cross join lateral (select count(*) total from equra_private.lesson_rating where booking_id = b.id) submitted;
$$;

revoke all on function public.rate_test_lesson(uuid,integer), public.my_test_lesson_ratings() from public, anon;
grant execute on function public.rate_test_lesson(uuid,integer), public.my_test_lesson_ratings() to authenticated;
commit;

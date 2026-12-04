begin;

create schema if not exists equra_private;
revoke all on schema equra_private from public;
grant usage on schema equra_private to service_role;

create type equra_private.balance_bucket as enum ('purchased', 'earned', 'promo');

create table equra_private.wallet (
  user_id uuid primary key references auth.users(id)
);

create table equra_private.test_credit_event (
  user_id uuid not null references equra_private.wallet(user_id),
  sequence bigint not null check (sequence > 0),
  request_id uuid not null unique,
  bucket equra_private.balance_bucket not null,
  amount bigint not null check (amount > 0),
  occurred_at timestamptz not null,
  withdrawable_at timestamptz,
  previous_hash bytea not null check (octet_length(previous_hash) = 32),
  entry_hash bytea not null check (octet_length(entry_hash) = 32),
  primary key (user_id, sequence),
  check (
    (bucket = 'earned' and withdrawable_at = occurred_at + interval '168 hours' and withdrawable_at is not null)
    or (bucket <> 'earned' and withdrawable_at is null)
  )
);

alter table equra_private.wallet enable row level security;
alter table equra_private.test_credit_event enable row level security;
revoke all on equra_private.wallet, equra_private.test_credit_event from public, anon, authenticated, service_role;

create function equra_private.block_event_mutation() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'test credit events are append-only';
end;
$$;

create trigger prevent_event_mutation
before update or delete or truncate on equra_private.test_credit_event
for each statement execute function equra_private.block_event_mutation();

create function equra_private.append_test_credit(
  account_id uuid,
  operation_id uuid,
  credit_bucket equra_private.balance_bucket,
  credit_units bigint
) returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  existing equra_private.test_credit_event;
  next_sequence bigint;
  prior_hash bytea;
  event_time timestamptz;
  unlock_time timestamptz;
  payload bytea;
begin
  if account_id is null or operation_id is null or credit_bucket is null
    or credit_units is null or credit_units <= 0 then
    raise exception 'invalid test credit';
  end if;

  -- Serialize identical requests, then serialize writes to this wallet.
  perform pg_advisory_xact_lock(hashtextextended(operation_id::text, 0));
  select * into existing from equra_private.test_credit_event where request_id = operation_id;
  if found then
    if existing.user_id <> account_id or existing.bucket <> credit_bucket or existing.amount <> credit_units then
      raise exception 'operation ID already used with different input';
    end if;
    return existing.sequence;
  end if;

  insert into equra_private.wallet(user_id) values (account_id) on conflict do nothing;
  perform 1 from equra_private.wallet where user_id = account_id for update;
  select sequence + 1, entry_hash into next_sequence, prior_hash
  from equra_private.test_credit_event where user_id = account_id order by sequence desc limit 1;
  next_sequence := coalesce(next_sequence, 1);
  prior_hash := coalesce(prior_hash, decode(repeat('00', 32), 'hex'));
  event_time := clock_timestamp();
  if credit_bucket = 'earned' then
    unlock_time := event_time + interval '168 hours';
  end if;

  -- Beta-only SHA-256 chain. Explicit versioning allows a separate production ledger.
  payload := convert_to(
    concat_ws('|', 'equra-test-credit-v1', account_id, next_sequence, operation_id,
      credit_bucket, credit_units, extract(epoch from event_time),
      coalesce(extract(epoch from unlock_time)::text, '-')),
    'UTF8'
  );
  insert into equra_private.test_credit_event values
    (account_id, next_sequence, operation_id, credit_bucket, credit_units, event_time,
      unlock_time, prior_hash, sha256(prior_hash || payload));
  return next_sequence;
end;
$$;

revoke all on function equra_private.append_test_credit(uuid, uuid, equra_private.balance_bucket, bigint) from public, anon, authenticated;
grant execute on function equra_private.append_test_credit(uuid, uuid, equra_private.balance_bucket, bigint) to service_role;

create function public.my_test_wallet() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'purchased', coalesce(sum(amount) filter (where bucket = 'purchased'), 0)::text,
        'earned', coalesce(sum(amount) filter (where bucket = 'earned'), 0)::text,
        'promo', coalesce(sum(amount) filter (where bucket = 'promo'), 0)::text,
        'withdrawable', coalesce(sum(amount) filter (where withdrawable_at <= now()), 0)::text
      )
      from equra_private.test_credit_event where user_id = auth.uid()
    ),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sequence', recent.sequence::text, 'bucket', recent.bucket,
        'amount', recent.amount::text, 'occurred_at', recent.occurred_at
      ) order by recent.sequence desc)
      from (
        select sequence, bucket, amount, occurred_at
        from equra_private.test_credit_event
        where user_id = auth.uid() order by sequence desc limit 20
      ) recent
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.my_test_wallet() from public, anon;
grant execute on function public.my_test_wallet() to authenticated;
commit;

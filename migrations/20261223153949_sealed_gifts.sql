-- Sealed gifts.
--
-- Someone stitches a voice they have not heard yet. The maker's browser cuts the
-- chart into strips and encrypts each one. This database keeps the locked strips
-- and hands them out in order, one at a time. The key travels in the part of the
-- link after '#', which browsers never send to a server. So:
--   the database has the strips but not the key,
--   the link has the key but not the strips.
--
-- There are no accounts. Holding a link is the only permission there is, so the
-- tables are closed to everyone (row level security on, no policies, no grants)
-- and the functions below are the only door. Each one checks the token it is
-- given and returns only what that token may see. Tokens are 128 random bits made
-- in the browser, and only their SHA-256 is stored.

create table public.gifts (
  id           bigint generated always as identity primary key,
  open_hash    bytea not null unique check (octet_length(open_hash) = 32),
  maker_hash   bytea not null unique check (octet_length(maker_hash) = 32),
  label        text not null check (octet_length(label) <= 800),
  strips       smallint not null check (strips between 2 and 16),
  opened       smallint not null default 0,
  created_at   timestamptz not null default now(),
  first_opened timestamptz,
  last_opened  timestamptz,
  check (opened between 0 and strips)
);
create index gifts_created_idx on public.gifts (created_at);
create index gifts_last_opened_idx on public.gifts (last_opened);

create table public.gift_strips (
  gift_id bigint not null references public.gifts (id) on delete cascade,
  n       smallint not null check (n between 1 and 16),
  locked  text not null check (octet_length(locked) between 40 and 500),
  primary key (gift_id, n)
);

alter table public.gifts enable row level security;
alter table public.gift_strips enable row level security;
revoke all on public.gifts, public.gift_strips from anon, authenticated;

-- One place that turns a token into the hash we store. Not served by the Data API.
create schema if not exists private;
create function private.token_hash(p_token text) returns bytea
  language sql immutable strict set search_path = ''
  as $$ select pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')) $$;

-- Leave a gift. p_strips is a JSON array of locked strips, in order.
create function public.leave_gift(p_open text, p_maker text, p_label text, p_strips jsonb)
  returns void
  language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_id bigint;
  v_n  int;
begin
  if p_open is null or p_open !~ '^[A-Za-z0-9_-]{22}$'
     or p_maker is null or p_maker !~ '^[A-Za-z0-9_-]{22}$' or p_open = p_maker then
    raise exception 'bad_token' using errcode = '22023';
  end if;
  if p_label is null or p_strips is null or jsonb_typeof(p_strips) <> 'array' then
    raise exception 'bad_gift' using errcode = '22023';
  end if;
  v_n := jsonb_array_length(p_strips);
  if v_n not between 2 and 16
     or exists (select 1 from jsonb_array_elements(p_strips) s where jsonb_typeof(s) <> 'string') then
    raise exception 'bad_gift' using errcode = '22023';
  end if;

  -- No scheduled jobs here, so each new gift sweeps out the forgotten ones.
  delete from public.gifts where id in (
    select g.id from public.gifts g
    where coalesce(g.last_opened, g.created_at) < now() - interval '2 years'
    limit 50);

  -- A ceiling on the whole site, so nobody can fill the free database in an afternoon.
  if (select count(*) from public.gifts where created_at > now() - interval '1 hour') >= 400 then
    raise exception 'too_many_gifts' using errcode = '53400';
  end if;
  -- And a stop well short of the plan's 1 GB, which would pause the whole backend.
  if pg_catalog.pg_total_relation_size('public.gift_strips'::regclass) > 600 * 1024 * 1024 then
    raise exception 'too_many_gifts' using errcode = '53400';
  end if;

  insert into public.gifts (open_hash, maker_hash, label, strips)
    values (private.token_hash(p_open), private.token_hash(p_maker), p_label, v_n)
    returning id into v_id;
  insert into public.gift_strips (gift_id, n, locked)
    select v_id, s.n, s.locked
    from jsonb_array_elements_text(p_strips) with ordinality as s (locked, n);
end $$;

-- What the stitcher's link shows: the label, and every strip opened so far.
create function public.see_gift(p_open text)
  returns table (label text, strips smallint, opened smallint, locked text[])
  language sql stable security definer set search_path = ''
as $$
  select g.label, g.strips, g.opened,
         coalesce((select array_agg(s.locked order by s.n)
                   from public.gift_strips s
                   where s.gift_id = g.id and s.n <= g.opened), '{}')
  from public.gifts g
  where g.open_hash = private.token_hash(p_open)
$$;

-- Take strip p_n. Only the next one can be taken. Asking again for one that is
-- already open is harmless, so a dropped connection never costs a strip.
create function public.take_strip(p_open text, p_n int)
  returns text
  language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_id bigint;
begin
  update public.gifts
    set opened = p_n,
        last_opened = now(),
        first_opened = coalesce(first_opened, now())
    where open_hash = private.token_hash(p_open) and opened = p_n - 1 and p_n <= strips
    returning id into v_id;
  if v_id is null then
    select g.id into v_id from public.gifts g
      where g.open_hash = private.token_hash(p_open) and p_n between 1 and g.opened;
  end if;
  if v_id is null then
    return null;
  end if;
  return (select s.locked from public.gift_strips s where s.gift_id = v_id and s.n = p_n);
end $$;

-- What the maker's link shows: how far along it is. Never the strips.
create function public.watch_gift(p_maker text)
  returns table (strips smallint, opened smallint, created_at timestamptz, first_opened timestamptz, last_opened timestamptz)
  language sql stable security definer set search_path = ''
as $$
  select g.strips, g.opened, g.created_at, g.first_opened, g.last_opened
  from public.gifts g
  where g.maker_hash = private.token_hash(p_maker)
$$;

-- The maker can take a gift back. Returns whether there was one.
create function public.withdraw_gift(p_maker text)
  returns boolean
  language sql volatile security definer set search_path = ''
as $$
  with gone as (
    delete from public.gifts where maker_hash = private.token_hash(p_maker) returning 1
  )
  select exists (select 1 from gone)
$$;

revoke execute on function
  public.leave_gift(text, text, text, jsonb),
  public.see_gift(text),
  public.take_strip(text, int),
  public.watch_gift(text),
  public.withdraw_gift(text)
from public, anon, authenticated;
grant execute on function
  public.leave_gift(text, text, text, jsonb),
  public.see_gift(text),
  public.take_strip(text, int),
  public.watch_gift(text),
  public.withdraw_gift(text)
to anon;

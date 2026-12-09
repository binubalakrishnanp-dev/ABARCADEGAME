-- Run this entire script in Supabase Dashboard -> SQL Editor -> New query.
-- Public profile fields only. Never store passwords here; Supabase Auth handles them.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9_]{3,20}$'),
  coins integer not null default 0 check (coins >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now(),
  constraint no_self_friend check (requester_id <> addressee_id),
  constraint one_request_pair unique(requester_id, addressee_id)
);

create or replace function public.create_profile_for_user()
returns trigger language plpgsql security definer set search_path = public
as $$
declare chosen_username text;
begin
  chosen_username := lower(coalesce(new.raw_user_meta_data->>'username',''));
  if chosen_username !~ '^[a-z0-9_]{3,20}$' then
    chosen_username := 'player_' || substr(replace(new.id::text,'-',''),1,8);
  end if;
  insert into public.profiles(id, username) values(new.id, chosen_username)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
after insert on auth.users
for each row execute procedure public.create_profile_for_user();

alter table public.profiles enable row level security;
alter table public.friendships enable row level security;

drop policy if exists "Profiles can be searched by signed-in users" on public.profiles;
create policy "Profiles can be searched by signed-in users" on public.profiles
for select to authenticated using (true);

drop policy if exists "Players can view their friendship rows" on public.friendships;
create policy "Players can view their friendship rows" on public.friendships
for select to authenticated using (auth.uid() = requester_id or auth.uid() = addressee_id);

drop policy if exists "Players can send friend requests" on public.friendships;
create policy "Players can send friend requests" on public.friendships
for insert to authenticated with check (auth.uid() = requester_id and status = 'pending');

drop policy if exists "Recipients can respond to requests" on public.friendships;
create policy "Recipients can respond to requests" on public.friendships
for update to authenticated
using (auth.uid() = addressee_id and status = 'pending')
with check (auth.uid() = addressee_id and status in ('accepted','declined'));

-- Secure, capped coin rewards. A user can claim at most 200 coins per UTC day.
create table if not exists public.coin_claims (
  user_id uuid not null references public.profiles(id) on delete cascade,
  claim_day date not null default (now() at time zone 'utc')::date,
  amount integer not null,
  primary key(user_id, claim_day)
);
alter table public.coin_claims enable row level security;
revoke all on public.coin_claims from anon, authenticated;

create or replace function public.claim_arcade_coins(requested_amount integer)
returns integer language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid(); today_utc date := (now() at time zone 'utc')::date; already integer; allowed integer; new_total integer;
begin
  if uid is null then raise exception 'Please log in first.'; end if;
  if requested_amount < 1 or requested_amount > 5 then raise exception 'Invalid reward amount.'; end if;
  insert into public.coin_claims(user_id,claim_day,amount) values(uid,today_utc,0)
    on conflict(user_id,claim_day) do nothing;
  select amount into already from public.coin_claims where user_id=uid and claim_day=today_utc for update;
  allowed := least(requested_amount, greatest(0,200-already));
  update public.coin_claims set amount=amount+allowed where user_id=uid and claim_day=today_utc;
  update public.profiles set coins=coins+allowed where id=uid returning coins into new_total;
  return new_total;
end;
$$;
revoke all on function public.claim_arcade_coins(integer) from public, anon;
grant execute on function public.claim_arcade_coins(integer) to authenticated;

grant select on public.profiles to authenticated;
grant select, insert, update on public.friendships to authenticated;

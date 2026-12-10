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


-- AB EXCHANGE upgrade: run this section once in Supabase SQL Editor.
alter table public.profiles
  add column if not exists equipped_avatar text,
  add column if not exists equipped_theme text,
  add column if not exists equipped_badge text;

create table if not exists public.player_inventory (
  user_id uuid not null references public.profiles(id) on delete cascade,
  item_id text not null,
  purchased_at timestamptz not null default now(),
  primary key(user_id,item_id)
);
alter table public.player_inventory enable row level security;
drop policy if exists "Players can view their own inventory" on public.player_inventory;
create policy "Players can view their own inventory" on public.player_inventory
for select to authenticated using (auth.uid()=user_id);
revoke all on public.player_inventory from anon, authenticated;
grant select on public.player_inventory to authenticated;

create or replace function public.purchase_exchange_item(requested_item text)
returns integer language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid(); item_price integer;
begin
  if uid is null then raise exception 'Please log in first.'; end if;
  item_price := case requested_item
    when 'avatar_comet' then 40
    when 'avatar_ghost' then 60
    when 'avatar_dragon' then 100
    when 'theme_neon' then 80
    when 'theme_sunset' then 100
    when 'theme_ice' then 120
    when 'badge_pro' then 75
    when 'badge_champion' then 125
    when 'badge_vip' then 180
    else null end;
  if item_price is null then raise exception 'Unknown shop item.'; end if;
  if exists(select 1 from public.player_inventory where user_id=uid and item_id=requested_item) then
    raise exception 'You already own this item.';
  end if;
  update public.profiles set coins=coins-item_price
    where id=uid and coins>=item_price;
  if not found then raise exception 'Not enough AB Coins.'; end if;
  insert into public.player_inventory(user_id,item_id) values(uid,requested_item);
  return (select coins from public.profiles where id=uid);
end;
$$;
revoke all on function public.purchase_exchange_item(text) from public, anon;
grant execute on function public.purchase_exchange_item(text) to authenticated;

create or replace function public.equip_exchange_item(requested_item text)
returns public.profiles language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid(); item_type text;
begin
  if uid is null then raise exception 'Please log in first.'; end if;
  item_type := case
    when requested_item in ('avatar_comet','avatar_ghost','avatar_dragon') then 'avatar'
    when requested_item in ('theme_neon','theme_sunset','theme_ice') then 'theme'
    when requested_item in ('badge_pro','badge_champion','badge_vip') then 'badge'
    else null end;
  if item_type is null then raise exception 'Unknown shop item.'; end if;
  if not exists(select 1 from public.player_inventory where user_id=uid and item_id=requested_item) then
    raise exception 'You must own this item before equipping it.';
  end if;
  if item_type='avatar' then update public.profiles set equipped_avatar=requested_item where id=uid; end if;
  if item_type='theme' then update public.profiles set equipped_theme=requested_item where id=uid; end if;
  if item_type='badge' then update public.profiles set equipped_badge=requested_item where id=uid; end if;
  return (select p from public.profiles p where id=uid);
end;
$$;
revoke all on function public.equip_exchange_item(text) from public, anon;
grant execute on function public.equip_exchange_item(text) to authenticated;

-- AB ARCADE PLAYER PROGRESSION upgrade. Run this migration after the existing SQL.
alter table public.profiles
  add column if not exists xp integer not null default 0 check (xp >= 0),
  add column if not exists games_played integer not null default 0 check (games_played >= 0),
  add column if not exists wins integer not null default 0 check (wins >= 0);

create table if not exists public.player_game_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  game_code text not null check (game_code in ('reaction','clicker','ttt')),
  did_win boolean not null default false,
  xp_awarded integer not null,
  created_at timestamptz not null default now()
);
create index if not exists player_game_events_user_day_idx
  on public.player_game_events(user_id, created_at desc);
alter table public.player_game_events enable row level security;
revoke all on public.player_game_events from anon, authenticated;

create table if not exists public.player_achievements (
  user_id uuid not null references public.profiles(id) on delete cascade,
  achievement_id text not null check (achievement_id in ('first_game','five_games','first_win','ten_wins','level_5')),
  unlocked_at timestamptz not null default now(),
  primary key(user_id, achievement_id)
);
alter table public.player_achievements enable row level security;
drop policy if exists "Players can view their own achievements" on public.player_achievements;
create policy "Players can view their own achievements" on public.player_achievements
for select to authenticated using (auth.uid() = user_id);
revoke all on public.player_achievements from anon, authenticated;
grant select on public.player_achievements to authenticated;

create or replace function public.record_game_result(game_code text, did_win boolean default false)
returns public.profiles
language plpgsql security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  recent_event timestamptz;
  daily_xp integer;
  reward integer;
  result_profile public.profiles;
begin
  if uid is null then raise exception 'Please log in first.'; end if;
  if game_code not in ('reaction','clicker','ttt') then raise exception 'Unknown game.'; end if;

  select max(created_at) into recent_event
  from public.player_game_events where user_id=uid;
  if recent_event is not null and recent_event > now() - interval '5 seconds' then
    raise exception 'Please wait a moment before recording another game.';
  end if;

  select coalesce(sum(xp_awarded),0) into daily_xp
  from public.player_game_events
  where user_id=uid and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  reward := case when did_win then 20 else 8 end;
  reward := least(reward, greatest(0, 500-daily_xp));

  insert into public.player_game_events(user_id,game_code,did_win,xp_awarded)
  values(uid,game_code,did_win,reward);
  update public.profiles set
    xp=xp+reward,
    games_played=games_played+1,
    wins=wins+case when did_win then 1 else 0 end
  where id=uid returning * into result_profile;

  insert into public.player_achievements(user_id,achievement_id)
  select uid, achievement_id from (values
    ('first_game', result_profile.games_played >= 1),
    ('five_games', result_profile.games_played >= 5),
    ('first_win', result_profile.wins >= 1),
    ('ten_wins', result_profile.wins >= 10),
    ('level_5', result_profile.xp >= 1600)
  ) as achievements(achievement_id, qualified)
  where qualified on conflict(user_id,achievement_id) do nothing;

  return result_profile;
end;
$$;
revoke all on function public.record_game_result(text,boolean) from public, anon;
grant execute on function public.record_game_result(text,boolean) to authenticated;


-- AB ARCADE AI GAMES + NEWS + FRIEND REQUEST POPUP compatibility migration
-- News posts are currently curated in the website so no extra table is required.
-- Update the accepted game codes for the new single-player AI titles.
alter table public.player_game_events drop constraint if exists player_game_events_game_code_check;
alter table public.player_game_events add constraint player_game_events_game_code_check
  check (game_code in ('ttt','memory','math','reaction','clicker'));
create or replace function public.record_game_result(game_code text, did_win boolean default false)
returns public.profiles
language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid(); recent_event timestamptz; daily_xp integer; reward integer; result_profile public.profiles;
begin
  if uid is null then raise exception 'Please log in first.'; end if;
  if game_code not in ('ttt','memory','math') then raise exception 'Unknown game.'; end if;
  select max(created_at) into recent_event from public.player_game_events where user_id=uid;
  if recent_event is not null and recent_event > now() - interval '5 seconds' then raise exception 'Please wait a moment before recording another game.'; end if;
  select coalesce(sum(xp_awarded),0) into daily_xp from public.player_game_events where user_id=uid and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  reward := case when did_win then 20 else 8 end; reward := least(reward,greatest(0,500-daily_xp));
  insert into public.player_game_events(user_id,game_code,did_win,xp_awarded) values(uid,game_code,did_win,reward);
  update public.profiles set xp=xp+reward,games_played=games_played+1,wins=wins+case when did_win then 1 else 0 end where id=uid returning * into result_profile;
  insert into public.player_achievements(user_id,achievement_id)
  select uid,achievement_id from (values ('first_game',result_profile.games_played>=1),('five_games',result_profile.games_played>=5),('first_win',result_profile.wins>=1),('ten_wins',result_profile.wins>=10),('level_5',result_profile.xp>=1600)) as a(achievement_id,qualified) where qualified on conflict(user_id,achievement_id) do nothing;
  return result_profile;
end;
$$;
revoke all on function public.record_game_result(text,boolean) from public, anon;
grant execute on function public.record_game_result(text,boolean) to authenticated;


-- AB ARCADE GAME REWARDS FIX (run once after the existing migrations).
-- Supports the three canvas games and awards coins + XP atomically on every finished round.
alter table public.player_game_events drop constraint if exists player_game_events_game_code_check;
alter table public.player_game_events add constraint player_game_events_game_code_check
  check (game_code in ('neon','drift','blob','ttt','memory','math','reaction','clicker'));

create or replace function public.finish_arcade_round(game_code text, did_win boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  recent_event timestamptz;
  daily_xp integer;
  xp_reward integer;
  today_utc date := (now() at time zone 'utc')::date;
  claimed_today integer;
  coin_reward integer;
  result_profile public.profiles;
begin
  if uid is null then raise exception 'Please log in first.'; end if;
  if game_code not in ('neon','drift','blob') then raise exception 'Unknown arcade game.'; end if;

  -- Prevent duplicate or automated rapid-fire round claims.
  select max(created_at) into recent_event
  from public.player_game_events where user_id=uid;
  if recent_event is not null and recent_event > now() - interval '5 seconds' then
    raise exception 'Please wait a few seconds before claiming another round reward.';
  end if;

  select coalesce(sum(xp_awarded),0) into daily_xp
  from public.player_game_events
  where user_id=uid
    and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  xp_reward := case when did_win then 20 else 8 end;
  xp_reward := least(xp_reward,greatest(0,500-daily_xp));

  -- Coins are granted for completing a round, win or loss, within the existing 200/day cap.
  insert into public.coin_claims(user_id,claim_day,amount) values(uid,today_utc,0)
    on conflict(user_id,claim_day) do nothing;
  select amount into claimed_today from public.coin_claims
    where user_id=uid and claim_day=today_utc for update;
  coin_reward := least(5,greatest(0,200-claimed_today));
  update public.coin_claims set amount=amount+coin_reward
    where user_id=uid and claim_day=today_utc;

  insert into public.player_game_events(user_id,game_code,did_win,xp_awarded)
    values(uid,game_code,did_win,xp_reward);
  update public.profiles set
    coins=coins+coin_reward,
    xp=xp+xp_reward,
    games_played=games_played+1,
    wins=wins+case when did_win then 1 else 0 end
    where id=uid returning * into result_profile;

  insert into public.player_achievements(user_id,achievement_id)
  select uid,achievement_id from (values
    ('first_game',result_profile.games_played>=1),
    ('five_games',result_profile.games_played>=5),
    ('first_win',result_profile.wins>=1),
    ('ten_wins',result_profile.wins>=10),
    ('level_5',result_profile.xp>=1600)
  ) as a(achievement_id,qualified) where qualified
  on conflict(user_id,achievement_id) do nothing;

  return jsonb_build_object(
    'coins_awarded',coin_reward,
    'xp_awarded',xp_reward,
    'coins_total',result_profile.coins,
    'xp_total',result_profile.xp,
    'games_played',result_profile.games_played,
    'wins',result_profile.wins
  );
end;
$$;
revoke all on function public.finish_arcade_round(text,boolean) from public, anon;
grant execute on function public.finish_arcade_round(text,boolean) to authenticated;

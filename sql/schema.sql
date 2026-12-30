-- Titanium Body schema (Supabase / Postgres). All tables prefixed tb_.
-- Run once in the Supabase SQL editor. Safe to re-run.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- profiles
create table if not exists tb_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  sex text not null default 'm' check (sex in ('m','f')),
  active_build uuid,
  active_recipe uuid,
  rest_days int[] not null default '{}',
  settings jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- custom exercises (built-in library ships with the app)
create table if not exists tb_exercises (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  image_url text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- recipes (shared with anyone)
create table if not exists tb_recipes (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  descr text not null default '',
  mode text not null default 'custom' check (mode in ('custom','uniform')),
  steps jsonb not null default '[]',
  uniform jsonb not null default '{}',
  loops int not null default 1 check (loops between 1 and 50),
  source_id uuid,
  is_public boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tb_recipes_public on tb_recipes (is_public, updated_at desc);

-- ---------------------------------------------------------------- builds (private)
create table if not exists tb_builds (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  icon text not null default 'dumbbell',
  recipe_ids uuid[] not null default '{}',
  rest_days int[] not null default '{}',
  target_kg numeric(5,1),
  created_at timestamptz not null default now()
);
-- how each day's workout is chosen: in order, shuffled, or set per weekday (day_plan: {"1": recipe uuid, ...}, 0 = Sunday)
alter table tb_builds add column if not exists plan text not null default 'order';
alter table tb_builds add column if not exists day_plan jsonb not null default '{}'::jsonb;
alter table tb_builds drop constraint if exists tb_builds_plan_check;
alter table tb_builds add constraint tb_builds_plan_check check (plan in ('order', 'shuffle', 'days'));

-- ---------------------------------------------------------------- completions (visible to group peers)
create table if not exists tb_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  build_id uuid,
  build_name text not null default '',
  recipe_id uuid,
  recipe_name text not null default '',
  day date not null,
  seconds int not null check (seconds >= 0),
  finished_at timestamptz not null default now()
);
create index if not exists tb_completions_user_day on tb_completions (user_id, day desc);
-- what was done: every exercise and rest, timings, and reps the person logs afterwards
alter table tb_completions add column if not exists detail jsonb;

-- ---------------------------------------------------------------- weigh-ins (private)
create table if not exists tb_weighins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  build_id uuid,
  kg numeric(5,1) not null check (kg between 20 and 400),
  day date not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- groups
create table if not exists tb_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  code text not null unique,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists tb_group_members (
  group_id uuid not null references tb_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

-- helper: groups I belong to (security definer avoids RLS recursion)
create or replace function tb_my_group_ids() returns setof uuid
language sql stable security definer set search_path = public, extensions as $$
  select group_id from tb_group_members where user_id = auth.uid()
$$;
create or replace function tb_peer_ids() returns setof uuid
language sql stable security definer set search_path = public, extensions as $$
  select distinct m.user_id from tb_group_members m
  where m.group_id in (select group_id from tb_group_members where user_id = auth.uid())
$$;

create or replace function tb_create_group(p_name text) returns tb_groups
language plpgsql security definer set search_path = public, extensions as $$
declare g tb_groups; c text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  loop
    c := upper(substr(translate(encode(gen_random_bytes(6), 'base64'), '+/=0O1Il', 'XYZ23456'), 1, 6));
    exit when not exists (select 1 from tb_groups where code = c);
  end loop;
  insert into tb_groups (name, code, created_by) values (trim(p_name), c, auth.uid()) returning * into g;
  insert into tb_group_members (group_id, user_id) values (g.id, auth.uid());
  return g;
end $$;

create or replace function tb_join_group(p_code text) returns tb_groups
language plpgsql security definer set search_path = public, extensions as $$
declare g tb_groups;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into g from tb_groups where code = upper(trim(p_code));
  if g.id is null then raise exception 'No group with that code'; end if;
  insert into tb_group_members (group_id, user_id) values (g.id, auth.uid()) on conflict do nothing;
  return g;
end $$;

-- ---------------------------------------------------------------- RLS
alter table tb_profiles enable row level security;
alter table tb_exercises enable row level security;
alter table tb_recipes enable row level security;
alter table tb_builds enable row level security;
alter table tb_completions enable row level security;
alter table tb_weighins enable row level security;
alter table tb_groups enable row level security;
alter table tb_group_members enable row level security;

drop policy if exists p_sel on tb_profiles;   create policy p_sel on tb_profiles for select to authenticated using (true);
drop policy if exists p_ins on tb_profiles;   create policy p_ins on tb_profiles for insert to authenticated with check (id = auth.uid());
drop policy if exists p_upd on tb_profiles;   create policy p_upd on tb_profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists e_sel on tb_exercises;  create policy e_sel on tb_exercises for select to authenticated using (true);
drop policy if exists e_ins on tb_exercises;  create policy e_ins on tb_exercises for insert to authenticated with check (owner = auth.uid());
drop policy if exists e_mod on tb_exercises;  create policy e_mod on tb_exercises for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists e_del on tb_exercises;  create policy e_del on tb_exercises for delete to authenticated using (owner = auth.uid());

drop policy if exists r_sel on tb_recipes;    create policy r_sel on tb_recipes for select to authenticated using (is_public or owner = auth.uid());
drop policy if exists r_ins on tb_recipes;    create policy r_ins on tb_recipes for insert to authenticated with check (owner = auth.uid());
drop policy if exists r_upd on tb_recipes;    create policy r_upd on tb_recipes for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists r_del on tb_recipes;    create policy r_del on tb_recipes for delete to authenticated using (owner = auth.uid());

drop policy if exists b_all on tb_builds;
drop policy if exists b_sel on tb_builds;     create policy b_sel on tb_builds for select to authenticated using (owner = auth.uid() or owner in (select tb_peer_ids()));
drop policy if exists b_ins on tb_builds;     create policy b_ins on tb_builds for insert to authenticated with check (owner = auth.uid());
drop policy if exists b_upd on tb_builds;     create policy b_upd on tb_builds for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists b_del on tb_builds;     create policy b_del on tb_builds for delete to authenticated using (owner = auth.uid());

drop policy if exists c_sel on tb_completions; create policy c_sel on tb_completions for select to authenticated
  using (user_id = auth.uid() or user_id in (select tb_peer_ids()));
drop policy if exists c_ins on tb_completions; create policy c_ins on tb_completions for insert to authenticated with check (user_id = auth.uid());
drop policy if exists c_upd on tb_completions; create policy c_upd on tb_completions for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- group members can see each other's weigh-ins and builds (full transparency inside a group)
drop policy if exists w_all on tb_weighins;
drop policy if exists w_sel on tb_weighins;   create policy w_sel on tb_weighins for select to authenticated using (user_id = auth.uid() or user_id in (select tb_peer_ids()));
drop policy if exists w_ins on tb_weighins;   create policy w_ins on tb_weighins for insert to authenticated with check (user_id = auth.uid());
drop policy if exists w_del on tb_weighins;   create policy w_del on tb_weighins for delete to authenticated using (user_id = auth.uid());

drop policy if exists g_sel on tb_groups;     create policy g_sel on tb_groups for select to authenticated using (id in (select tb_my_group_ids()));
drop policy if exists gm_sel on tb_group_members; create policy gm_sel on tb_group_members for select to authenticated using (group_id in (select tb_my_group_ids()));
drop policy if exists gm_del on tb_group_members; create policy gm_del on tb_group_members for delete to authenticated using (user_id = auth.uid());

grant execute on function tb_create_group(text), tb_join_group(text), tb_my_group_ids(), tb_peer_ids() to authenticated;
grant select, insert, update, delete on tb_profiles, tb_exercises, tb_recipes, tb_builds, tb_completions, tb_weighins, tb_groups, tb_group_members to authenticated;

-- ---------------------------------------------------------------- storage for voice clips and exercise photos
insert into storage.buckets (id, name, public) values ('tb-media', 'tb-media', true) on conflict (id) do nothing;
drop policy if exists tb_media_ins on storage.objects;
create policy tb_media_ins on storage.objects for insert to authenticated
  with check (bucket_id = 'tb-media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists tb_media_del on storage.objects;
create policy tb_media_del on storage.objects for delete to authenticated
  using (bucket_id = 'tb-media' and (storage.foldername(name))[1] = auth.uid()::text);

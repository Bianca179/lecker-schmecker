-- Schema Stufe 1 (bereits im Supabase-Projekt "Lecker Schmecker" angewendet).
-- Jede Zeile gehört einer Familie (family_id = auth.uid()), Zugriff nur für die eigene Familie.

create table public.members (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  role text not null check (role in ('parent','child')),
  age int,
  emoji text not null default '🙂',
  pin_hash text,
  train_days text[] not null default '{}',
  points int not null default 0,
  created_at timestamptz not null default now()
);

create table public.food_prefs (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  item text not null,
  verdict text not null check (verdict in ('like','ok','no')),
  created_at timestamptz not null default now(),
  unique (member_id, item)
);

create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  source_type text not null default 'text' check (source_type in ('text','link','photo','manual')),
  source_url text,
  original_text text,
  ingredients jsonb not null default '[]'::jsonb,
  steps text,
  servings int not null default 4,
  school_box boolean not null default false,
  components jsonb not null default '{}'::jsonb,
  created_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  qty text,
  store text not null default 'markt' check (store in ('markt','lieferdienst')),
  done boolean not null default false,
  added_by uuid references public.members(id) on delete set null,
  done_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index on public.members (family_id);
create index on public.food_prefs (family_id);
create index on public.food_prefs (member_id);
create index on public.recipes (family_id);
create index on public.shopping_items (family_id);
create index on public.recipes (created_by);
create index on public.shopping_items (added_by);
create index on public.shopping_items (done_by);

alter table public.members enable row level security;
alter table public.food_prefs enable row level security;
alter table public.recipes enable row level security;
alter table public.shopping_items enable row level security;

create policy members_own on public.members for all to authenticated
  using (family_id = (select auth.uid())) with check (family_id = (select auth.uid()));
create policy food_prefs_own on public.food_prefs for all to authenticated
  using (family_id = (select auth.uid())) with check (family_id = (select auth.uid()));
create policy recipes_own on public.recipes for all to authenticated
  using (family_id = (select auth.uid())) with check (family_id = (select auth.uid()));
create policy shopping_items_own on public.shopping_items for all to authenticated
  using (family_id = (select auth.uid())) with check (family_id = (select auth.uid()));

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;
create trigger shopping_items_touch before update on public.shopping_items
  for each row execute function public.touch_updated_at();

alter table public.shopping_items replica identity full;
alter publication supabase_realtime add table public.shopping_items;
alter publication supabase_realtime add table public.food_prefs;
alter publication supabase_realtime add table public.recipes;

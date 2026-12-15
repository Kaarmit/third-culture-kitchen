-- =====================================================================
--  Third Culture Kid — base de données
--  À coller en entier dans Supabase > SQL Editor > New query > Run.
--  Peut être relancé sans risque : rien n'est effacé.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Les éditeurs : les adresses e-mail qui ont le droit d'écrire.
--    Tout le reste du monde peut seulement lire.
-- ---------------------------------------------------------------------
create table if not exists public.editors (
  email     text primary key check (email = lower(email)),
  added_at  timestamptz not null default now()
);

alter table public.editors enable row level security;
-- Aucune règle d'accès : la table n'est lisible et modifiable que depuis
-- le tableau de bord Supabase (ou le SQL Editor), jamais depuis le site.
revoke all on public.editors from anon, authenticated;


-- ---------------------------------------------------------------------
-- 2. Les recettes
-- ---------------------------------------------------------------------
create table if not exists public.recipes (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (length(btrim(title)) > 0),
  category     text not null default 'Plat',
  serves       integer not null default 0 check (serves >= 0),
  prep         text not null default '',
  cook         text not null default '',
  ingredients  text[] not null default '{}',
  steps        text[] not null default '{}',
  notes        text not null default '',
  photo_path   text,
  -- Versions converties des ingrédients et des étapes :
  -- {"key": "...", "metric": {"ingredients": [...], "steps": [...]}, "us": {...}}
  conversions  jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Tags libres (« Végétarien », « Bœuf », « Rapide »…). Ajoutés en décembre 2026 :
-- cette ligne les crée aussi sur une base déjà existante.
alter table public.recipes add column if not exists tags text[] not null default '{}';

create index if not exists recipes_title_idx on public.recipes (lower(title));

-- Met à jour updated_at à chaque modification.
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists recipes_touch on public.recipes;
create trigger recipes_touch before update on public.recipes
  for each row execute function public.touch_updated_at();


-- ---------------------------------------------------------------------
-- 3. « Est-ce que la personne connectée est éditrice ? »
--    Utilisé par les règles ci-dessous, par le site et par la fonction Claude.
-- ---------------------------------------------------------------------
create or replace function public.is_editor()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.editors
    where email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

revoke all on function public.is_editor() from public;
grant execute on function public.is_editor() to anon, authenticated;


-- ---------------------------------------------------------------------
-- 4. Qui peut faire quoi sur les recettes
-- ---------------------------------------------------------------------
alter table public.recipes enable row level security;

-- Accès de base pour le site (les règles ci-dessous filtrent ensuite qui
-- a le droit de faire quoi). Inutile de cocher « Grant API access to new
-- tables automatically » à la création du projet.
grant usage on schema public to anon, authenticated;
grant select on public.recipes to anon, authenticated;
grant insert, update, delete on public.recipes to authenticated;

-- Lecture : tout le monde, même sans compte.
-- Pour un site privé (seuls les comptes connectés lisent), remplace
-- « to anon, authenticated » par « to authenticated » ci-dessous,
-- puis mets siteprive: true dans site/config.js.
drop policy if exists "recettes : lecture" on public.recipes;
create policy "recettes : lecture" on public.recipes
  for select to anon, authenticated
  using (true);

drop policy if exists "recettes : ajout par les éditeurs" on public.recipes;
create policy "recettes : ajout par les éditeurs" on public.recipes
  for insert to authenticated
  with check (public.is_editor());

drop policy if exists "recettes : modification par les éditeurs" on public.recipes;
create policy "recettes : modification par les éditeurs" on public.recipes
  for update to authenticated
  using (public.is_editor())
  with check (public.is_editor());

drop policy if exists "recettes : suppression par les éditeurs" on public.recipes;
create policy "recettes : suppression par les éditeurs" on public.recipes
  for delete to authenticated
  using (public.is_editor());


-- ---------------------------------------------------------------------
-- 5. Les photos (dossier de stockage « photos », lisible par tous)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "photos : lecture" on storage.objects;
create policy "photos : lecture" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'photos');

drop policy if exists "photos : ajout par les éditeurs" on storage.objects;
create policy "photos : ajout par les éditeurs" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'photos' and public.is_editor());

drop policy if exists "photos : modification par les éditeurs" on storage.objects;
create policy "photos : modification par les éditeurs" on storage.objects
  for update to authenticated
  using (bucket_id = 'photos' and public.is_editor())
  with check (bucket_id = 'photos' and public.is_editor());

drop policy if exists "photos : suppression par les éditeurs" on storage.objects;
create policy "photos : suppression par les éditeurs" on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos' and public.is_editor());


-- ---------------------------------------------------------------------
-- 6. Ajouter une éditrice ou un éditeur : décommente, mets l'adresse
--    (en minuscules) et relance. La personne doit aussi avoir un compte
--    dans Authentication > Users (voir le guide).
-- ---------------------------------------------------------------------
-- insert into public.editors (email) values ('adresse.de.maman@exemple.fr') on conflict do nothing;
-- insert into public.editors (email) values ('ton.adresse@exemple.fr') on conflict do nothing;

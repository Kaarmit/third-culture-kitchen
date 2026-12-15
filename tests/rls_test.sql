\set ON_ERROR_STOP 0
grant select, insert, update, delete on public.recipes to anon, authenticated;
grant select, insert, update, delete on storage.objects to anon, authenticated;
insert into public.editors (email) values ('maman@exemple.fr');
insert into public.recipes (title, ingredients) values ('Tajine', '{"1 kg d''agneau"}');

\echo '--- anonyme : lecture OK, écriture refusée'
set role anon;
select count(*) as anon_lit from public.recipes;
insert into public.recipes (title) values ('pirate');
reset role;

\echo '--- compte connecté NON éditeur : écriture refusée, mise à jour sans effet'
set role authenticated;
select set_config('request.jwt.claims', '{"email":"inconnu@exemple.fr"}', false);
select public.is_editor() as inconnu_editeur;
insert into public.recipes (title) values ('pirate');
update public.recipes set title = 'pirate';
select title from public.recipes;
insert into storage.objects (bucket_id, name) values ('photos', 'x.jpg');
reset role;

\echo '--- éditrice (majuscules dans l''e-mail) : tout est permis'
set role authenticated;
select set_config('request.jwt.claims', '{"email":"Maman@Exemple.fr"}', false);
select public.is_editor() as maman_editrice;
insert into public.recipes (title, serves) values ('Pastilla', 6);
update public.recipes set notes = 'Recette de Mamie' where title = 'Tajine';
insert into storage.objects (bucket_id, name) values ('photos', 'tajine.jpg');
insert into storage.objects (bucket_id, name) values ('autre', 'x.jpg');
select title, notes, updated_at > created_at as touche from public.recipes order by title;
delete from public.recipes where title = 'Pastilla';
select count(*) as reste from public.recipes;
reset role;

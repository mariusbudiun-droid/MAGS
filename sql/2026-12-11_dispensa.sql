-- ============================================================
-- MAGS — Dispensa ("A casa") e ingredienti dei piatti
-- Solo istruzioni non distruttive (si può rilanciare).
-- ============================================================

-- 1. cose di casa: c'è / sta finendo / finito
create table if not exists mags_app.pantry_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  name text not null,
  section text not null default 'cibo' check (section in ('cibo', 'casa', 'bambini', 'igiene')),
  status text not null default 'ok' check (status in ('ok', 'poco', 'finito')),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
alter table mags_app.pantry_items enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'mags_app' and tablename = 'pantry_items' and policyname = 'pantry_member') then
    create policy pantry_member on mags_app.pantry_items for all to authenticated
      using (mags_app.is_member(household_id)) with check (mags_app.is_member(household_id));
  end if;
end $$;
grant select, insert, update, delete on mags_app.pantry_items to authenticated;

-- 2. piatti con i loro ingredienti (per la lista della spesa dal menù)
create table if not exists mags_app.dishes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  name text not null,
  ingredients text[] not null default '{}',
  created_at timestamptz not null default now()
);
create unique index if not exists dishes_hh_name on mags_app.dishes (household_id, lower(name));
alter table mags_app.dishes enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'mags_app' and tablename = 'dishes' and policyname = 'dishes_member') then
    create policy dishes_member on mags_app.dishes for all to authenticated
      using (mags_app.is_member(household_id)) with check (mags_app.is_member(household_id));
  end if;
end $$;
grant select, insert, update, delete on mags_app.dishes to authenticated;

-- 3. lista Farmacia (resta una lista a parte)
insert into mags_app.shopping_lists (household_id, name, icon, sort_order)
select h.id, 'Farmacia', '💊', 1 from mags_app.households h
 where not exists (select 1 from mags_app.shopping_lists l where l.household_id = h.id and lower(l.name) = 'farmacia');

-- 4. dispensa precompilata (solo se è vuota)
insert into mags_app.pantry_items (household_id, name, section, sort_order)
select h.id, v.name, v.section, v.ord
  from mags_app.households h
  cross join (values
    ('Pasta','cibo',1),('Riso','cibo',2),('Pastina','cibo',3),('Cous cous','cibo',4),('Farina','cibo',5),
    ('Olio d''oliva','cibo',6),('Aceto','cibo',7),('Sale','cibo',8),('Zucchero','cibo',9),('Caffè','cibo',10),
    ('Latte','cibo',11),('Uova','cibo',12),('Burro','cibo',13),('Parmigiano','cibo',14),('Mozzarella','cibo',15),
    ('Passata di pomodoro','cibo',16),('Pelati','cibo',17),('Tonno in scatola','cibo',18),('Legumi in scatola','cibo',19),
    ('Pane','cibo',20),('Fette biscottate','cibo',21),('Biscotti','cibo',22),('Marmellata','cibo',23),('Yogurt','cibo',24),
    ('Frutta','cibo',25),('Verdure surgelate','cibo',26),('Pesce surgelato','cibo',27),('Acqua','cibo',28),
    ('Pastiglie lavastoviglie','casa',1),('Detersivo lavatrice','casa',2),('Ammorbidente','casa',3),('Detersivo piatti','casa',4),
    ('Sgrassatore','casa',5),('Candeggina','casa',6),('Carta igienica','casa',7),('Scottex','casa',8),
    ('Sacchi spazzatura','casa',9),('Spugne','casa',10),('Pellicola e alluminio','casa',11),
    ('Pannolini Samuel','bambini',1),('Salviette','bambini',2),('Latte di Samuel','bambini',3),('Pappe e omogeneizzati','bambini',4),
    ('Crema cambio','bambini',5),('Merende Alice','bambini',6),
    ('Bagnoschiuma','igiene',1),('Shampoo','igiene',2),('Dentifricio','igiene',3),('Spazzolini','igiene',4),
    ('Deodorante','igiene',5),('Sapone mani','igiene',6),('Assorbenti','igiene',7),('Cotton fioc','igiene',8),('Rasoi','igiene',9)
  ) as v(name, section, ord)
 where not exists (select 1 from mags_app.pantry_items p where p.household_id = h.id);

notify pgrst, 'reload schema';

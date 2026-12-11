-- ============================================================
-- MAGS — Passo 1: buste senza categorie
-- Da eseguire UNA volta in Supabase › SQL Editor (progetto Giada).
-- Aggiunge solo colonne nuove: non cancella e non modifica dati esistenti,
-- tranne copiare nome/icona della categoria dentro la busta collegata.
-- ============================================================

-- 1) Le buste hanno nome, icona, tipo, traguardo e ordine propri
alter table mags_app.budgets add column if not exists name text;
alter table mags_app.budgets add column if not exists icon text;
alter table mags_app.budgets add column if not exists kind text not null default 'mensile';
alter table mags_app.budgets add column if not exists target_amount numeric;
alter table mags_app.budgets add column if not exists sort_order int not null default 0;
alter table mags_app.budgets alter column category_id drop not null;

do $$ begin
  alter table mags_app.budgets add constraint budgets_kind_check check (kind in ('mensile','accantonamento'));
exception when duplicate_object then null; end $$;

-- copia nome e icona dalla categoria collegata (solo se la busta non ha già un nome)
update mags_app.budgets b
   set name = c.name, icon = coalesce(b.icon, c.icon)
  from mags_app.categories c
 where b.category_id = c.id and b.name is null;

-- 2) Etichetta "detraibile" sui movimenti (per il 730)
alter table mags_app.transactions add column if not exists detraibile boolean not null default false;

-- 3) Le liste della spesa si collegano direttamente a una busta
do $$
declare t text;
begin
  select data_type into t from information_schema.columns
   where table_schema='mags_app' and table_name='budgets' and column_name='id';
  execute format('alter table mags_app.shopping_lists add column if not exists budget_id %s references mags_app.budgets(id) on delete set null',
                 case when t='uuid' then 'uuid' else 'bigint' end);
end $$;

update mags_app.shopping_lists l
   set budget_id = b.id
  from mags_app.budgets b
 where l.budget_id is null and l.category_id is not null and b.category_id = l.category_id;

-- 4) aggiorna la cache dell'API di Supabase
notify pgrst, 'reload schema';

-- Controllo: deve mostrare le tue buste con il nome
select name, icon, kind, monthly_limit, balance from mags_app.budgets order by sort_order, name;

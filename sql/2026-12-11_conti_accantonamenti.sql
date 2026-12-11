-- ============================================================
-- MAGS — Passo 2b: accantonamenti dentro i conti (Risparmi, Bambini)
-- Da eseguire UNA volta in Supabase › SQL Editor (progetto Giada).
-- Aggiunge una colonna, il conto Bambini e gli accantonamenti a saldo 0.
-- Non modifica e non cancella dati esistenti.
-- ============================================================

-- 1) una busta può appartenere a un conto (vuoto = conto comune)
do $$
declare t text;
begin
  select data_type into t from information_schema.columns
   where table_schema='mags_app' and table_name='accounts' and column_name='id';
  execute format('alter table mags_app.budgets add column if not exists account_id %s references mags_app.accounts(id) on delete set null',
                 case when t='uuid' then 'uuid' else 'bigint' end);
end $$;

-- 2) nuovo conto Bambini (saldo 0)
insert into mags_app.accounts (household_id, name, kind, icon, sort_order, balance)
select c.household_id, 'Bambini', 'risparmi', '🧸', 2, 0
  from mags_app.accounts c
 where c.kind = 'comune'
   and not exists (select 1 from mags_app.accounts x where x.household_id = c.household_id and x.name = 'Bambini');

-- 3) buste nuove a saldo 0 (si riempiono con lo stipendio); saltate se il nome esiste già
with hh as (select household_id from mags_app.accounts where kind = 'comune' limit 1),
nuove(name, icon, kind, monthly_limit, target_amount, conto, sort_order) as (values
  ('Svago',           '🎉', 'mensile',        100, null::numeric, null,       10),
  ('Spese mediche',   '💊', 'mensile',         50, null,          null,       11),
  ('Fondo emergenze', '🛟', 'accantonamento',  50, 10000,         'Risparmi', 20),
  ('Costi annuali',  '📅', 'accantonamento', 50, null,          'Risparmi', 21),
  ('Alice',           '👧', 'accantonamento',  50, null,          'Bambini',  30),
  ('Samuel',          '👦', 'accantonamento',  50, null,          'Bambini',  31)
)
insert into mags_app.budgets (household_id, name, icon, kind, monthly_limit, target_amount, balance, sort_order, account_id)
select hh.household_id, n.name, n.icon, n.kind, n.monthly_limit, n.target_amount, 0, n.sort_order,
       (select a.id from mags_app.accounts a where a.household_id = hh.household_id and a.name = n.conto limit 1)
  from nuove n, hh
 where not exists (select 1 from mags_app.budgets b where b.household_id = hh.household_id and lower(b.name) = lower(n.name));

notify pgrst, 'reload schema';

-- Controllo
select b.name, b.kind, b.monthly_limit, b.target_amount, b.balance, a.name as conto
  from mags_app.budgets b left join mags_app.accounts a on a.id = b.account_id
 order by b.sort_order, b.name;

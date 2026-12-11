-- ============================================================
-- MAGS — Passo 3: Scadenze
-- Da eseguire UNA volta in Supabase › SQL Editor (progetto Giada).
-- Aggiunge solo colonne: non modifica e non cancella dati.
-- ============================================================

-- 1) da quale busta si paga di solito (vuoto = conto comune)
do $$
declare t text;
begin
  select data_type into t from information_schema.columns
   where table_schema='mags_app' and table_name='budgets' and column_name='id';
  execute format('alter table mags_app.recurring_bills add column if not exists budget_id %s references mags_app.budgets(id) on delete set null',
                 case when t='uuid' then 'uuid' else 'bigint' end);
end $$;

-- 2) promemoria senza soldi (es. rinnovo ISEE, domanda bonus nido)
alter table mags_app.recurring_bills add column if not exists is_reminder boolean not null default false;

-- 3) una nota libera (es. "si fa online su INPS", "bonifico IBAN scuola")
alter table mags_app.recurring_bills add column if not exists note text;

notify pgrst, 'reload schema';

select name, next_due, amount, freq_months, auto_debit, is_reminder from mags_app.recurring_bills order by next_due;

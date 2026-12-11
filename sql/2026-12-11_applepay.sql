-- ============================================================
-- MAGS — Passo 4: spese Apple Pay "da classificare"
-- Da eseguire UNA volta in Supabase › SQL Editor (progetto Giada).
-- ATTENZIONE: sostituire METTI-QUI-IL-CODICE con il codice segreto
-- (lo stesso del Comando rapido). Il codice NON va mai salvato su GitHub.
-- ============================================================

-- 1) colonne nuove sui movimenti
alter table mags_app.transactions add column if not exists da_classificare boolean not null default false;
alter table mags_app.transactions add column if not exists merchant text;
alter table mags_app.transactions add column if not exists source text;

-- 2) tabella dei codici segreti: nessuno la può leggere dall'app (RLS senza regole)
create table if not exists mags_app.app_secrets (name text primary key, value text not null);
alter table mags_app.app_secrets enable row level security;
revoke all on mags_app.app_secrets from anon, authenticated;
insert into mags_app.app_secrets(name, value) values ('applepay', 'METTI-QUI-IL-CODICE')
  on conflict (name) do update set value = excluded.value;

-- 3) funzione chiamata dal Comando rapido (tramite /api/apple-pay su Vercel)
create or replace function mags_app.applepay_add(p_secret text, p_amount numeric, p_merchant text)
returns text
language plpgsql
security definer
set search_path = mags_app, public
as $$
declare
  v_secret text; v_hh mags_app.accounts.household_id%type; v_acc mags_app.accounts.id%type; n int;
begin
  select value into v_secret from mags_app.app_secrets where name = 'applepay';
  if v_secret is null or p_secret is distinct from v_secret then raise exception 'codice non valido'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000 then raise exception 'importo non valido'; end if;
  select count(*) into n from mags_app.accounts where kind = 'comune';
  if n <> 1 then raise exception 'conto comune non univoco'; end if;
  select household_id, id into v_hh, v_acc from mags_app.accounts where kind = 'comune';
  insert into mags_app.transactions (household_id, kind, amount, account_id, description, merchant, tx_date, da_classificare, source)
  values (v_hh, 'uscita', round(p_amount, 2), v_acc, coalesce(nullif(trim(p_merchant), ''), 'Apple Pay'),
          nullif(trim(p_merchant), ''), (now() at time zone 'Europe/Rome')::date, true, 'applepay');
  -- il conto scende subito (come nel ricalcolo dei saldi)
  update mags_app.accounts set balance = coalesce(balance, 0) - round(p_amount, 2) where id = v_acc;
  return 'ok';
end $$;

revoke all on function mags_app.applepay_add(text, numeric, text) from public;
grant execute on function mags_app.applepay_add(text, numeric, text) to anon;

notify pgrst, 'reload schema';

-- ============================================================
-- MAGS — Apple Pay: negozi riconosciuti + messaggio per la notifica
-- Sostituisce la funzione applepay_add (il codice segreto resta quello salvato).
-- Se lo stesso negozio è già stato messo in una busta (non divisa),
-- la nuova spesa va direttamente in quella busta.
-- ============================================================
create or replace function mags_app.applepay_add(p_secret text, p_amount numeric, p_merchant text)
returns text
language plpgsql
security definer
set search_path = mags_app, public
as $$
declare
  v_secret text; v_hh mags_app.accounts.household_id%type; v_acc mags_app.accounts.id%type; n int;
  v_amt numeric := round(p_amount, 2);
  v_merch text := nullif(trim(p_merchant), '');
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
  v_prev_bud uuid; v_prev_detr boolean; v_bud_id uuid; v_bud_name text; v_bud_bal numeric; v_imp text;
begin
  select value into v_secret from mags_app.app_secrets where name = 'applepay';
  if v_secret is null or p_secret is distinct from v_secret then raise exception 'codice non valido'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000 then raise exception 'importo non valido'; end if;
  select count(*) into n from mags_app.accounts where kind = 'comune';
  if n <> 1 then raise exception 'conto comune non univoco'; end if;
  select household_id, id into v_hh, v_acc from mags_app.accounts where kind = 'comune';
  v_imp := replace(to_char(v_amt, 'FM999990.00'), '.', ',') || ' €';

  -- ultima spesa dello stesso negozio già messa in una busta (quelle divise hanno source 'applepay_diviso' e non contano)
  if v_merch is not null then
    select t.from_budget, t.detraibile into v_prev_bud, v_prev_detr
      from mags_app.transactions t
     where t.household_id = v_hh and t.source = 'applepay' and t.da_classificare = false
       and lower(t.merchant) = lower(v_merch) and t.from_budget is not null
     order by t.tx_date desc, t.created_at desc
     limit 1;
  end if;

  if v_prev_bud is not null then
    select id, coalesce(nullif(name, ''), 'busta'), coalesce(balance, 0) into v_bud_id, v_bud_name, v_bud_bal
      from mags_app.budgets where id = v_prev_bud;
  end if;

  if v_bud_id is not null then
    insert into mags_app.transactions (household_id, kind, amount, from_budget, description, merchant, tx_date, da_classificare, source, detraibile)
    values (v_hh, 'uscita', v_amt, v_bud_id, v_merch, v_merch, v_oggi, false, 'applepay', coalesce(v_prev_detr, false));
    update mags_app.budgets set balance = coalesce(balance, 0) - v_amt where id = v_bud_id;
    return '💳 ' || v_imp || ' ' || v_merch || ' → ' || v_bud_name || ' (restano '
           || replace(to_char(v_bud_bal - v_amt, 'FM999990.00'), '.', ',') || ' €)';
  end if;

  insert into mags_app.transactions (household_id, kind, amount, account_id, description, merchant, tx_date, da_classificare, source)
  values (v_hh, 'uscita', v_amt, v_acc, coalesce(v_merch, 'Apple Pay'), v_merch, v_oggi, true, 'applepay');
  update mags_app.accounts set balance = coalesce(balance, 0) - v_amt where id = v_acc;
  return '🧾 ' || v_imp || ' ' || coalesce(v_merch, '') || ' — da classificare in MAGS';
end $$;

revoke all on function mags_app.applepay_add(text, numeric, text) from public;
grant execute on function mags_app.applepay_add(text, numeric, text) to anon;
notify pgrst, 'reload schema';

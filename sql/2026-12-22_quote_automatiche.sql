-- ============================================================
-- MAGS — quote dei conti risparmio registrate da sole il 28
-- In banca i bonifici ricorrenti partono il 28 di ogni mese; qui
-- MAGS scrive i giroconti dal Conto comune agli accantonamenti di
-- Risparmi e Bambini, con la quota mensile di ognuno (monthly_limit).
-- Non cancella niente.
-- ============================================================

-- una sola quota automatica per accantonamento e per giorno: mai doppia,
-- neanche se la funzione parte due volte
create unique index if not exists transactions_quota_auto_uniq
  on mags_app.transactions (to_budget, tx_date) where source = 'quota_auto';

-- security invoker: chiamata dall'app vale solo per la propria famiglia (RLS)
create or replace function mags_app.registra_quote_28(p_giorno date default (now() at time zone 'Europe/Rome')::date)
returns integer
language plpgsql
set search_path = mags_app, pg_temp
as $$
declare q record; n integer := 0;
begin
  if extract(day from p_giorno) <> 28 then return 0; end if;
  for q in
    select b.id, b.household_id, b.name, b.monthly_limit as quota, a.name as conto, c.id as comune
      from budgets b
      join accounts a on a.id = b.account_id and a.kind <> 'comune'
      join lateral (select x.id from accounts x where x.household_id = b.household_id and x.kind = 'comune' order by x.sort_order limit 1) c on true
     where b.kind = 'accantonamento' and b.monthly_limit > 0
     order by b.sort_order
  loop
    insert into transactions (household_id, kind, amount, from_account, to_budget, description, tx_date, source)
    values (q.household_id, 'giroconto', q.quota, q.comune, q.id, 'Giroconto ' || q.conto || ' · ' || q.name, p_giorno, 'quota_auto')
    on conflict (to_budget, tx_date) where source = 'quota_auto' do nothing;
    if found then
      update budgets set balance = balance + q.quota where id = q.id;
      update accounts set balance = balance - q.quota where id = q.comune;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- ogni 28 alle 05:00 UTC (6 o 7 di mattina in Italia)
select cron.schedule('mags-quote-28', '0 5 28 * *', 'select mags_app.registra_quote_28()');

-- quota del Fondo emergenze: 100 € al mese (con i 50 € dei Costi annuali
-- fa il bonifico unico da 150 € al Conto Arancio)
update mags_app.budgets set monthly_limit = 100 where name = 'Fondo emergenze' and kind = 'accantonamento';

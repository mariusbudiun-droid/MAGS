-- ============================================================
-- MAGS — Scadenze da aggiungere (dopo 2026-12-11_scadenze.sql)
-- Salta quelle che esistono già con lo stesso nome.
-- ============================================================
with hh as (select household_id from mags_app.accounts where kind = 'comune' limit 1),
nuove(name, amount, variable_amount, freq_months, next_due, is_reminder, busta, note) as (values
  ('Scuola Alice',                350.00, false,  1, date '2027-01-01', false, null,            'bonifico manuale'),
  ('Assicurazione Citroën',       null,   true,  12, date '2027-07-08', false, 'Costi annuali', 'ultima 546,45 €'),
  ('Rinnovo assicurazione Clio',  null,   false,  0, date '2026-12-31', true,  null,            'decidere se mensile o annuale e importo'),
  ('Rinnovo ISEE',                null,   false, 12, date '2027-01-15', true,  null,            'scade il 31/12: rinnovare entro fine febbraio per l''assegno unico'),
  ('Domanda bonus nido Samuel',   null,   false,  0, date '2027-07-01', true,  null,            'INPS, dopo l''iscrizione al nido di settembre')
)
insert into mags_app.recurring_bills (household_id, name, amount, variable_amount, freq_months, next_due, is_reminder, auto_debit, active, note, budget_id)
select hh.household_id, n.name, n.amount, n.variable_amount, n.freq_months, n.next_due, n.is_reminder, false, true, n.note,
       (select b.id from mags_app.budgets b where b.household_id = hh.household_id and b.name = n.busta limit 1)
  from nuove n, hh
 where not exists (select 1 from mags_app.recurring_bills r where r.household_id = hh.household_id and lower(r.name) = lower(n.name));

select name, next_due, amount, freq_months, is_reminder, note from mags_app.recurring_bills order by next_due;

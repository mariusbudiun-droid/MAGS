-- ============================================================
-- MAGS — Notifiche delle scadenze (Web Push)
-- I due segreti NON stanno nel repo: si inseriscono a parte in mags_app.app_secrets
--   ('push' = codice che pg_cron manda a /api/push-scadenze, 'vapid_private' = chiave privata VAPID)
-- ============================================================

-- 1. telefoni iscritti alle notifiche
create table if not exists mags_app.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  member_id uuid,
  user_id uuid not null default auth.uid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table mags_app.push_subscriptions enable row level security;
drop policy if exists push_own on mags_app.push_subscriptions;
create policy push_own on mags_app.push_subscriptions for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and mags_app.is_member(household_id));
grant select, insert, update, delete on mags_app.push_subscriptions to authenticated;

-- 2. registro: una sola notifica al giorno anche se l'indirizzo viene chiamato più volte
create table if not exists mags_app.push_log (giorno date primary key, created_at timestamptz default now());
alter table mags_app.push_log enable row level security;
revoke all on mags_app.push_log from anon, authenticated;

-- 3. cosa mandare oggi
create or replace function mags_app.push_oggi(p_secret text, p_prova boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = mags_app, public
as $$
declare
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
  v_items jsonb;
begin
  if p_secret is distinct from (select value from mags_app.app_secrets where name = 'push') then
    raise exception 'codice non valido';
  end if;

  if p_prova then
    select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
             'title', 'MAGS', 'body', 'Prova: le notifiche funzionano ✓')), '[]'::jsonb)
      into v_items from mags_app.push_subscriptions s;
  else
    insert into mags_app.push_log (giorno) values (v_oggi) on conflict do nothing;
    if not found then return jsonb_build_object('items', '[]'::jsonb); end if;

    with sc as (
      select b.household_id, b.next_due,
             case (b.next_due - v_oggi) when 0 then 'Oggi' when 1 then 'Domani' else 'Tra ' || (b.next_due - v_oggi) || ' giorni' end
             || ': ' || b.name
             || case when b.is_reminder or b.amount is null or b.amount = 0 then ''
                     when coalesce(b.variable_amount, false) then ' (importo da verificare)'
                     else ' ' || replace(to_char(b.amount, 'FM999990.00'), '.', ',') || ' €' end
             || case when b.auto_debit then ' · addebito automatico' else '' end as riga
        from mags_app.recurring_bills b
       where b.active and (b.next_due - v_oggi) in (0, 1, 3)
    ), testi as (
      select household_id, string_agg(riga, E'\n' order by next_due, riga) as testo, count(*) as n
        from sc group by household_id
    )
    select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
             'title', case when t.n = 1 then 'MAGS · Scadenza' else 'MAGS · ' || t.n || ' scadenze' end,
             'body', t.testo)), '[]'::jsonb)
      into v_items
      from testi t join mags_app.push_subscriptions s on s.household_id = t.household_id;
  end if;

  return jsonb_build_object('vapid_private', (select value from mags_app.app_secrets where name = 'vapid_private'),
                            'items', v_items);
end $$;

-- 4. togliere un telefono che non esiste più
create or replace function mags_app.push_rimuovi(p_secret text, p_endpoint text)
returns void
language plpgsql
security definer
set search_path = mags_app, public
as $$
begin
  if p_secret is distinct from (select value from mags_app.app_secrets where name = 'push') then
    raise exception 'codice non valido';
  end if;
  delete from mags_app.push_subscriptions where endpoint = p_endpoint;
end $$;

revoke all on function mags_app.push_oggi(text, boolean) from public;
revoke all on function mags_app.push_rimuovi(text, text) from public;
grant execute on function mags_app.push_oggi(text, boolean) to anon;
grant execute on function mags_app.push_rimuovi(text, text) to anon;

-- 5. ogni mattina alle 7:00 UTC (8:00 in inverno, 9:00 in estate) Supabase chiama MAGS
create extension if not exists pg_net;
create extension if not exists pg_cron;
select cron.unschedule('mags-push-scadenze') where exists (select 1 from cron.job where jobname = 'mags-push-scadenze');
select cron.schedule('mags-push-scadenze', '0 7 * * *', $cron$
  select net.http_post(
    url := 'https://mags-green.vercel.app/api/push-scadenze',
    body := jsonb_build_object('codice', (select value from mags_app.app_secrets where name = 'push')),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 20000
  );
$cron$);

notify pgrst, 'reload schema';

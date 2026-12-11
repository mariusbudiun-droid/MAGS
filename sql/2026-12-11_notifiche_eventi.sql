-- ============================================================
-- MAGS — Notifiche del calendario
--  · lavoro: 1h30 prima del check-in (voli e riserva in aeroporto, non la riserva a casa)
--  · eventi: alle 20 di 3 giorni prima, alle 20 della sera prima e un'ora prima
--    (le attività ricorrenti come scuola, ginnastica, nuoto stanno negli Orari e non mandano avvisi)
-- Gli orari in events.start_at sono "ora di casa" salvata come UTC: l'istante vero è
--   (start_at at time zone 'UTC') at time zone 'Europe/Rome'.
-- Richiede sql/2026-12-11_notifiche.sql (push_subscriptions, segreti, pg_net, pg_cron).
-- ============================================================

create table if not exists mags_app.push_sent (
  event_id uuid not null,
  tipo text not null,
  sent_at timestamptz not null default now(),
  primary key (event_id, tipo)
);
alter table mags_app.push_sent enable row level security;

-- notifiche dovute adesso (finestra di 15 minuti), non ancora mandate
create or replace function mags_app.push_eventi_dovuti()
returns table (event_id uuid, tipo text, household_id uuid, membri uuid[], titolo text, testo text)
language sql
stable
security invoker  -- chi la chiama da fuori vede solo i propri eventi (RLS); il cron e push_eventi girano come proprietario
set search_path = mags_app, public
as $$
  with ev as (
    select e.*,
           (e.start_at at time zone 'UTC') as locale,
           ((e.start_at at time zone 'UTC') at time zone 'Europe/Rome') as istante,
           coalesce(nullif(e.member_ids, '{}'), case when e.member_id is not null then array[e.member_id] end) as chi
      from mags_app.events e
     where e.start_at >= (now() at time zone 'Europe/Rome')::date - 1
       and e.start_at <  (now() at time zone 'Europe/Rome')::date + 5
  ), cand as (
    -- lavoro: 1h30 prima del check-in
    select ev.id, 'lavoro_90'::text as tipo, ev.household_id, ev.chi, ev.istante - interval '90 minutes' as quando,
           '✈️ Tra 1h30 check-in ' || to_char(ev.locale, 'HH24:MI') as titolo,
           coalesce(ev.title, 'Lavoro') as testo
      from ev
     where ev.category = 'lavoro' and not ev.all_day
       and ev.duty_type in ('early', 'late', 'standby_early', 'standby_late')
       and coalesce(ev.note, '') !~* 'standby casa'
    union all
    -- eventi: un'ora prima
    select ev.id, 'ora_prima', ev.household_id, ev.chi, ev.istante - interval '60 minutes',
           '⏰ Tra un''ora: ' || ev.title,
           to_char(ev.locale, 'HH24:MI') || coalesce(' · ' || nullif(ev.location, ''), '')
      from ev
     where ev.category <> 'lavoro' and not ev.all_day
    union all
    -- eventi: la sera prima alle 20
    select ev.id, 'sera_prima', ev.household_id, ev.chi,
           ((ev.locale::date - 1) + time '20:00') at time zone 'Europe/Rome',
           '📅 Domani: ' || ev.title,
           case when ev.all_day then 'Tutto il giorno' else to_char(ev.locale, 'HH24:MI') end
             || coalesce(' · ' || nullif(ev.location, ''), '')
      from ev
     where ev.category <> 'lavoro'
    union all
    -- volo domani: promemoria del pranzo al sacco alle 20 della sera prima (solo a chi vola)
    select ev.id, 'sacco', ev.household_id, ev.chi,
           ((ev.locale::date - 1) + time '20:00') at time zone 'Europe/Rome',
           '🥪 Domani voli: prepara il pranzo al sacco',
           'Check-in ' || to_char(ev.locale, 'HH24:MI') || '. Idea: ' ||
           (array['wrap di pollo e insalata','insalata di riso','cous cous con verdure','panino integrale con tacchino e pomodoro',
                  'frittata di zucchine','pasta fredda con pomodorini e mozzarella','piadina con bresaola e rucola',
                  'riso basmati con pollo al curry','yogurt greco, frutta e frutta secca'])
             [1 + (extract(doy from ev.locale)::int % 9)]
      from ev
     where ev.category = 'lavoro' and not ev.all_day and ev.duty_type in ('early', 'late')
    union all
    -- eventi: alle 20 di 3 giorni prima
    select ev.id, 'tre_giorni', ev.household_id, ev.chi,
           ((ev.locale::date - 3) + time '20:00') at time zone 'Europe/Rome',
           '📅 Tra 3 giorni: ' || ev.title,
           to_char(ev.locale, 'DD/MM') || case when ev.all_day then '' else ' alle ' || to_char(ev.locale, 'HH24:MI') end
             || coalesce(' · ' || nullif(ev.location, ''), '')
      from ev
     where ev.category <> 'lavoro'
  )
  select c.id, c.tipo, c.household_id, c.chi, c.titolo, c.testo
    from cand c
   where c.quando <= now() and c.quando > now() - interval '15 minutes'
     and not exists (select 1 from mags_app.push_sent s where s.event_id = c.id and s.tipo = c.tipo);
$$;

-- chiamata da /api/push-scadenze con tipo 'eventi': segna come mandate e restituisce i telefoni
create or replace function mags_app.push_eventi(p_secret text)
returns jsonb
language plpgsql
security definer
set search_path = mags_app, public
as $$
declare v_items jsonb;
begin
  if p_secret is distinct from (select value from mags_app.app_secrets where name = 'push') then
    raise exception 'codice non valido';
  end if;
  with d as (select * from mags_app.push_eventi_dovuti()),
  ins as (
    insert into mags_app.push_sent (event_id, tipo) select event_id, tipo from d
    on conflict do nothing returning event_id, tipo
  )
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
           'title', d.titolo, 'body', d.testo)), '[]'::jsonb)
    into v_items
    from d join ins on ins.event_id = d.event_id and ins.tipo = d.tipo
    join mags_app.push_subscriptions s on s.household_id = d.household_id
   where d.membri is null or s.member_id is null or s.member_id = any(d.membri)
      -- se c'è di mezzo un bambino lo sanno entrambi i genitori (non vale per il lavoro)
      or (d.tipo <> 'lavoro_90' and exists (select 1 from mags_app.members m
            where m.id = any(d.membri) and m.member_type in ('bambino', 'neonato')));
  return jsonb_build_object('vapid_private', (select value from mags_app.app_secrets where name = 'vapid_private'),
                            'items', v_items);
end $$;

grant execute on function mags_app.push_eventi(text) to anon;

-- ogni 5 minuti: chiama MAGS solo se c'è qualcosa da mandare
select cron.schedule('mags-push-eventi', '*/5 * * * *', $cron$
  select net.http_post(
    url := 'https://mags-green.vercel.app/api/push-scadenze',
    body := jsonb_build_object('codice', (select value from mags_app.app_secrets where name = 'push'), 'tipo', 'eventi'),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 20000
  ) where exists (select 1 from mags_app.push_eventi_dovuti());
$cron$);

notify pgrst, 'reload schema';

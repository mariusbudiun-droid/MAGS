-- MAGS — Promemoria pranzo al sacco la sera prima di un volo (alle 20, solo a chi vola)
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


notify pgrst, 'reload schema';

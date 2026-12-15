-- ============================================================
-- MAGS — Preavvisi degli eventi + notifiche che aprono la pagina giusta (beta77)
--  · eventi (non lavoro): alle 20 di un mese prima, una settimana prima, 3 giorni prima
--    e del giorno prima; poi 2 ore prima e 1 ora prima (solo se l'evento ha un orario)
--  · lavoro: invariato (1h30 prima del check-in, pranzo al sacco la sera prima)
--  · Orari di scuola e attività: invariati (30 minuti prima, disattivabili)
--  · eventi collegati a Kin: come prima (niente preavvisi lunghi da MAGS)
--  · ogni notifica porta un indirizzo: toccandola si apre l'evento, le Scadenze, il Menù…
-- Nessuna istruzione distruttiva: solo "create or replace" con la stessa firma.
-- ============================================================

create or replace function mags_app.push_eventi_dovuti()
returns table (event_id uuid, tipo text, household_id uuid, membri uuid[], titolo text, testo text)
language sql
stable
set search_path = mags_app, public
as $$
  with ev as (
    select e.*,
           (e.start_at at time zone 'UTC') as locale,
           ((e.start_at at time zone 'UTC') at time zone 'Europe/Rome') as istante,
           coalesce(nullif(e.member_ids, '{}'), case when e.member_id is not null then array[e.member_id] end) as chi,
           exists (select 1 from kin_bridge.event_link k where k.mags_event_id = e.id) as kin,
           case when e.all_day then 'Tutto il giorno' else 'Alle ' || to_char(e.start_at at time zone 'UTC', 'HH24:MI') end
             || coalesce(' · ' || nullif(e.location, ''), '') as quando_txt
      from mags_app.events e
     where e.start_at >= (now() at time zone 'Europe/Rome')::date - 1
       and e.start_at <  (now() at time zone 'Europe/Rome')::date + 33
  ), orari as (
    select s.*, m.household_id, m.display_name,
           (now() at time zone 'Europe/Rome')::date as oggi,
           (s.label || ' ' || coalesce(s.kind, '')) ~* 'scuola|infanzia|nido|elem|medie' as scuola
      from mags_app.member_schedules s
      join mags_app.members m on m.id = s.member_id
     where s.active and coalesce(s.notify, true) and s.start_time is not null
       and s.weekday = extract(isodow from (now() at time zone 'Europe/Rome'))::int
       and (s.start_date is null or s.start_date <= (now() at time zone 'Europe/Rome')::date)
       and (s.end_date is null or s.end_date >= (now() at time zone 'Europe/Rome')::date)
       and not exists (select 1 from mags_app.schedule_exceptions x
                        where x.member_id = s.member_id
                          and (now() at time zone 'Europe/Rome')::date between x.start_date and x.end_date)
  ), cand as (
    -- orari: 30 minuti prima dell'inizio
    select o.id, ('orario_in_' || to_char(o.oggi, 'YYYYMMDD'))::text as tipo, o.household_id, array[o.member_id] as chi,
           ((o.oggi + o.start_time) at time zone 'Europe/Rome') - interval '30 minutes' as quando,
           case when o.scuola then '🎒 ' else '🤸 ' end || o.display_name || ': ' || o.label || ' alle ' || to_char(o.start_time, 'HH24:MI') as titolo,
           coalesce('Fino alle ' || to_char(o.end_time, 'HH24:MI'), '') as testo
      from orari o
    union all
    -- scuola: 30 minuti prima dell'uscita
    select o.id, 'orario_out_' || to_char(o.oggi, 'YYYYMMDD'), o.household_id, array[o.member_id],
           ((o.oggi + o.end_time) at time zone 'Europe/Rome') - interval '30 minutes',
           '🏫 ' || o.display_name || ' esce alle ' || to_char(o.end_time, 'HH24:MI'),
           o.label
      from orari o
     where o.scuola and o.end_time is not null
    union all
    -- lavoro: 1h30 prima del check-in
    select ev.id, 'lavoro_90'::text, ev.household_id, ev.chi, ev.istante - interval '90 minutes',
           '✈️ Tra 1h30 check-in ' || to_char(ev.locale, 'HH24:MI'),
           coalesce(ev.title, 'Lavoro')
      from ev
     where ev.category = 'lavoro' and not ev.all_day
       and ev.duty_type in ('early', 'late', 'standby_early', 'standby_late')
       and coalesce(ev.note, '') !~* 'standby casa'
    union all
    -- volo domani: pranzo al sacco alle 20 della sera prima (solo a chi vola)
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
    -- eventi: alle 20 di un mese prima
    select ev.id, 'mese', ev.household_id, ev.chi,
           ((ev.locale::date - interval '1 month')::date + time '20:00') at time zone 'Europe/Rome',
           '📅 Tra un mese: ' || ev.title,
           to_char(ev.locale, 'DD/MM') || ' · ' || ev.quando_txt
      from ev
     where ev.category <> 'lavoro' and not ev.kin
    union all
    -- eventi: alle 20 di una settimana prima
    select ev.id, 'settimana', ev.household_id, ev.chi,
           ((ev.locale::date - 7) + time '20:00') at time zone 'Europe/Rome',
           '📅 Tra una settimana: ' || ev.title,
           to_char(ev.locale, 'DD/MM') || ' · ' || ev.quando_txt
      from ev
     where ev.category <> 'lavoro' and not ev.kin
    union all
    -- eventi: alle 20 di 3 giorni prima
    select ev.id, 'tre_giorni', ev.household_id, ev.chi,
           ((ev.locale::date - 3) + time '20:00') at time zone 'Europe/Rome',
           '📅 Tra 3 giorni: ' || ev.title,
           to_char(ev.locale, 'DD/MM') || ' · ' || ev.quando_txt
      from ev
     where ev.category <> 'lavoro' and not ev.kin
    union all
    -- eventi: alle 20 del giorno prima
    select ev.id, 'sera_prima', ev.household_id, ev.chi,
           ((ev.locale::date - 1) + time '20:00') at time zone 'Europe/Rome',
           '📅 Domani: ' || ev.title,
           ev.quando_txt
      from ev
     where ev.category <> 'lavoro'
    union all
    -- eventi: 2 ore prima
    select ev.id, 'due_ore', ev.household_id, ev.chi, ev.istante - interval '2 hours',
           '⏰ Tra 2 ore: ' || ev.title,
           ev.quando_txt
      from ev
     where ev.category <> 'lavoro' and not ev.all_day
    union all
    -- eventi: un'ora prima
    select ev.id, 'ora_prima', ev.household_id, ev.chi, ev.istante - interval '60 minutes',
           '⏰ Tra un''ora: ' || ev.title,
           ev.quando_txt
      from ev
     where ev.category <> 'lavoro' and not ev.all_day
    union all
    -- Kin: mezzogiorno del giorno prima
    select ev.id, 'kin_mezzogiorno_prima', ev.household_id, ev.chi,
           ((ev.locale::date - 1) + time '12:00') at time zone 'Europe/Rome',
           '🩺 Domani: ' || ev.title,
           case when ev.all_day then 'Tutto il giorno' else 'Alle ' || to_char(ev.locale, 'HH24:MI') end
             || coalesce(' · ' || nullif(ev.location, ''), '')
      from ev
     where ev.kin
    union all
    -- Kin: 2 ore prima
    select ev.id, 'kin_2h', ev.household_id, ev.chi,
           ev.istante - interval '2 hours',
           '🩺 Tra 2 ore: ' || ev.title,
           'Alle ' || to_char(ev.locale, 'HH24:MI') || coalesce(' · ' || nullif(ev.location, ''), '')
      from ev
     where not ev.all_day and ev.kin
  )
  select c.id, c.tipo, c.household_id, c.chi, c.titolo, c.testo
    from cand c
   where c.quando <= now() and c.quando > now() - interval '15 minutes'
     and not exists (select 1 from mags_app.push_sent s where s.event_id = c.id and s.tipo = c.tipo);
$$;

-- come prima, più l'indirizzo da aprire quando si tocca la notifica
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
  ),
  dest as (
    -- avvisi di MAGS: telefoni iscritti a MAGS
    select s.endpoint, s.p256dh, s.auth, d.titolo, d.testo,
           case when d.tipo like 'orario\_%' then './#cal'
                when d.tipo = 'sacco' then './#menu'
                else './#ev=' || d.event_id end as url
      from d join ins on ins.event_id = d.event_id and ins.tipo = d.tipo
      join mags_app.push_subscriptions s on s.household_id = d.household_id
     where d.tipo not like 'kin\_%'
       and (d.membri is null or s.member_id is null or s.member_id = any(d.membri)
            -- se c'è di mezzo un bambino lo sanno entrambi i genitori (non vale per il lavoro)
            or (d.tipo <> 'lavoro_90' and exists (select 1 from mags_app.members m
                  where m.id = any(d.membri) and m.member_type in ('bambino', 'neonato'))))
    union all
    -- avvisi di Kin: telefoni iscritti a Kin della stessa famiglia (senza indirizzo, come prima)
    select k.endpoint, k.p256dh, k.auth, d.titolo, d.testo, null
      from d join ins on ins.event_id = d.event_id and ins.tipo = d.tipo
      join public.kin_push_subscriptions k
        on k.household_id in (select c.household_id from public.kin_children c
                                join kin_bridge.child_map cm on cm.kin_child_id = c.id
                               where cm.mags_household_id = d.household_id)
     where d.tipo like 'kin\_%'
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth,
           'title', titolo, 'body', testo, 'url', url))), '[]'::jsonb)
    into v_items from dest;
  return jsonb_build_object('vapid_private', (select value from mags_app.app_secrets where name = 'vapid_private'),
                            'items', v_items);
end $$;

-- scadenze del mattino: toccando la notifica si apre Soldi › Scadenze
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
             'body', t.testo, 'url', './#scadenze')), '[]'::jsonb)
      into v_items
      from testi t join mags_app.push_subscriptions s on s.household_id = t.household_id;
  end if;
  return jsonb_build_object('vapid_private', (select value from mags_app.app_secrets where name = 'vapid_private'), 'items', v_items);
end $$;

notify pgrst, 'reload schema';

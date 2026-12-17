-- v1.4.1 (17/12/2026): la notifica "Domani voli: prepara il pranzo al sacco" non suggerisce più pollo o carne.
-- Ordine delle idee: 1) il pasto del volo nel menù (meal 'volo_<id>' di quel giorno);
-- 2) un piatto frequente della famiglia (almeno 2 volte nel menù), vegetariano e senza cibi che gonfiano.
--    Eccezioni decise da Marius: la carne va bene solo nei sughi della pasta (ragù, amatriciana, speck e panna);
--    salumi: nei giorni di volo solo bresaola e prosciutto crudo (più leggeri; mortadella e salame ungherese no);
--    cotolette e hamburger restano, con "(vegana per te)" perché lui li prende vegani;
-- 3) idee di riserva vegetariane.
-- Già eseguito su Supabase il 17/12/2026. Copia completa della funzione com'è ora nel database (Kin compreso).
CREATE OR REPLACE FUNCTION mags_app.push_eventi_dovuti()
 RETURNS TABLE(event_id uuid, tipo text, household_id uuid, membri uuid[], titolo text, testo text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'mags_app', 'public'
AS $function$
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
    select o.id, ('orario_in_' || to_char(o.oggi, 'YYYYMMDD'))::text as tipo, o.household_id, array[o.member_id] as chi,
           ((o.oggi + o.start_time) at time zone 'Europe/Rome') - interval '30 minutes' as quando,
           case when o.scuola then '🎒 ' else '🤸 ' end || o.display_name || ': ' || o.label || ' alle ' || to_char(o.start_time, 'HH24:MI') as titolo,
           coalesce('Fino alle ' || to_char(o.end_time, 'HH24:MI'), '') as testo
      from orari o
    union all
    select o.id, 'orario_out_' || to_char(o.oggi, 'YYYYMMDD'), o.household_id, array[o.member_id],
           ((o.oggi + o.end_time) at time zone 'Europe/Rome') - interval '30 minutes',
           '🏫 ' || o.display_name || ' esce alle ' || to_char(o.end_time, 'HH24:MI'),
           o.label
      from orari o
     where o.scuola and o.end_time is not null
    union all
    select ev.id, 'lavoro_90'::text, ev.household_id, ev.chi, ev.istante - interval '90 minutes',
           '✈️ Tra 1h30 check-in ' || to_char(ev.locale, 'HH24:MI'),
           coalesce(ev.title, 'Lavoro')
      from ev
     where ev.category = 'lavoro' and not ev.all_day
       and ev.duty_type in ('early', 'late', 'standby_early', 'standby_late')
       and coalesce(ev.note, '') !~* 'standby casa'
    union all
    select ev.id, 'sacco', ev.household_id, ev.chi,
           ((ev.locale::date - 1) + time '20:00') at time zone 'Europe/Rome',
           '🥪 Domani voli: prepara il pranzo al sacco',
           'Check-in ' || to_char(ev.locale, 'HH24:MI') || '. ' ||
           coalesce(
             -- 1) il pasto del volo scritto nel menù della settimana
             (select 'Nel menù: ' || m.dish
                from mags_app.menu_entries m
               where m.household_id = ev.household_id
                 and m.entry_date = ev.locale::date
                 and m.meal = any (select 'volo_' || x::text from unnest(ev.chi) x)
                 and nullif(trim(m.dish), '') is not null
               limit 1),
             -- 2) un piatto frequente di famiglia adatto (niente carne/pesce, niente cibi che gonfiano)
             (select 'Idea: ' || f.dish || case when lower(f.dish) ~ 'cotolett|hamburger' then ' (vegana per te)' else '' end
                from (select min(m.dish) as dish, row_number() over (order by lower(trim(m.dish))) as n,
                             count(*) over () as tot
                        from mags_app.menu_entries m
                       where m.household_id = ev.household_id
                         and (m.meal in ('pranzo', 'cena') or m.meal like 'volo\_%')
                       group by lower(trim(m.dish))
                      having count(*) >= 2
                         and lower(trim(m.dish)) !~ 'pollo|tacchin|carne|manzo|maiale|vitello|polpett|prosciutt(?!o crudo)|salam|mortadell|affettat|wurstel|würstel|hot ?dog|nugget|nagged|salsicc|brodo|perisoare|ciorba|pesce|salmone|tonno|merluzz|bastoncin|gamber|lenticch|fagiol|ceci|piselli|legum|cavol|broccol|cipoll|peperon|zuppa|minestr|pizza|mare|lasagn'
                         -- sughi con carne (ragù, amatriciana, speck…) solo nella pasta: lì Marius li mangia
                         and not (lower(trim(m.dish)) ~ 'ragù|ragu|amatrician|carbonara|speck|pancett|guancial'
                                  and lower(trim(m.dish)) !~ 'pasta|spaghett|penne|fusill|tagliatell|gnocch')) f
               where f.n = 1 + (extract(doy from ev.locale)::int % f.tot)),
             -- 3) idee di riserva, tutte vegetariane e leggere
             'Idea: ' || (array['insalata di riso','cous cous con zucchine','frittata di zucchine',
                                'pasta fredda con pomodorini e mozzarella','piadina con mozzarella e pomodoro',
                                'panino integrale con formaggio e zucchine grigliate','yogurt greco, frutta e frutta secca',
                                'panino con bresaola e rucola','piadina con prosciutto crudo e mozzarella'])
                         [1 + (extract(doy from ev.locale)::int % 9)]
           )
      from ev
     where ev.category = 'lavoro' and not ev.all_day and ev.duty_type in ('early', 'late')
    union all
    select ev.id, 'mese', ev.household_id, ev.chi,
           ((ev.locale::date - interval '1 month')::date + time '20:00') at time zone 'Europe/Rome',
           '📅 Tra un mese: ' || ev.title,
           to_char(ev.locale, 'DD/MM') || ' · ' || ev.quando_txt
      from ev
     where ev.category <> 'lavoro' and not ev.kin
    union all
    select ev.id, 'settimana', ev.household_id, ev.chi,
           ((ev.locale::date - 7) + time '20:00') at time zone 'Europe/Rome',
           '📅 Tra una settimana: ' || ev.title,
           to_char(ev.locale, 'DD/MM') || ' · ' || ev.quando_txt
      from ev
     where ev.category <> 'lavoro' and not ev.kin
    union all
    select ev.id, 'tre_giorni', ev.household_id, ev.chi,
           ((ev.locale::date - 3) + time '20:00') at time zone 'Europe/Rome',
           '📅 Tra 3 giorni: ' || ev.title,
           to_char(ev.locale, 'DD/MM') || ' · ' || ev.quando_txt
      from ev
     where ev.category <> 'lavoro' and not ev.kin
    union all
    select ev.id, 'sera_prima', ev.household_id, ev.chi,
           ((ev.locale::date - 1) + time '20:00') at time zone 'Europe/Rome',
           '📅 Domani: ' || ev.title,
           ev.quando_txt
      from ev
     where ev.category <> 'lavoro'
    union all
    select ev.id, 'due_ore', ev.household_id, ev.chi, ev.istante - interval '2 hours',
           '⏰ Tra 2 ore: ' || ev.title,
           ev.quando_txt
      from ev
     where ev.category <> 'lavoro' and not ev.all_day
    union all
    select ev.id, 'ora_prima', ev.household_id, ev.chi, ev.istante - interval '60 minutes',
           '⏰ Tra un''ora: ' || ev.title,
           ev.quando_txt
      from ev
     where ev.category <> 'lavoro' and not ev.all_day
    union all
    select ev.id, 'kin_mezzogiorno_prima', ev.household_id, ev.chi,
           ((ev.locale::date - 1) + time '12:00') at time zone 'Europe/Rome',
           '🩺 Domani: ' || ev.title,
           case when ev.all_day then 'Tutto il giorno' else 'Alle ' || to_char(ev.locale, 'HH24:MI') end
             || coalesce(' · ' || nullif(ev.location, ''), '')
      from ev
     where ev.kin
    union all
    select ev.id, 'kin_2h', ev.household_id, ev.chi,
           ev.istante - interval '2 hours',
           '🩺 Tra 2 ore: ' || ev.title,
           'Alle ' || to_char(ev.locale, 'HH24:MI') || coalesce(' · ' || nullif(ev.location, ''), '')
      from ev
     where not ev.all_day and ev.kin
    union all
    -- Kin: è ora di dormire (inizio della finestra prevista dall'app, salvata sul risveglio)
    select e.id, 'kin_nanna', cm.mags_household_id, null::uuid[],
           to_timestamp((e.data->>'next_due')::bigint / 1000.0),
           '😴 ' || c.name || ': è ora di dormire',
           'Sveglio dalle ' || to_char(to_timestamp((e.data->>'end_ts')::bigint / 1000.0) at time zone 'Europe/Rome', 'HH24:MI')
             || coalesce(' · finestra fino alle ' || to_char(to_timestamp((e.data->>'next_due_end')::bigint / 1000.0) at time zone 'Europe/Rome', 'HH24:MI'), '')
      from public.kin_events e
      join public.kin_children c on c.id = e.child_id
      join kin_bridge.child_map cm on cm.kin_child_id = c.id
     where e.kind = 'sleep'
       and jsonb_typeof(e.data->'next_due') = 'number'
       and jsonb_typeof(e.data->'end_ts') = 'number'
       and e.ts > (extract(epoch from now()) * 1000)::bigint - 86400000
       and not exists (select 1 from public.kin_events e2
                        where e2.child_id = e.child_id and e2.kind = 'sleep' and e2.ts > e.ts)
    union all
    -- Kin: dorme in braccio da 20 minuti → potresti provare a posarlo (una volta per ogni addormentamento)
    select e.id, 'kin_posa_' || s.since, cm.mags_household_id, null::uuid[],
           to_timestamp((s.since + 20 * 60000) / 1000.0),
           '💡 ' || c.name || ': potresti provare a posarlo',
           'Dorme da 20 minuti ' || case when e.data->>'place' = 'carrier' then 'in fascia' else 'in braccio' end
             || '. Guarda se braccia e mani sono molli e il respiro è regolare.'
      from public.kin_events e
      join public.kin_children c on c.id = e.child_id
      join kin_bridge.child_map cm on cm.kin_child_id = c.id
      cross join lateral (
        select greatest(e.ts, coalesce(max((p->>'e')::bigint), 0)) as since
          from jsonb_array_elements(case when jsonb_typeof(e.data->'pauses') = 'array' then e.data->'pauses' else '[]'::jsonb end) p
         where jsonb_typeof(p->'e') = 'number'
      ) s
     where e.kind = 'sleep'
       and jsonb_typeof(e.data->'end_ts') is distinct from 'number'
       and coalesce(e.data->>'place', 'arms') in ('arms', 'carrier')
       and e.ts > (extract(epoch from now()) * 1000)::bigint - 86400000
       and not exists (select 1
                         from jsonb_array_elements(case when jsonb_typeof(e.data->'pauses') = 'array' then e.data->'pauses' else '[]'::jsonb end) p
                        where jsonb_typeof(p->'e') is distinct from 'number')
  )
  select c.id, c.tipo, c.household_id, c.chi, c.titolo, c.testo
    from cand c
   where c.quando <= now() and c.quando > now() - interval '15 minutes'
     and not exists (select 1 from mags_app.push_sent s where s.event_id = c.id and s.tipo = c.tipo);
$function$;

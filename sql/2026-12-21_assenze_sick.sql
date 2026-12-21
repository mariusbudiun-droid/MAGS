-- MAGS v1.9.0 — assenze per giorno, Sick sui turni, notifiche coerenti
-- Nessuna istruzione distruttiva. La funzione push_eventi_dovuti viene modificata sul posto
-- (non riscritta), così restano intatte le parti aggiunte da Kin.
begin;

-- 1) eccezioni agli orari: motivo, attività interessata, entrata/uscita diversa, evento collegato
alter table mags_app.schedule_exceptions
  add column if not exists motivo text,          -- 'malattia' o null
  add column if not exists attivita text,        -- null = tutte; 'scuola'; oppure il nome dell'attività
  add column if not exists entra_time time,      -- entra più tardi
  add column if not exists esce_time time,       -- esce prima
  add column if not exists event_id uuid references mags_app.events(id) on delete cascade;
create index if not exists schedule_exceptions_event_idx on mags_app.schedule_exceptions(event_id);

-- 2) turno segnato Sick: resta in calendario ma senza avvisi
alter table mags_app.events add column if not exists sick boolean not null default false;

-- 3) se l'appuntamento cambia giorno, l'eccezione collegata lo segue
create or replace function mags_app.sposta_eccezioni_evento() returns trigger
language plpgsql set search_path to 'mags_app', 'public' as $f$
begin
  update mags_app.schedule_exceptions
     set start_date = (new.start_at at time zone 'UTC')::date,
         end_date = greatest((new.start_at at time zone 'UTC')::date, (coalesce(new.end_at, new.start_at) at time zone 'UTC')::date)
   where event_id = new.id;
  return null;
end $f$;
create or replace trigger sposta_eccezioni after update of start_at, end_at on mags_app.events
  for each row when (old.start_at is distinct from new.start_at or old.end_at is distinct from new.end_at)
  execute function mags_app.sposta_eccezioni_evento();

-- 4) notifiche: niente check-in e pranzo al sacco se Sick; scuola e attività seguono le eccezioni
do $do$
declare
  d text := pg_get_functiondef('mags_app.push_eventi_dovuti()'::regprocedure);
  a text; b text;
begin
  a := 'where ev.category = ''lavoro'' and not ev.all_day';
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 2 then raise exception 'turni: testo non trovato'; end if;
  d := replace(d, a, a || ' and not ev.sick');

  a := 'select s.*, m.household_id, m.display_name,';
  if position(a in d) = 0 then raise exception 'orari: testo non trovato'; end if;
  d := replace(d, a, 'select s.id, s.member_id, s.label, greatest(s.start_time, ecc.entra) as start_time,
           least(s.end_time, ecc.esce) as end_time, m.household_id, m.display_name,');

  a := 'join mags_app.members m on m.id = s.member_id
     where s.active';
  if position(a in d) = 0 then raise exception 'join: testo non trovato'; end if;
  d := replace(d, a, 'join mags_app.members m on m.id = s.member_id
      cross join lateral (
        select bool_or(x.entra_time is null and x.esce_time is null) as via,
               max(x.entra_time) as entra, min(x.esce_time) as esce
          from mags_app.schedule_exceptions x
         where x.member_id = s.member_id
           and (now() at time zone ''Europe/Rome'')::date between x.start_date and x.end_date
           and (x.attivita is null or x.attivita = s.label
                or (x.attivita = ''scuola'' and (s.label || '' '' || coalesce(s.kind, '''')) ~* ''scuola|infanzia|nido|elem|medie''))
      ) ecc
     where s.active');

  b := substring(d from 'and not exists \(select 1 from mags_app\.schedule_exceptions x\s+where x\.member_id = s\.member_id\s+and \(now\(\) at time zone ''Europe/Rome''\)::date between x\.start_date and x\.end_date\)');
  if b is null then raise exception 'eccezioni: testo non trovato'; end if;
  d := replace(d, b, 'and not coalesce(ecc.via, false)
       and (s.end_time is null or greatest(s.start_time, ecc.entra) < least(s.end_time, ecc.esce))');
  execute d;
end $do$;
commit;

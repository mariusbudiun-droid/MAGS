-- ============================================================
-- MAGS — Ogni persona sceglie quali notifiche ricevere (beta78)
-- mags_app.notify_prefs: per ogni membro l'elenco delle notifiche spente (off).
-- Chiavi: mese, settimana, tre_giorni, sera_prima, due_ore, ora_prima (eventi),
--         lavoro_90 (check-in), sacco (pranzo al sacco), orari (scuola e attività),
--         scadenze (avviso delle 8), applepay (spese Apple Pay).
-- I telefoni iscritti senza membro ricevono tutto, come prima.
-- Nessuna istruzione distruttiva.
-- ============================================================
create table if not exists mags_app.notify_prefs (
  member_id uuid primary key references mags_app.members(id) on delete cascade,
  off text[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table mags_app.notify_prefs enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'mags_app' and tablename = 'notify_prefs' and policyname = 'p_all') then
    create policy p_all on mags_app.notify_prefs for all to authenticated
      using (mags_app.is_member(mags_app.member_household(member_id)))
      with check (mags_app.is_member(mags_app.member_household(member_id)));
  end if;
end $$;
grant select, insert, update on mags_app.notify_prefs to authenticated;

-- vero se quel telefono (del membro p_member) ha spento la notifica p_key
create or replace function mags_app.notifica_spenta(p_member uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = mags_app, public
as $$
  select coalesce((select p_key = any(n.off) from mags_app.notify_prefs n where n.member_id = p_member), false);
$$;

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
    -- avvisi di MAGS: telefoni iscritti a MAGS, tolte le notifiche spente dalla persona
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
       and not mags_app.notifica_spenta(s.member_id,
             case when d.tipo like 'orario\_%' then 'orari' else d.tipo end)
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
      from testi t join mags_app.push_subscriptions s on s.household_id = t.household_id
     where not mags_app.notifica_spenta(s.member_id, 'scadenze');
  end if;
  return jsonb_build_object('vapid_private', (select value from mags_app.app_secrets where name = 'vapid_private'), 'items', v_items);
end $$;

create or replace function mags_app.push_applepay(p_secret text, p_title text, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = mags_app, public
as $$
declare
  v_hh uuid;
  v_items jsonb;
begin
  if p_secret is distinct from (select value from mags_app.app_secrets where name = 'applepay') then
    raise exception 'codice non valido';
  end if;
  select household_id into v_hh from mags_app.accounts where kind = 'comune' limit 1;

  select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
           'title', left(coalesce(nullif(p_title, ''), 'MAGS'), 60),
           'body', left(coalesce(p_body, ''), 200))), '[]'::jsonb)
    into v_items
    from mags_app.push_subscriptions s
   where s.household_id = v_hh
     and not mags_app.notifica_spenta(s.member_id, 'applepay');

  return jsonb_build_object('vapid_private', (select value from mags_app.app_secrets where name = 'vapid_private'),
                            'items', v_items);
end $$;

notify pgrst, 'reload schema';

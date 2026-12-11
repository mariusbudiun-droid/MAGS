-- ============================================================
-- MAGS — Notifiche calendario: eventi con i bambini a tutti e due i genitori
-- Lavoro: solo a chi ha il turno (invariato).
-- ============================================================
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


notify pgrst, 'reload schema';

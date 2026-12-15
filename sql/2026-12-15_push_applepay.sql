-- ============================================================
-- MAGS — Notifica push di MAGS quando arriva una spesa Apple Pay
-- /api/apple-pay, dopo aver salvato la spesa, chiama questa funzione
-- con lo stesso codice di Apple Pay e riceve i telefoni iscritti alle notifiche.
-- Nessuna istruzione distruttiva.
-- ============================================================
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
   where s.household_id = v_hh;

  return jsonb_build_object('vapid_private', (select value from mags_app.app_secrets where name = 'vapid_private'),
                            'items', v_items);
end $$;

grant execute on function mags_app.push_applepay(text, text, text) to anon;
notify pgrst, 'reload schema';

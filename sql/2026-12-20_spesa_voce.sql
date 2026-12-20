-- v1.6.0 — Spesa a voce (Alexa / Siri)
-- La skill Alexa privata e il Comando rapido di Siri chiamano /api/voce-spesa,
-- che chiama questa funzione con il codice segreto 'voce' (in app_secrets, mai nel repo).
-- Il testo detto ("latte, pane e uova") viene diviso in voci e messo in lista Spesa
-- (o Farmacia se finisce con "alla farmacia"), senza doppioni.
-- Se la voce esiste nella Dispensa con stato ✅, passa a "poco" (come fa l'app).

insert into mags_app.app_secrets(name, value)
values ('voce', encode(extensions.gen_random_bytes(9), 'hex'))
on conflict (name) do nothing;

create or replace function mags_app.voce_spesa_add(p_secret text, p_testo text, p_fonte text default 'voce')
returns text
language plpgsql
security definer
set search_path = mags_app, public
as $$
declare
  v_secret text; v_hh uuid; v_list uuid; v_lista text := 'Spesa';
  t text; parte text; nome text; aggiunti text[] := '{}'; gia text[] := '{}';
  v_fonte text := case when lower(coalesce(p_fonte,'')) in ('alexa','siri') then lower(p_fonte) else 'voce' end;
begin
  select value into v_secret from app_secrets where name = 'voce';
  if v_secret is null or p_secret is distinct from v_secret then raise exception 'codice non valido'; end if;

  t := lower(btrim(coalesce(p_testo, '')));
  t := regexp_replace(t, '^(per favore |aggiungi |aggiungere |metti |mettere |scrivi )+', '');
  if t ~ '\s(al|alla|nella|in)\s+(lista\s+(della\s+|di\s+)?)?farmacia\.?$' then
    v_lista := 'Farmacia';
  end if;
  t := regexp_replace(t, '\s(al|alla|nella|in)\s+(lista\s+(della\s+|di\s+)?)?(spesa|farmacia)\.?$', '');
  t := regexp_replace(t, '\s(alla|nella)\s+lista\.?$', '');
  if t = '' then return 'Non ho capito cosa aggiungere.'; end if;

  select id, household_id into v_list, v_hh from shopping_lists where name = v_lista limit 1;
  if v_list is null then return 'Non trovo la lista ' || v_lista || ' in MAGS.'; end if;

  foreach parte in array regexp_split_to_array(t, '\s*(,|;|\se\s|\sed\s|\spoi\s)\s*') loop
    nome := btrim(regexp_replace(parte, '^((il|lo|la|i|gli|le|un|uno|una|del|dello|della|dei|degli|delle)\s+|(dell|l|un)''\s*)', ''));
    nome := btrim(nome, ' .!?');
    continue when nome = '' or length(nome) > 80;
    nome := upper(left(nome, 1)) || substr(nome, 2);
    if exists (select 1 from shopping_items where list_id = v_list and not checked and lower(btrim(name)) = lower(nome)) then
      gia := gia || nome; continue;
    end if;
    insert into shopping_items(list_id, name, checked, source) values (v_list, nome, false, v_fonte);
    update pantry_items set status = 'poco' where household_id = v_hh and status = 'ok' and lower(btrim(name)) = lower(nome);
    aggiunti := aggiunti || nome;
  end loop;

  if array_length(aggiunti, 1) is null and array_length(gia, 1) is null then return 'Non ho capito cosa aggiungere.'; end if;
  return btrim(
    case when array_length(aggiunti,1) > 0 then 'Aggiunto ' || array_to_string(aggiunti, ', ') || ' alla lista ' || v_lista || '.' else '' end
    || case when array_length(gia,1) > 0 then ' ' || array_to_string(gia, ', ') || (case when array_length(gia,1) > 1 then ' c''erano' else ' c''era' end) || ' già.' else '' end);
end $$;

grant execute on function mags_app.voce_spesa_add(text, text, text) to anon;

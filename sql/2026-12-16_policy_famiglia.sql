-- MAGS · 16/12/2026 · i dati della famiglia li legge e modifica solo la famiglia.
-- Toglie le policy "using (true)" su households, members, household_members.
-- Le funzioni is_member/is_admin sono SECURITY DEFINER: niente ricorsione.
-- Le funzioni push/cron/Apple Pay (security definer) e Kin non sono toccate.
-- Per tornare indietro: sql/2026-12-16_policy_famiglia_backup.sql

begin;

-- households: resta p_all (is_member(id))
drop policy if exists hh_all on mags_app.households;

-- members: resta p_all (is_member(household_id))
drop policy if exists mem_all on mags_app.members;

-- household_members: ognuno vede i collegamenti della propria famiglia
-- (e il proprio); aggiungere/togliere account solo per gli admin.
drop policy if exists hm_all on mags_app.household_members;
drop policy if exists p_mod  on mags_app.household_members;
drop policy if exists p_sel  on mags_app.household_members;

create policy hm_select on mags_app.household_members for select to authenticated
  using (mags_app.is_member(household_id) or user_id = auth.uid());
create policy hm_admin on mags_app.household_members for all to authenticated
  using (mags_app.is_admin(household_id))
  with check (mags_app.is_admin(household_id));

commit;

-- Nota: un nuovo account (es. Alice) non può più "unirsi" da solo dall'app.
-- Va collegato a mano: riaprire le registrazioni, poi
-- insert into mags_app.household_members (household_id, member_id, user_id, role) values (...);

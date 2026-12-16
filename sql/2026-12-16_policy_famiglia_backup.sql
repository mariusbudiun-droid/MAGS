-- MAGS · policy com'erano PRIMA del 16/12/2026 (punto di ritorno).
-- Per tornare indietro: incollare nel SQL Editor ed eseguire.
-- (I dati delle tabelle sono salvati a parte, fuori dal repo.)

-- households
drop policy if exists hh_select on mags_app.households;
drop policy if exists hh_update on mags_app.households;
create policy hh_all on mags_app.households for all to authenticated using (true) with check (true);
-- (p_all resta: using mags_app.is_member(id))

-- members
drop policy if exists mem_select on mags_app.members;
drop policy if exists mem_write on mags_app.members;
create policy mem_all on mags_app.members for all to authenticated using (true) with check (true);
-- (p_all resta: using mags_app.is_member(household_id))

-- household_members
drop policy if exists hm_select on mags_app.household_members;
drop policy if exists hm_admin on mags_app.household_members;
create policy hm_all on mags_app.household_members for all to authenticated using (true) with check (true);
create policy p_mod on mags_app.household_members for all to authenticated
  using (mags_app.is_member(household_id) or user_id = auth.uid())
  with check (mags_app.is_member(household_id) or user_id = auth.uid());
create policy p_sel on mags_app.household_members for select to authenticated
  using (mags_app.is_member(household_id));

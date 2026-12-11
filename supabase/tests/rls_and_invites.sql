-- Integration test script for FinPlannr schema, RLS isolation, invitations, and audit FKs.
-- Run against a Supabase Postgres instance after applying 0001_init_finplannr.sql:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_and_invites.sql

begin;

do $$
declare
  v_user_a uuid := '11111111-1111-4111-8111-111111111111';
  v_user_b uuid := '22222222-2222-4222-8222-222222222222';
  v_user_c uuid := '33333333-3333-4333-8333-333333333333';

  v_hh1 uuid;
  v_hh2 uuid;
  v_wallet_id uuid;
  v_snapshot_id uuid;
  v_entry_id uuid;
  v_cat_count integer;
  v_mortgage_count integer;
  v_row_count integer;
  v_invite_status text;
  v_role text;
  v_updated_by uuid;
begin
  -- Create 3 synthetic auth users
  insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (v_user_a, 'authenticated', 'authenticated', 'user_a@example.test', '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_user_b, 'authenticated', 'authenticated', 'user_b@example.test', '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_user_c, 'authenticated', 'authenticated', 'user_c@example.test', '{}'::jsonb, '{}'::jsonb, now(), now())
  on conflict (id) do nothing;

  -- ==========================================================================
  -- 1. User A creates Household 1 as owner & verifies seeded defaults
  -- ==========================================================================
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  v_hh1 := public.create_household_with_owner('Keluarga A', 'Andi', null);
  assert v_hh1 is not null, 'Expected Household 1 ID';

  select count(*) into v_cat_count
  from public.categories
  where household_id = v_hh1 and is_default = true;
  assert v_cat_count = 15, format('Expected 15 seeded category groups, got %s', v_cat_count);

  select count(*) into v_mortgage_count
  from public.entries e
  join public.categories c on c.id = e.category_id
  where e.household_id = v_hh1
    and c.group_key = 'debt_installment'
    and e.name = 'Rumah/Apartemen'
    and e.is_mortgage = true;
  assert v_mortgage_count = 1, 'Expected Rumah/Apartemen seeded with is_mortgage = true';

  select s.id into v_snapshot_id
  from public.snapshots s
  where s.household_id = v_hh1
  limit 1;
  assert v_snapshot_id is not null, 'Expected initial monthly snapshot';

  insert into public.wallets (household_id, name, type, balance)
  values (v_hh1, 'BCA Utama', 'bank', 15000000)
  returning id into v_wallet_id;

  select e.id into v_entry_id
  from public.entries e
  join public.categories c on c.id = e.category_id
  where e.household_id = v_hh1
    and c.group_key = 'household'
    and e.name = 'Makan Keluarga'
  limit 1;

  update public.entries
     set amount = 4000000,
         updated_by = v_user_a
   where id = v_entry_id;

  insert into public.transactions (
    household_id, snapshot_id, wallet_id, entry_id,
    kind, payment_method, merchant_or_note, amount, created_by
  )
  values (
    v_hh1, v_snapshot_id, v_wallet_id, v_entry_id,
    'expense', 'qris', 'Belanja Mingguan', 250000, v_user_a
  );

  -- Create a valid invite and an expired invite
  insert into public.invitations (household_id, token, created_by, expires_at)
  values
    (v_hh1, 'valid-token-hh1', v_user_a, now() + interval '7 days'),
    (v_hh1, 'expired-token-hh1', v_user_a, now() - interval '1 minute');

  select status into v_invite_status
  from public.get_invitation_details('valid-token-hh1');
  assert v_invite_status = 'valid', format('Expected valid status, got %s', v_invite_status);

  select status into v_invite_status
  from public.get_invitation_details('expired-token-hh1');
  assert v_invite_status = 'expired', format('Expected expired status, got %s', v_invite_status);

  select status into v_invite_status
  from public.get_invitation_details('missing-token');
  assert v_invite_status = 'not_found', format('Expected not_found status, got %s', v_invite_status);

  -- ==========================================================================
  -- 2. Invitation acceptance, expiry, reuse, and 1-household-per-user checks
  -- ==========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);

  -- Expired invite must fail
  begin
    perform public.accept_invitation('expired-token-hh1', 'Budi', null);
    raise exception 'Expected expired invitation to be rejected';
  exception when others then
    assert position('expired' in lower(sqlerrm)) > 0, format('Unexpected error for expired invite: %s', sqlerrm);
  end;

  -- Valid invite succeeds for User B
  assert public.accept_invitation('valid-token-hh1', 'Budi', null) = v_hh1,
    'Expected accept_invitation to return Household 1';

  select status into v_invite_status
  from public.get_invitation_details('valid-token-hh1');
  assert v_invite_status = 'used', format('Expected used status after acceptance, got %s', v_invite_status);

  -- User B cannot create a second household
  begin
    perform public.create_household_with_owner('Keluarga Lain', 'Budi', null);
    raise exception 'Expected 1-household-per-user check to block second household';
  exception when others then
    assert position('already belongs' in lower(sqlerrm)) > 0, format('Unexpected error: %s', sqlerrm);
  end;

  -- User C cannot reuse already-used invite
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_c::text, 'role', 'authenticated')::text, true);
  begin
    perform public.accept_invitation('valid-token-hh1', 'Citra', null);
    raise exception 'Expected used invitation to be rejected';
  exception when others then
    assert position('already been used' in lower(sqlerrm)) > 0, format('Unexpected error for used invite: %s', sqlerrm);
  end;

  -- ==========================================================================
  -- 3. Cross-household RLS isolation (User C in Household 2 vs Household 1)
  -- ==========================================================================
  v_hh2 := public.create_household_with_owner('Keluarga C', 'Citra', null);
  assert v_hh2 is not null and v_hh2 <> v_hh1, 'Expected separate Household 2';

  -- User C creates an invite for Household 2; User B (already in HH1) cannot accept it
  insert into public.invitations (household_id, token, created_by)
  values (v_hh2, 'valid-token-hh2', v_user_c);

  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
  begin
    perform public.accept_invitation('valid-token-hh2', 'Budi', null);
    raise exception 'Expected 1-household-per-user check to reject User B joining HH2';
  exception when others then
    assert position('already belongs' in lower(sqlerrm)) > 0, format('Unexpected error: %s', sqlerrm);
  end;

  -- Impersonate User C and verify zero visibility/mutation on Household 1
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_c::text, 'role', 'authenticated')::text, true);

  select count(*) into v_row_count from public.households where id = v_hh1;
  assert v_row_count = 0, 'Cross-household SELECT on households leaked HH1';

  select count(*) into v_row_count from public.household_members where household_id = v_hh1;
  assert v_row_count = 0, 'Cross-household SELECT on household_members leaked HH1';

  select count(*) into v_row_count from public.invitations where household_id = v_hh1;
  assert v_row_count = 0, 'Cross-household SELECT on invitations leaked HH1';

  select count(*) into v_row_count from public.categories where household_id = v_hh1;
  assert v_row_count = 0, 'Cross-household SELECT on categories leaked HH1';

  select count(*) into v_row_count from public.snapshots where household_id = v_hh1;
  assert v_row_count = 0, 'Cross-household SELECT on snapshots leaked HH1';

  select count(*) into v_row_count from public.entries where household_id = v_hh1;
  assert v_row_count = 0, 'Cross-household SELECT on entries leaked HH1';

  select count(*) into v_row_count from public.wallets where household_id = v_hh1;
  assert v_row_count = 0, 'Cross-household SELECT on wallets leaked HH1';

  select count(*) into v_row_count from public.transactions where household_id = v_hh1;
  assert v_row_count = 0, 'Cross-household SELECT on transactions leaked HH1';

  update public.wallets set balance = 1 where household_id = v_hh1;
  get diagnostics v_row_count = row_count;
  assert v_row_count = 0, 'Cross-household UPDATE on wallets modified HH1';

  delete from public.entries where household_id = v_hh1;
  get diagnostics v_row_count = row_count;
  assert v_row_count = 0, 'Cross-household DELETE on entries modified HH1';

  begin
    insert into public.wallets (household_id, name, type, balance)
    values (v_hh1, 'Injected Wallet', 'cash', 100);
    raise exception 'Expected RLS to block cross-household INSERT into wallets';
  exception when insufficient_privilege then
    null;
  end;

  -- ==========================================================================
  -- 4. Member privilege escalation guard, default category guard & transfer
  -- ==========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);

  begin
    update public.household_members
       set role = 'owner'
     where user_id = v_user_b;
    raise exception 'Expected direct role escalation to fail';
  exception when others then
    assert position('membership rpcs' in lower(sqlerrm)) > 0, format('Unexpected error: %s', sqlerrm);
  end;

  delete from public.categories
   where household_id = v_hh1 and is_default = true;
  get diagnostics v_row_count = row_count;
  assert v_row_count = 0, 'Default category should not be hard-deletable';

  -- Owner transfers ownership to User B
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform public.transfer_household_ownership(v_user_b);

  select role into v_role from public.household_members where user_id = v_user_b;
  assert v_role = 'owner', format('Expected User B to be owner, got %s', v_role);

  select role into v_role from public.household_members where user_id = v_user_a;
  assert v_role = 'member', format('Expected User A to be member, got %s', v_role);

  -- ==========================================================================
  -- 5. ON DELETE SET NULL audit trail check
  -- ==========================================================================
  execute 'reset role';
  delete from auth.users where id = v_user_a;

  select updated_by into v_updated_by
  from public.entries
  where id = v_entry_id;
  assert v_updated_by is null, 'Expected entries.updated_by to be SET NULL when user deleted';

  select count(*) into v_row_count
  from public.transactions
  where household_id = v_hh1 and created_by is null;
  assert v_row_count = 1, 'Expected transaction to remain with created_by = NULL';
end $$;

rollback;

-- FinPlannr migration 0002: Tighten owner self-delete RLS, reset membership GUC,
-- and add leave_household() + delete_my_account() RPCs honoring F7.

-- ============================================================================
-- 1. Helper & Tightened Delete Policy on household_members (F7)
-- ============================================================================

create or replace function public.household_member_count(p_household_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
  from public.household_members hm
  where hm.household_id = p_household_id;
$$;

drop policy if exists households_delete_owner on public.households;

create policy households_delete_owner
  on public.households for delete
  to authenticated
  using (
    id = public.current_user_household_id()
    and public.is_household_owner(id)
    and public.household_member_count(id) <= 1
  );

drop policy if exists household_members_delete_self_or_owner on public.household_members;

create policy household_members_delete_self_or_owner
  on public.household_members for delete
  to authenticated
  using (
    household_id = public.current_user_household_id()
    and (
      (
        user_id = auth.uid()
        and (
          not public.is_household_owner(household_id)
          or public.household_member_count(household_id) <= 1
        )
      )
      or (
        user_id <> auth.uid()
        and public.is_household_owner(household_id)
      )
    )
  );

-- ============================================================================
-- 2. Reset finplannr.allow_membership_mutation after updates in transfer RPC
-- ============================================================================

create or replace function public.transfer_household_ownership(p_new_owner_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller_id uuid := auth.uid();
  v_household_id uuid;
begin
  if v_caller_id is null then
    raise exception 'Authentication required';
  end if;

  select hm.household_id
    into v_household_id
    from public.household_members hm
   where hm.user_id = v_caller_id
     and hm.role = 'owner'
     for update;

  if v_household_id is null then
    raise exception 'Only the current household owner can transfer ownership';
  end if;

  if p_new_owner_user_id = v_caller_id then
    raise exception 'New owner must be another household member';
  end if;

  if not exists (
    select 1
    from public.household_members hm
    where hm.household_id = v_household_id
      and hm.user_id = p_new_owner_user_id
  ) then
    raise exception 'Target user is not a member of this household';
  end if;

  perform set_config('finplannr.allow_membership_mutation', 'true', true);

  update public.household_members
     set role = 'member'
   where household_id = v_household_id
     and user_id = v_caller_id;

  update public.household_members
     set role = 'owner'
   where household_id = v_household_id
     and user_id = p_new_owner_user_id;

  perform set_config('finplannr.allow_membership_mutation', '', true);
exception
  when others then
    perform set_config('finplannr.allow_membership_mutation', '', true);
    raise;
end;
$$;

-- ============================================================================
-- 3. leave_household() & delete_my_account() RPCs (F7)
-- ============================================================================

create or replace function public.leave_household()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_household_id uuid;
  v_role text;
  v_member_count integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select hm.household_id, hm.role
    into v_household_id, v_role
    from public.household_members hm
   where hm.user_id = v_user_id
     for update;

  if not found then
    raise exception 'User does not belong to any household';
  end if;

  select count(*)::integer
    into v_member_count
    from public.household_members hm
   where hm.household_id = v_household_id;

  if v_role = 'owner' and v_member_count > 1 then
    raise exception 'Owner must transfer ownership before leaving household';
  end if;

  if v_role = 'owner' and v_member_count <= 1 then
    delete from public.households h
     where h.id = v_household_id;
  else
    delete from public.household_members hm
     where hm.household_id = v_household_id
       and hm.user_id = v_user_id;
  end if;
end;
$$;

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_household_id uuid;
  v_role text;
  v_member_count integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select hm.household_id, hm.role
    into v_household_id, v_role
    from public.household_members hm
   where hm.user_id = v_user_id
     for update;

  if found then
    select count(*)::integer
      into v_member_count
      from public.household_members hm
     where hm.household_id = v_household_id;

    if v_role = 'owner' and v_member_count > 1 then
      raise exception 'Owner must transfer ownership before deleting account';
    end if;

    if v_role = 'owner' and v_member_count <= 1 then
      delete from public.households h
       where h.id = v_household_id;
    else
      delete from public.household_members hm
       where hm.household_id = v_household_id
         and hm.user_id = v_user_id;
    end if;
  end if;

  -- Remove auth.users row when function owner has permission (sets audit FKs to NULL).
  -- On hosted environments where auth.users deletion requires Admin API, caller also signs out.
  begin
    delete from auth.users u where u.id = v_user_id;
  exception
    when insufficient_privilege then
      null;
  end;
end;
$$;

-- ============================================================================
-- 4. Function Grants
-- ============================================================================

revoke all on function public.household_member_count(uuid) from public;
revoke all on function public.leave_household() from public;
revoke all on function public.delete_my_account() from public;

grant execute on function public.household_member_count(uuid) to authenticated;
grant execute on function public.leave_household() to authenticated;
grant execute on function public.delete_my_account() to authenticated;

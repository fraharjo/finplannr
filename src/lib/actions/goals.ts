'use server';

import { revalidatePath } from 'next/cache';
import { isValidUuid } from './entries-rules';
import {
  isMissingGoalsTableError,
  validateGoalFields,
  type FinancialGoalDTO,
  type GoalCategory,
} from './goals-rules';
import { getCallerContext, toInt } from './server-context';

interface RawGoalRow {
  id: string;
  household_id: string;
  title: string;
  category: GoalCategory;
  target_amount: number | string;
  current_amount: number | string;
  target_date: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

const GOAL_COLUMNS =
  'id, household_id, title, category, target_amount, current_amount, target_date, notes, created_at, updated_at';

function mapGoalRow(row: RawGoalRow): FinancialGoalDTO {
  return {
    id: row.id,
    householdId: row.household_id,
    title: row.title,
    category: row.category,
    targetAmount: toInt(row.target_amount),
    currentAmount: toInt(row.current_amount),
    targetDate: row.target_date,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listGoals(): Promise<{
  goals: FinancialGoalDTO[];
  migrationPending: boolean;
}> {
  const ctx = await getCallerContext();
  if ('error' in ctx) {
    return { goals: [], migrationPending: false };
  }

  const { data, error } = await ctx.supabase
    .from('financial_goals')
    .select(GOAL_COLUMNS)
    .eq('household_id', ctx.householdId)
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingGoalsTableError(error)) {
      return { goals: [], migrationPending: true };
    }
    throw new Error(`Gagal memuat tujuan keuangan: ${error.message}`);
  }

  return {
    goals: ((data ?? []) as RawGoalRow[]).map(mapGoalRow),
    migrationPending: false,
  };
}

export async function createGoal(input: {
  title: string;
  category: GoalCategory;
  targetAmount: number;
  currentAmount?: number;
  targetDate?: string | null;
  notes?: string | null;
}): Promise<{ ok: true; goal: FinancialGoalDTO } | { ok: false; message: string }> {
  const validated = validateGoalFields(input);
  if (!validated.ok) {
    return validated;
  }

  const ctx = await getCallerContext();
  if ('error' in ctx) {
    return { ok: false, message: ctx.error };
  }

  const { data, error } = await ctx.supabase
    .from('financial_goals')
    .insert({
      household_id: ctx.householdId,
      title: validated.data.title,
      category: validated.data.category,
      target_amount: validated.data.targetAmount,
      current_amount: validated.data.currentAmount,
      target_date: validated.data.targetDate,
      notes: validated.data.notes,
    })
    .select(GOAL_COLUMNS)
    .single();

  if (error || !data) {
    if (isMissingGoalsTableError(error)) {
      return {
        ok: false,
        message:
          'Tabel tujuan keuangan belum tersedia. Jalankan migrasi 0009_financial_goals.sql di Supabase.',
      };
    }
    return {
      ok: false,
      message: `Gagal menyimpan tujuan: ${error?.message ?? 'Kesalahan tidak diketahui'}`,
    };
  }

  revalidatePath('/goals');
  revalidatePath('/');
  return { ok: true, goal: mapGoalRow(data as RawGoalRow) };
}

export async function updateGoal(input: {
  goalId: string;
  title: string;
  category: GoalCategory;
  targetAmount: number;
  currentAmount: number;
  targetDate?: string | null;
  notes?: string | null;
}): Promise<{ ok: true; goal: FinancialGoalDTO } | { ok: false; message: string }> {
  if (!isValidUuid(input.goalId)) {
    return { ok: false, message: 'ID tujuan tidak valid.' };
  }

  const validated = validateGoalFields(input);
  if (!validated.ok) {
    return validated;
  }

  const ctx = await getCallerContext();
  if ('error' in ctx) {
    return { ok: false, message: ctx.error };
  }

  const { data, error } = await ctx.supabase
    .from('financial_goals')
    .update({
      title: validated.data.title,
      category: validated.data.category,
      target_amount: validated.data.targetAmount,
      current_amount: validated.data.currentAmount,
      target_date: validated.data.targetDate,
      notes: validated.data.notes,
    })
    .eq('id', input.goalId)
    .eq('household_id', ctx.householdId)
    .select(GOAL_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      message: error
        ? `Gagal memperbarui tujuan: ${error.message}`
        : 'Tujuan tidak ditemukan.',
    };
  }

  revalidatePath('/goals');
  revalidatePath('/');
  return { ok: true, goal: mapGoalRow(data as RawGoalRow) };
}

export async function addGoalProgress(input: {
  goalId: string;
  deltaAmount: number;
}): Promise<{ ok: true; goal: FinancialGoalDTO } | { ok: false; message: string }> {
  if (!isValidUuid(input.goalId)) {
    return { ok: false, message: 'ID tujuan tidak valid.' };
  }

  const delta = Math.round(input.deltaAmount);
  if (!Number.isFinite(delta) || delta === 0) {
    return { ok: false, message: 'Nominal perubahan tidak valid.' };
  }

  const ctx = await getCallerContext();
  if ('error' in ctx) {
    return { ok: false, message: ctx.error };
  }

  const { data: existing, error: fetchError } = await ctx.supabase
    .from('financial_goals')
    .select('id, current_amount')
    .eq('id', input.goalId)
    .eq('household_id', ctx.householdId)
    .maybeSingle();

  if (fetchError || !existing) {
    return {
      ok: false,
      message: fetchError
        ? `Gagal membaca tujuan: ${fetchError.message}`
        : 'Tujuan tidak ditemukan.',
    };
  }

  const nextAmount = Math.max(0, toInt(existing.current_amount) + delta);
  const { data: updated, error: updateError } = await ctx.supabase
    .from('financial_goals')
    .update({ current_amount: nextAmount })
    .eq('id', input.goalId)
    .eq('household_id', ctx.householdId)
    .select(GOAL_COLUMNS)
    .single();

  if (updateError || !updated) {
    return {
      ok: false,
      message: `Gagal menambah progres: ${updateError?.message ?? 'Kesalahan tidak diketahui'}`,
    };
  }

  revalidatePath('/goals');
  revalidatePath('/');
  return { ok: true, goal: mapGoalRow(updated as RawGoalRow) };
}

export async function deleteGoal(
  goalId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!isValidUuid(goalId)) {
    return { ok: false, message: 'ID tujuan tidak valid.' };
  }

  const ctx = await getCallerContext();
  if ('error' in ctx) {
    return { ok: false, message: ctx.error };
  }

  const { error } = await ctx.supabase
    .from('financial_goals')
    .delete()
    .eq('id', goalId)
    .eq('household_id', ctx.householdId);

  if (error) {
    return { ok: false, message: `Gagal menghapus tujuan: ${error.message}` };
  }

  revalidatePath('/goals');
  revalidatePath('/');
  return { ok: true };
}

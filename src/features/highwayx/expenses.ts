import { supabase } from './supabase';
import { isExpenseVisibleWithin15Days } from './data';
import { uploadPrivateFile } from './storage';
import { logFleetActivity } from './fleet';

export interface DbExpense {
  id: string;
  trip_id: string;
  driver_id: string;
  expense_type: 'fuel' | 'other';
  amount: number;
  currency: string;
  fuel_quantity: number | null;
  fuel_unit: 'litre' | 'gallon' | null;
  vendor_or_note: string | null;
  expense_time: string;
  receipt_file_id: string | null;
  created_at: string;
  receipt_file?: {
    id: string;
    storage_path: string;
    file_type: string;
  } | null;
}

export async function fetchExpenses(filter?: {
  driverId?: string;
  tripId?: string;
  applyDriver15DayRule?: boolean;
}): Promise<DbExpense[]> {
  let query = supabase
    .from('expenses')
    .select('*, receipt_file:trip_files(id, storage_path, file_type)')
    .order('expense_time', { ascending: false });

  if (filter?.driverId) query = query.eq('driver_id', filter.driverId);
  if (filter?.tripId) query = query.eq('trip_id', filter.tripId);

  const { data, error } = await query;
  if (error) throw error;

  const rows = (data ?? []) as DbExpense[];

  // Requirement #6: 15-day rule hides slips from driver's view only; never deletes; admin sees all forever
  if (filter?.applyDriver15DayRule) {
    const now = new Date();
    return rows.filter((row) => isExpenseVisibleWithin15Days(row.expense_time, now));
  }

  return rows;
}

export async function addTripExpense(input: {
  tripId: string;
  driverId: string;
  expenseType: 'fuel' | 'other';
  amount: number;
  currency?: string;
  fuelQuantity?: number | null;
  fuelUnit?: 'litre' | 'gallon' | null;
  vendorOrNote?: string;
  expenseTime: string;
  receiptFile?: File | null;
}): Promise<DbExpense> {
  let receiptFileId: string | null = null;

  if (input.receiptFile) {
    const uploaded = await uploadPrivateFile({
      driverId: input.driverId,
      tripId: input.tripId,
      category: 'receipt',
      rawFile: input.receiptFile,
    });
    receiptFileId = uploaded.id;
  }

  const { data, error } = await supabase
    .from('expenses')
    .insert({
      trip_id: input.tripId,
      driver_id: input.driverId,
      expense_type: input.expenseType,
      amount: input.amount,
      currency: input.currency || 'USD',
      fuel_quantity: input.expenseType === 'fuel' ? (input.fuelQuantity ?? null) : null,
      fuel_unit: input.expenseType === 'fuel' ? (input.fuelUnit ?? 'litre') : null,
      vendor_or_note: input.vendorOrNote?.trim() || null,
      expense_time: input.expenseTime || new Date().toISOString(),
      receipt_file_id: receiptFileId,
    })
    .select('*, receipt_file:trip_files(id, storage_path, file_type)')
    .single();

  if (error || !data) throw error ?? new Error('Failed to save expense');

  await logFleetActivity(input.driverId, 'EXPENSE_ADDED', 'expense', data.id, {
    trip_id: input.tripId,
    expense_type: input.expenseType,
    amount: input.amount,
  });

  return data as DbExpense;
}

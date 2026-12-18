// Clases cronometradas (tabla wod_sessions). Sin internet, la clase queda en la
// bandeja de salida y se ve como si ya estuviera guardada.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { isLocalId, removeItem, sendOrQueue, usePending, type OutboxItem } from '@/lib/offline/outbox';
import { supabase } from '@/lib/supabase';

import { toSplits, type Split, type WodSession } from './clase';

const COLUMNS =
  'id, workout_date, external_id, source, started_at, ended_at, duration_seconds, avg_hr, max_hr, kcal, hr_source, splits, hr_series';

/** Lo que se guarda (sin id: la fila la identifica external_id). */
export type ClassInput = Omit<WodSession, 'id'>;

function toSession(r: Record<string, unknown>): WodSession {
  return { ...(r as unknown as WodSession), splits: toSplits(r.splits), hr_series: (r.hr_series as (number | null)[] | null) ?? null };
}

const fromPending = (item: OutboxItem<ClassInput>): WodSession => ({ ...item.payload, id: item.id });

/** Guarda o corrige la clase (reintentar no duplica: external_id). */
export async function sendClassSession(memberId: string, input: ClassInput): Promise<void> {
  const { error } = await supabase
    .from('wod_sessions')
    .upsert({ member_id: memberId, ...input, updated_at: new Date().toISOString() }, { onConflict: 'member_id,external_id' });
  if (error) throw new Error(error.message);
}

export const classKeys = {
  day: (memberId: string, date: string) => ['wod-sessions', memberId, date] as const,
  history: (memberId: string) => ['wod-sessions', memberId] as const,
};

/** Las clases de un día, la más reciente primero. */
export function useClassSessions(memberId: string, date: string) {
  const pending = usePending<ClassInput>('clase', memberId);
  const select = useCallback(
    (saved: WodSession[]) => {
      const local = pending.filter((p) => p.payload.workout_date === date).map(fromPending);
      const rest = saved.filter((s) => !local.some((l) => l.external_id === s.external_id));
      return [...local, ...rest].sort((a, b) => b.started_at.localeCompare(a.started_at));
    },
    [pending, date]
  );
  return useQuery({
    queryKey: classKeys.day(memberId, date),
    select,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('wod_sessions')
        .select(COLUMNS)
        .eq('member_id', memberId)
        .eq('workout_date', date)
        .order('started_at', { ascending: false });
      // Sin la tabla todavía (migración pendiente): como si no hubiera clases.
      if (error) {
        if (error.code === '42P01' || error.code === 'PGRST205') return [];
        throw error;
      }
      return (data ?? []).map(toSession);
    },
  });
}

/** Resumen de las últimas clases (para marcar los días en el historial). */
export function useClassHistory(memberId: string) {
  return useQuery({
    queryKey: classKeys.history(memberId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('wod_sessions')
        .select('workout_date, duration_seconds, avg_hr, kcal')
        .eq('member_id', memberId)
        .order('workout_date', { ascending: false })
        .limit(90);
      // Objeto y no Map: la caché se guarda en el teléfono como JSON y un Map
      // vuelve como {} al abrir la app (y .get() la cerraba).
      type Row = { duration_seconds: number; avg_hr: number | null; kcal: number | null };
      const byDate: Record<string, Row> = {};
      if (error) return byDate;
      for (const r of data ?? []) byDate[r.workout_date] ??= r;
      return byDate;
    },
  });
}

export function useSaveClass(memberId: string, userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: ClassInput): Promise<{ queued: boolean }> => {
      const r = await sendOrQueue('clase', { userId, memberId, payload: input, dedupeKey: input.external_id }, (p) =>
        sendClassSession(memberId, p)
      );
      return { queued: !!r.queued };
    },
    onSuccess: (_r, input) => {
      queryClient.invalidateQueries({ queryKey: classKeys.day(memberId, input.workout_date) });
      queryClient.invalidateQueries({ queryKey: classKeys.history(memberId) });
    },
  });
}

export function useDeleteClass(memberId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (s: WodSession) => {
      if (isLocalId(s.id)) return removeItem(s.id);
      const { error } = await supabase.from('wod_sessions').delete().eq('member_id', memberId).eq('external_id', s.external_id);
      if (error) throw new Error(error.message);
    },
    onSuccess: (_r, s) => {
      queryClient.invalidateQueries({ queryKey: classKeys.day(memberId, s.workout_date) });
      queryClient.invalidateQueries({ queryKey: classKeys.history(memberId) });
    },
  });
}

/** Lo que se manda al guardar una clase recién terminada. */
export function classInput(v: {
  externalId: string;
  source: 'watch' | 'phone';
  date: string;
  startedAt: number;
  endedAt: number;
  splits: Split[];
}): ClassInput {
  return {
    workout_date: v.date,
    external_id: v.externalId,
    source: v.source,
    started_at: new Date(v.startedAt).toISOString(),
    ended_at: new Date(Math.max(v.endedAt, v.startedAt)).toISOString(),
    duration_seconds: Math.min(21600, Math.max(1, v.splits.reduce((n, s) => n + s.seconds, 0))),
    avg_hr: null,
    max_hr: null,
    kcal: null,
    hr_source: null,
    splits: v.splits,
    hr_series: null,
  };
}

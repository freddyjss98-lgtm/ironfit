// Actividades fuera del box (tabla activities). Se registran con la RPC
// log_activity, que además marca los retos que cumplan y, si el socio quiere,
// la publica en la comunidad. Sin internet quedan en la bandeja de salida y
// aparecen en la lista como pendientes (id "local-…").

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import {
  readLocalPhoto,
  removeCommunityPhoto,
  uploadCommunityPhotoData,
  type PickedPhoto,
} from '@/features/community/photo';
import { isLocalId, removeItem, sendOrQueue, usePending, type OutboxItem } from '@/lib/offline/outbox';
import { supabase } from '@/lib/supabase';

import type { Sport } from './sports';

export type Activity = {
  id: string;
  sport: Sport;
  title: string | null;
  started_at: string;
  duration_seconds: number;
  distance_m: number | null;
  elevation_m: number | null;
  calories: number | null;
  calories_estimated: boolean;
  source: 'manual' | 'gps' | 'health';
  notes: string | null;
  route_polyline: string | null;
  /** Id de la grabación: "watch:…" si se grabó con el Apple Watch. */
  external_id: string | null;
  avg_hr: number | null;
  max_hr: number | null;
  /** Segundos de cada kilómetro completo. */
  km_splits: number[] | null;
  /** App de la que vino al importarla de Salud ("Garmin Connect", "Cubitt"). */
  source_name?: string | null;
};

const COLUMNS =
  'id, sport, title, started_at, duration_seconds, distance_m, elevation_m, calories, calories_estimated, source, notes, route_polyline, external_id, avg_hr, max_hr, km_splits';

export function useActivities(memberId: string) {
  const pending = usePending<ActivityInput>('activity', memberId);
  const select = useCallback(
    (rows: Activity[]) =>
      pending.length
        ? [...pending.map(localActivity), ...rows].sort((a, b) => b.started_at.localeCompare(a.started_at))
        : rows,
    [pending]
  );
  return useQuery({
    queryKey: ['activities', memberId],
    select,
    queryFn: async () => {
      const query = (columns: string) =>
        supabase.from('activities').select(columns).eq('member_id', memberId).order('started_at', { ascending: false }).limit(200);
      let { data, error } = await query(`${COLUMNS}, source_name`);
      // Base sin la migración de importar desde Salud: la lista se ve igual.
      if (error?.code === '42703') ({ data, error } = await query(COLUMNS));
      if (error) throw error;
      return (data ?? []) as unknown as Activity[];
    },
  });
}

/** Último peso registrado en Cuerpo (para estimar calorías). */
export function useLatestWeight(memberId: string) {
  return useQuery({
    queryKey: ['latest-weight', memberId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('member_progress')
        .select('weight')
        .eq('member_id', memberId)
        .not('weight', 'is', null)
        .order('measured_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data?.weight == null ? null : Number(data.weight);
    },
  });
}

export type ActivityInput = {
  sport: Sport;
  started_at: string;
  duration_seconds: number;
  distance_m: number | null;
  elevation_m: number | null;
  calories: number | null;
  calories_estimated: boolean;
  notes: string | null;
  share: boolean;
  photo: PickedPhoto | null;
  /** Solo las grabadas con el GPS de la app. */
  gps?: {
    route_polyline: string | null;
    /** Id de la grabación: reintentar el envío no la duplica. */
    external_id?: string;
    km_splits?: number[];
  };
};

export type LogResult = { activity_id: string; completed: string[]; queued: boolean };

/** Envía una actividad al servidor (desde el formulario o desde la bandeja). */
export async function sendActivity(userId: string, v: ActivityInput): Promise<LogResult> {
  // Sin la foto (la caché del teléfono se limpió) se publica igual, sin foto.
  const body = v.share && v.photo ? await readLocalPhoto(v.photo) : null;
  const photoPath = body ? await uploadCommunityPhotoData(userId, body) : null;
  const params = {
    p_sport: v.sport,
    p_started_at: v.started_at,
    p_duration_seconds: v.duration_seconds,
    p_distance_m: v.distance_m,
    p_elevation_m: v.elevation_m,
    p_calories: v.calories,
    p_calories_estimated: v.calories_estimated,
    p_notes: v.notes,
    p_share: v.share,
    p_photo_path: photoPath,
  };
  const { data, error } = v.gps
    ? await supabase.rpc('log_recorded_activity', {
        ...params,
        // Lo que quedó en la bandeja con una versión anterior no trae id.
        p_external_id: v.gps.external_id ?? `phone:${v.started_at}`,
        p_route_polyline: v.gps.route_polyline,
        p_km_splits: v.gps.km_splits ?? null,
      })
    : await supabase.rpc('log_activity', params);
  if (error) {
    await removeCommunityPhoto(photoPath);
    throw new Error(error.message);
  }
  return { ...(data as { activity_id: string; completed: string[] }), queued: false };
}

/** Un pendiente de la bandeja con la forma de una actividad guardada. */
function localActivity(item: OutboxItem<ActivityInput>): Activity {
  const v = item.payload;
  return {
    id: item.id,
    sport: v.sport,
    title: null,
    started_at: v.started_at,
    duration_seconds: v.duration_seconds,
    distance_m: v.distance_m,
    elevation_m: v.elevation_m,
    calories: v.calories,
    calories_estimated: v.calories_estimated,
    source: v.gps ? 'gps' : 'manual',
    notes: v.notes,
    route_polyline: v.gps?.route_polyline ?? null,
    external_id: v.gps?.external_id ?? null,
    avg_hr: null,
    max_hr: null,
    km_splits: v.gps?.km_splits ?? null,
  };
}

export function useLogActivity(memberId: string, userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (v: ActivityInput): Promise<LogResult> => {
      const r = await sendOrQueue('activity', { userId, memberId, payload: v }, (p) => sendActivity(userId, p));
      return r.queued ? { activity_id: r.queued.id, completed: [], queued: true } : r.sent;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['activities', memberId] });
      queryClient.invalidateQueries({ queryKey: ['challenges'] });
      queryClient.invalidateQueries({ queryKey: ['feed'] });
    },
  });
}

export function useDeleteActivity(memberId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      // Todavía no se envió: basta con sacarla de la bandeja.
      if (isLocalId(id)) return removeItem(id);
      // Su publicación (si la hay) se borra en cascada: antes se guarda la foto.
      const { data: posts } = await supabase.from('community_posts').select('photo_path').eq('activity_id', id);
      const { error } = await supabase.from('activities').delete().eq('id', id);
      if (error) throw new Error(error.message);
      await Promise.all((posts ?? []).map((p) => removeCommunityPhoto(p.photo_path as string | null)));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['activities', memberId] });
      queryClient.invalidateQueries({ queryKey: ['feed'] });
    },
  });
}

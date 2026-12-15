// Importar entrenamientos de Apple Salud: lo que pide al módulo nativo, lo que
// recuerda el teléfono y el envío a log_health_activity. Los cálculos están
// en health-import.ts.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

import { IronfitWatch } from '../../../modules/ironfit-watch';
import { classify, heartFromSamples, LOOKBACK_DAYS, toParams, type Candidate } from './health-import';
import { useActivities } from './use-activities';

/** Solo en iPhone y con el build que trae la lectura de entrenamientos (1.0.3+). */
export const canImportHealth =
  Platform.OS === 'ios' && typeof IronfitWatch?.healthWorkouts === 'function';

const KEY = 'ironfit:health-import';

type Prefs = {
  /** El socio ya conectó Salud: se puede buscar solo al abrir Deportes. */
  on: boolean;
  /** UUID que dejó sin marcar: no vuelven a salir. */
  ignored: string[];
};

async function readPrefs(): Promise<Prefs> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const p = raw ? (JSON.parse(raw) as Partial<Prefs>) : {};
    return { on: p.on === true, ignored: Array.isArray(p.ignored) ? p.ignored.slice(-500) : [] };
  } catch {
    return { on: false, ignored: [] };
  }
}

async function writePrefs(p: Prefs) {
  await AsyncStorage.setItem(KEY, JSON.stringify({ on: p.on, ignored: p.ignored.slice(-500) }));
}

export function useHealthPrefs() {
  return useQuery({ queryKey: ['health-import-prefs'], queryFn: readPrefs, enabled: canImportHealth, staleTime: Infinity });
}

/**
 * Entrenamientos de Salud que se pueden importar. Solo pregunta a Salud si el
 * socio ya lo conectó (`enabled`): la primera vez lo hace él con el botón,
 * porque iOS muestra el permiso.
 */
export function useHealthCandidates(memberId: string, enabled: boolean) {
  const activities = useActivities(memberId);
  const prefs = useHealthPrefs();
  const ready = canImportHealth && enabled && !!activities.data && !!prefs.data;
  return useQuery({
    queryKey: ['health-workouts', memberId, activities.data?.length ?? 0, prefs.data?.ignored.length ?? 0],
    enabled: ready,
    queryFn: async (): Promise<Candidate[]> => {
      const now = Date.now();
      const workouts = (await IronfitWatch!.healthWorkouts!(now - LOOKBACK_DAYS * 86400000, now)) ?? [];
      return classify(workouts, activities.data!, new Set(prefs.data!.ignored));
    },
  });
}

/** Primera vez: marca Salud como conectado (iOS pide el permiso al buscar). */
export function useConnectHealth() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const p = await readPrefs();
      await writePrefs({ ...p, on: true });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['health-import-prefs'] }),
  });
}

export type ImportResult = { imported: number; failed: number; completed: string[] };

/**
 * Importa los elegidos uno por uno (con su ruta y, si no lo trae, el pulso de
 * Salud) y recuerda los que quedaron sin marcar para no volver a ofrecerlos.
 * Reintentar no duplica: log_health_activity devuelve el que ya existe.
 */
export function useImportHealth(memberId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ chosen, skipped }: { chosen: Candidate[]; skipped: Candidate[] }): Promise<ImportResult> => {
      const native = IronfitWatch!;
      const result: ImportResult = { imported: 0, failed: 0, completed: [] };
      let lastError: Error | null = null;
      for (const { w } of chosen) {
        try {
          const wantsRoute = !w.indoor && w.sport !== 'swim' && w.sport !== 'other' && native.healthWorkoutRoute;
          const route = wantsRoute ? await native.healthWorkoutRoute!(w.id) : [];
          const heart =
            w.avgHr == null && native.healthSamples
              ? heartFromSamples((await native.healthSamples(w.start, w.end)).hr)
              : undefined;
          const { data, error } = await supabase.rpc('log_health_activity', toParams(w, route, heart));
          if (error) throw new Error(error.message);
          result.imported += 1;
          result.completed.push(...(((data as { completed?: string[] })?.completed ?? []) as string[]));
        } catch (e) {
          result.failed += 1;
          lastError = e instanceof Error ? e : new Error(String(e));
        }
      }
      // Ninguno entró (sin internet, sin membresía): se avisa del error real.
      if (result.imported === 0 && lastError) throw lastError;
      const p = await readPrefs();
      const ignored = new Set(p.ignored);
      for (const c of skipped) ignored.add(c.w.id);
      await writePrefs({ on: true, ignored: [...ignored] });
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['activities', memberId] });
      queryClient.invalidateQueries({ queryKey: ['challenges'] });
      queryClient.invalidateQueries({ queryKey: ['health-import-prefs'] });
      queryClient.invalidateQueries({ queryKey: ['health-workouts', memberId] });
    },
  });
}

/** Vuelve a ofrecer los que se dejaron fuera. */
export function useResetIgnored() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const p = await readPrefs();
      await writePrefs({ ...p, ignored: [] });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['health-import-prefs'] }),
  });
}

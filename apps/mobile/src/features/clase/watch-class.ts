// La clase con el Apple Watch desde el iPhone (empezarla y ver cómo va) y el
// pulso de otros relojes leído de la app Salud. Todo es opcional: en Android o
// en un build sin estas funciones nativas (antes de 1.0.3) no aparece.

import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { IronfitWatch, type WatchClass } from '../../../modules/ironfit-watch';
import { applySamples, type WodSession } from './clase';

const watch = Platform.OS === 'ios' ? IronfitWatch : null;

/** El build trae "empezar clase en el reloj" (1.0.3+). */
export const canStartOnWatch = !!watch?.startClass;
/** El build puede leer el pulso de la app Salud (1.0.3+, solo iPhone). */
export const canReadHealth = !!watch?.healthSamples;

function within<T, F>(promise: Promise<T>, ms: number, fallback: F): Promise<T | F> {
  return Promise.race([promise, new Promise<F>((resolve) => setTimeout(() => resolve(fallback), ms))]);
}

export async function startClassOnWatch(): Promise<void> {
  const ok = watch?.startClass ? await within(watch.startClass(), 30_000, false) : false;
  if (!ok) {
    throw new Error('Tu reloj no respondió. Revisa que lo tengas puesto y cerca, o abre Iron Fit en el reloj y toca Empezar clase.');
  }
}

export type LiveClass = Extract<WatchClass, { id: string }> & { receivedAt: number };

/** Cómo va la clase del reloj, preguntando cada `everyMs` mientras `enabled`. */
export function useWatchClass(enabled: boolean, everyMs = 3000) {
  const [state, setState] = useState<{ live: LiveClass | { status: 'idle' } | null; reachable: boolean }>({
    live: null,
    reachable: false,
  });

  useEffect(() => {
    const native = watch;
    if (!enabled || !native?.startClass) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function ask() {
      if (AppState.currentState === 'active') {
        const r = await within(native!.getRun({ kind: 'class' }), 5000, null).catch(() => null);
        if (!alive) return;
        if (!r || !('status' in r)) setState((s) => ({ ...s, reachable: false }));
        else if (r.status === 'idle') setState({ live: { status: 'idle' }, reachable: true });
        else setState({ live: { ...r, receivedAt: Date.now() }, reachable: true });
      }
      if (alive) timer = setTimeout(ask, everyMs);
    }
    ask();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [enabled, everyMs]);

  return state;
}

/**
 * Busca en la app Salud el pulso y las calorías de la hora de la clase (otro
 * reloj, p. ej. Cubitt o Garmin) y los reparte por sección. null si Salud no
 * tiene pulso de esa hora (o el socio no dio permiso: Salud no lo dice).
 */
export async function healthForSession(s: WodSession): Promise<Partial<WodSession> | null> {
  if (!watch?.healthSamples) return null;
  const start = Date.parse(s.started_at);
  const end = Date.parse(s.ended_at);
  const raw = await within(watch.healthSamples(start, end + 60_000), 20_000, null);
  if (!raw || !raw.hr.length) return null;
  const r = applySamples(
    start,
    s.splits,
    raw.hr.map(([t, bpm]) => ({ t, bpm })),
    raw.kcal.map(([t, kcal]) => ({ t, kcal }))
  );
  if (r.avg_hr == null) return null;
  return { ...r, hr_source: 'health' };
}

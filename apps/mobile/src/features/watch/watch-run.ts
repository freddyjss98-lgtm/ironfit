// Carreras con el Apple Watch desde el iPhone: empezar en el reloj y ver cómo
// va. El reloj es quien graba y guarda; aquí solo se le pregunta cada pocos
// segundos mientras la pantalla está a la vista (ver modules/ironfit-watch).

import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { decodePolyline, type LatLng } from '@/features/gps/geo';
import type { Sport } from '@/features/sports/sports';

import { IronfitWatch, type WatchRun } from '../../../modules/ironfit-watch';

const watch = Platform.OS === 'ios' ? IronfitWatch : null;

/** Puntos que manda el reloj por respuesta, como mucho (RunManager.liveState). */
const CHUNK = 1500;

type ActiveRun = Extract<WatchRun, { id: string }>;
export type LiveRun = Omit<ActiveRun, 'points' | 'from' | 'to'> & { points: LatLng[]; receivedAt: number };

export type WatchRunState = {
  /** null: el reloj todavía no contesta. */
  run: LiveRun | { status: 'idle' } | null;
  /** El reloj contestó la última vez que se le preguntó. */
  reachable: boolean;
};

/** Si no contesta a tiempo (reloj apagado o lejos), `fallback`. */
function within<T, F>(promise: Promise<T>, ms: number, fallback: F): Promise<T | F> {
  return Promise.race([promise, new Promise<F>((resolve) => setTimeout(() => resolve(fallback), ms))]);
}

/** ¿Hay un Apple Watch con Iron Fit instalado? */
export function useHasWatch(): boolean {
  const [has, setHas] = useState(false);
  useEffect(() => {
    const native = watch;
    if (!native) return;
    let alive = true;
    const check = () => {
      native
        .getState()
        .then((s) => alive && setHas(!!s.paired && !!s.installed))
        .catch(() => {});
    };
    check();
    const sub = native.addListener('onChange', check);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return has;
}

export async function startOnWatch(sport: Sport): Promise<void> {
  const ok = watch ? await within(watch.startRun(sport), 30_000, false) : false;
  if (!ok) {
    throw new Error('Tu reloj no respondió. Revisa que lo tengas puesto y cerca, o abre Iron Fit en el reloj y toca Correr.');
  }
}

/** Cómo va la carrera del reloj, preguntando cada `everyMs` mientras `enabled`. */
export function useWatchRun(enabled: boolean, everyMs = 3000): WatchRunState {
  const [state, setState] = useState<WatchRunState>({ run: null, reachable: false });

  useEffect(() => {
    const native = watch;
    if (!enabled || !native) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let id = '';
    let points: LatLng[] = [];

    async function ask() {
      let more = false;
      if (AppState.currentState === 'active') {
        // Sin id no se manda la llave: el reloj no acepta valores nulos.
        const message = id ? { kind: 'run' as const, id, from: points.length } : { kind: 'run' as const, from: 0 };
        const r = await within(native!.getRun(message), 5000, null).catch(() => null);
        if (!alive) return;
        if (!r || !('status' in r)) {
          setState((s) => ({ ...s, reachable: false }));
        } else if (r.status === 'idle') {
          id = '';
          points = [];
          setState({ run: { status: 'idle' }, reachable: true });
        } else {
          const { points: encoded, from, to, ...rest } = r;
          const fresh = decodePolyline(encoded);
          if (r.id !== id || from === 0) points = fresh;
          else if (from === points.length && fresh.length) points = [...points, ...fresh];
          id = r.id;
          // Se abrió a mitad de una carrera larga: faltan puntos por traer.
          more = to - from >= CHUNK;
          setState({ run: { ...rest, points, receivedAt: Date.now() }, reachable: true });
        }
      }
      if (alive) timer = setTimeout(ask, more ? 200 : everyMs);
    }
    ask();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [enabled, everyMs]);

  return state;
}

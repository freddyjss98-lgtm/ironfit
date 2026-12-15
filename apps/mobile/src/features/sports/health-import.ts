// Importar a Deportes los entrenamientos que otros relojes (Garmin, Cubitt,
// Huawei, Amazfit…) guardan en Apple Salud. Aquí solo hay cálculos, sin
// React ni módulos nativos, para poder probarlo en Node.
//
// Qué no se importa:
// - lo que grabó Iron Fit (el reloj o el iPhone): ya está guardado;
// - lo que ya se importó (external_id "health:<uuid>");
// - lo que se pisa en el tiempo con una actividad que ya está en el historial
//   (la misma carrera registrada a mano o con el GPS) o con otro entrenamiento
//   de Salud (Garmin y Strava escribiendo la misma carrera): se muestra sin
//   marcar, con el motivo, y se queda el que trae más datos.

import type { HealthRoutePoint, HealthWorkout } from '../../../modules/ironfit-watch';
import { kmSplits, routeForStorage, summarize, type GpsPoint } from '../gps/geo';

/** Bundle id de la app (el del reloj empieza igual: org.ironfitclub.app.watch). */
export const OWN_BUNDLE = 'org.ironfitclub.app';

/** Días hacia atrás que se buscan en Salud. */
export const LOOKBACK_DAYS = 30;

const MIN_SECONDS = 60;
const MAX_SECONDS = 48 * 3600;

export type ExistingActivity = { started_at: string; duration_seconds: number; external_id: string | null };

export type CandidateStatus = 'new' | 'overlap' | 'duplicate';

export type Candidate = {
  w: HealthWorkout;
  status: CandidateStatus;
  /** Por qué no viene marcado ("Ya está en tu historial"). */
  reason: string | null;
  /** Marcado al abrir la lista. */
  selected: boolean;
};

export const externalId = (w: Pick<HealthWorkout, 'id'>) => `health:${w.id}`;

export function isOwn(w: Pick<HealthWorkout, 'bundleId'>): boolean {
  return w.bundleId === OWN_BUNDLE || w.bundleId.startsWith(OWN_BUNDLE + '.');
}

/** Fracción del más corto de los dos intervalos que comparten (0 a 1). */
export function overlapRatio(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  const shorter = Math.min(aEnd - aStart, bEnd - bStart);
  if (shorter <= 0) return 0;
  const shared = Math.min(aEnd, bEnd) - Math.max(aStart, bStart);
  return Math.max(0, shared) / shorter;
}

/** Cuánto trae un entrenamiento: entre dos iguales se queda el más completo. */
export function richness(w: HealthWorkout): number {
  return (w.meters ? 4 : 0) + (w.avgHr ? 2 : 0) + (w.kcal ? 1 : 0) + (w.elevation ? 1 : 0);
}

/**
 * La lista que ve el socio, del más nuevo al más viejo. `ignored` son los
 * UUID que dejó sin marcar en una importación anterior: no vuelven a salir.
 */
export function classify(
  workouts: HealthWorkout[],
  existing: ExistingActivity[],
  ignored: ReadonlySet<string> = new Set()
): Candidate[] {
  const imported = new Set(existing.map((a) => a.external_id).filter(Boolean));
  const spans = existing.map((a) => {
    const start = Date.parse(a.started_at);
    return [start, start + a.duration_seconds * 1000] as const;
  });

  const usable = workouts.filter(
    (w) =>
      !isOwn(w) &&
      !imported.has(externalId(w)) &&
      !ignored.has(w.id) &&
      w.duration >= MIN_SECONDS &&
      w.duration <= MAX_SECONDS &&
      w.end > w.start
  );

  // Primero los más completos: si dos se pisan, el que queda marcado es ese.
  const byRichness = [...usable].sort((a, b) => richness(b) - richness(a) || a.start - b.start);
  const kept: HealthWorkout[] = [];
  const result = new Map<string, Candidate>();
  for (const w of byRichness) {
    if (spans.some(([s, e]) => overlapRatio(w.start, w.end, s, e) >= 0.5)) {
      result.set(w.id, { w, status: 'overlap', reason: 'Ya está en tu historial', selected: false });
      continue;
    }
    const twin = kept.find((k) => overlapRatio(w.start, w.end, k.start, k.end) >= 0.5);
    if (twin) {
      result.set(w.id, { w, status: 'duplicate', reason: `Repetido: es el mismo de ${twin.sourceName}`, selected: false });
      continue;
    }
    kept.push(w);
    // Fuerza, HIIT, yoga…: la clase ya cuenta en Clases; se importa si el socio quiere.
    result.set(w.id, { w, status: 'new', reason: null, selected: w.sport !== 'other' });
  }

  return usable.map((w) => result.get(w.id)!).sort((a, b) => b.w.start - a.w.start);
}

/** Pulso medio y máximo de muestras [ms, bpm] (cuando el entrenamiento no lo trae). */
export function heartFromSamples(hr: [number, number][]): { avg: number | null; max: number | null } {
  const v = hr.map(([, b]) => b).filter((b) => b >= 30 && b <= 250);
  if (!v.length) return { avg: null, max: null };
  return { avg: Math.round(v.reduce((s, b) => s + b, 0) / v.length), max: Math.round(Math.max(...v)) };
}

export type HealthActivityParams = {
  p_external_id: string;
  p_sport: HealthWorkout['sport'];
  p_started_at: string;
  p_duration_seconds: number;
  p_distance_m: number | null;
  p_elevation_m: number | null;
  p_calories: number | null;
  p_avg_hr: number | null;
  p_max_hr: number | null;
  p_route_polyline: string | null;
  p_km_splits: number[] | null;
  p_source_name: string | null;
  p_title: string | null;
};

const int = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? null : Math.round(n));

/** Lo que se manda a log_health_activity. */
export function toParams(
  w: HealthWorkout,
  route: HealthRoutePoint[] = [],
  heart: { avg: number | null; max: number | null } = { avg: null, max: null }
): HealthActivityParams {
  const points: GpsPoint[] = route.map(([lat, lng, alt, t]) => ({ lat, lng, alt, t, seg: 0 }));
  const withRoute = points.length > 1 && w.sport !== 'swim';
  const splits = withRoute && w.sport !== 'bike' ? kmSplits(points, w.start) : [];
  const elevation = w.elevation ?? (withRoute ? summarize(points).elevation_m : null);
  return {
    p_external_id: externalId(w),
    p_sport: w.sport,
    p_started_at: new Date(w.start).toISOString(),
    p_duration_seconds: Math.max(1, Math.round(w.duration)),
    p_distance_m: int(w.meters),
    p_elevation_m: elevation ? int(elevation) : null,
    p_calories: int(w.kcal),
    p_avg_hr: int(w.avgHr ?? heart.avg),
    p_max_hr: int(w.maxHr ?? heart.max),
    p_route_polyline: withRoute ? routeForStorage(points) : null,
    p_km_splits: splits.length ? splits : null,
    p_source_name: w.sourceName.trim().slice(0, 60) || null,
    p_title: w.sport === 'other' ? w.name : null,
  };
}

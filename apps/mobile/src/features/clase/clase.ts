// Clase cronometrada por secciones (tabla wod_sessions): cálculos sin React.
//
// La misma cuenta vive en el reloj (targets/watch/Class/ClassManager.swift):
// si se cambia una, cambiar la otra.

/** Una sección de la clase ya cerrada. */
export type Split = {
  title: string;
  /** Segundos de reloj desde el inicio (con pausas): para cruzar con Salud. */
  from: number;
  to: number;
  /** Lo que duró sin pausas. */
  seconds: number;
  avg_hr: number | null;
  max_hr: number | null;
  kcal: number | null;
};

export type WodSession = {
  id: string;
  workout_date: string;
  external_id: string;
  source: 'watch' | 'phone';
  started_at: string;
  ended_at: string;
  duration_seconds: number;
  avg_hr: number | null;
  max_hr: number | null;
  kcal: number | null;
  hr_source: 'watch' | 'health' | null;
  splits: Split[];
  hr_series: (number | null)[] | null;
};

/** Un punto del pulso cada tantos segundos (hr_series). */
export const SERIES_STEP = 5;
/** Tope de la serie: 6 h (igual que el check de la base). */
const SERIES_MAX = 4320;

export type HeartSample = { t: number; bpm: number };
export type EnergySample = { t: number; kcal: number };

const inRange = (n: number | null | undefined, min: number, max: number) =>
  n != null && Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : null;

/** "1 h 22 min", "45 min", "3:20" (menos de 10 min). */
export function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (h === 0) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** "12:04" o "1:02:30": lo que marca el cronómetro. */
export function fmtClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

/** Minutos redondeados para la tarjeta ("21'"). */
export const fmtMinutes = (seconds: number) => `${Math.max(1, Math.round(seconds / 60))}'`;

// ── Pulso de la app Salud / Health Connect ───────────────────────────────────

/**
 * Reparte el pulso y las calorías medidos por otro reloj (leídos de la app
 * Salud o de Health Connect) entre las secciones de la clase, y arma la serie
 * cada 5 s. `startedAt` en ms; `t` de cada muestra en ms.
 */
export function applySamples(
  startedAt: number,
  splits: Split[],
  heart: HeartSample[],
  energy: EnergySample[]
): { splits: Split[]; avg_hr: number | null; max_hr: number | null; kcal: number | null; hr_series: (number | null)[] | null } {
  const end = splits.length ? splits[splits.length - 1].to : 0;
  const rel = (t: number) => (t - startedAt) / 1000;
  const beats = heart.map((h) => ({ s: rel(h.t), bpm: h.bpm })).filter((h) => h.s >= 0 && h.s <= end && h.bpm >= 30 && h.bpm <= 250);
  const burned = energy.map((e) => ({ s: rel(e.t), kcal: e.kcal })).filter((e) => e.s >= 0 && e.s <= end && e.kcal >= 0);

  const stats = (from: number, to: number) => {
    const inside = beats.filter((b) => b.s >= from && b.s < to);
    const kcal = burned.filter((e) => e.s >= from && e.s < to).reduce((n, e) => n + e.kcal, 0);
    return {
      avg_hr: inside.length ? inRange(inside.reduce((n, b) => n + b.bpm, 0) / inside.length, 30, 250) : null,
      max_hr: inside.length ? inRange(Math.max(...inside.map((b) => b.bpm)), 30, 250) : null,
      kcal: burned.length ? inRange(kcal, 0, 5000) : null,
    };
  };

  const next = splits.map((s, i) => ({ ...s, ...stats(s.from, i === splits.length - 1 ? s.to + 1 : s.to) }));
  const total = stats(0, end + 1);
  return { splits: next, ...total, hr_series: beats.length ? toSeries(beats, end) : null };
}

/** Muestras (segundos desde el inicio) → un valor cada SERIES_STEP, el último de cada tramo. */
export function toSeries(beats: { s: number; bpm: number }[], end: number): (number | null)[] {
  const n = Math.min(SERIES_MAX, Math.floor(end / SERIES_STEP) + 1);
  const out: (number | null)[] = Array(n).fill(null);
  for (const b of [...beats].sort((x, y) => x.s - y.s)) {
    const i = Math.floor(b.s / SERIES_STEP);
    if (i >= 0 && i < n) out[i] = Math.round(b.bpm);
  }
  return out;
}

// ── Zonas de pulso ───────────────────────────────────────────────────────────

export const ZONES = [
  { n: 1, label: 'Z1 · Suave', color: '#60a5fa', from: 0.5 },
  { n: 2, label: 'Z2 · Base', color: '#34d399', from: 0.6 },
  { n: 3, label: 'Z3 · Ritmo', color: '#fbbf24', from: 0.7 },
  { n: 4, label: 'Z4 · Fuerte', color: '#f97316', from: 0.8 },
  { n: 5, label: 'Z5 · Máximo', color: '#ef4444', from: 0.9 },
] as const;

/** Años cumplidos a la fecha `today` (YYYY-MM-DD). */
export function ageOn(birthday: string | null | undefined, today: string): number | null {
  if (!birthday) return null;
  const [by, bm, bd] = birthday.slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  if (!by || !ty) return null;
  const age = ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
  return age >= 10 && age <= 100 ? age : null;
}

/**
 * Pulso máximo estimado (Tanaka: 208 − 0,7 × edad). Si alguna vez midió más,
 * vale lo medido. Sin edad: 190.
 */
export function maxHeartRate(age: number | null, observedMax: number | null): number {
  const estimate = age != null ? Math.round(208 - 0.7 * age) : 190;
  return Math.max(estimate, observedMax ?? 0);
}

/** Zona (1–5) de un pulso, o 0 si está por debajo de la zona 1. */
export function zoneOf(bpm: number, max: number): number {
  const pct = bpm / max;
  for (let i = ZONES.length - 1; i >= 0; i--) if (pct >= ZONES[i].from) return ZONES[i].n;
  return 0;
}

/** Segundos en cada zona (índice 0 = por debajo de Z1), contando la serie. */
export function zoneSeconds(series: (number | null)[], max: number, from = 0, to = Infinity): number[] {
  const out = [0, 0, 0, 0, 0, 0];
  series.forEach((bpm, i) => {
    const s = i * SERIES_STEP;
    if (bpm == null || s < from || s >= to) return;
    out[zoneOf(bpm, max)] += SERIES_STEP;
  });
  return out;
}

/** La serie promediada en `buckets` columnas (para dibujarla en poco espacio). */
export function downsample(series: (number | null)[], buckets: number): (number | null)[] {
  if (series.length <= buckets) return series;
  const size = series.length / buckets;
  return Array.from({ length: buckets }, (_, i) => {
    const part = series.slice(Math.floor(i * size), Math.floor((i + 1) * size)).filter((v): v is number => v != null);
    return part.length ? Math.round(part.reduce((a, b) => a + b, 0) / part.length) : null;
  });
}

// ── Descansos y corrección de tiempos ────────────────────────────────────────

/** Descanso entre secciones: lo que pasó entre el final de una y el inicio de la siguiente. */
export function restSeconds(splits: Split[]): number {
  let rest = 0;
  for (let i = 1; i < splits.length; i++) rest += Math.max(0, splits[i].from - splits[i - 1].to);
  return rest;
}

/** Lo mínimo que puede durar una sección al corregir los tiempos. */
export const MIN_SPLIT = 5;

/**
 * Corrige a mano dónde empieza cada sección de una clase guardada (para
 * arreglar toques de más). `starts[i]` son los segundos desde el inicio en que
 * empieza la sección i; la primera no se mueve y el final de la clase tampoco.
 * Las secciones quedan seguidas (el descanso pasa a la anterior) y el pulso se
 * vuelve a repartir con la serie; las calorías, según lo que dura cada una.
 */
export function retime(
  s: Pick<WodSession, 'splits' | 'hr_series' | 'kcal'>,
  starts: number[]
): Pick<WodSession, 'splits' | 'duration_seconds'> {
  const n = s.splits.length;
  const end = s.splits[n - 1].to;
  const from = s.splits.map((x, i) => (i === 0 ? x.from : Math.round(starts[i] ?? x.from)));
  const series = s.hr_series ?? [];
  const beats = (a: number, b: number) =>
    series
      .map((bpm, k) => ({ t: k * SERIES_STEP, bpm }))
      .filter((p): p is { t: number; bpm: number } => p.bpm != null && p.t >= a && p.t < b)
      .map((p) => p.bpm);
  const raw = s.splits.map((x, i) => {
    const to = i < n - 1 ? from[i + 1] : end;
    return { ...x, from: from[i], to, seconds: Math.max(0, to - from[i]) };
  });
  const total = raw.reduce((t, x) => t + x.seconds, 0) || 1;
  const splits = raw.map((x) => {
    const hr = beats(x.from, x.to);
    return {
      ...x,
      avg_hr: hr.length ? inRange(hr.reduce((a, b) => a + b, 0) / hr.length, 30, 250) : series.length ? null : x.avg_hr,
      max_hr: hr.length ? inRange(Math.max(...hr), 30, 250) : series.length ? null : x.max_hr,
      kcal: s.kcal != null ? inRange((s.kcal * x.seconds) / total, 0, 5000) : x.kcal,
    };
  });
  return { splits, duration_seconds: Math.min(21600, Math.max(1, splits.reduce((t, x) => t + x.seconds, 0))) };
}

/** ¿Los inicios propuestos son válidos? (en orden, cada sección de al menos MIN_SPLIT). */
export function validStarts(splits: Split[], starts: number[]): boolean {
  const end = splits[splits.length - 1].to;
  for (let i = 1; i < splits.length; i++) {
    const prev = i === 1 ? splits[0].from : starts[i - 1];
    if (starts[i] - prev < MIN_SPLIT) return false;
  }
  return end - starts[splits.length - 1] >= MIN_SPLIT || splits.length === 1;
}

// ── Lectura permisiva de lo que viene de la base ─────────────────────────────

export function toSplits(raw: unknown): Split[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
    .map((s) => ({
      title: typeof s.title === 'string' ? s.title : '',
      from: Number(s.from) || 0,
      to: Number(s.to) || 0,
      seconds: Math.max(0, Number(s.seconds) || 0),
      avg_hr: inRange(s.avg_hr as number, 30, 250),
      max_hr: inRange(s.max_hr as number, 30, 250),
      kcal: inRange(s.kcal as number, 0, 5000),
    }));
}

/** El título corto de una sección para la tarjeta ("B. Fase 1 · 6 Rondas" → "B. Fase 1"). */
export const shortTitle = (title: string) => (title.split(' · ')[0] || title || 'Clase').trim();

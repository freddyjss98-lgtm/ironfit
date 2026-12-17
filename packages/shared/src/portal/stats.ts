// =============================================================================
// Attendance analytics — streaks, weekly goal, achievements
// =============================================================================
// Pure functions that turn a list of check-ins into the retention metrics the
// member portal shows.
//
// Racha (días): cuenta de lunes a viernes. El sábado abre solo en la mañana:
// ir vale doble y faltar no la corta. El domingo y los feriados del gym
// (gym_closures) no cuentan ni cortan. Faltar un día entre semana la reinicia;
// hoy, mientras no se haya entrenado, no la corta.
//
// Desde STREAK_VERIFIED_SINCE solo suman las entradas hechas en el gimnasio:
// por ubicación o marcadas por recepción. Las manuales del propio socio cuentan
// como visita (meta semanal, logros, historial) pero no para la racha.
// =============================================================================

import { todayInEcuador } from "../date";

const GYM_CLOSED_DOW = 0; // Sunday
const SATURDAY_DOW = 6;
/** Desde este día la racha pide estar en el gimnasio (ver arriba). */
export const STREAK_VERIFIED_SINCE = "2026-12-17";
// Ecuador: UTC-5 todo el año (ver date.ts).
const ECUADOR_OFFSET_MS = 5 * 60 * 60 * 1000;

/** Convert "YYYY-MM-DD" to a stable integer day index (UTC-based, TZ-safe). */
function dayIndex(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** Day of week for a day index. 0=Sunday … 6=Saturday. */
function dowOf(idx: number): number {
  return new Date(idx * 86_400_000).getUTCDay();
}

/** Monday-anchored week key (the day index of that week's Monday). */
function weekKey(idx: number): number {
  const dow = dowOf(idx);
  const offsetToMonday = (dow + 6) % 7; // Mon→0, Tue→1 … Sun→6
  return idx - offsetToMonday;
}

export type AchievementId =
  | "first_checkin"
  | "visits_10"
  | "visits_25"
  | "visits_50"
  | "visits_100"
  | "week_streak_4"
  | "perfect_month"
  | "early_bird";

export type Achievement = {
  id: AchievementId;
  emoji: string;
  title: string;
  description: string;
  unlocked: boolean;
  /** 0–1 progress toward unlocking (1 when unlocked). */
  progress: number;
};

export type AttendanceStats = {
  totalVisits: number;
  visitsThisMonth: number;
  visitsThisWeek: number;
  weeklyGoal: number;
  currentStreak: number; // días de racha (L-V seguidos, sábado x2)
  bestStreak: number;
  weekStreak: number; // consecutive weeks hitting the weekly goal
  lastVisit: string | null;
  /** Last 30 days, oldest → newest, for the mini heatmap. */
  last30: { date: string; visited: boolean }[];
  achievements: Achievement[];
};

export type CheckIn = {
  checked_in_date: string;
  checked_in_at?: string | null;
  /** 'ubicacion' cuando la app vio al socio en el gimnasio. */
  source?: string | null;
  /** Quién la registró: el propio socio o alguien de recepción. */
  checked_in_by?: string | null;
};

export type StreakOptions = {
  /** auth.uid() del socio. Sin él no se distingue a recepción y toda entrada suma. */
  userId?: string | null;
  /** Feriados del gym ("YYYY-MM-DD"): no cortan la racha. */
  closedDates?: string[];
  /** Hoy en Ecuador; solo para pruebas. */
  today?: string;
};

/** ¿Esta entrada prueba que el socio estuvo en el gimnasio? */
export function isVerifiedCheckIn(c: CheckIn, userId: string | null | undefined): boolean {
  if (c.checked_in_date < STREAK_VERIFIED_SINCE) return true;
  if (!userId) return true;
  if (c.source === "ubicacion") return true;
  return !!c.checked_in_by && c.checked_in_by !== userId;
}

/**
 * Racha actual y mejor racha: una pasada desde la primera entrada hasta hoy.
 * Exportada para las pruebas.
 */
export function computeStreaks(
  verifiedDates: Iterable<string>,
  todayStr: string,
  closedDates: Iterable<string> = []
): { current: number; best: number } {
  const days = new Set(Array.from(verifiedDates, dayIndex));
  if (days.size === 0) return { current: 0, best: 0 };
  const closed = new Set(Array.from(closedDates, dayIndex));
  const todayIdx = dayIndex(todayStr);

  let run = 0;
  let best = 0;
  for (let i = Math.min(...days); i <= todayIdx; i++) {
    const dow = dowOf(i);
    if (days.has(i)) {
      run += dow === SATURDAY_DOW ? 2 : 1;
    } else if (dow !== GYM_CLOSED_DOW && dow !== SATURDAY_DOW && !closed.has(i) && i !== todayIdx) {
      run = 0;
    }
    if (run > best) best = run;
  }
  return { current: run, best };
}

/**
 * Compute all retention metrics from a member's check-ins.
 * @param checkIns rows with `checked_in_date` (and optionally `checked_in_at`, `source`, `checked_in_by`)
 * @param weeklyGoal target sessions per week (default 4)
 */
export function computeAttendanceStats(
  checkIns: CheckIn[],
  weeklyGoal = 4,
  options: StreakOptions = {}
): AttendanceStats {
  const todayStr = options.today ?? todayInEcuador();
  const todayIdx = dayIndex(todayStr);

  // Unique sorted day indexes
  const uniqueDates = Array.from(
    new Set(checkIns.map((c) => c.checked_in_date))
  ).sort();
  const indexes = uniqueDates.map(dayIndex);
  const visited = new Set(indexes);

  const totalVisits = uniqueDates.length;
  const lastVisit = uniqueDates.length ? uniqueDates[uniqueDates.length - 1] : null;

  // ── This month / this week ──────────────────────────────────────────────
  const monthPrefix = todayStr.slice(0, 7); // "YYYY-MM"
  const visitsThisMonth = uniqueDates.filter((d) => d.startsWith(monthPrefix)).length;
  const currentWeek = weekKey(todayIdx);
  const visitsThisWeek = indexes.filter((i) => weekKey(i) === currentWeek).length;

  // ── Racha (L-V, sábado x2, solo entradas en el gimnasio) ───────────────
  const streaks = computeStreaks(
    checkIns.filter((c) => isVerifiedCheckIn(c, options.userId)).map((c) => c.checked_in_date),
    todayStr,
    options.closedDates
  );
  const currentStreak = streaks.current;
  const bestStreak = streaks.best;

  // ── Week streak (consecutive weeks hitting goal) ────────────────────────
  const perWeek = new Map<number, number>();
  for (const i of indexes) perWeek.set(weekKey(i), (perWeek.get(weekKey(i)) ?? 0) + 1);
  let weekStreak = 0;
  {
    let wk = currentWeek;
    while (true) {
      const count = perWeek.get(wk) ?? 0;
      if (count >= weeklyGoal) {
        weekStreak++;
      } else if (wk === currentWeek) {
        // current week still in progress — don't break, don't count
      } else {
        break;
      }
      wk -= 7;
    }
  }

  // ── Last 30 days heatmap ────────────────────────────────────────────────
  const last30: { date: string; visited: boolean }[] = [];
  for (let i = 29; i >= 0; i--) {
    const idx = todayIdx - i;
    const dt = new Date(idx * 86_400_000).toISOString().slice(0, 10);
    last30.push({ date: dt, visited: visited.has(idx) });
  }

  // ── Early bird: any check-in before 7am (hora de Ecuador) ───────────────
  // No getHours(): da la hora de donde corre el código, y la web calcula esto
  // en el servidor (UTC), donde las 6:30 de Ecuador son las 11:30.
  const earlyBird = checkIns.some((c) => {
    if (!c.checked_in_at) return false;
    const hour = new Date(new Date(c.checked_in_at).getTime() - ECUADOR_OFFSET_MS).getUTCHours();
    return hour < 7;
  });

  const achievements = buildAchievements({
    totalVisits,
    weekStreak,
    visitsThisMonth,
    earlyBird,
  });

  return {
    totalVisits,
    visitsThisMonth,
    visitsThisWeek,
    weeklyGoal,
    currentStreak,
    bestStreak,
    weekStreak,
    lastVisit,
    last30,
    achievements,
  };
}

function buildAchievements(d: {
  totalVisits: number;
  weekStreak: number;
  visitsThisMonth: number;
  earlyBird: boolean;
}): Achievement[] {
  const clamp = (n: number) => Math.max(0, Math.min(1, n));
  return [
    {
      id: "first_checkin",
      emoji: "🎯",
      title: "Primer paso",
      description: "Tu primer check-in",
      unlocked: d.totalVisits >= 1,
      progress: clamp(d.totalVisits / 1),
    },
    {
      id: "visits_10",
      emoji: "💪",
      title: "Constancia",
      description: "10 visitas",
      unlocked: d.totalVisits >= 10,
      progress: clamp(d.totalVisits / 10),
    },
    {
      id: "visits_25",
      emoji: "⚡",
      title: "En racha",
      description: "25 visitas",
      unlocked: d.totalVisits >= 25,
      progress: clamp(d.totalVisits / 25),
    },
    {
      id: "visits_50",
      emoji: "🏆",
      title: "Imparable",
      description: "50 visitas",
      unlocked: d.totalVisits >= 50,
      progress: clamp(d.totalVisits / 50),
    },
    {
      id: "visits_100",
      emoji: "👑",
      title: "Leyenda Iron",
      description: "100 visitas",
      unlocked: d.totalVisits >= 100,
      progress: clamp(d.totalVisits / 100),
    },
    {
      id: "week_streak_4",
      emoji: "🔥",
      title: "Mes de fuego",
      description: "4 semanas seguidas en meta",
      unlocked: d.weekStreak >= 4,
      progress: clamp(d.weekStreak / 4),
    },
    {
      id: "perfect_month",
      emoji: "📅",
      title: "Mes completo",
      description: "12+ visitas en el mes",
      unlocked: d.visitsThisMonth >= 12,
      progress: clamp(d.visitsThisMonth / 12),
    },
    {
      id: "early_bird",
      emoji: "🌅",
      title: "Madrugador",
      description: "Entreno antes de las 7am",
      unlocked: d.earlyBird,
      progress: d.earlyBird ? 1 : 0,
    },
  ];
}

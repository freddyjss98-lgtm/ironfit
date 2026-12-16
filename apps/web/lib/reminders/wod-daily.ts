// =============================================================================
// Aviso diario "Revisa la planificación de hoy"
// =============================================================================
// Lo dispara pg_cron de lunes a viernes a las 5:00 (ver la migración
// 20261216100000_aviso_wod.sql y /api/cron/wod-dia). Sale solo si:
//   · el interruptor de /admin/recordatorios está prendido,
//   · el gimnasio abre ese día (no es domingo ni feriado de /admin/feriados),
//   · ya hay planificación cargada para ese día.
// Le llega a los socios con membresía activa (a los demás la planificación les
// sale bloqueada) y al tocarlo abre la pestaña Clases: planificación y pizarra.
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@ironfit/shared/date";
import { htmlText, parseSections } from "@ironfit/shared/wod";
import type { PushMessage } from "@/lib/push/expo";

export const WOD_DAILY_SETTING = "wod_daily_push";
export const WOD_DAILY_TYPE = "wod_daily";
/** Pantalla de la app que abre (features/notices/open-notice.ts). */
export const WOD_DAILY_SCREEN = "clases";

const TITLE = "💪 Revisa la planificación de hoy";
const FALLBACK_BODY = "Ya está lista en la app. Tócala para verla junto con la pizarra.";
const MAX_BODY = 140;

export type WodDailyCheck =
  | { ok: true; message: PushMessage }
  | { ok: false; reason: string };

/** 0 = domingo … 6 = sábado, igual que `day_of_week` de daily_workouts. */
function dayOfWeek(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

/** ¿El interruptor está prendido? Sin fila o sin tabla, se toma como prendido. */
export async function wodDailyEnabled(supabase: SupabaseClient): Promise<boolean> {
  const { data, error } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", WOD_DAILY_SETTING)
    .maybeSingle();
  if (error) console.error("[wod-daily] ajuste", error);
  const value = (data?.value ?? null) as { on?: unknown } | null;
  return value?.on !== false;
}

/** Primera línea con texto de un HTML del editor: "AMRAP 20'", "For Time"… */
function firstLine(html: string): string {
  for (const part of html.split(/<\/?(?:div|p|li|ul|ol|br|h\d)[^>]*>/i)) {
    const text = htmlText(part);
    if (text) return text;
  }
  return "";
}

/** Secciones que llevan su primera línea: el formato del WOD y el nombre del PDA. */
const WITH_HEAD = /\b(wod|pda)\b/i;

/**
 * "Calentamiento · Fuerza · WOD: AMRAP 20' · PDA: LA GUERRA". Así se sabe qué
 * toca sin abrir la app.
 */
export function wodBody(rawSections: unknown, content: string | null): string | null {
  const sections = parseSections(rawSections);
  if (sections) {
    const parts = sections.map((s, i) => {
      const title = s.title || `Parte ${i + 1}`;
      if (!WITH_HEAD.test(title)) return title;
      const head = firstLine(s.html).slice(0, 30).replace(/[\s:;,.\-–—|]+$/, "");
      return head ? `${title}: ${head}` : title;
    });
    const body = parts.join(" · ");
    return body.length > MAX_BODY ? `${body.slice(0, MAX_BODY - 1).trimEnd()}…` : body;
  }
  return content && htmlText(content) ? FALLBACK_BODY : null;
}

/** El aviso de ese día, o por qué no sale. No mira el interruptor. */
export async function wodDailyMessage(supabase: SupabaseClient, date: string): Promise<WodDailyCheck> {
  const dow = dayOfWeek(date);
  if (dow === 0) return { ok: false, reason: "Los domingos el gimnasio no abre." };

  const { data: closure } = await supabase
    .from("gym_closures")
    .select("reason")
    .eq("closure_date", date)
    .maybeSingle();
  if (closure) return { ok: false, reason: `Ese día el gimnasio no abre (${closure.reason}).` };

  // El mismo camino que la app (features/wod/use-day-wod.ts): programa activo →
  // semana que empieza el lunes → día de la semana.
  const { data: types } = await supabase
    .from("program_types")
    .select("id, is_active, sort_order")
    .order("sort_order");
  const active = (types ?? []).find((t) => t.is_active) ?? (types ?? [])[0];
  if (!active) return { ok: false, reason: "No hay ningún programa de entrenamiento." };

  const monday = addDays(date, -(dow - 1));
  const { data: week } = await supabase
    .from("weekly_programs")
    .select("id")
    .eq("type_id", active.id)
    .eq("week_start", monday)
    .maybeSingle();
  const { data: day } = week
    ? await supabase
        .from("daily_workouts")
        .select("*")
        .eq("program_id", week.id)
        .eq("day_of_week", dow)
        .maybeSingle()
    : { data: null };

  const body = day ? wodBody(day.sections, (day.content as string | null) ?? null) : null;
  if (!body) return { ok: false, reason: "Ese día no hay planificación cargada." };

  return {
    ok: true,
    message: {
      title: TITLE,
      body,
      type: WOD_DAILY_TYPE,
      data: { screen: WOD_DAILY_SCREEN, date },
      dedupeKey: `${WOD_DAILY_TYPE}|${date}`,
    },
  };
}

/** Cuentas de los socios con membresía activa (sin congelados ni vencidos). */
export async function activeMemberUserIds(supabase: SupabaseClient): Promise<string[]> {
  const { data, error } = await supabase
    .from("vw_members_with_active_membership")
    .select("user_id")
    .eq("status", "active")
    .eq("membership_status", "active")
    .is("deleted_at", null)
    .not("user_id", "is", null);
  if (error) throw error;
  return [...new Set((data ?? []).map((m) => m.user_id as string))];
}

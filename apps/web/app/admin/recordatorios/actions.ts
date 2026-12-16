"use server";

import { revalidatePath } from "next/cache";
import { addDays, todayInEcuador } from "@ironfit/shared/date";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendPushToUsers } from "@/lib/push/expo";
import { WOD_DAILY_SETTING, wodDailyMessage } from "@/lib/reminders/wod-daily";

type Result = { ok: true; message?: string } | { ok: false; error: string };

/** Prende o apaga el aviso diario de la planificación. Solo admins (RLS). */
export async function setWodDailyPush(on: boolean): Promise<Result> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "No autenticado" };

  const { data, error } = await supabase
    .from("app_settings")
    .update({ value: { on }, updated_at: new Date().toISOString(), updated_by: user.id })
    .eq("key", WOD_DAILY_SETTING)
    .select("key");
  if (error) return { ok: false, error: error.message };
  if (!data || data.length === 0) return { ok: false, error: "Solo un administrador puede cambiarlo." };

  revalidatePath("/admin/recordatorios");
  return { ok: true };
}

/**
 * Manda el aviso de la planificación solo al admin que lo pide, para ver cómo
 * llega. Usa la de hoy o, si hoy no sale, la del próximo día que sí.
 */
export async function sendWodDailyTest(): Promise<Result> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "No autenticado" };
  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (isAdmin !== true) return { ok: false, error: "Solo un administrador puede mandarla." };

  const admin = createAdminClient();
  const today = todayInEcuador();
  let reasonToday: string | null = null;
  for (let i = 0; i < 8; i++) {
    const date = addDays(today, i);
    const check = await wodDailyMessage(admin, date);
    if (!check.ok) {
      if (i === 0) reasonToday = check.reason;
      continue;
    }
    // Sin dedupeKey: la prueba se puede repetir y no bloquea el aviso real.
    await sendPushToUsers([user.id], {
      ...check.message,
      title: `${check.message.title} (prueba)`,
      type: "wod_daily_test",
      dedupeKey: undefined,
    });
    const { count } = await admin
      .from("push_tokens")
      .select("token", { count: "exact", head: true })
      .eq("user_id", user.id);
    const where = count ? "a tu teléfono" : "a tu campana (no tienes avisos activados en la app)";
    return {
      ok: true,
      message: i === 0 ? `Prueba enviada ${where}.` : `Hoy no saldría (${reasonToday}). Te mandé la del ${date} ${where}.`,
    };
  }
  return { ok: false, error: "No hay planificación cargada para los próximos días." };
}

/** Prende o apaga el WhatsApp de un tipo de aviso (o el chatbot). Solo admins. */
export async function setNoticeWhatsapp(
  type: string,
  on: boolean
): Promise<Result> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "No autenticado" };

  // La RLS solo deja cambiarlo a un admin: sin permiso no devuelve filas.
  const { data, error } = await supabase
    .from("notice_channels")
    .update({ whatsapp: on, updated_at: new Date().toISOString() })
    .eq("type", type)
    .select("type");
  if (error) return { ok: false, error: error.message };
  if (!data || data.length === 0) return { ok: false, error: "Solo un administrador puede cambiarlo." };

  revalidatePath("/admin/recordatorios");
  return { ok: true };
}

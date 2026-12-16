// =============================================================================
// Cron: aviso diario "Revisa la planificación de hoy" (ver lib/reminders/wod-daily.ts)
// =============================================================================
// Lo llama pg_cron de Supabase de lunes a viernes a las 5:00 de Ecuador con la
// clave guardada en Vault (migración 20261216100000_aviso_wod.sql). También
// acepta CRON_SECRET, para dispararlo a mano:
//
//   curl -H "Authorization: Bearer $CLAVE" https://www.ironfitclub.org/api/cron/wod-dia?dry=1
//
// Con ?dry=1 no manda nada: dice qué saldría y a cuántos (y acepta ?fecha=AAAA-MM-DD).
// Nunca manda dos veces el mismo aviso a la misma persona el mismo día.
// =============================================================================

import { NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendPushToUsers } from "@/lib/push/expo";
import { todayInEcuador } from "@ironfit/shared/date";
import { activeMemberUserIds, wodDailyEnabled, wodDailyMessage } from "@/lib/reminders/wod-daily";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function authorized(req: NextRequest): Promise<boolean> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const secret = process.env.CRON_SECRET;
  if (!secret && process.env.NODE_ENV !== "production") return true;
  if (!token) return false;
  if (secret && token === secret) return true;
  const { data, error } = await createAdminClient().rpc("check_cron_token", { p_token: token });
  if (error) console.error("[wod-dia] clave", error);
  return data === true;
}

export async function GET(req: NextRequest) {
  if (!(await authorized(req))) return Response.json({ error: "No autorizado" }, { status: 401 });

  const dry = req.nextUrl.searchParams.get("dry") === "1";
  const asked = req.nextUrl.searchParams.get("fecha");
  const date = dry && asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : todayInEcuador();

  const supabase = createAdminClient();
  const enabled = await wodDailyEnabled(supabase);
  if (!enabled && !dry) return Response.json({ date, sent: false, reason: "Aviso apagado en /admin/recordatorios." });

  const check = await wodDailyMessage(supabase, date);
  if (!check.ok) return Response.json({ date, sent: false, reason: check.reason });

  const userIds = await activeMemberUserIds(supabase);
  if (dry) {
    return Response.json({ date, dry: true, enabled, recipients: userIds.length, message: check.message });
  }

  await sendPushToUsers(userIds, check.message);
  return Response.json({ date, sent: true, recipients: userIds.length, title: check.message.title, body: check.message.body });
}

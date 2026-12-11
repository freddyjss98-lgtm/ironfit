// =============================================================================
// Avisos a los usuarios: campana de la app + push (Expo Push Service)
// =============================================================================
// Cada aviso se guarda en `notifications` (la campana de la app) y se manda como
// push a los teléfonos registrados en `push_tokens`. Es best-effort: NUNCA lanza
// — un aviso que no sale no debe romper la aprobación de una renovación ni el
// registro de un socio.
//
// Que Expo acepte el mensaje ("sent") no significa que llegó: el resultado real
// (credenciales mal puestas, app desinstalada) sale después en los comprobantes,
// que revisa refreshPushReceipts(). Es la misma lección que con WhatsApp: ver
// lib/whatsapp/statuses.ts.
//
// Docs: https://docs.expo.dev/push-notifications/sending-notifications/
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";

const EXPO_URL = "https://exp.host/--/api/v2/push";
// Expo acepta hasta 100 mensajes por envío y 1000 comprobantes por consulta.
const CHUNK = 100;
const RECEIPT_CHUNK = 300;

export type PushMessage = {
  title: string;
  body: string;
  /** Llega a la app con la notificación: `screen` abre la pantalla correcta. */
  data?: Record<string, unknown>;
  /** Tipo de aviso, para el historial (por defecto, la pantalla que abre). */
  type?: string;
  /** Con valor, el mismo usuario no recibe dos veces el mismo aviso. */
  dedupeKey?: string;
};

type Ticket = { status: "ok" | "error"; id?: string; message?: string; details?: { error?: string } };
type Receipt = { status: "ok" | "error"; message?: string; details?: { error?: string } };

function expoHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  // Solo hace falta si se activa "Enhanced Security for Push Notifications" en Expo.
  if (process.env.EXPO_ACCESS_TOKEN) headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
  return headers;
}

async function expoPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${EXPO_URL}/${path}`, {
    method: "POST",
    headers: expoHeaders(),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Expo ${path} ${res.status}: ${await res.text()}`);
  return ((await res.json()) as { data: T }).data;
}

/**
 * Guarda el aviso en la campana de cada usuario y devuelve a quiénes hay que
 * mandarles el push (id de la fila por usuario). Con `dedupeKey`, quien ya lo
 * tenía queda fuera.
 */
async function saveNotifications(
  supabase: SupabaseClient,
  userIds: string[],
  msg: PushMessage
): Promise<Map<string, string | null>> {
  const screen = typeof msg.data?.screen === "string" ? msg.data.screen : null;
  const rows = userIds.map((user_id) => ({
    user_id,
    type: msg.type ?? screen ?? "general",
    title: msg.title,
    body: msg.body,
    screen,
    dedupe_key: msg.dedupeKey ?? null,
  }));
  const { data, error } = await supabase
    .from("notifications")
    .upsert(rows, { onConflict: "user_id,dedupe_key", ignoreDuplicates: true })
    .select("id, user_id");
  if (!error) return new Map((data ?? []).map((r) => [r.user_id as string, r.id as string]));

  // Sin la tabla no hay forma de saber si ya se avisó: lo que se puede repetir
  // no se manda; lo puntual (una renovación aprobada) sí.
  console.error("[push] notifications", error);
  return msg.dedupeKey ? new Map() : new Map(userIds.map((id) => [id, null]));
}

/** Manda un aviso a esos usuarios: campana de la app y push a sus teléfonos. */
export async function sendPushToUsers(userIds: string[], msg: PushMessage): Promise<void> {
  try {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return;
    const supabase = createAdminClient();
    const targets = await saveNotifications(supabase, unique, msg);
    if (targets.size === 0) return;

    const { data, error } = await supabase
      .from("push_tokens")
      .select("token, user_id")
      .in("user_id", [...targets.keys()]);
    if (error) throw error;
    const devices = (data ?? []) as { token: string; user_id: string }[];

    const result = new Map<string, { tickets: string[]; error: string | null }>();
    const dead: string[] = [];
    for (let i = 0; i < devices.length; i += CHUNK) {
      const batch = devices.slice(i, i + CHUNK);
      let tickets: Ticket[];
      try {
        tickets = await expoPost<Ticket[]>(
          "send",
          batch.map((d) => ({
            to: d.token,
            sound: "default",
            title: msg.title,
            body: msg.body,
            data: msg.data,
            channelId: "default",
            priority: "high",
          }))
        );
      } catch (err) {
        console.error("[push] envío", err);
        const message = err instanceof Error ? err.message.slice(0, 300) : "Error de envío";
        tickets = batch.map(() => ({ status: "error", message }));
      }
      batch.forEach((d, j) => {
        const t = tickets[j];
        const r = result.get(d.user_id) ?? { tickets: [], error: null };
        if (t?.status === "ok" && t.id) r.tickets.push(t.id);
        else {
          r.error = t?.details?.error ?? t?.message ?? "Sin respuesta de Expo";
          // La app se desinstaló o el token caducó: no tiene sentido guardarlo.
          if (t?.details?.error === "DeviceNotRegistered") dead.push(d.token);
        }
        result.set(d.user_id, r);
      });
    }

    await saveResults(supabase, targets, result);
    if (dead.length) await supabase.from("push_tokens").delete().in("token", dead);
  } catch (err) {
    console.error("[push] error", err);
  }
}

/** Anota en la campana cómo le fue al push de cada quien. */
async function saveResults(
  supabase: SupabaseClient,
  targets: Map<string, string | null>,
  result: Map<string, { tickets: string[]; error: string | null }>
) {
  const noDevice: string[] = [];
  const updates: PromiseLike<unknown>[] = [];
  for (const [userId, id] of targets) {
    if (!id) continue;
    const r = result.get(userId);
    if (!r) {
      noDevice.push(id);
      continue;
    }
    updates.push(
      supabase
        .from("notifications")
        .update(
          r.tickets.length > 0
            ? { push_status: "sent", push_tickets: r.tickets }
            : { push_status: "failed", push_error: r.error }
        )
        .eq("id", id)
    );
  }
  if (noDevice.length) {
    updates.push(supabase.from("notifications").update({ push_status: "no_device" }).in("id", noDevice));
  }
  await Promise.all(updates);
}

/**
 * Revisa los comprobantes pendientes (Expo los guarda 24 h) y actualiza el
 * estado: entregado a Apple/Google o fallido con el motivo. Se llama al abrir
 * /admin/recordatorios y desde el cron.
 */
export async function refreshPushReceipts(): Promise<void> {
  try {
    const supabase = createAdminClient();
    const now = Date.now();
    const { data, error } = await supabase
      .from("notifications")
      .select("id, user_id, push_tickets")
      .eq("push_status", "sent")
      // Expo recomienda esperar unos 15 minutos antes de pedirlos.
      .lte("created_at", new Date(now - 15 * 60_000).toISOString())
      .gte("created_at", new Date(now - 24 * 3_600_000).toISOString())
      .limit(500);
    if (error) throw error;
    const rows = (data ?? []) as { id: string; user_id: string; push_tickets: string[] }[];
    const ids = rows.flatMap((r) => r.push_tickets);
    if (ids.length === 0) return;

    const receipts: Record<string, Receipt> = {};
    for (let i = 0; i < ids.length; i += RECEIPT_CHUNK) {
      Object.assign(
        receipts,
        await expoPost<Record<string, Receipt>>("getReceipts", { ids: ids.slice(i, i + RECEIPT_CHUNK) })
      );
    }

    await Promise.all(
      rows.map((r) => {
        const got = r.push_tickets.map((t) => receipts[t]).filter(Boolean);
        if (got.length === 0) return null;
        // Con que haya llegado a uno de sus teléfonos, llegó.
        const bad = got.every((x) => x.status === "error") ? got[0] : null;
        return supabase
          .from("notifications")
          .update(
            bad
              ? { push_status: "failed", push_error: bad.details?.error ?? bad.message ?? "Error" }
              : { push_status: "delivered" }
          )
          .eq("id", r.id);
      })
    );
  } catch (err) {
    console.error("[push] comprobantes", err);
  }
}

/** Avisa a todos los admins del gimnasio. */
export async function pushToAdmins(msg: PushMessage): Promise<void> {
  try {
    const supabase = createAdminClient();
    const { data } = await supabase.from("profiles").select("id").eq("role", "admin");
    await sendPushToUsers((data ?? []).map((p) => p.id as string), msg);
  } catch (err) {
    console.error("[push] admins", err);
  }
}

/** Avisa al socio (si tiene acceso a la app). */
export async function pushToMember(memberId: string, msg: PushMessage): Promise<void> {
  try {
    const supabase = createAdminClient();
    const { data } = await supabase.from("members").select("user_id").eq("id", memberId).maybeSingle();
    if (data?.user_id) await sendPushToUsers([data.user_id as string], msg);
  } catch (err) {
    console.error("[push] member", err);
  }
}

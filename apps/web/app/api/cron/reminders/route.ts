// =============================================================================
// Cron: avisos automáticos en la app y por WhatsApp
// =============================================================================
// Ejecutado a diario por Vercel Cron (ver vercel.json). Itera sobre todos los
// procesadores (lib/reminders/processors.ts): vencimiento próximo, membresía
// vencida, bienvenida, reenganche y cumpleaños. Cada aviso sale en la app
// (campana y push) y además por WhatsApp si su interruptor está prendido
// (lib/reminders/channels.ts); los dos caminos no dependen uno del otro.
// Antes de los avisos hace la revisión final de los cierres por feriado cuyo
// día ya llegó (ver /admin/feriados) y borra las fotos de los retos que ya
// cerraron (ver lib/services/challenges.ts).
// Se puede disparar manualmente:
//
//   curl -H "Authorization: Bearer $CRON_SECRET" \
//        https://<dominio>/api/cron/reminders
//
// Sin credenciales de Meta corre en "dry_run": registra en reminder_log lo que
// habría enviado, sin mandar nada real. La idempotencia (por tipo + member +
// reference_date) evita duplicados; solo se reintentan los fallos que pueden
// resolverse (ver esFalloDefinitivo).
// =============================================================================

import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { getWhatsappMode, sendWhatsapp } from "@/lib/whatsapp/send";
import {
  reminderProcessors,
  buildAdminCopyTemplate,
  pushDedupeKey,
  ADMIN_PHONE,
  REMINDER_TYPE_ADMIN_COPY,
  REMINDER_TYPE_EXPIRED,
  REMINDER_TYPE_WELCOME,
  REMINDER_TYPE_WINBACK,
  type ReminderCandidate,
} from "@/lib/reminders/processors";
import { REMINDER_TYPE_EXPIRY } from "@/lib/reminders/expiry";
import { whatsappOffTypes } from "@/lib/reminders/channels";
import { pushToAdmins, refreshPushReceipts, sendPushToUsers } from "@/lib/push/expo";
import { todayInEcuador } from "@ironfit/shared/date";
import { purgeClosedChallengePhotos } from "@/lib/services/challenges";
import { esFalloDefinitivo } from "@/lib/whatsapp/metaErrors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  // Sin secreto configurado → solo permitir fuera de producción (desarrollo).
  if (!secret) return process.env.NODE_ENV !== "production";
  return req.headers.get("authorization") === `Bearer ${secret}`;
}

// El staff usa la app sin membresía: no se le cobra ni se le invita a volver.
const NOT_FOR_STAFF = new Set([
  REMINDER_TYPE_EXPIRY,
  REMINDER_TYPE_EXPIRED,
  REMINDER_TYPE_WELCOME,
  REMINDER_TYPE_WINBACK,
]);

type Person = { userId: string | null; isStaff: boolean };

/** La cuenta de cada candidato y si es del equipo. */
async function loadPeople(supabase: SupabaseClient, memberIds: string[]): Promise<Map<string, Person>> {
  if (memberIds.length === 0) return new Map();
  const [membersRes, staffRes] = await Promise.all([
    supabase.from("members").select("id, user_id").in("id", memberIds),
    supabase.from("profiles").select("id"),
  ]);
  const staff = new Set((staffRes.data ?? []).map((p) => p.id as string));
  return new Map(
    (membersRes.data ?? []).map((m) => [
      m.id as string,
      { userId: (m.user_id as string | null) ?? null, isStaff: !!m.user_id && staff.has(m.user_id as string) },
    ])
  );
}

/** Manda a la app los avisos que aún no tienen. Devuelve a quiénes se avisó. */
async function pushCandidates(
  supabase: SupabaseClient,
  type: string,
  candidates: ReminderCandidate[],
  people: Map<string, Person>
): Promise<string[]> {
  const rows = candidates.flatMap((c) => {
    const userId = people.get(c.memberId)?.userId;
    return userId ? [{ c, userId, key: pushDedupeKey(type, c.referenceDate) }] : [];
  });
  if (rows.length === 0) return [];

  const { data, error } = await supabase
    .from("notifications")
    .select("user_id, dedupe_key")
    .eq("type", type)
    .in("user_id", rows.map((r) => r.userId));
  if (error) {
    console.error("[reminders] notifications", error);
    return [];
  }
  const done = new Set((data ?? []).map((n) => `${n.user_id}|${n.dedupe_key}`));

  const names: string[] = [];
  for (const { c, userId, key } of rows) {
    if (done.has(`${userId}|${key}`)) continue;
    await sendPushToUsers([userId], {
      title: c.push.title,
      body: c.push.body,
      data: { screen: c.push.screen },
      type,
      dedupeKey: key,
    });
    names.push((c.memberName ?? "").trim().split(/\s+/).slice(0, 2).join(" "));
  }
  return names;
}

type TypeSummary = {
  candidates: number;
  /** Avisos nuevos en la app. */
  pushed: number;
  skipped: number;
  sent: number;
  failed: number;
};

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return Response.json({ error: "No autorizado" }, { status: 401 });
  }

  const supabase = createAdminClient();

  // Va primero: el aviso de vencimiento debe usar la fecha ya corrida por el
  // feriado. Si falla no frena los recordatorios; se reintenta mañana o al
  // abrir /admin/feriados.
  let closuresFinalized: number | null = null;
  const { data: finalized, error: closuresError } = await supabase.rpc("finalize_due_gym_closures");
  if (closuresError) console.error("[reminders] finalize_due_gym_closures", closuresError);
  else closuresFinalized = Number(finalized) || 0;

  // Fotos de los retos ya cerrados (best-effort, igual que los cierres).
  let challengePhotosPurged: number | null = null;
  try {
    challengePhotosPurged = await purgeClosedChallengePhotos(supabase);
  } catch (err) {
    console.error("[reminders] purgeClosedChallengePhotos", err);
  }

  // Cómo les fue a los push de ayer (Expo guarda el resultado 24 h).
  await refreshPushReceipts();

  const whatsappOff = await whatsappOffTypes(supabase);
  const mode = getWhatsappMode();
  const adminLines: string[] = [];
  const summary: Record<string, TypeSummary> = {};
  let totalSent = 0;
  let totalFailed = 0;
  let totalAdminCopies = 0;

  for (const processor of reminderProcessors) {
    // ── 1. Candidatos del tipo ────────────────────────────────────────────
    let candidates: ReminderCandidate[] = [];
    try {
      candidates = await processor.fetchCandidates(supabase);
    } catch (err) {
      summary[processor.type] = {
        candidates: 0,
        pushed: 0,
        skipped: 0,
        sent: 0,
        failed: 0,
      };
      console.error(`[reminders] ${processor.type} fetch error`, err);
      continue;
    }

    const people = await loadPeople(supabase, candidates.map((c) => c.memberId));
    if (NOT_FOR_STAFF.has(processor.type)) {
      candidates = candidates.filter((c) => !people.get(c.memberId)?.isStaff);
    }

    // ── En la app: no depende de WhatsApp ni de que el número sirva ─────────
    const pushedNames = await pushCandidates(supabase, processor.type, candidates, people);
    if (pushedNames.length > 0) adminLines.push(`${processor.label}: ${pushedNames.join(", ")}`);

    if (whatsappOff.has(processor.type)) {
      summary[processor.type] = {
        candidates: candidates.length,
        pushed: pushedNames.length,
        skipped: candidates.length,
        sent: 0,
        failed: 0,
      };
      continue;
    }

    // ── 2. Idempotencia: excluir a quienes ya se les avisó ─────────────────
    // Un fallo definitivo solo cierra el aviso para ESE número: si recepción lo
    // corrige en la ficha, el socio vuelve a ser candidato.
    const memberIds = candidates.map((c) => c.memberId);
    const alreadySent = new Set<string>();
    const deadNumbers = new Set<string>();
    if (memberIds.length > 0) {
      const { data: logs } = await supabase
        .from("reminder_log")
        .select("member_id, reference_date, status, to_phone, provider_message_id, error_code")
        .eq("reminder_type", processor.type)
        .in("member_id", memberIds);
      for (const l of logs ?? []) {
        const key = `${l.member_id}|${l.reference_date}`;
        if (l.status !== "failed") alreadySent.add(key);
        else if (esFalloDefinitivo(l)) deadNumbers.add(`${key}|${l.to_phone}`);
      }
    }

    const pending = candidates.filter((c) => {
      const key = `${c.memberId}|${c.referenceDate}`;
      return !alreadySent.has(key) && !deadNumbers.has(`${key}|${c.phone}`);
    });

    // ── 3. Enviar (o simular) y registrar ──────────────────────────────────
    let sent = 0;
    let failed = 0;
    for (const c of pending) {
      const result = await sendWhatsapp({
        to: c.phone,
        previewText: c.previewText,
        template: c.template,
      });

      await supabase.from("reminder_log").insert({
        member_id: c.memberId,
        reminder_type: processor.type,
        reference_date: c.referenceDate,
        channel: "whatsapp",
        provider: result.provider,
        status: result.ok
          ? mode === "dry_run"
            ? "dry_run"
            : "sent"
          : "failed",
        provider_message_id: result.providerMessageId ?? null,
        to_phone: c.phone,
        message: c.previewText,
        error: result.error ?? null,
      });

      if (!result.ok) {
        failed++;
        continue;
      }
      sent++;

      if (whatsappOff.has(REMINDER_TYPE_ADMIN_COPY)) continue;

      // ── Copia al admin, en el mismo momento que se envió al socio ─────────
      const copy = await sendWhatsapp({
        to: ADMIN_PHONE,
        previewText: `📋 Copia (${c.memberName ?? c.phone}): ${c.previewText}`,
        template: buildAdminCopyTemplate(c),
      });
      await supabase.from("reminder_log").insert({
        member_id: c.memberId,
        reminder_type: REMINDER_TYPE_ADMIN_COPY,
        reference_date: c.referenceDate,
        channel: "whatsapp",
        provider: copy.provider,
        status: copy.ok
          ? mode === "dry_run"
            ? "dry_run"
            : "sent"
          : "failed",
        provider_message_id: copy.providerMessageId ?? null,
        to_phone: ADMIN_PHONE,
        message: c.previewText,
        error: copy.error ?? null,
      });
      if (copy.ok) totalAdminCopies++;
    }

    summary[processor.type] = {
      candidates: candidates.length,
      pushed: pushedNames.length,
      skipped: candidates.length - pending.length,
      sent,
      failed,
    };
    totalSent += sent;
    totalFailed += failed;
  }

  // Sin la copia de cada aviso por WhatsApp, el equipo recibe un solo resumen.
  if (whatsappOff.has(REMINDER_TYPE_ADMIN_COPY) && adminLines.length > 0) {
    await pushToAdmins({
      title: "Avisos enviados hoy",
      body: adminLines.join(" · ").slice(0, 400),
      data: { screen: "recordatorios" },
      type: "admin_summary",
      dedupeKey: `admin_summary|${todayInEcuador()}`,
    });
  }

  return Response.json({
    ok: true,
    mode,
    totalSent,
    totalFailed,
    totalAdminCopies,
    closuresFinalized,
    challengePhotosPurged,
    summary,
  });
}

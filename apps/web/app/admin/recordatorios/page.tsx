import { createClient } from "@/lib/supabase/server";
import { todayInEcuador } from "@ironfit/shared/date";
import { refreshPushReceipts } from "@/lib/push/expo";
import RecordatoriosClient from "./RecordatoriosClient";
import type { AdoptionRow, ChannelRow, MissedRow } from "./Notificaciones";
import { WOD_DAILY_SETTING } from "@/lib/reminders/wod-daily";

export const dynamic = "force-dynamic";

export default async function RecordatoriosPage() {
  const supabase = await createClient();

  // Ventana del historial: 30 días. Son unas cientos de filas en un gimnasio,
  // así que se mandan enteras al cliente y los filtros son instantáneos.
  const desde = new Date();
  desde.setDate(desde.getDate() - 30);

  // Actualiza cómo les fue a los push de hoy antes de mostrarlos.
  await refreshPushReceipts();

  const missedSince = new Date();
  missedSince.setDate(missedSince.getDate() - 3);

  const [membersRes, attendanceRes, plansRes, logsRes, adoptionRes, channelsRes, missedRes, wodDailyRes] = await Promise.all([
    supabase
      .from("vw_members_with_active_membership")
      .select(
        "id, full_name, phone, birthday, current_end_date, current_plan_name, membership_status, status, created_at"
      )
      .eq("status", "active")
      .order("full_name"),
    supabase.from("vw_attendance_stats").select("member_id, last_visit"),
    supabase
      .from("membership_plans")
      .select("id, name, price, duration_days, color")
      .eq("active", true)
      .order("sort_order"),
    supabase
      .from("reminder_log")
      .select(
        "id, created_at, reminder_type, status, to_phone, error, error_code, delivered_at, members(full_name)"
      )
      .gte("created_at", desde.toISOString())
      .order("created_at", { ascending: false })
      .limit(1000),
    supabase.rpc("push_adoption"),
    supabase.from("notice_channels").select("type, label, whatsapp").order("sort_order"),
    supabase
      .from("notifications")
      .select("id, user_id, created_at, title, body, push_status")
      .in("type", ["membership_expiry", "membership_expired", "membership_activated"])
      .in("push_status", ["no_device", "failed"])
      .gte("created_at", missedSince.toISOString())
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("app_settings").select("value").eq("key", WOD_DAILY_SETTING).maybeSingle(),
  ]);
  // null: falta la migración del aviso diario (el panel lo dice).
  const wodDaily = wodDailyRes.error
    ? null
    : (wodDailyRes.data?.value as { on?: unknown } | null)?.on !== false;

  // A quién corresponde cada aviso que no llegó (para escribirle a mano).
  const missedRows = missedRes.data ?? [];
  const { data: missedMembers } = missedRows.length
    ? await supabase
        .from("members")
        .select("user_id, full_name, phone")
        .in("user_id", [...new Set(missedRows.map((n) => n.user_id as string))])
    : { data: [] };
  const byUser = new Map((missedMembers ?? []).map((m) => [m.user_id as string, m]));
  const missed: MissedRow[] = missedRows.flatMap((n) => {
    const m = byUser.get(n.user_id as string);
    if (!m) return [];
    return [
      {
        id: n.id as string,
        created_at: n.created_at as string,
        title: n.title as string,
        body: n.body as string,
        full_name: m.full_name as string,
        phone: m.phone as string,
        failed: n.push_status === "failed",
      },
    ];
  });

  // Merge days-since-last-visit into each member (for inactivity detection)
  const lastVisit = new Map<string, string>();
  for (const r of (attendanceRes.data ?? []) as { member_id: string; last_visit: string | null }[]) {
    if (r.last_visit) lastVisit.set(r.member_id, r.last_visit);
  }
  // Se ancla al día de Ecuador, no a la hora UTC del servidor: si no, después
  // de las 19:00 locales los "días sin venir" salían corridos en uno.
  const todayMs = new Date(todayInEcuador() + "T00:00:00").getTime();
  const members = (membersRes.data ?? []).map((m) => {
    const last = lastVisit.get(m.id);
    const days_since_visit = last
      ? Math.round((todayMs - new Date(last + "T00:00:00").getTime()) / 86_400_000)
      : null;
    return { ...m, days_since_visit };
  });

  // PostgREST devuelve la relación to-one a veces como objeto y a veces como array.
  const logs = (logsRes.data ?? []).map((l) => {
    const rel = l.members as { full_name?: string } | { full_name?: string }[] | null;
    const m = Array.isArray(rel) ? rel[0] : rel;
    return {
      id: l.id as string,
      created_at: l.created_at as string,
      reminder_type: l.reminder_type as string,
      status: l.status as string,
      to_phone: (l.to_phone ?? null) as string | null,
      error: (l.error ?? null) as string | null,
      error_code: (l.error_code ?? null) as number | null,
      delivered_at: (l.delivered_at ?? null) as string | null,
      member_name: m?.full_name ?? null,
    };
  });

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-2xl uppercase tracking-tight">
          Recordatorios
        </h2>
        <p className="text-fg/40 text-sm mt-0.5">
          Avisos de membresías, cumpleaños e inactividad, en la app y por WhatsApp
        </p>
      </div>

      <RecordatoriosClient
        members={members}
        plans={plansRes.data ?? []}
        logs={logs}
        adoption={(adoptionRes.data ?? []) as AdoptionRow[]}
        channels={(channelsRes.data ?? []) as ChannelRow[]}
        missed={missed}
        wodDaily={wodDaily}
      />
    </div>
  );
}

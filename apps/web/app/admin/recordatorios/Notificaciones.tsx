"use client";

// =============================================================================
// Notificaciones de la app: quién las tiene, a quién no le llegaron y qué
// avisos siguen saliendo además por WhatsApp.
// =============================================================================

import { useState, useTransition } from "react";
import { toast } from "sonner";
import WhatsAppIcon from "@/app/_components/WhatsAppIcon";
import { waLink } from "@/lib/whatsapp";
import { sendWodDailyTest, setNoticeWhatsapp, setWodDailyPush } from "./actions";

export type AdoptionRow = { member_id: string; full_name: string; phone: string; has_push: boolean };
export type ChannelRow = { type: string; label: string; whatsapp: boolean };
export type MissedRow = {
  id: string;
  created_at: string;
  title: string;
  body: string;
  full_name: string;
  phone: string;
  failed: boolean;
};

/** Con este porcentaje de socios con push ya es seguro apagar WhatsApp. */
const READY_PCT = 80;

function firstName(full: string): string {
  return full.trim().split(/\s+/)[0] ?? full;
}

function inviteMessage(name: string): string {
  return (
    `¡Hola ${firstName(name)}! 💪 Desde ahora los avisos de *Iron Fit Club* llegan por la app ` +
    `(vencimiento, retos, novedades). Ábrela y toca *Activar avisos*:\n` +
    `https://www.ironfitclub.org/app`
  );
}

export default function Notificaciones({
  adoption,
  channels,
  missed,
  wodDaily,
}: {
  adoption: AdoptionRow[];
  channels: ChannelRow[];
  missed: MissedRow[];
  wodDaily: boolean | null;
}) {
  const withPush = adoption.filter((a) => a.has_push).length;
  const without = adoption.filter((a) => !a.has_push);
  const pct = adoption.length ? Math.round((withPush / adoption.length) * 100) : 0;
  const ready = pct >= READY_PCT;

  return (
    <div className="space-y-6">
      {/* ── Cuántos socios reciben avisos en la app ─────────────────────────── */}
      <div className="bg-white/5 border border-line rounded-2xl p-5">
        <p className="text-fg/40 text-xs uppercase tracking-wider">Socios activos con avisos en la app</p>
        <p className="font-display text-4xl mt-1">
          {withPush} <span className="text-fg/40 text-2xl">de {adoption.length}</span>
        </p>
        <div className="mt-3 h-2 rounded-full bg-white/10 overflow-hidden">
          <div className={`h-full ${ready ? "bg-emerald-500" : "bg-accent"}`} style={{ width: `${pct}%` }} />
        </div>
        <p className="text-fg/50 text-sm mt-3">
          {ready
            ? `${pct}%: ya puedes ir apagando los avisos por WhatsApp.`
            : `${pct}%. Cuando llegues al ${READY_PCT}% puedes empezar a apagar los avisos por WhatsApp.`}
        </p>
      </div>

      <WodDailyCard initial={wodDaily} />

      {/* ── Interruptores ───────────────────────────────────────────────────── */}
      <div className="bg-white/5 border border-line rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-line">
          <h3 className="text-sm font-semibold">Qué sale también por WhatsApp</h3>
          <p className="text-fg/40 text-xs mt-1">
            En la app salen siempre. Si algo falla, vuelve a prenderlo aquí.
          </p>
        </div>
        {channels.length === 0 ? (
          <p className="px-5 py-6 text-fg/40 text-sm">Falta ejecutar la actualización de la base de datos.</p>
        ) : (
          <div className="divide-y divide-line/50">
            {channels.map((c) => (
              <ChannelSwitch key={c.type} channel={c} ready={ready} withPush={withPush} total={adoption.length} />
            ))}
          </div>
        )}
      </div>

      {/* ── No les llegó ────────────────────────────────────────────────────── */}
      {missed.length > 0 && (
        <PeopleList
          title="Avisos que no llegaron al teléfono (últimos 3 días)"
          rows={missed.map((m) => ({
            id: m.id,
            name: m.full_name,
            phone: m.phone,
            detail: `${m.title} · ${m.failed ? "falló el envío" : "sin avisos activados"}`,
            message: `¡Hola ${firstName(m.full_name)}! 👋 ${m.title}. ${m.body}`,
          }))}
        />
      )}

      {/* ── Les falta activarlos ────────────────────────────────────────────── */}
      {without.length > 0 && (
        <PeopleList
          title="Les falta activar los avisos"
          rows={without.map((a) => ({
            id: a.member_id,
            name: a.full_name,
            phone: a.phone,
            detail: a.phone,
            message: inviteMessage(a.full_name),
          }))}
        />
      )}
    </div>
  );
}

/** Aviso de las 5:00 con la planificación del día (lib/reminders/wod-daily.ts). */
function WodDailyCard({ initial }: { initial: boolean | null }) {
  const [on, setOn] = useState(initial ?? false);
  const [saving, startSave] = useTransition();
  const [testing, startTest] = useTransition();

  function toggle() {
    const next = !on;
    setOn(next);
    startSave(async () => {
      const res = await setWodDailyPush(next);
      if (!res.ok) {
        setOn(!next);
        toast.error(res.error);
      } else toast.success(next ? "Aviso diario prendido" : "Aviso diario apagado");
    });
  }

  function test() {
    startTest(async () => {
      const res = await sendWodDailyTest();
      if (res.ok) toast.success(res.message ?? "Prueba enviada");
      else toast.error(res.error);
    });
  }

  return (
    <div className="bg-white/5 border border-line rounded-2xl p-5">
      <div className="flex items-start gap-4">
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold">Aviso diario de la planificación</h3>
          <p className="text-fg/50 text-sm mt-1">
            De lunes a viernes a las 5:00, “💪 Revisa la planificación de hoy” a los socios con membresía
            activa. Al tocarlo se abre Clases, con la planificación y la pizarra.
          </p>
          <p className="text-fg/35 text-xs mt-2">
            No sale si ese día no hay planificación cargada o si es feriado.
          </p>
          <p className={`text-xs mt-2 ${on ? "text-emerald-400" : "text-fg/40"}`}>
            {initial === null ? "Falta ejecutar la actualización de la base de datos." : on ? "Prendido" : "Apagado"}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Aviso diario de la planificación"
          disabled={saving || initial === null}
          onClick={toggle}
          className={`relative w-12 h-7 rounded-full transition-colors shrink-0 disabled:opacity-50 ${
            on ? "bg-emerald-500" : "bg-white/15"
          }`}
        >
          <span
            className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white transition-transform ${
              on ? "translate-x-5" : ""
            }`}
          />
        </button>
      </div>
      <button
        type="button"
        onClick={test}
        disabled={testing || initial === null}
        className="mt-4 px-4 py-2 text-sm font-medium border border-line rounded-lg hover:bg-white/10 transition-colors disabled:opacity-50"
      >
        {testing ? "Enviando…" : "Mandarme una prueba"}
      </button>
    </div>
  );
}

function ChannelSwitch({
  channel,
  ready,
  withPush,
  total,
}: {
  channel: ChannelRow;
  ready: boolean;
  withPush: number;
  total: number;
}) {
  const [on, setOn] = useState(channel.whatsapp);
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  // Estos no le quitan ningún aviso a un socio.
  const harmless = channel.type === "admin_copy" || channel.type === "chatbot";

  function save(next: boolean) {
    setConfirming(false);
    setOn(next);
    start(async () => {
      const res = await setNoticeWhatsapp(channel.type, next);
      if (!res.ok) {
        setOn(!next);
        toast.error(res.error);
      } else toast.success(next ? "WhatsApp prendido" : "WhatsApp apagado");
    });
  }

  return (
    <div className="px-5 py-3.5 flex items-center gap-4">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium">{channel.label}</p>
        <p className={`text-xs ${on ? "text-emerald-400" : "text-fg/40"}`}>
          {on ? "Sale por WhatsApp" : harmless ? "Apagado" : "Solo en la app"}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={`${channel.label} por WhatsApp`}
        disabled={pending}
        onClick={() => (on ? setConfirming(true) : save(true))}
        className={`relative w-12 h-7 rounded-full transition-colors shrink-0 disabled:opacity-50 ${
          on ? "bg-emerald-500" : "bg-white/15"
        }`}
      >
        <span
          className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white transition-transform ${
            on ? "translate-x-5" : ""
          }`}
        />
      </button>

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-[#111] border border-line rounded-2xl w-full max-w-sm p-6">
            <h2 className="font-display text-lg uppercase tracking-tight">¿Apagar por WhatsApp?</h2>
            <p className="text-fg/60 text-sm mt-2">
              {channel.type === "chatbot"
                ? "El bot dejará de responder consultas. A quien escriba le llegará un mensaje con el enlace de la app y el número del gimnasio."
                : channel.type === "admin_copy"
                  ? "El teléfono del gimnasio dejará de recibir una copia de cada aviso. Los administradores recibirán un resumen al día en la app."
                  : `“${channel.label}” llegará solo por la app.`}
            </p>
            {!harmless && !ready && (
              <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-300 text-sm">
                Hoy solo {withPush} de {total} socios activos reciben avisos en la app. El resto no se enterará.
              </p>
            )}
            <div className="flex justify-end gap-2 mt-5">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="px-4 py-2 text-sm text-fg/60 hover:text-fg border border-line rounded-lg"
              >
                Dejar prendido
              </button>
              <button
                type="button"
                onClick={() => save(false)}
                className="px-4 py-2 text-sm font-semibold bg-accent hover:bg-accent/80 text-white rounded-lg"
              >
                Apagar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PeopleList({
  title,
  rows,
}: {
  title: string;
  rows: { id: string; name: string; phone: string; detail: string; message: string }[];
}) {
  const [sent, setSent] = useState<Set<string>>(new Set());
  return (
    <div className="bg-white/5 border border-line rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">{title}</h3>
        <span className="text-xs font-semibold px-2 py-0.5 rounded bg-white/10 text-fg/60">{rows.length}</span>
      </div>
      <div className="divide-y divide-line/50">
        {rows.map((r) => (
          <div key={r.id} className={`px-5 py-3 flex items-center gap-4 ${sent.has(r.id) ? "opacity-40" : ""}`}>
            <div className="flex-1 min-w-0">
              <p className="font-medium text-sm truncate">{r.name}</p>
              <p className="text-fg/40 text-xs truncate">{r.detail}</p>
            </div>
            {sent.has(r.id) ? (
              <span className="text-xs text-fg/40 shrink-0">Enviado ✓</span>
            ) : (
              <a
                href={waLink(r.phone, r.message)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setSent((prev) => new Set(prev).add(r.id))}
                className="flex items-center gap-1.5 bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors shrink-0"
              >
                <WhatsAppIcon />
                Escribir
              </a>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

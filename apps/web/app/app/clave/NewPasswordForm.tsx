"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ANDROID_URL, IOS_URL } from "@/lib/app-links";
import { DeadLinkError, passwordErrorMessage, passwordReset, type ResetUser } from "@/lib/password-link";

const INPUT =
  "w-full bg-white/5 border border-white/15 text-white rounded-lg px-4 py-2.5 text-sm outline-none focus:border-[#e84b1f] transition-colors placeholder:text-white/20";
const PRIMARY =
  "block w-full text-center bg-[#e84b1f] hover:bg-[#c73f1a] text-white font-semibold rounded-xl py-3 text-sm transition-colors disabled:opacity-50";
const SECONDARY =
  "block w-full text-center border border-white/15 hover:border-white/30 text-white/70 hover:text-white rounded-xl py-3 text-sm transition-colors";

export default function NewPasswordForm({ token }: { token: string }) {
  const reset = useMemo(() => (token ? passwordReset(token) : null), [token]);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [dead, setDead] = useState(!token);
  const [done, setDone] = useState<ResetUser | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reset || loading) return;
    if (password.length < 6) return setError("La contraseña debe tener al menos 6 caracteres.");
    if (password !== confirm) return setError("Las contraseñas no coinciden.");
    setLoading(true);
    setError(null);
    try {
      setDone(await reset.setPassword(password));
    } catch (err) {
      if (err instanceof DeadLinkError) setDead(true);
      else setError(passwordErrorMessage(err instanceof Error ? err.message : "No se pudo guardar la contraseña."));
    }
    setLoading(false);
  }

  if (dead) {
    return (
      <div className="text-center">
        <h1 className="font-display text-3xl uppercase leading-none text-white">Este enlace ya no sirve</h1>
        <p className="text-white/60 text-sm mt-4">
          Los enlaces para crear una contraseña sirven una sola vez y vencen pronto. Pide uno nuevo y úsalo apenas te
          llegue.
        </p>
        <div className="flex flex-col gap-3 mt-8">
          <Link href="/app/olvide" className={PRIMARY}>
            Pedir un enlace nuevo
          </Link>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="text-center">
        <p className="text-emerald-400 text-xs font-semibold uppercase tracking-widest">Listo</p>
        <h1 className="font-display text-3xl uppercase leading-none text-white mt-2">Tu contraseña quedó guardada</h1>
        <p className="text-white/60 text-sm mt-4">
          Abre la app de Iron Fit y entra con <span className="text-white">{done.email || "tu correo"}</span> y tu
          contraseña nueva.
        </p>
        <div className="flex flex-col gap-3 mt-8">
          <a href={IOS_URL} className={SECONDARY}>
            Descargar en App Store
          </a>
          <a href={ANDROID_URL} className={SECONDARY}>
            Descargar en Google Play
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white/5 border border-white/10 rounded-2xl p-7">
      <h1 className="text-white text-xl font-semibold">Crea tu contraseña nueva</h1>
      <p className="text-white/50 text-sm mt-2 mb-6">Escríbela dos veces. Con ella entras a la app y a la web.</p>

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded-lg px-4 py-3 mb-5">
          {error}
        </div>
      )}

      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label className="text-white/60 text-sm" htmlFor="password">
            Nueva contraseña
          </label>
          <input
            id="password"
            type={show ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            placeholder="Mínimo 6 caracteres"
            className={INPUT}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-white/60 text-sm" htmlFor="confirm">
            Repite la contraseña
          </label>
          <input
            id="confirm"
            type={show ? "text" : "password"}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            className={INPUT}
          />
        </div>
        <label className="flex items-center gap-2 text-white/50 text-sm select-none">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
          Mostrar contraseña
        </label>
        <button type="submit" disabled={loading} className={`mt-2 ${PRIMARY}`}>
          {loading ? "Guardando…" : "Guardar contraseña"}
        </button>
      </form>
    </div>
  );
}

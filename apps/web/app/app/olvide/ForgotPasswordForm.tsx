"use client";

import { useState } from "react";
import { site } from "@/app/content";
import { createClient } from "@/lib/supabase/browser";

const INPUT =
  "w-full bg-white/5 border border-white/15 text-white rounded-lg px-4 py-2.5 text-sm outline-none focus:border-[#e84b1f] transition-colors placeholder:text-white/20";
const PRIMARY =
  "block w-full text-center bg-[#e84b1f] hover:bg-[#c73f1a] text-white font-semibold rounded-xl py-3 text-sm transition-colors disabled:opacity-50";
const SECONDARY =
  "block w-full text-center border border-white/15 hover:border-white/30 text-white/70 hover:text-white rounded-xl py-3 text-sm transition-colors";

function whatsAppUrl(email: string) {
  const msg =
    "Hola, no puedo entrar a la app de Iron Fit. ¿Me mandan un enlace para crear una contraseña nueva?" +
    (email ? ` Mi correo es ${email}` : "");
  return `https://wa.me/${site.whatsappNumber}?text=${encodeURIComponent(msg)}`;
}

export default function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const clean = email.trim();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    if (!/^\S+@\S+\.\S+$/.test(clean)) return setError("Escribe el correo con el que entras a la app.");
    setLoading(true);
    setError(null);
    const { error: sendError } = await createClient().auth.resetPasswordForEmail(clean);
    setLoading(false);
    if (sendError) {
      setError(
        /rate limit|seconds/i.test(sendError.message)
          ? "Ya pediste un enlace hace poco. Espera unos minutos o pídeselo al gimnasio por WhatsApp."
          : "No pudimos mandarte el correo. Pídele el enlace al gimnasio por WhatsApp."
      );
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <div className="text-center">
        <h1 className="font-display text-3xl uppercase leading-none text-white">Revisa tu correo</h1>
        <p className="text-white/60 text-sm mt-4">
          Si <span className="text-white">{clean}</span> tiene cuenta en Iron Fit, te llegó un enlace para crear tu
          contraseña nueva. Si no lo ves, busca en Spam o Promociones.
        </p>
        <div className="flex flex-col gap-3 mt-8">
          <a href={whatsAppUrl(clean)} target="_blank" rel="noopener noreferrer" className={SECONDARY}>
            No me llega: pedirlo por WhatsApp
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white/5 border border-white/10 rounded-2xl p-7">
      <h1 className="text-white text-xl font-semibold">¿Olvidaste tu contraseña?</h1>
      <p className="text-white/50 text-sm mt-2 mb-6">Escribe tu correo y te mandamos un enlace para crear una nueva.</p>

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded-lg px-4 py-3 mb-5">
          {error}
        </div>
      )}

      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label className="text-white/60 text-sm" htmlFor="email">
            Correo electrónico
          </label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            placeholder="tu@correo.com"
            className={INPUT}
          />
        </div>
        <button type="submit" disabled={loading} className={`mt-2 ${PRIMARY}`}>
          {loading ? "Enviando…" : "Mandar enlace"}
        </button>
        <a href={whatsAppUrl(clean)} target="_blank" rel="noopener noreferrer" className={SECONDARY}>
          Pedírselo al gimnasio por WhatsApp
        </a>
      </form>
    </div>
  );
}

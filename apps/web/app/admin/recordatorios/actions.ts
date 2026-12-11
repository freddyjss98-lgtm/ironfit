"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

/** Prende o apaga el WhatsApp de un tipo de aviso (o el chatbot). Solo admins. */
export async function setNoticeWhatsapp(
  type: string,
  on: boolean
): Promise<{ ok: true } | { ok: false; error: string }> {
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

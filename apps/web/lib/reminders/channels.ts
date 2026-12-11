// =============================================================================
// Interruptores de WhatsApp por tipo de aviso (tabla notice_channels)
// =============================================================================
// El push y la campana de la app salen siempre; esto decide si ADEMÁS sale por
// WhatsApp. Se cambian en /admin/recordatorios › Notificaciones. Si la tabla no
// se puede leer, se asume prendido: es preferible un WhatsApp de más a que un
// socio se quede sin aviso.
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";

/** Tipo del interruptor del bot conversacional (no es un aviso). */
export const CHANNEL_CHATBOT = "chatbot";

export async function whatsappOffTypes(supabase: SupabaseClient): Promise<Set<string>> {
  const { data, error } = await supabase.from("notice_channels").select("type").eq("whatsapp", false);
  if (error) {
    console.error("[channels]", error);
    return new Set();
  }
  return new Set((data ?? []).map((r) => r.type as string));
}

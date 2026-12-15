// Canje del enlace /app/clave?t=<token> en la web (quien no tiene la app, o lo
// abre en la computadora). Igual que en la app (apps/mobile/src/lib/password-link.ts):
// un cliente de Supabase aparte con la sesión solo en memoria, para no dejar al
// socio con sesión abierta en este navegador, y el token se gasta al tocar
// "Guardar", no al abrir la página (los antivirus del correo abren los enlaces).

import { createClient } from "@supabase/supabase-js";

export type ResetUser = { id: string; email: string };

/** El enlace ya se usó, venció o está incompleto: hay que pedir otro. */
export class DeadLinkError extends Error {}

export function passwordReset(token: string) {
  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: "ironfit-password-link",
      },
    }
  );
  // Si la contraseña no sirve el token ya se gastó: se reintenta con la sesión
  // que quedó en memoria.
  let user: ResetUser | null = null;

  return {
    async setPassword(password: string): Promise<ResetUser> {
      if (!user) {
        const { data, error } = await client.auth.verifyOtp({ token_hash: token, type: "recovery" });
        if (error || !data.user) {
          if (error && /network|fetch/i.test(error.message)) throw error;
          throw new DeadLinkError(error?.message ?? "Enlace inválido");
        }
        user = { id: data.user.id, email: data.user.email ?? "" };
      }
      const { error } = await client.auth.updateUser({ password, data: { must_change_password: false } });
      if (error) throw error;
      await client.auth.signOut({ scope: "local" });
      return user;
    },
  };
}

/** Errores de Supabase Auth en palabras del socio. */
export function passwordErrorMessage(message: string): string {
  if (/password should be at least/i.test(message)) return "La contraseña debe tener al menos 6 caracteres.";
  if (/same password|different from the old/i.test(message)) return "La nueva contraseña debe ser distinta de la anterior.";
  if (/network|fetch/i.test(message)) return "No hay conexión. Revisa tu internet e inténtalo de nuevo.";
  return message;
}

// Enlace para crear una contraseña nueva: https://www.ironfitclub.org/app/clave?t=<token>.
// Lo genera el panel (botón "Enlace para nueva contraseña", va por WhatsApp) o
// el correo de "¿Olvidaste tu contraseña?" (plantilla Recovery de Supabase con
// {{ .TokenHash }}). Va directo a la app, sin redirecciones de por medio, para
// que iOS y Android la abran en vez del navegador.
//
// El token se canjea con un cliente de Supabase aparte, que guarda la sesión
// solo en memoria: la sesión de la app no cambia mientras el socio escribe la
// contraseña (si en el teléfono había otra cuenta abierta, sigue abierta hasta
// que él decida). Y el token solo se gasta al tocar "Guardar", no al abrir el
// enlace.

import { createClient } from '@supabase/supabase-js';

import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

export type ResetUser = { id: string; email: string };

/** El enlace ya se usó, venció o está incompleto: hay que pedir otro. */
export class DeadLinkError extends Error {}

export function passwordReset(token: string) {
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: 'ironfit-password-link',
    },
  });
  // Si la contraseña nueva no sirve (p. ej. muy corta) el token ya se gastó:
  // se reintenta con la sesión que quedó en memoria.
  let user: ResetUser | null = null;

  return {
    async setPassword(password: string): Promise<ResetUser> {
      if (!user) {
        const { data, error } = await client.auth.verifyOtp({ token_hash: token, type: 'recovery' });
        if (error || !data.user) {
          if (error && /network|fetch/i.test(error.message)) throw error;
          throw new DeadLinkError(error?.message ?? 'Enlace inválido');
        }
        user = { id: data.user.id, email: data.user.email ?? '' };
      }
      const { error } = await client.auth.updateUser({ password, data: { must_change_password: false } });
      if (error) throw error;
      // Solo la sesión de este canje; las de sus otros teléfonos no se tocan.
      await client.auth.signOut({ scope: 'local' });
      return user;
    },
  };
}

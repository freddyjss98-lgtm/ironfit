import { ApiError, handle } from "@/lib/api/handler";
import { createAdminClient } from "@/lib/supabase/admin";

// Enlace de un solo uso para conectar el Apple Watch. La app del iPhone lo pide
// con su sesión y se lo pasa al reloj por WatchConnectivity; el reloj lo canjea
// en Supabase (POST /auth/v1/verify) y queda con una sesión PROPIA, que se
// renueva sola sin pisar los tokens del teléfono.
//
// No manda ningún correo: generateLink solo devuelve el token. Vence como
// cualquier enlace mágico (1 hora) y sirve una sola vez.
export async function POST(req: Request) {
  return handle(req, ["admin", "coach", "member"], async ({ user }) => {
    if (!user.email) throw new ApiError(400, "Tu cuenta no tiene correo.");

    const { data, error } = await createAdminClient().auth.admin.generateLink({
      type: "magiclink",
      email: user.email,
    });
    const tokenHash = data?.properties?.hashed_token;
    if (error || !tokenHash) {
      console.error("[api/app/watch-link]", error);
      throw new ApiError(500, "No se pudo conectar el reloj. Inténtalo más tarde.");
    }
    return { tokenHash };
  });
}

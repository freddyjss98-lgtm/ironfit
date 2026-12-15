// =============================================================================
// Enlaces que abren la app (Universal Links en iOS, App Links en Android)
// =============================================================================
// Los que se mandan por WhatsApp apuntan a https://www.ironfitclub.org/app/…:
// con la app instalada el teléfono la abre directo; sin la app se ve la página
// app/app/[[...slug]] con los botones de las tiendas.
//
// Qué pantalla abre cada ruta se decide en la app: apps/mobile/src/app/+native-intent.tsx
// =============================================================================

export const IOS_URL = "https://apps.apple.com/app/id6832740348";
export const ANDROID_URL = "https://play.google.com/store/apps/details?id=org.ironfitclub.app";
export const IOS_APP_ID = "6832740348";

/** <Team ID>.<bundle id>: no es secreto, va en el binario y en la AASA. */
export const IOS_APP_IDENTIFIER = "57664QK4G8.org.ironfitclub.app";
export const ANDROID_PACKAGE = "org.ironfitclub.app";

/**
 * Huellas SHA-256 del certificado con que Google Play firma la app (Play Console
 * › Integridad de la app › Firma de apps). Sin ellas Android abre el enlace en
 * el navegador.
 */
export const ANDROID_CERT_SHA256: string[] = [
  "82:70:31:65:C2:14:B3:89:CE:53:AE:3F:33:34:0F:2F:BC:39:B9:E7:4E:0E:12:D1:FB:63:F3:06:4D:4A:9D:9C",
];

/**
 * Rutas de la web que abren la app (las mismas de `intentFilters` en
 * apps/mobile/app.json). /admin nunca, porque el panel es del navegador; y
 * /portal/login tampoco: es a donde redirige el panel cuando vence la sesión.
 */
export const APP_LINK_PATHS = [
  "/app",
  "/app/*",
  "/portal",
  "/portal/register",
  "/portal/renovar",
  "/portal/clases",
  "/portal/planificacion",
  "/portal/progreso",
  "/portal/tienda",
];

const SITE = "https://www.ironfitclub.org";

export const APP_LINKS = {
  home: `${SITE}/app`,
  /** Cliente nuevo: crear su cuenta. */
  register: `${SITE}/app/registro`,
  /** Socio con acceso creado por el gimnasio: iniciar sesión. */
  login: `${SITE}/app/entrar`,
  /** Olvidó su contraseña: pedir el enlace por correo. */
  forgot: `${SITE}/app/olvide`,
} as const;

/**
 * Enlace para crear una contraseña nueva (apps/mobile/src/app/clave.tsx y
 * app/app/clave en la web). El token es el hashed_token de Supabase: lo crea
 * el panel con generateLink o la plantilla Recovery con {{ .TokenHash }}.
 */
export function passwordLink(tokenHash: string): string {
  return `${SITE}/app/clave?t=${encodeURIComponent(tokenHash)}`;
}

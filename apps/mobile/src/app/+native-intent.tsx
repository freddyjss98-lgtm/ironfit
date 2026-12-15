// Los enlaces de www.ironfitclub.org que abren la app (los que se mandan por
// WhatsApp o por correo) tienen las rutas de la web: aquí se traducen a las
// pantallas de la app. Qué enlaces la abren está en app.json (intentFilters) y,
// para iOS, en apps/web/lib/app-links.ts.

const SCREENS: Record<string, string> = {
  // /acceso sirve con cualquier cuenta abierta: si ya hay sesión pregunta si
  // cerrarla en vez de quedarse en el inicio sin decir nada.
  '/app/registro': '/acceso?a=registro',
  '/app/entrar': '/acceso?a=entrar',
  '/app/clave': '/clave',
  '/app/olvide': '/olvide',
  '/portal/register': '/acceso?a=registro',
  '/portal/renovar': '/renovar',
  '/portal/clases': '/clases',
  '/portal/planificacion': '/clases',
  '/portal/progreso': '/progreso',
  '/portal/tienda': '/tienda',
};

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const web = /^https?:\/\/(?:www\.)?ironfitclub\.org(\/[^?#]*)?(?:\?([^#]*))?/i.exec(path);
  // Los demás (ironfit://…, rutas internas) siguen igual.
  if (!web) return path;
  const route = (web[1] ?? '/').replace(/\/+$/, '');
  const screen = SCREENS[route] ?? '/';
  // Lo que va después del "?" se pasa a la pantalla (p. ej. el token de /app/clave).
  const query = web[2];
  if (!query) return screen;
  return `${screen}${screen.includes('?') ? '&' : '?'}${query}`;
}

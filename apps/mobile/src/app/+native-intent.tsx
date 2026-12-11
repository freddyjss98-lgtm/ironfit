// Los enlaces de www.ironfitclub.org que abren la app (los que se mandan por
// WhatsApp) tienen las rutas de la web: aquí se traducen a las pantallas de la
// app. Qué enlaces la abren está en app.json (intentFilters) y, para iOS, en
// apps/web/lib/app-links.ts.

const SCREENS: Record<string, string> = {
  '/app/registro': '/register',
  '/app/entrar': '/login',
  '/portal/register': '/register',
  '/portal/renovar': '/renovar',
  '/portal/clases': '/clases',
  '/portal/planificacion': '/clases',
  '/portal/progreso': '/progreso',
  '/portal/tienda': '/tienda',
};

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const web = /^https?:\/\/(?:www\.)?ironfitclub\.org(\/[^?#]*)?/i.exec(path);
  // Los demás (ironfit://…, rutas internas) siguen igual.
  if (!web) return path;
  const route = (web[1] ?? '/').replace(/\/+$/, '');
  // Con la sesión iniciada, /register y /login no existen y se queda en el inicio.
  return SCREENS[route] ?? '/';
}

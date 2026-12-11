import type { Metadata } from "next";
import { headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { ANDROID_URL, APP_LINKS, IOS_APP_ID, IOS_URL } from "@/lib/app-links";

// A dónde llega quien toca un enlace de Iron Fit y NO tiene la app (con la app
// instalada el teléfono la abre y esta página no se ve). Ver lib/app-links.ts.

type Props = { params: Promise<{ slug?: string[] }> };

const INTENTS = {
  registro: {
    title: "Únete a Iron Fit",
    text: "Descarga la app y crea tu cuenta para activar tu membresía, reservar clases y seguir tu progreso.",
    appLink: APP_LINKS.register,
    web: "/portal/register",
    webLabel: "Crear mi cuenta en la web",
  },
  entrar: {
    title: "Tu acceso está listo",
    text: "Descarga la app y entra con el correo y la contraseña que te enviamos por WhatsApp.",
    appLink: APP_LINKS.login,
    web: "/portal/login",
    webLabel: "Entrar desde la web",
  },
  inicio: {
    title: "Iron Fit en tu celular",
    text: "Tu membresía, el WOD, tus récords y los retos de la comunidad, en una sola app.",
    appLink: APP_LINKS.home,
    web: "/portal/login",
    webLabel: "Entrar desde la web",
  },
} as const;

function intentOf(slug: string[] | undefined) {
  if (slug?.[0] === "registro") return INTENTS.registro;
  if (slug?.[0] === "entrar") return INTENTS.entrar;
  return INTENTS.inicio;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const intent = intentOf((await params).slug);
  return {
    title: intent.title,
    description: intent.text,
    robots: { index: false, follow: false },
    // Barra de Safari con el botón "Abrir" si ya tiene la app.
    itunes: { appId: IOS_APP_ID, appArgument: intent.appLink },
    openGraph: { title: `${intent.title} · Iron Fit Club`, description: intent.text },
  };
}

export default async function AppPage({ params }: Props) {
  const intent = intentOf((await params).slug);
  const ua = (await headers()).get("user-agent") ?? "";
  const isAndroid = /android/i.test(ua);
  const isIos = /iphone|ipad|ipod/i.test(ua);

  const ios = { href: IOS_URL, label: "Descargar en App Store" };
  const android = { href: ANDROID_URL, label: "Descargar en Google Play" };
  // En el teléfono solo su tienda; en la computadora las dos.
  const stores = isIos ? [ios] : isAndroid ? [android] : [ios, android];

  return (
    <main className="min-h-screen bg-[#0a0a0a] flex items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm text-center">
        <Image
          src="/logo/logo-horizontal.png"
          alt="Iron Fit Club"
          width={190}
          height={30}
          className="mx-auto"
          priority
        />
        <h1 className="font-display text-4xl uppercase leading-none text-white mt-10">{intent.title}</h1>
        <p className="text-white/60 text-base mt-4">{intent.text}</p>

        <div className="flex flex-col gap-3 mt-8">
          {stores.map((s) => (
            <a
              key={s.href}
              href={s.href}
              className="bg-[#e84b1f] hover:bg-[#c73f1a] text-white font-semibold rounded-xl py-3.5 text-base transition-colors"
            >
              {s.label}
            </a>
          ))}
          <Link
            href={intent.web}
            className="border border-white/15 hover:border-white/30 text-white/70 hover:text-white rounded-xl py-3.5 text-base transition-colors"
          >
            {intent.webLabel}
          </Link>
        </div>

        {(isIos || isAndroid) && (
          <p className="text-white/40 text-sm mt-8">
            Cuando la instales, vuelve a tocar el enlace y se abrirá en la app.
          </p>
        )}
      </div>
    </main>
  );
}

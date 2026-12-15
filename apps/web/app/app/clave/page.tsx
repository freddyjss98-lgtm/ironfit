import type { Metadata } from "next";
import Image from "next/image";
import { IOS_APP_ID } from "@/lib/app-links";
import NewPasswordForm from "./NewPasswordForm";

// /app/clave?t=… — el enlace para crear una contraseña nueva (lo manda el panel
// por WhatsApp o llega por correo). Con la app instalada el teléfono la abre y
// esta página no se ve; sin la app, o en la computadora, se cambia aquí mismo.

export const metadata: Metadata = {
  title: "Crea tu contraseña nueva",
  robots: { index: false, follow: false },
  itunes: { appId: IOS_APP_ID },
};

type Props = { searchParams: Promise<{ t?: string }> };

export default async function NewPasswordPage({ searchParams }: Props) {
  const { t } = await searchParams;

  return (
    <main className="min-h-screen bg-[#0a0a0a] flex items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm">
        <Image
          src="/logo/logo-horizontal.png"
          alt="Iron Fit Club"
          width={160}
          height={25}
          className="mx-auto mb-8"
          priority
        />
        <NewPasswordForm token={t ?? ""} />
      </div>
    </main>
  );
}

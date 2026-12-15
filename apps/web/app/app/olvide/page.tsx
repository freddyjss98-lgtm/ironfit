import type { Metadata } from "next";
import Image from "next/image";
import ForgotPasswordForm from "./ForgotPasswordForm";

// /app/olvide — "¿Olvidaste tu contraseña?" en la web. El correo trae el enlace
// /app/clave?t=…, que abre la app si está instalada.

export const metadata: Metadata = {
  title: "¿Olvidaste tu contraseña?",
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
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
        <ForgotPasswordForm />
      </div>
    </main>
  );
}

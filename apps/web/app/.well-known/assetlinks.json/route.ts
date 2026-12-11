import { ANDROID_CERT_SHA256, ANDROID_PACKAGE } from "@/lib/app-links";

export const dynamic = "force-static";

// Google lo lee para comprobar que la app es nuestra y abrirle los enlaces.
export function GET() {
  return Response.json(
    ANDROID_CERT_SHA256.length === 0
      ? []
      : [
          {
            relation: ["delegate_permission/common.handle_all_urls"],
            target: {
              namespace: "android_app",
              package_name: ANDROID_PACKAGE,
              sha256_cert_fingerprints: ANDROID_CERT_SHA256,
            },
          },
        ]
  );
}

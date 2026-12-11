import { APP_LINK_PATHS, IOS_APP_IDENTIFIER } from "@/lib/app-links";

export const dynamic = "force-static";

// Apple lo lee para saber qué enlaces abren la app (sin redirecciones).
export function GET() {
  return Response.json({
    applinks: {
      details: [
        {
          appIDs: [IOS_APP_IDENTIFIER],
          components: APP_LINK_PATHS.map((path) => ({ "/": path })),
        },
      ],
    },
  });
}

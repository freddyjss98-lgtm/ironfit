# App de Apple Watch

Dos targets nativos (SwiftUI) que `@bacons/apple-targets` mete en el proyecto iOS durante el `prebuild`, igual en local que en EAS. No hay carpeta `ios/` en el repo: todo sale de aquí.

| Carpeta | Qué es | Bundle id |
|---|---|---|
| `watch/` | App del reloj (watchOS 10+) | `org.ironfitclub.app.watch` |
| `watch-widget/` | Complicación de la esfera (WidgetKit), embebida en la app del reloj | `org.ironfitclub.app.watch.widget` |

Todo lo que está dentro de cada carpeta entra al target, menos `Info.plist` y `expo-target.config.js`. No pongas aquí archivos sueltos (notas, imágenes de prueba). El `Assets.xcassets` lo regenera el prebuild a partir de `icon` y `colors` del config.

## Qué hace

- **WOD de hoy** por secciones, también como complicación en la esfera.
- **"Llegué al gym"**: la misma RPC `member_check_in` del iPhone.
- **Check-in por ubicación**: si el socio lo prendió en el perfil del iPhone, al abrir la app dentro del radio del gimnasio la entrada se registra sola (`Core/GymLocation.swift`). El punto, el radio y el horario los da la RPC `my_checkin_zone`. El aviso "¿Llegaste al Iron?" lo programa el iPhone (`modules/ironfit-arrival`), porque watchOS no vigila zonas; iOS lo pasa al reloj y tocarlo cuenta como llegada.
- **Cronómetros** AMRAP, EMOM, For Time y Tabata, con vibración. El WOD sugiere el formato ("AMRAP 12'"). Al terminar se pasa a anotar el resultado (`wod_results`, uno por día).
- **Fuerza**: rutinas o ejercicios sueltos. Peso y reps con la corona, precarga de la última vez y descanso automático. Guarda en `workout_sessions` y `workout_sets`.
- **Descanso** suelto.
- **Correr** (`Run/`): correr, caminar, montaña o bici con el GPS del reloj, sin llevar el iPhone. Datos, mapa en vivo y controles; vibra en cada kilómetro. Guarda con la RPC `log_recorded_activity` (migración `20261211100000_carreras_reloj.sql`), que no duplica si se reintenta. Mientras se corre se respalda en un archivo cada 30 s: si la app se cierra, el inicio ofrece guardar lo corrido. Los cálculos del recorrido (`Run/RunTrack.swift`) son los mismos del iPhone (`src/features/gps/geo.ts`): si cambias uno, cambia el otro.
  - **Empezar desde el iPhone**: `startWatchApp` (HealthKit) abre la app del reloj con el deporte elegido. Por eso el iPhone también lleva el permiso de HealthKit en `app.json`.
  - **Verla en el iPhone**: la pantalla `deportes/reloj` le pregunta al reloj cada 3 s y recibe solo los puntos nuevos. El reloj es quien graba y guarda.
  - El GPS sigue con la muñeca abajo por `UIBackgroundModes: location` en `Info.plist`; sin esa llave, `allowsBackgroundLocationUpdates` cerraría la app.
- **Clase cronometrada** (`Class/`): "Empezar clase" abre una sola `HKWorkoutSession` (`crossTraining`) para toda la clase. Por cada sección del WOD muestra su tiempo, el total, el pulso y las kcal; "Siguiente: X" cierra la sección y la marca como segmento en Salud (`HKWorkoutEvent .segment`). Los cronómetros y la fuerza que se abren dentro de la clase **no** cortan la sesión. Al terminar guarda en `wod_sessions` (migración `20261214100000_wod_sessions.sql`) los tiempos, pulso y kcal por sección y la curva de pulso cada 5 s, con `external_id` para que un reintento no duplique. Mientras dura se respalda en `clase.json`: si la app se cierra, la clase vuelve en pausa.
  - **Empezar desde el iPhone**: `startClass` del módulo nativo abre el reloj con `crossTraining` (cualquier otro deporte es una carrera). La pantalla `wod/clase` le pregunta al reloj cada pocos segundos con `getRun({ kind: 'class' })`.
  - **Sin Apple Watch**: el iPhone tiene su propio modo clase (`src/features/clase/phone-class.ts`) que solo toma tiempos; el pulso se busca después en Salud con `healthSamples` (sirve para relojes que escriben en Salud, como Cubitt o Garmin).
  - Los cálculos por sección (`Class/ClassTrack.swift`) son los mismos del iPhone (`src/features/clase/clase.ts`): si cambias uno, cambia el otro.
- **HealthKit**: los cronómetros y la fuerza corren dentro de una `HKWorkoutSession`. Así miden pulso y calorías, siguen vibrando con la muñeca abajo y guardan el entrenamiento en Salud. El pulso promedio, el máximo y las kcal van a `avg_hr`, `max_hr` y `kcal` (migración `20261210100000_workout_heart_rate.sql`).
- **Importar de Salud (solo iPhone)**: no es del reloj, pero vive en el mismo módulo (`modules/ironfit-watch`). `healthWorkouts` y `healthWorkoutRoute` leen de Apple Salud lo que grabaron otros relojes (Garmin, Cubitt, Huawei…) y la pantalla `deportes/importar` lo guarda con la RPC `log_health_activity` (migración `20261215100000_importar_salud.sql`, `external_id = "health:<uuid>"`). Lo que grabó Iron Fit se descarta por el bundle id, y lo que se pisa en el tiempo con algo del historial viene sin marcar (`src/features/sports/health-import.ts`).
- **Sin internet**: el inicio usa lo último cargado. WOD, fuerza, carreras y clases quedan en una cola (`Core/Outbox.swift`) y se envían al volver la conexión. El check-in no se encola, porque es del día.

## Cómo se conecta con la cuenta

El reloj tiene **su propia sesión de Supabase**, independiente del teléfono. Así no hay pelea por el refresh token: Supabase rota los refresh tokens, y si el reloj y el teléfono compartieran uno, se cerrarían la sesión entre ellos.

1. La app del iPhone (`src/features/watch/`) ve por WatchConnectivity que el reloj tiene Iron Fit instalado y todavía no tiene sesión de esa cuenta.
2. Pide `POST /api/app/watch-link` (web). Esa ruta llama a `auth.admin.generateLink({ type: 'magiclink' })`, que no manda correo: solo devuelve un token de un solo uso que vence en 1 hora.
3. Se lo pasa al reloj por `updateApplicationContext` (módulo nativo `modules/ironfit-watch`).
4. El reloj lo canjea en `POST /auth/v1/verify` y guarda la sesión en el llavero. Después se renueva solo.
5. Cerrar sesión en el iPhone le manda `logout` al reloj. Además, el `signOut()` global revoca también la sesión del reloj en el servidor.

El protocolo completo está documentado en `watch/Core/PhoneLink.swift`.

## Compilar y publicar

- No hace falta Mac: EAS compila todo. El **primer** build de iOS con el reloj hay que lanzarlo en modo interactivo (`npx eas-cli build -p ios --profile production`), para que EAS cree los dos App IDs nuevos con sus perfiles (HealthKit y App Group `group.org.ironfitclub.app`). Los siguientes builds ya pueden ir con `--non-interactive`.
- Es código nativo: **sube la versión** en `app.json` (con `runtimeVersion: appVersion` las OTAs quedan separadas). El JS nuevo funciona sin problema en builds viejos, porque ahí el módulo nativo es `null` y no hace nada.
- En App Store Connect, antes de mandar la versión a revisión:
  - **capturas de Apple Watch**: son obligatorias cuando el binario trae app de reloj;
  - **App Privacy**: agregar "Salud y forma física", vinculado al usuario y usado para la funcionalidad de la app;
  - en las notas para el revisor: el reloj se conecta solo al iniciar sesión en el iPhone con la cuenta demo.
- Al publicar, sube `ios_latest` en la tabla `app_release`.

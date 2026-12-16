// Puente con la app de Apple Watch (solo iOS). En Android, en la web o en un
// build viejo sin este módulo nativo, `IronfitWatch` es null y no se hace nada.

import { requireOptionalNativeModule } from 'expo';

type EventSubscription = { remove(): void };

/** Lo que la app del reloj le cuenta al iPhone (targets/watch/Core/PhoneLink.swift). */
export type WatchContext = {
  linkedUserId?: string;
  needsLink?: boolean;
  t?: number;
};

export type WatchState = {
  supported: boolean;
  activated?: boolean;
  paired?: boolean;
  /** La app de Iron Fit está instalada en el reloj. */
  installed?: boolean;
  watchContext?: WatchContext;
};

/** Lo que el iPhone le manda al reloj. */
export type PhoneContext =
  | { kind: 'link'; userId: string; tokenHash: string; url: string; anonKey: string; t: number }
  | { kind: 'logout'; t: number };

/** Cómo va la carrera del reloj (RunManager.liveState, en targets/watch). */
export type WatchRun =
  | { status: 'idle' }
  | {
      status: 'countdown' | 'running' | 'paused' | 'finishing' | 'finished';
      id: string;
      sport: string;
      /** Segundos, sin las pausas. */
      elapsed: number;
      meters: number;
      elevation: number;
      splits: number[];
      /** s/km. */
      pace?: number;
      hr?: number;
      accuracy?: number;
      /** `points` (polyline) trae los puntos [from, to). */
      from: number;
      to: number;
      points: string;
    };

/** Cómo va la clase del reloj (ClassManager.liveState, en targets/watch). */
export type WatchClass =
  | { status: 'idle' }
  | {
      /** resting: entre secciones, esperando "Empezar" (title es la que viene). */
      status: 'running' | 'paused' | 'resting' | 'finishing' | 'finished';
      id: string;
      /** Sección actual (0…count-1) y su título. */
      index: number;
      count: number;
      title: string;
      /** Título de la que sigue, si hay. */
      next?: string;
      /** Segundos sin pausas: de toda la clase y de la sección actual. */
      elapsed: number;
      sectionElapsed: number;
      /** Descansando: segundos desde que terminó la sección anterior (o desde el inicio). */
      restElapsed?: number;
      hr?: number;
      kcal?: number;
    };

/** Muestras de la app Salud: [ms, valor]. */
export type HealthSamples = { hr: [number, number][]; kcal: [number, number][] };

/** Un entrenamiento de la app Salud (de cualquier reloj o app). */
export type HealthWorkout = {
  /** UUID de Salud. */
  id: string;
  sport: 'run' | 'walk' | 'bike' | 'swim' | 'hike' | 'other';
  /** Tipo en español ("Correr", "Fuerza funcional"…). */
  name: string;
  /** ms */
  start: number;
  end: number;
  /** Segundos en movimiento (sin pausas). */
  duration: number;
  /** App que lo escribió en Salud ("Garmin Connect", "Cubitt"). */
  sourceName: string;
  bundleId: string;
  indoor: boolean;
  device?: string;
  meters?: number;
  kcal?: number;
  avgHr?: number;
  maxHr?: number;
  elevation?: number;
};

/** Punto de una ruta de Salud: [lat, lng, altitud, ms]. */
export type HealthRoutePoint = [number, number, number, number];

type IronfitWatchNative = {
  getState(): Promise<WatchState>;
  updateContext(context: PhoneContext): Promise<void>;
  /** Abre la app del reloj y empieza a grabar. */
  startRun(sport: string): Promise<boolean>;
  /** null si el reloj no está cerca o no tiene la app abierta. */
  getRun(message: { kind: 'run'; id?: string; from: number }): Promise<WatchRun | Record<string, never> | null>;
  getRun(message: { kind: 'class' }): Promise<WatchClass | Record<string, never> | null>;
  /** Abre la app del reloj y empieza una clase por secciones (build 1.0.3+). */
  startClass?(): Promise<boolean>;
  /** Pulso y calorías de la app Salud entre dos momentos, en ms (build 1.0.3+). */
  healthSamples?(fromMs: number, toMs: number): Promise<HealthSamples>;
  /** Entrenamientos de la app Salud entre dos momentos, en ms (build 1.0.3+). */
  healthWorkouts?(fromMs: number, toMs: number): Promise<HealthWorkout[]>;
  /** Ruta GPS de un entrenamiento de Salud; [] si no tiene (build 1.0.3+). */
  healthWorkoutRoute?(id: string): Promise<HealthRoutePoint[]>;
  addListener(event: 'onChange', listener: () => void): EventSubscription;
};

export const IronfitWatch = requireOptionalNativeModule<IronfitWatchNative>('IronfitWatch');

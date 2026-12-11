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

type IronfitWatchNative = {
  getState(): Promise<WatchState>;
  updateContext(context: PhoneContext): Promise<void>;
  /** Abre la app del reloj y empieza a grabar. */
  startRun(sport: string): Promise<boolean>;
  /** null si el reloj no está cerca o no tiene la app abierta. */
  getRun(message: { kind: 'run'; id?: string; from: number }): Promise<WatchRun | Record<string, never> | null>;
  addListener(event: 'onChange', listener: () => void): EventSubscription;
};

export const IronfitWatch = requireOptionalNativeModule<IronfitWatchNative>('IronfitWatch');

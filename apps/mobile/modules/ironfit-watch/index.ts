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

type IronfitWatchNative = {
  getState(): Promise<WatchState>;
  updateContext(context: PhoneContext): Promise<void>;
  addListener(event: 'onChange', listener: () => void): EventSubscription;
};

export const IronfitWatch = requireOptionalNativeModule<IronfitWatchNative>('IronfitWatch');

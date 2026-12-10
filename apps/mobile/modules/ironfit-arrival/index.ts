// Aviso al llegar al gimnasio (solo iOS). En Android, en la web o en un build
// viejo sin este módulo nativo, `IronfitArrival` es null y no se hace nada.

import { requireOptionalNativeModule } from 'expo';

type IronfitArrivalNative = {
  arm(options: { latitude: number; longitude: number; radius: number; title: string; body: string }): Promise<void>;
  disarm(): Promise<void>;
  dismiss(): Promise<void>;
};

export const IronfitArrival = requireOptionalNativeModule<IronfitArrivalNative>('IronfitArrival');

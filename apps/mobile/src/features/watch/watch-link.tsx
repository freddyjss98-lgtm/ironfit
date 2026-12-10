// Conecta la app del Apple Watch con la cuenta del iPhone, sin que el socio
// haga nada: si el reloj tiene Iron Fit instalado y todavía no tiene sesión de
// esta cuenta, se pide un enlace de un solo uso a /api/app/watch-link y se le
// pasa al reloj por WatchConnectivity. El reloj lo canjea y queda con su propia
// sesión (sus tokens no pisan los del teléfono).
//
// Corre al abrir la app, al volver a primer plano y cuando el reloj cuenta algo
// nuevo. En Android, o en un build sin el módulo nativo, no hace nada.

import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { useAuth } from '@/lib/auth';

import { IronfitWatch } from '../../../modules/ironfit-watch';
import { syncWatch } from './watch-sync';

/** Se monta una vez dentro de las pestañas (sesión iniciada). */
export function WatchLink() {
  const { session } = useAuth();
  const userId = session?.user.id;

  useEffect(() => {
    const watch = IronfitWatch;
    if (Platform.OS !== 'ios' || !watch || !userId) return;

    let busy = false;
    const sync = () => {
      if (busy) return;
      busy = true;
      syncWatch(userId)
        .catch(() => {
          // Sin internet o sin reloj: se reintenta en la próxima ocasión.
        })
        .finally(() => {
          busy = false;
        });
    };

    sync();
    const watchSub = watch.addListener('onChange', sync);
    const appSub = AppState.addEventListener('change', (s) => {
      if (s === 'active') sync();
    });
    return () => {
      watchSub.remove();
      appSub.remove();
    };
  }, [userId]);

  return null;
}

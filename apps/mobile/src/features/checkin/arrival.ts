// Aviso "¿Llegaste al Iron?" al acercarse al gimnasio (solo iPhone). Con el
// iPhone bloqueado, iOS lo muestra en el Apple Watch.

import * as Location from 'expo-location';

import { pushPermissionGranted } from '@/lib/push';

import { IronfitArrival } from '../../../modules/ironfit-arrival';
import type { CheckInZone } from './zone';

/** `data.screen` del aviso (modules/ironfit-arrival). */
export const ARRIVAL_SCREEN = 'llegue';

/** Pone o quita el aviso según lo que eligió el socio y los permisos que dio. */
export async function syncArrival(zone: CheckInZone | null): Promise<void> {
  if (!IronfitArrival) return;
  const on =
    !!zone?.auto &&
    zone.active &&
    (await Location.getForegroundPermissionsAsync()).granted &&
    (await pushPermissionGranted());
  if (!on) return IronfitArrival.disarm();
  return IronfitArrival.arm({
    latitude: zone.lat,
    longitude: zone.lng,
    // iOS no distingue bien zonas de menos de 100 m.
    radius: Math.max(100, zone.radius_m),
    title: '¿Llegaste al Iron? 💪',
    body: 'Toca para registrar tu entrada.',
  });
}

/** Ya se registró: el aviso no tiene por qué seguir en pantalla. */
export async function dismissArrival(): Promise<void> {
  await IronfitArrival?.dismiss().catch(() => {});
}

/** Al cerrar sesión. */
export async function disarmArrival(): Promise<void> {
  await IronfitArrival?.disarm().catch(() => {});
}

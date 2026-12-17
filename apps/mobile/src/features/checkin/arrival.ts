// Aviso "¿Llegaste al Iron?" al acercarse al gimnasio (solo iPhone). Con el
// iPhone bloqueado, iOS lo muestra en el Apple Watch.
//
// Una vez al día: con la entrada de hoy registrada, o si el aviso ya salió hoy,
// se quita hasta el día siguiente (el staff entra y sale del gym todo el día).
// Lo vuelve a poner la app al abrirse otro día.

import { todayInEcuador } from '@ironfit/shared/date';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';

import { pushPermissionGranted } from '@/lib/push';

import { IronfitArrival } from '../../../modules/ironfit-arrival';
import type { CheckInZone } from './zone';

/** `data.screen` del aviso (modules/ironfit-arrival). */
export const ARRIVAL_SCREEN = 'llegue';

/** Día (Ecuador) en que el aviso ya cumplió: salió o ya hay entrada. */
const DONE_KEY = 'arrival-done-day';
const ECUADOR_OFFSET_MS = 5 * 60 * 60 * 1000;

/** Día de Ecuador de la fecha de una notificación (segundos o milisegundos). */
function ecuadorDay(date: number): string {
  const ms = date < 1e12 ? date * 1000 : date;
  return new Date(ms - ECUADOR_OFFSET_MS).toISOString().slice(0, 10);
}

/** El aviso ya salió hoy o ya hay entrada: no vuelve hasta mañana. */
export async function markArrivalDone(): Promise<void> {
  await AsyncStorage.setItem(DONE_KEY, todayInEcuador()).catch(() => {});
}

async function doneToday(): Promise<boolean> {
  const today = todayInEcuador();
  if ((await AsyncStorage.getItem(DONE_KEY).catch(() => null)) === today) return true;
  // Sigue en el centro de notificaciones (salió y no lo tocó).
  const shown = await Notifications.getPresentedNotificationsAsync().catch(() => []);
  const fired = shown.some(
    (n) => n.request.content.data?.screen === ARRIVAL_SCREEN && ecuadorDay(n.date) === today
  );
  if (fired) await markArrivalDone();
  return fired;
}

/** Pone o quita el aviso según lo que eligió el socio, los permisos y el día. */
export async function syncArrival(zone: CheckInZone | null): Promise<void> {
  if (!IronfitArrival) return;
  const on =
    !!zone?.auto &&
    zone.active &&
    !zone.today_source &&
    !(await doneToday()) &&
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

/** Ya hay entrada hoy: fuera el aviso (y de la pantalla) hasta mañana. */
export async function restArrivalToday(): Promise<void> {
  await markArrivalDone();
  await IronfitArrival?.disarm().catch(() => {});
}

/** Al cerrar sesión. */
export async function disarmArrival(): Promise<void> {
  await IronfitArrival?.disarm().catch(() => {});
}
